/**
 * 인용 법령 확인(checkRegulationLaws) — 규정 본문이 인용한 상위 법령·조문을 법제처에서 찾아 보여 준다(2026-11-14).
 *
 * - 규정의 그날 시행 중인 버전(없으면 시행 예정 버전)에서 「○○법」 제N조 같은 인용을 찾는다(shared/regulation/lawCitations).
 * - 법령마다 현행 법령을 찾고(이름 정확일치), 인용한 조문의 지금 원문을 가져온다. 현행 법령에 그 조문이 없으면 알린다.
 * - 법령의 지금 시행일이 규정 확정본의 승인일보다 뒤면 '규정 확정 뒤 개정됨 — 검토 필요'로 표시한다.
 * - 법제처 응답은 하루 동안 Firestore(_lawCache, TTL expiresAt)와 인스턴스 메모리에 둔다 — 같은 법령을 매번 묻지 않게.
 * - 기관 기능 토글(features.lawCheck, 기본 꺼짐), 그 규정을 볼 수 있는 활성 구성원만. 인증키는 시크릿 LAW_OC.
 *   법제처에는 법령 이름·조문 번호만 보낸다(규정 본문·개인정보는 보내지 않는다).
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { db } from "../core/firebase";
import { ENFORCE_APP_CHECK } from "../core/appCheck";
import { LAW_OC } from "../core/params";
import { checkGlobalBudget, checkRateLimitByUid } from "../utils/rateLimit";
import { log, wrapCallableHandler } from "../utils/helpers";
import { actorOf, canViewSync, requireActiveMember } from "../regulation/access";
import { getRegulation } from "../regulation/store";
import { loadCurrentRows } from "../regulation/aiQa";
import { allLawCitations, isValidDate, todayKST, type Article, type LawCitation } from "../../../shared/regulation";
import { getLawArticle, LawApiError, lawKey, lawUrl, searchLaw, type LawArticle, type LawHit } from "./lawApi";

export const LAW_FEATURE = "lawCheck";
const MAX_LAWS = 20;
const MAX_ARTICLES = 60;
const CACHE_MS = 24 * 3600 * 1000;

const memo = new Map<string, { at: number; value: unknown }>();

/** 하루 캐시 — 메모리 → Firestore → 법제처 순. null(없음)도 캐시한다 */
export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const m = memo.get(key);
    if (m && now - m.at < CACHE_MS) return m.value as T;
    const ref = db.collection("_lawCache").doc(key.replace(/\//g, "_").slice(0, 400));
    const snap = await ref.get();
    const exp = snap.get("expiresAt") as { toMillis?: () => number } | undefined;
    if (snap.exists && exp?.toMillis && exp.toMillis() > now) {
        const value = JSON.parse(String(snap.get("value"))) as T;
        memo.set(key, { at: now, value });
        return value;
    }
    const value = await load();
    memo.set(key, { at: now, value });
    if (memo.size > 2000) memo.clear();
    await ref.set({ value: JSON.stringify(value), expiresAt: new Date(now + CACHE_MS) });
    return value;
}

const ymd = (s: string) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s);

/** 인용이 나온 규정 조문의 이름표(속한 조) */
function citedLabel(rows: readonly Article[], articleId: string): string {
    const byId = new Map(rows.map((a) => [a.id, a]));
    let cur = byId.get(articleId);
    for (let i = 0; cur && i < 6; i++) {
        if (["조", "부칙", "별표"].includes(cur.type)) return cur.type === "조" ? `${cur.number}${cur.title ? `(${cur.title})` : ""}` : [cur.number, cur.title].filter(Boolean).join(" ");
        cur = cur.parent ? byId.get(cur.parent) : undefined;
    }
    return "";
}

export interface CheckedArticle {
    jo: number;
    branch?: number;
    hang?: number;
    raw: string;
    status: "ok" | "missing";
    label?: string;
    text?: string;
    url: string;
    citedIn: { articleId: string; label: string }[];
}
export interface CheckedLaw {
    cited: string;
    found: boolean;
    name?: string;
    kind?: string;
    effective?: string;
    promulgated?: string;
    url?: string;
    /** 법령의 지금 시행일이 규정 승인일보다 뒤 */
    changedAfterReg?: boolean;
    error?: string;
    articles: CheckedArticle[];
    /** 조문 없이 법령만 인용한 곳 */
    citedIn: { articleId: string; label: string }[];
}

/** 인용 목록 → 법령별 확인 결과(법제처 호출은 넘겨받은 함수로 — 테스트에서 바꿔 끼운다) */
export async function checkCitations(
    citations: readonly LawCitation[],
    rows: readonly Article[],
    approved: string,
    api: { search: (name: string) => Promise<LawHit | null>; article: (mst: string, jo: number, branch: number) => Promise<LawArticle | null> },
): Promise<{ laws: CheckedLaw[]; truncated: boolean }> {
    const byLaw = new Map<string, LawCitation[]>();
    for (const c of citations) {
        const k = lawKey(c.law);
        byLaw.set(k, [...(byLaw.get(k) ?? []), c]);
    }
    const entries = [...byLaw.values()].slice(0, MAX_LAWS);
    let budget = MAX_ARTICLES;
    const truncated = byLaw.size > MAX_LAWS;
    const laws: CheckedLaw[] = [];
    for (const cs of entries) {
        const cited = cs[0]!.law;
        const lawLevel = cs.filter((c) => c.jo === undefined).map((c) => ({ articleId: c.articleId, label: citedLabel(rows, c.articleId) }));
        const law: CheckedLaw = { cited, found: false, articles: [], citedIn: lawLevel };
        try {
            const hit = await api.search(cited);
            if (!hit) {
                laws.push(law);
                continue;
            }
            Object.assign(law, {
                found: true,
                name: hit.name,
                kind: hit.kind,
                effective: ymd(hit.effective),
                promulgated: ymd(hit.promulgated),
                url: lawUrl(hit.name),
                changedAfterReg: !!approved && ymd(hit.effective) > approved,
            });
            // 같은 조(가지 포함)는 한 번만 묻고 인용한 곳을 모은다
            const byJo = new Map<string, LawCitation[]>();
            for (const c of cs) if (c.jo !== undefined) byJo.set(`${c.jo}-${c.branch ?? 0}`, [...(byJo.get(`${c.jo}-${c.branch ?? 0}`) ?? []), c]);
            for (const group of byJo.values()) {
                if (budget-- <= 0) break;
                const c = group[0]!;
                const art = await api.article(hit.mst, c.jo!, c.branch ?? 0);
                law.articles.push({
                    jo: c.jo!,
                    ...(c.branch ? { branch: c.branch } : {}),
                    ...(c.hang ? { hang: c.hang } : {}),
                    raw: c.raw,
                    status: art ? "ok" : "missing",
                    ...(art ? { label: art.label, text: art.text } : {}),
                    url: lawUrl(hit.name, c.jo, c.branch),
                    citedIn: group.map((g) => ({ articleId: g.articleId, label: citedLabel(rows, g.articleId) })),
                });
            }
            law.articles.sort((a, b) => a.jo - b.jo || (a.branch ?? 0) - (b.branch ?? 0));
        } catch (err) {
            if (err instanceof LawApiError && err.message.includes("인증키")) throw err;
            law.error = err instanceof LawApiError ? err.message : "법령을 확인하지 못했습니다.";
        }
        laws.push(law);
    }
    return { laws, truncated: truncated || budget < 0 };
}

export const checkRegulationLaws = onCall(
    { memory: "512MiB", timeoutSeconds: 120, enforceAppCheck: ENFORCE_APP_CHECK, secrets: [LAW_OC] },
    wrapCallableHandler("checkRegulationLaws", {}, async (request: CallableRequest<{ orgId?: unknown; regId?: unknown; date?: unknown }>) => {
        const actor = actorOf(request);
        const orgId = typeof request.data?.orgId === "string" ? request.data.orgId : "";
        const regId = typeof request.data?.regId === "string" ? request.data.regId : "";
        if (!orgId || !regId) throw new HttpsError("invalid-argument", "규정을 찾을 수 없습니다.");
        await requireActiveMember(actor, orgId);
        const { reg } = await getRegulation(orgId, regId);
        if (!canViewSync(actor, orgId, reg)) throw new HttpsError("permission-denied", "이 규정을 볼 수 없습니다.");

        const org = await db.doc(`organizations/${orgId}`).get();
        if (org.get(`features.${LAW_FEATURE}`) !== true) {
            throw new HttpsError("failed-precondition", "기관관리자가 설정 › 기능 사용에서 '인용 법령 확인'을 켜야 쓸 수 있습니다.");
        }
        const oc = LAW_OC.value();
        if (!oc) throw new HttpsError("failed-precondition", "운영자가 법제처 OPEN API 인증키를 아직 등록하지 않았습니다.");
        await checkRateLimitByUid("lawCheckHour", actor.uid, 30, 3600, "closed");
        if (await checkGlobalBudget("lawCheck", 3000, 86400)) {
            throw new HttpsError("resource-exhausted", "오늘은 법령 확인 사용량이 많아 잠시 쉬고 있습니다. 내일 다시 시도해 주세요.");
        }

        const date = typeof request.data?.date === "string" && isValidDate(request.data.date) ? request.data.date : todayKST();
        const cur = await loadCurrentRows(orgId, regId, reg, date);
        if (!cur) return { version: null, approved: null, laws: [], truncated: false, citations: 0 };
        const citations = allLawCitations(cur.rows);
        try {
            const r = await checkCitations(citations, cur.rows, cur.approved, {
                search: (name) => cached(`search:${lawKey(name)}`, () => searchLaw(name, oc)),
                article: (mst, jo, branch) => cached(`article:${mst}:${jo}:${branch}`, () => getLawArticle(mst, jo, branch, oc)),
            });
            log("INFO", "checkRegulationLaws", "인용 법령 확인", { orgId, regId, citations: citations.length, laws: r.laws.length });
            return { version: cur.version, approved: cur.approved, pending: cur.pending, effective: cur.effective, citations: citations.length, ...r };
        } catch (err) {
            log("ERROR", "checkRegulationLaws", "법제처 호출 실패", { orgId, regId, error: (err as Error).message });
            throw new HttpsError(err instanceof LawApiError ? "failed-precondition" : "internal", err instanceof LawApiError ? err.message : "법령을 확인하지 못했습니다.");
        }
    }),
);
