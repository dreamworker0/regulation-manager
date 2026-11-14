/**
 * 서비스 해지 입력 검증 — 순수 함수 (테스트 대상)
 * 사유 코드는 차량운행일지와 같다. '기타'는 상세 사유가 필수다.
 */
export const WITHDRAW_REASONS = {
    no_longer_needed: "더 이상 필요하지 않음",
    too_difficult: "사용하기 어려움",
    missing_features: "필요한 기능이 없음",
    other: "기타",
} as const;

export type WithdrawReason = keyof typeof WITHDRAW_REASONS;
export const WITHDRAW_DETAIL_MAX = 500;

export function parseWithdrawInput(raw: unknown):
    | { ok: true; value: { organizationId: string; reason: WithdrawReason; reasonDetail: string; confirmName: string } }
    | { ok: false; error: string } {
    const d = (raw ?? {}) as Record<string, unknown>;
    const organizationId = typeof d.organizationId === "string" ? d.organizationId : "";
    const reason = d.reason as WithdrawReason;
    const reasonDetail = typeof d.reasonDetail === "string" ? d.reasonDetail.trim() : "";
    const confirmName = typeof d.confirmName === "string" ? d.confirmName.trim() : "";
    if (!organizationId) return { ok: false, error: "기관 정보가 없습니다." };
    if (!(reason in WITHDRAW_REASONS)) return { ok: false, error: "해지 사유를 고르세요." };
    if (reason === "other" && !reasonDetail) return { ok: false, error: "기타 사유를 적어 주세요." };
    if (reasonDetail.length > WITHDRAW_DETAIL_MAX) return { ok: false, error: `상세 사유는 ${WITHDRAW_DETAIL_MAX}자까지 쓸 수 있습니다.` };
    if (!confirmName) return { ok: false, error: "확인을 위해 기관명을 입력하세요." };
    return { ok: true, value: { organizationId, reason, reasonDetail, confirmName } };
}
