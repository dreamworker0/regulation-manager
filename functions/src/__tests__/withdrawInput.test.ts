/**
 * 서비스 해지 입력 검증 (차량운행일지 withdrawOrganization에서 이식)
 */
import { parseWithdrawInput, WITHDRAW_DETAIL_MAX } from '../services/organization/withdraw';

describe('parseWithdrawInput', () => {
    const base = { organizationId: 'org1', reason: 'too_difficult', reasonDetail: ' ', confirmName: ' 테스트복지관 ' };

    it('사유·기관명을 다듬어 돌려준다', () => {
        expect(parseWithdrawInput(base)).toEqual({ ok: true, value: { organizationId: 'org1', reason: 'too_difficult', reasonDetail: '', confirmName: '테스트복지관' } });
    });

    it('정해진 사유 코드만 받고, 기타는 상세 사유가 필요하다', () => {
        expect(parseWithdrawInput({ ...base, reason: 'whatever' }).ok).toBe(false);
        expect(parseWithdrawInput({ ...base, reason: 'other' }).ok).toBe(false);
        expect(parseWithdrawInput({ ...base, reason: 'other', reasonDetail: '예산 문제' }).ok).toBe(true);
    });

    it('기관명 확인·기관 ID가 없거나 상세 사유가 너무 길면 거부한다', () => {
        expect(parseWithdrawInput({ ...base, confirmName: '' }).ok).toBe(false);
        expect(parseWithdrawInput({ ...base, organizationId: '' }).ok).toBe(false);
        expect(parseWithdrawInput({ ...base, reasonDetail: 'a'.repeat(WITHDRAW_DETAIL_MAX + 1) }).ok).toBe(false);
        expect(parseWithdrawInput(undefined).ok).toBe(false);
    });
});
