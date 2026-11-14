/**
 * HWP 입력 검사 — 비싼 파싱 전에 값싸게 거른다(2026-11-15). Firebase에 기대지 않는 순수 함수(테스트용으로 따로 둔다).
 *  1) 문자열 길이로 먼저 자른다(Base64를 풀기 전에 — 큰 문자열을 메모리에 풀지 않게)
 *  2) Base64 글자만 있는지
 *  3) 풀어서 크기·OLE 머리(D0 CF 11 E0)
 */
export const MAX_BYTES = 7 * 1024 * 1024;
/** Base64는 3바이트를 4글자로 — 끝의 = 채움까지 */
export const MAX_BASE64_CHARS = Math.ceil(MAX_BYTES / 3) * 4;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export type HwpInput = { ok: true; buf: Buffer } | { ok: false; code: "empty" | "too-large" | "not-base64" | "not-hwp"; message: string };

const isOle = (b: Buffer) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

export function checkHwpInput(file: unknown): HwpInput {
    if (typeof file !== "string" || !file) return { ok: false, code: "empty", message: "읽을 파일이 없습니다." };
    if (file.length > MAX_BASE64_CHARS) return { ok: false, code: "too-large", message: "파일이 너무 큽니다(7MB까지). 한글에서 HWPX로 저장해 여세요." };
    if (file.length % 4 !== 0 || !BASE64.test(file)) return { ok: false, code: "not-base64", message: "파일을 읽지 못했습니다. 다시 열어 주세요." };
    const buf = Buffer.from(file, "base64");
    if (buf.length > MAX_BYTES) return { ok: false, code: "too-large", message: "파일이 너무 큽니다(7MB까지). 한글에서 HWPX로 저장해 여세요." };
    if (!isOle(buf)) return { ok: false, code: "not-hwp", message: "한글 문서(.hwp) 형식이 아닙니다. HWPX·DOCX는 그대로 열면 됩니다." };
    return { ok: true, buf };
}

/** 사용 한도 — 사람마다(시간)·기관마다(하루)·전체(하루). 정상 사용의 여러 배로 잡는다 */
export const HWP_LIMITS = {
    userHour: 30,
    orgDay: 200,
    globalDay: 1000,
} as const;

export interface LimitCheck {
    name: string;
    subject: string;
    max: number;
    windowSec: number;
}

/** 이 요청이 거쳐야 할 한도 목록 — 시스템관리자(기관 없음)는 기관 한도를 건너뛴다 */
export function hwpLimitPlan(uid: string, orgId: string | null): LimitCheck[] {
    return [
        { name: "hwpUserHour", subject: uid, max: HWP_LIMITS.userHour, windowSec: 3600 },
        ...(orgId ? [{ name: "hwpOrgDay", subject: orgId, max: HWP_LIMITS.orgDay, windowSec: 86400 }] : []),
        { name: "hwpGlobalDay", subject: "__global__", max: HWP_LIMITS.globalDay, windowSec: 86400 },
    ];
}
