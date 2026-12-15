/**
 * recordSession — 로그인 세션을 접속기록에 남긴다 (차량운행일지에서 이식)
 *
 * 근거: 고시 「개인정보의 안전성 확보조치 기준」 제16조 — 접속기록 항목은 계정·일시·접속지 정보·
 * 처리한 정보주체·수행업무다. Firestore 트리거는 호출자의 IP를 볼 수 없으므로 콜러블이
 * `rawRequest`에서 IP·User-Agent를 읽어 남긴다.
 *
 * 한계: 클라이언트가 부르지 않으면 기록되지 않는다(로그인 차단형 블로킹 함수는 Identity Platform
 * 요금제가 필요하고, 실패하면 로그인 자체가 막혀 채택하지 않았다 — 차량운행일지와 같은 판단).
 *
 * User-Agent 원문은 기기 지문에 가까워 브라우저·OS 수준으로만 줄여 담는다.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { forwardedHopCount, resolveClientIp } from "../../utils/clientIp";
import { writeAuditEntry, resolveOrgId } from "../../services/audit/writeAuditEntry";

/** 세션 식별자 — 클라이언트가 만드는 난수. 문서 ID에 들어가므로 좁게 제한한다 */
export const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/** User-Agent → "브라우저 / OS" (Edge·삼성·웨일은 UA에 Chrome을 함께 담으므로 좁은 것부터 본다) */
export function summarizeUserAgent(ua: unknown): string {
    if (typeof ua !== "string" || !ua) return "unknown";
    const os = /Android/i.test(ua)
        ? "Android"
        : /iPhone|iPad|iPod/i.test(ua)
          ? "iOS"
          : /Windows/i.test(ua)
            ? "Windows"
            : /Mac OS X|Macintosh/i.test(ua)
              ? "macOS"
              : /CrOS/i.test(ua)
                ? "ChromeOS"
                : /Linux/i.test(ua)
                  ? "Linux"
                  : "기타";
    const browser = /Edg\//i.test(ua)
        ? "Edge"
        : /SamsungBrowser/i.test(ua)
          ? "Samsung Internet"
          : /Whale/i.test(ua)
            ? "Whale"
            : /OPR\//i.test(ua)
              ? "Opera"
              : /KAKAOTALK/i.test(ua)
                ? "카카오톡 인앱"
                : /Chrome\//i.test(ua)
                  ? "Chrome"
                  : /Firefox\//i.test(ua)
                    ? "Firefox"
                    : /Safari\//i.test(ua)
                      ? "Safari"
                      : "기타";
    return `${browser} / ${os}`;
}

export const recordSession = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK },
    async (request: CallableRequest<{ sessionId?: unknown }>) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const uid = request.auth.uid;
        const sessionId = request.data?.sessionId;
        if (typeof sessionId !== "string" || !SESSION_ID_PATTERN.test(sessionId)) {
            throw new HttpsError("invalid-argument", "세션 식별자가 올바르지 않습니다.");
        }

        // 세션당 1회가 정상이지만 모바일 재부팅·재시도로 몇 번 더 올 수 있다(같은 문서를 덮어써 쌓이지는 않음)
        await checkRateLimitByUid("recordSession", uid, 60, 3600);

        const ip = resolveClientIp(request.rawRequest as never);
        // 구글이 XFF에 몇 칸을 덧붙이는지 확인용(IP는 남기지 않음, 2026-12-13) — 로그인은 하루 여러 번이라 금방 모인다. 확인 뒤 지운다
        console.log(`[ClientIp] XFF 칸 수: ${forwardedHopCount(request.rawRequest as never)}`);
        await writeAuditEntry({
            docId: `session_${uid}_${sessionId}`,
            organizationId: await resolveOrgId(uid),
            action: "login",
            targetType: "session",
            targetId: sessionId,
            actorUid: uid,
            subjectUids: [uid],
            ip: ip === "unknown" ? null : ip,
            userAgent: summarizeUserAgent(request.rawRequest?.headers?.["user-agent"]),
        });
        return { success: true };
    },
);
