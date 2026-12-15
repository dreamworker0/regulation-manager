/**
 * clientIp — 레이트리밋 키로 쓸 수 있는 **조작 불가능한** 클라이언트 IP 추출
 *
 * ## 왜 별도 유틸인가
 *
 * Cloud Functions 2세대 런타임(functions-framework)은 Express에 `trust proxy`를 켜 둔다
 * (`@google-cloud/functions-framework`, `build/src/server.js`의
 * `app.enable('trust proxy'); // To respect X-Forwarded-For header.`).
 * 그래서 `req.ip`는 X-Forwarded-For의 **맨 앞 값**이 된다.
 *
 * 그런데 구글 프런트엔드는 클라이언트가 보낸 XFF를 **지우지 않고 뒤에 덧붙인다**.
 * 즉 맨 앞 값은 공격자가 넣은 문자열 그대로다. `req.ip`나 `headers['x-forwarded-for']`를
 * 그대로 레이트리밋 키로 쓰면 매 요청 난수 IP를 붙이는 것만으로 상한이 무한히 우회된다
 * (2026-08-14 보안 감사 발견 2 — 비인증 Gemini 프리스크린 경로까지 열려 있었다).
 *
 * **맨 오른쪽 값만 믿는다**(2026-12-13 보안 점검에서 바꿈). 예전에는 GCP가 `<실제 클라이언트>, <로드밸런서>`
 * 두 칸을 덧붙인다고 보고 오른쪽에서 두 번째를 썼다. 그런데 Cloud Run을 직접 부를 때는 **한 칸**(본 IP)만
 * 덧붙인다는 실측 보고가 있다 — 보낸 사람이 '1.2.3.4'를 넣으면 '1.2.3.4, <실제 IP>'가 되어, 오른쪽에서
 * 두 번째는 보낸 사람이 고른 값이 된다(IP 한도를 무한히 피할 수 있었다). 참고:
 * https://discuss.google.dev/t/cloud-run-which-client-ip-can-i-safely-use-for-rate-limiting/409611
 * 맨 오른쪽은 어느 경우에도 구글이 채운 칸이라 위조할 수 없다. 두 칸을 덧붙이는 경로라면 맨 오른쪽이
 * 로드밸런서라 모든 요청이 한 버킷을 나눠 쓰는데, 그래도 IP 상한(신청 시간당 30건)은 실제 신청량보다 넉넉하다.
 * 운영에서 몇 칸이 오는지는 신청 함수의 '[ClientIp] XFF 칸 수' 기록으로 확인한다.
 *
 * ## 이 값에 기대도 되는 것과 안 되는 것
 *
 * 홉 수(프런트엔드가 덧붙이는 개수)는 경로에 따라 다를 수 있다 — 콜러블은 곧장
 * `*.cloudfunctions.net`으로 가지만, `/api/tmap`·`/api/holiday`는 Firebase Hosting
 * 재작성을 거친다(firebase.json). 그래서 이 함수의 결과는 **최선의 추정**이며,
 * 비용이 걸린 경로의 진짜 방어선은 IP가 아니라 전역 예산(`checkGlobalBudget`)과
 * 인증 주체(uid) 기반 상한이어야 한다. 이 함수는 그 위에 얹는 한 겹이다.
 *
 * 인증이 선행하는 엔드포인트라면 IP 대신 **uid로 키를 잡는 쪽이 항상 낫다** — 위조도
 * 공유 버킷 문제도 없다(`createAuthenticatedProxy` 참고).
 */


/** 레이트리밋 키에 넣기 부적절한 값 */
const UNKNOWN = "unknown";

interface IpSource {
    headers?: Record<string, unknown>;
    ip?: string;
}

/**
 * X-Forwarded-For 헤더를 좌→우 순서의 목록으로 정규화한다.
 * 헤더가 여러 번 실려 배열로 오는 경우까지 하나로 합친다.
 */
function parseForwardedFor(raw: unknown): string[] {
    const joined = Array.isArray(raw) ? raw.join(",") : raw;
    if (typeof joined !== "string") return [];
    return joined
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
}

/**
 * 조작할 수 없는 클라이언트 IP를 돌려준다.
 *
 * - XFF가 있으면: 맨 오른쪽(구글 프런트엔드가 덧붙인 칸). 에뮬레이터·로컬처럼 아무도 덧붙이지 않는
 *   환경에서는 위조할 수 있지만, 그런 환경에는 방어 대상 비용이 없다.
 * - XFF 없음: `req.ip` → 없으면 "unknown".
 */
export function resolveClientIp(req: IpSource | undefined): string {
    const list = parseForwardedFor(req?.headers?.["x-forwarded-for"]);

    if (list.length > 0) {
        return list[list.length - 1];
    }
    return typeof req?.ip === "string" && req.ip ? req.ip : UNKNOWN;
}

/**
 * XFF 칸 수 — 운영에서 구글이 몇 칸을 덧붙이는지 확인하려고 남긴다(IP는 남기지 않는다, 2026-12-13 보안 점검).
 * 평범한 신청이 2칸('<클라이언트>, <로드밸런서>')이면 위 판단이 맞고, 1칸이면 오른쪽에서 두 번째는
 * 신청자가 넣은 값이라 IP 한도를 피할 수 있다(그때도 전역 예산은 남는다). 확인이 끝나면 지운다.
 */
export function forwardedHopCount(req: IpSource | undefined): number {
    return parseForwardedFor(req?.headers?.["x-forwarded-for"]).length;
}
