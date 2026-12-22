/**
 * helpers — Cloud Functions 공통 유틸리티
 * 구조화 로깅, Callable·트리거 에러 래퍼
 */
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, CallableRequest } from "firebase-functions/v2/https";
import { captureError, flushSentry } from "../core/sentry";
import { checkRateLimitByUid, type RateLimitFailMode } from "../utils/rateLimit";
import { getRateLimits, type RateLimitKey } from "../utils/constants";

type Severity = "DEBUG" | "INFO" | "WARNING" | "ERROR";

/**
 * 구조화 로깅 — Cloud Logging에서 severity 기반 필터링 가능
 */
export function log(severity: Severity, functionName: string, message: string, extra: Record<string, unknown> = {}): void {
    const entry = {
        severity,
        function: functionName,
        message,
        timestamp: new Date().toISOString(),
        ...extra,
    };

    if (severity === "ERROR") {
        console.error(JSON.stringify(entry));
        captureError(new Error(message), { function: functionName, ...extra });
    } else if (severity === "WARNING") {
        console.warn(JSON.stringify(entry));
    } else if (severity === "DEBUG") {
        console.debug(JSON.stringify(entry));
    } else {
        console.log(JSON.stringify(entry));
    }
}

/**
 * 서버 장애로 취급할 HttpsError 코드.
 *
 * 나머지 코드(invalid-argument·failed-precondition·resource-exhausted·permission-denied 등)는
 * **핸들러가 의도적으로 던진 거부**다. 잘못된 입력이나 업무 규칙 위반을 신청자에게 알려주는
 * 정상 응답이지 장애가 아니다.
 */
const SERVER_FAILURE_CODES = new Set<string>(["internal", "unknown"]);

function isServerFailure(err: unknown): boolean {
    return !(err instanceof HttpsError) || SERVER_FAILURE_CODES.has(err.code);
}

/**
 * onCall / onDocumentCreated 등 비-HTTP 핸들러용 에러 래퍼
 *
 * 의도적으로 던진 HttpsError 거부는 ERROR로 올리지 않는다. 예전에는 전부 ERROR로 찍었는데,
 * `log("ERROR", ...)`가 곧 `captureError`라서 "영리 사업자등록증이라 접수할 수 없습니다" 같은
 * **정상 반려**가 Discord·Sentry에 빨간 "Cloud Functions Exception"으로 떴다(2026-08-26).
 * 이런 알림이 쌓이면 진짜 장애 알림이 묻힌다.
 * 거부는 WARNING으로 남겨 Cloud Logging에서는 그대로 추적되게 하되 알림은 보내지 않는다.
 * (wrapCallableHandler와 동일한 기준)
 */
export function wrapHandler<T extends unknown[], R>(functionName: string, handler: (...args: T) => Promise<R>): (...args: T) => Promise<R> {
    return async (...args: T) => {
        try {
            return await handler(...args);
        } catch (err: unknown) {
            const error = err as Error;
            if (!isServerFailure(err)) {
                log("WARNING", functionName, error.message, { code: (err as HttpsError).code });
                throw err; // 거부 사유를 그대로 호출자에게 전달
            }
            log("ERROR", functionName, error.message, { stack: error.stack });
            await flushSentry();
            throw err; // 호출자에게 에러 전파
        }
    };
}

/**
 * Callable 요청의 superAdmin 권한 가드.
 * 미인증이면 unauthenticated, superAdmin 커스텀 클레임이 없으면 permission-denied를 던진다.
 * 통과하면 request.auth가 non-null로 좁혀진다.
 */
export function requireSuperAdmin<T>(
    request: CallableRequest<T>,
): asserts request is CallableRequest<T> & { auth: NonNullable<CallableRequest["auth"]> } {
    if (!request.auth) {
        throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
    }
    if (request.auth.token.role !== "superAdmin") {
        throw new HttpsError("permission-denied", "시스템 관리자만 사용할 수 있습니다.");
    }
}

/**
 * 시스템관리자 권한을 사용자 문서로 다시 확인한다 — requireSuperAdmin 바로 뒤에 부른다(2026-12-13 보안 점검).
 * 클레임만 보면 해제된 사람이 남은 로그인(최대 1시간)으로 setSuperAdmin을 불러 스스로 다시 지정할 수 있었다.
 * (assertion 함수는 async가 될 수 없어 따로 둔다)
 */
export async function requireSuperAdminDoc(uid: string): Promise<void> {
    const snap = await getFirestore().doc(`users/${uid}`).get();
    if (snap.get("role") !== "superAdmin" || snap.get("status") === "disabled") {
        throw new HttpsError("permission-denied", "시스템 관리자만 사용할 수 있습니다.");
    }
}

interface WrapCallableOptions {
    rateLimitKey?: RateLimitKey;
    /** 한도 확인 실패 시 정책 — 고위험(OCR·AI) 경로만 "closed" 지정 (기본 "open") */
    rateLimitFailMode?: RateLimitFailMode;
}

/**
 * 보안 및 Rate limit이 적용된 onCall 핸들러용 공통 래퍼
 */
export function wrapCallableHandler<T, R>(
    functionName: string,
    options: WrapCallableOptions,
    handler: (request: CallableRequest<T>) => Promise<R>
): (request: CallableRequest<T>) => Promise<R> {
    return async (request: CallableRequest<T>) => {
        try {
            // 1. 공통 인증 검증
            if (!request.auth) {
                throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
            }
            
            // 2. 옵션에 따른 Rate Limit 자동 적용
            if (options.rateLimitKey) {
                const limit = await getRateLimits(options.rateLimitKey);
                await checkRateLimitByUid(
                    functionName,
                    request.auth.uid,
                    limit.max,
                    limit.windowSec,
                    options.rateLimitFailMode
                );
            }
            
            // 3. 본 비즈니스 로직 실행
            return await handler(request);
        } catch (err: unknown) {
            if (err instanceof HttpsError) {
                if (isServerFailure(err)) {
                    log("ERROR", functionName, err.message, { stack: err.stack });
                    await flushSentry();
                } else {
                    log("WARNING", functionName, err.message, { code: err.code });
                }
                throw err;
            }
            
            const error = err as Error;
            log("ERROR", functionName, error.message, { stack: error.stack });
            await flushSentry();
            throw new HttpsError("internal", `${functionName} 처리 중 오류가 발생했습니다.`);
        }
    };
}

/**
 * LLM 프롬프트에 보간되는 사용자 입력 위생 처리 — 프롬프트 인젝션 방어.
 * 따옴표·백틱·백슬래시를 제거해 구분자 탈출을 막고, 개행·연속 공백을 압축한 뒤
 * 길이를 절단한다. 사용자 입력은 데이터로만 취급되어야 하며 지시문이 되어선 안 된다.
 */
export function sanitizePromptValue(value: unknown, maxLen = 60): string {
    if (typeof value !== "string") return "";
    return value
        .replace(/["'`\\]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLen);
}

/**
 * HTML 이스케이프 — 이메일/HTML 템플릿에 사용자 입력을 보간할 때 사용.
 * 사용자 제어 문자열이 앵커·태그로 해석되어(예: 관리자 이메일에 피싱 링크 주입) 렌더되는 것을 막는다.
 */
export function escapeHtml(value: unknown): string {
    if (value == null) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/**
 * 스케줄러 heartbeat 기록 — _health/{schedulerName} 문서에 마지막 실행 시각 저장
 * 헬스 체크에서 이 값을 읽어 스케줄러가 정상 동작 중인지 판단한다.
 */
export async function recordHeartbeat(schedulerName: string): Promise<void> {
    try {
        const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
        const db = getFirestore();
        await db.collection("_health").doc(schedulerName).set({
            lastRun: FieldValue.serverTimestamp(),
            updatedAt: new Date().toISOString(),
        }, { merge: true });
    } catch (err) {
        // heartbeat 실패가 스케줄러 자체를 중단시키면 안 됨
        console.warn(`[Heartbeat] ${schedulerName} 기록 실패:`, (err as Error).message);
    }
}

