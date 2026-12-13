/**
 * apiHealthCheck — 헬스 체크 화면 (차량운행일지에서 이식)
 *
 * 외부 서비스(Gemini·Claude(2026-12-01)·Discord·알림톡 프록시·Gmail SMTP)와 내부 서비스(Firestore·Auth·Storage),
 * 스케줄러 heartbeat를 한 번에 점검한다. 차량 전용 항목(TMAP·공휴일 API·캘린더 동기화)은 뺐다.
 * 설정값이 없는 외부 서비스는 오류가 아니라 "미설정"으로 보여 준다(선택 기능이라서).
 */
import { onCall, type CallableRequest } from "firebase-functions/v2/https";
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { auth, db, storage } from "../../core/firebase";
import { ANTHROPIC_API_KEY, GEMINI_API_KEY, GMAIL_APP_PASSWORD } from "../../core/params";
import { discordWebhookUrl } from "../../core/discord";
import { createGmailTransporter, isGmailConfigured } from "../../core/mailer";
import { requireSuperAdmin, requireSuperAdminDoc, wrapHandler } from "../../utils/helpers";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { RATE_LIMITS } from "../../utils/constants";
import { evaluateScheduler, SCHEDULERS, summarize, type HealthResult, type HealthStatus } from "../../services/superAdmin/health";

const PING_TIMEOUT_MS = 8000;

class NotConfigured extends Error {}

async function ping(name: string, displayName: string, fn: () => Promise<void | HealthStatus>): Promise<HealthResult> {
    const started = Date.now();
    try {
        const status = await Promise.race([
            fn(),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${PING_TIMEOUT_MS / 1000}초 안에 응답이 없습니다`)), PING_TIMEOUT_MS)),
        ]);
        return { name, displayName, status: status || "ok", latencyMs: Date.now() - started, checkedAt: new Date().toISOString() };
    } catch (e) {
        if (e instanceof NotConfigured) {
            return { name, displayName, status: "unconfigured", latencyMs: null, error: e.message, checkedAt: new Date().toISOString() };
        }
        return { name, displayName, status: "error", latencyMs: Date.now() - started, error: (e as Error).message.slice(0, 200), checkedAt: new Date().toISOString() };
    }
}

async function pingGemini() {
    const key = GEMINI_API_KEY.value();
    if (!key) throw new NotConfigured("GEMINI_API_KEY 미설정");
    // 모델 목록 조회 — 토큰 비용이 없다
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Claude — 모델 목록 조회(토큰 비용 없음). 크레딧이 떨어져도 목록은 보일 수 있어, 실제 답은 AI 기능 기록(Claude 실패)으로 본다 */
async function pingClaude() {
    const key = ANTHROPIC_API_KEY.value();
    if (!key) throw new NotConfigured("ANTHROPIC_API_KEY 미설정");
    const res = await fetch("https://api.anthropic.com/v1/models?limit=1", {
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
        signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

async function pingDiscord() {
    const url = discordWebhookUrl.value();
    if (!url) throw new NotConfigured("DISCORD_WEBHOOK_URL 미설정");
    // 웹훅 GET은 메시지를 보내지 않고 웹훅 정보만 돌려준다
    const res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

async function pingAlimtalk() {
    const url = process.env.ALIMTALK_PROXY_URL;
    if (!url) throw new NotConfigured("ALIMTALK_PROXY_URL 미설정");
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10_000) });
    // 프록시는 HEAD에 405 등을 줄 수 있다 — 서버가 살아서 답하면 정상으로 본다
    if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
}

async function pingGmail() {
    if (!isGmailConfigured()) throw new NotConfigured("GMAIL_USER·GMAIL_APP_PASSWORD 미설정");
    const t = createGmailTransporter();
    try {
        await t.verify();
    } finally {
        t.close();
    }
}

export const apiHealthCheck = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK, secrets: [GEMINI_API_KEY, ANTHROPIC_API_KEY, GMAIL_APP_PASSWORD], timeoutSeconds: 60 },
    wrapHandler("apiHealthCheck", async (request: CallableRequest) => {
        requireSuperAdmin(request);
        await requireSuperAdminDoc(request.auth.uid);
        await checkRateLimitByUid("apiHealthCheck", request.auth.uid, RATE_LIMITS.apiHealthCheck.max, RATE_LIMITS.apiHealthCheck.windowSec);

        const [external, internal, schedulerDocs] = await Promise.all([
            Promise.all([
                ping("gemini", "Gemini AI (서류 판독·AI 기능)", pingGemini),
                ping("claude", "Claude AI (AI 설정에서 고른 기능)", pingClaude),
                ping("gmail", "Gmail 발송", pingGmail),
                ping("alimtalk", "알림톡 (Cafe24 프록시)", pingAlimtalk),
                ping("discord", "Discord 알림", pingDiscord),
            ]),
            Promise.all([
                ping("firestore", "Firestore", async () => {
                    await db.collection("_health").doc("ping").set({ at: new Date().toISOString() });
                }),
                ping("auth", "Authentication", async () => {
                    await auth.listUsers(1);
                }),
                ping("storage", "Storage", async () => {
                    const [exists] = await storage.bucket().exists();
                    if (!exists) throw new Error("기본 버킷이 없습니다");
                }),
            ]),
            Promise.all(SCHEDULERS.map((s) => db.collection("_health").doc(s.name).get())),
        ]);

        const now = Date.now();
        const schedulers = SCHEDULERS.map((cfg, i) => {
            const raw = schedulerDocs[i].data()?.lastRun;
            const lastRunMs: number | null = raw?.toMillis ? raw.toMillis() : null;
            return {
                name: cfg.name,
                displayName: cfg.displayName,
                description: cfg.description,
                status: evaluateScheduler(lastRunMs, now, cfg),
                lastRun: lastRunMs !== null ? new Date(lastRunMs).toISOString() : null,
            };
        });

        return {
            overall: summarize([...external, ...internal, ...schedulers]),
            external,
            internal,
            schedulers,
            checkedAt: new Date(now).toISOString(),
        };
    }),
);
