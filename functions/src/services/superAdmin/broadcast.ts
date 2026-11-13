/**
 * 전체 공지 입력 검증·수신 대상 판정 — 순수 함수 (테스트 대상)
 */
export const BROADCAST_TITLE_MAX = 100;
export const BROADCAST_MESSAGE_MAX = 1000;
const NOTICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export interface BroadcastInput {
    title: string;
    message: string;
    noticeId: string;
    dryRun: boolean;
}

/** 잘못된 입력이면 사용자에게 보여 줄 문구를, 맞으면 정리된 값을 돌려준다 */
export function parseBroadcastInput(raw: unknown): { ok: true; value: BroadcastInput } | { ok: false; error: string } {
    const d = (raw ?? {}) as Record<string, unknown>;
    const title = typeof d.title === "string" ? d.title.trim() : "";
    const message = typeof d.message === "string" ? d.message.trim() : "";
    const noticeId = typeof d.noticeId === "string" ? d.noticeId : "";
    if (!title) return { ok: false, error: "제목을 입력하세요." };
    if (title.length > BROADCAST_TITLE_MAX) return { ok: false, error: `제목은 ${BROADCAST_TITLE_MAX}자까지 쓸 수 있습니다.` };
    if (!message) return { ok: false, error: "본문을 입력하세요." };
    if (message.length > BROADCAST_MESSAGE_MAX) return { ok: false, error: `본문은 ${BROADCAST_MESSAGE_MAX}자까지 쓸 수 있습니다.` };
    if (!NOTICE_ID_PATTERN.test(noticeId)) return { ok: false, error: "공지 ID가 올바르지 않습니다. 화면을 새로고침해 주세요." };
    return { ok: true, value: { title, message, noticeId, dryRun: d.dryRun === true } };
}

/**
 * 공지를 받는 사람 — 승인된 기관에 소속된 활성 사용자.
 * (차량운행일지는 주석과 달리 기관 승인 여부를 보지 않았다. 여기서는 승인 기관만 센다.)
 */
export function countRecipients(
    users: { organizationId?: unknown; status?: unknown }[],
    approvedOrgIds: Set<string>,
): number {
    return users.filter((u) => typeof u.organizationId === "string" && approvedOrgIds.has(u.organizationId) && u.status !== "disabled").length;
}
