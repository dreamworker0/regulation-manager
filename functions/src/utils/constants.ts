/**
 * constants — Cloud Functions 공통 상수
 *
 * Rate Limit 값은 Firebase Remote Config에서 실시간으로 가져온다.
 * Remote Config 미설정/오류 시 DEFAULT_RATE_LIMITS를 fallback으로 사용.
 */
import { getRemoteConfig } from "firebase-admin/remote-config";
import { log } from "../utils/helpers";

// === Rate Limit 기본값 (Remote Config fallback) ===
export const DEFAULT_RATE_LIMITS = {
    ocrDocument: { max: 3, windowSec: 60 },          // uid당 분당 3회
    ocrDailyUser: { max: 20, windowSec: 86400 },     // OCR 사용자당 일일 누적 (ocr-cost-security §1.1)
    ocrDailyOrg: { max: 50, windowSec: 86400 },      // OCR 조직당 일일 누적
    joinOrganization: { max: 5, windowSec: 3600 },   // uid당 시간당 5회
    sendApprovalEmail: { max: 10, windowSec: 3600 },  // uid당 시간당 10회
    // 초대 코드 재발급 — 정상 사용은 기관당 몇 달에 한 번. 남용만 막으면 된다.
    regenerateInviteCode: { max: 5, windowSec: 3600 },        // uid당 시간당 5회
    // 직원 초대 메일(2026-12-21) — 관리자 한 명이 한 시간에. 기관·받는 주소별 하루 한도는 함수 안에서 따로 센다
    sendStaffInvite: { max: 30, windowSec: 3600 },
    // 승인 공문 보관함(2026-12-21) — 올리기·보기·지우기 합쳐 uid당 시간당. 용량 한도는 함수 안에서 따로 본다
    approvalDoc: { max: 120, windowSec: 3600 },
    // 규정 쓰기 — 사람이 화면에서 누르는 속도를 넘는 호출(스크립트 남용)만 막는다.
    regulationWrite: { max: 120, windowSec: 600 },           // uid당 10분당 120회
    // 백업 생성 — 규정 전체를 읽고 Storage에 쓴다.
    regulationBackup: { max: 10, windowSec: 3600 },          // uid당 시간당 10회
    // 시스템관리자 운영 화면 (차량운행일지 superAdmin 메뉴에서 이식)
    setSuperAdmin: { max: 20, windowSec: 3600 },             // 관리자 지정·해제
    sendFeedbackReply: { max: 60, windowSec: 3600 },         // 의견 답변 메일
    sendBroadcastNotice: { max: 30, windowSec: 3600 },       // 전체 공지 (대상 확인 포함)
    apiHealthCheck: { max: 60, windowSec: 3600 },            // 헬스 체크 — 외부 서비스를 두드린다
    setAiSettings: { max: 30, windowSec: 3600 },             // AI 공급자 설정(2026-12-01)
    // 기관관리자 설정
    withdrawOrganization: { max: 5, windowSec: 3600 },       // 서비스 해지
} as const;

export type RateLimitKey = keyof typeof DEFAULT_RATE_LIMITS;

/**
 * === 전역 예산 (ocr-cost-security §1.4) ===
 *
 * 주체 키(IP·이메일·uid)로 나누지 않는 **단일 카운터**다. 비인증이거나 주체를 무한히
 * 회전시킬 수 있는 경로에서, 주체별 상한이 뚫려도 남는 마지막 비용 상한선이다.
 * 값은 곧 "그 경로가 낼 수 있는 시간당(또는 일일) 최대 청구액"이므로, 정상 사용량의
 * 10배 이상으로 넉넉히 잡되 무한대는 아니게 둔다. 전부 fail-closed.
 *
 * Remote Config로 조율하지 않는다 — 조율 경로 자체가 장애나면 상한이 사라지기 때문에,
 * 이 값만은 배포된 코드에 고정한다.
 */
export const GLOBAL_BUDGETS = {
    /** 기관 신청 접수 — 요청 1건당 Gemini 프리스크린 1회. 실사용은 하루 몇 건 수준이다. */
    submitOrgApplication: { max: 40, windowSec: 3600 },
} as const;
type RateLimitConfig = { max: number; windowSec: number };

// === 인메모리 캐시 (5분 TTL) ===
let cachedLimits: Record<string, RateLimitConfig> | null = null;
let cacheExpiry = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Remote Config에서 Rate Limit 값을 가져온다.
 * 캐시 유효 시 캐시 반환, 만료 시 새로 fetch.
 * 실패 시 DEFAULT_RATE_LIMITS fallback.
 */
export async function getRateLimits(name: RateLimitKey): Promise<RateLimitConfig> {
    // 에뮬레이터·에뮬레이터 테스트에서는 실제 Remote Config(외부 서비스)를 부르지 않는다(2026-11-15)
    if (process.env.FUNCTIONS_EMULATOR === "true" || process.env.FIRESTORE_EMULATOR_HOST) {
        return DEFAULT_RATE_LIMITS[name];
    }

    // 캐시 유효 → 즉시 반환
    if (cachedLimits && Date.now() < cacheExpiry) {
        return cachedLimits[name] || DEFAULT_RATE_LIMITS[name];
    }

    try {
        const rc = getRemoteConfig();
        const template = await rc.getServerTemplate();
        const config = template.evaluate();
        const raw = config.getString("rate_limits");

        if (raw) {
            const parsed = JSON.parse(raw) as Record<string, RateLimitConfig>;
            cachedLimits = parsed;
            cacheExpiry = Date.now() + CACHE_TTL_MS;
            return parsed[name] || DEFAULT_RATE_LIMITS[name];
        }
    } catch (err) {
        const errorMsg = (err as Error).message;
        // Remote Config 템플릿 미설정은 정상적인 fallback 경로 → DEBUG
        const level = errorMsg.includes("NOT_FOUND") ? "DEBUG" : "WARNING";
        log(level, "constants", "Remote Config fetch failed, using defaults", {
            error: errorMsg,
        });
    }

    // fallback
    return DEFAULT_RATE_LIMITS[name];
}

// === 하위 호환성: 동기 접근이 필요한 곳에서 사용 ===
export const RATE_LIMITS = DEFAULT_RATE_LIMITS;

// === 파일 크기 제한 ===
/** base64 인코딩 최대 크기 (원본 ~5MB → base64 ~6.67MB, 여유분 포함 7MB) */
export const MAX_BASE64_SIZE = 7 * 1024 * 1024;
