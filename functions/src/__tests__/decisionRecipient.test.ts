/**
 * 수동 승인·반려 메일의 받는 사람 — orgId가 오면 기관 문서 기준, 화면 값은 무시(2026-11-15)
 */
const mockGet = jest.fn();
jest.mock('firebase-admin/firestore', () => ({ getFirestore: () => ({ doc: () => ({ get: mockGet }) }) }));
jest.mock('firebase-functions/v2/https', () => ({
    HttpsError: class HttpsError extends Error {
        constructor(public code: string, message: string) {
            super(message);
        }
    },
}));

import { oneLine, resolveDecisionRecipient } from '../services/orgVerification/decisionRecipient';

describe('resolveDecisionRecipient', () => {
    it('orgId가 있으면 기관 문서의 주소·이름·초대 코드를 쓴다(화면이 보낸 주소는 무시)', async () => {
        mockGet.mockResolvedValueOnce({ exists: true, data: () => ({ applicantEmail: 'head@welfare.or.kr', name: '행복\r\n복지관', applicantName: '홍길동', inviteCode: 'AB12CD' }) });
        await expect(resolveDecisionRecipient({ orgId: 'o1', recipientEmail: 'attacker@evil.com' })).resolves.toEqual({
            recipientEmail: 'head@welfare.or.kr',
            orgName: '행복 복지관',
            applicantName: '홍길동',
            inviteCode: 'AB12CD',
        });
    });
    it('없는 기관이면 not-found, orgId가 없으면 보낸 값(옛 화면 호환)', async () => {
        mockGet.mockResolvedValueOnce({ exists: false });
        await expect(resolveDecisionRecipient({ orgId: 'nope' })).rejects.toMatchObject({ code: 'not-found' });
        await expect(resolveDecisionRecipient({ recipientEmail: 'a@b.c', orgName: '가\n나' })).resolves.toMatchObject({ recipientEmail: 'a@b.c', orgName: '가 나' });
    });
    it('oneLine은 줄바꿈을 지운다', () => {
        expect(oneLine('제목\r\nBcc: x')).toBe('제목 Bcc: x');
    });
});
