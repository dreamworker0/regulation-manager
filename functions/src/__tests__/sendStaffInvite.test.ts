/**
 * sendStaffInvite.test.ts — 사전 등록 직원에게 초대 메일 (2026-12-21)
 *
 * 고정하는 계약:
 *   - 해당 기관 admin(사용자 문서로도 확인) 또는 superAdmin만. 다른 기관 admin·직원은 거부
 *   - 받는 주소는 요청이 아니라 사전 등록 문서에서 — 요청에 다른 주소를 넣어도 그 주소로 가지 않는다
 *   - 승인된 기관·초대 코드가 있어야 한다
 *   - 기관별·받는 주소별 하루 한도를 넘으면 보내지 않는다
 *   - 보내면 사전 등록 문서에 lastInvitedAt·inviteCount를 남긴다
 */
const mockCheckRateLimit = jest.fn().mockResolvedValue(undefined);
const mockBySubject = jest.fn().mockResolvedValue(false);
jest.mock('../utils/rateLimit', () => ({
    checkRateLimitByUid: mockCheckRateLimit,
    checkRateLimitBySubject: (...a: unknown[]) => mockBySubject(...a),
}));
jest.mock('../utils/constants', () => ({ getRateLimits: jest.fn().mockResolvedValue({ max: 30, windowSec: 3600 }) }));
jest.mock('../core/sentry', () => ({ captureError: jest.fn(), flushSentry: jest.fn().mockResolvedValue(undefined) }));
jest.mock('firebase-admin/auth', () => ({ getAuth: jest.fn() }));
jest.mock('../core/params', () => ({ GMAIL_APP_PASSWORD: 'secret' }));

const mockSendMail = jest.fn().mockResolvedValue(undefined);
jest.mock('../core/mailer', () => ({
    isGmailConfigured: () => true,
    createGmailTransporter: () => ({ sendMail: mockSendMail }),
    systemMailFrom: () => '"운영규정 관리 시스템" <x@example.com>',
}));

const mockRequireOrgAdmin = jest.fn().mockResolvedValue(undefined);
jest.mock('../regulation/access', () => ({
    actorOf: (req: { auth: { uid: string } }) => ({ uid: req.auth.uid }),
    requireOrgAdmin: (...a: unknown[]) => mockRequireOrgAdmin(...a),
}));

// ── Firestore mock: organizations/{id}, organizations/{id}/preRegistered/{pid}, users/{uid} ──
let orgData: Record<string, unknown> | null;
let preData: Record<string, unknown> | null;
const mockPreSet = jest.fn().mockResolvedValue(undefined);
jest.mock('firebase-admin/firestore', () => ({
    FieldValue: { serverTimestamp: () => 'TS', increment: (n: number) => ({ inc: n }) },
    getFirestore: () => ({
        collection: (name: string) => ({
            doc: () =>
                name === 'users'
                    ? { get: async () => ({ data: () => ({ name: '박관리' }) }) }
                    : {
                          get: async () => ({ exists: !!orgData, data: () => orgData }),
                          collection: () => ({
                              doc: () => ({ get: async () => ({ exists: !!preData, data: () => preData }), set: mockPreSet }),
                          }),
                      },
        }),
    }),
}));

jest.mock('firebase-functions/v2/https', () => ({
    onCall: (_opts: unknown, handler: (req: unknown) => unknown) => handler,
    HttpsError: class HttpsError extends Error {
        code: string;
        constructor(code: string, message: string) {
            super(message);
            this.code = code;
        }
    },
}));

import { sendStaffInvite } from '../handlers/callable/sendStaffInvite';

const handler = sendStaffInvite as unknown as (req: Record<string, unknown>) => Promise<{ sentAt: string }>;
const admin = { uid: 'a1', token: { role: 'admin', orgId: 'org1' } };
const call = (auth: unknown, data: Record<string, unknown> = { organizationId: 'org1', preRegisteredId: 'p1' }) => handler({ auth, data });

beforeEach(() => {
    jest.clearAllMocks();
    mockBySubject.mockResolvedValue(false);
    orgData = { status: 'approved', inviteCode: 'ABC123', name: '테스트복지관' };
    preData = { name: '최직원', email: 'Staff@Example.com' };
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('sendStaffInvite — 직원 초대 메일', () => {
    it('기관관리자가 보내면 사전 등록 문서의 주소로 초대 링크·코드가 든 메일이 가고 보낸 시각을 남긴다', async () => {
        await expect(call(admin)).resolves.toHaveProperty('sentAt');
        expect(mockRequireOrgAdmin).toHaveBeenCalledWith({ uid: 'a1' }, 'org1');
        const mail = mockSendMail.mock.calls[0][0];
        expect(mail.to).toBe('staff@example.com');
        expect(mail.subject).toContain('테스트복지관');
        expect(mail.html).toContain('ABC123');
        expect(mail.html).toContain('?code=ABC123');
        expect(mail.html).toContain('박관리');
        expect(mockPreSet).toHaveBeenCalledWith({ lastInvitedAt: 'TS', inviteCount: { inc: 1 } }, { merge: true });
    });

    it('요청에 다른 주소를 넣어도 그 주소로 보내지 않는다', async () => {
        await call(admin, { organizationId: 'org1', preRegisteredId: 'p1', email: 'evil@example.com', to: 'evil@example.com' });
        expect(mockSendMail.mock.calls[0][0].to).toBe('staff@example.com');
    });

    it('다른 기관 관리자·직원은 거부하고, 실시간 확인에서 막히면 보내지 않는다', async () => {
        await expect(call({ uid: 'x', token: { role: 'admin', orgId: 'org2' } })).rejects.toMatchObject({ code: 'permission-denied' });
        await expect(call({ uid: 'x', token: { role: 'employee', orgId: 'org1' } })).rejects.toMatchObject({ code: 'permission-denied' });
        mockRequireOrgAdmin.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'permission-denied' }));
        await expect(call(admin)).rejects.toBeTruthy();
        expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('승인 전 기관·없는 사전 등록·초대 코드 없음·이상한 주소는 보내지 않는다', async () => {
        orgData = { status: 'pending', inviteCode: 'ABC123', name: 'x' };
        await expect(call(admin)).rejects.toMatchObject({ code: 'failed-precondition' });
        orgData = { status: 'approved', inviteCode: '', name: 'x' };
        await expect(call(admin)).rejects.toMatchObject({ code: 'failed-precondition' });
        orgData = { status: 'approved', inviteCode: 'ABC123', name: 'x' };
        preData = null;
        await expect(call(admin)).rejects.toMatchObject({ code: 'not-found' });
        preData = { name: 'x', email: 'a@b.c\nBcc: evil@example.com' };
        await expect(call(admin)).rejects.toMatchObject({ code: 'failed-precondition' });
        expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('기관별·받는 주소별 하루 한도를 넘으면 보내지 않는다', async () => {
        mockBySubject.mockResolvedValueOnce(true);
        await expect(call(admin)).rejects.toMatchObject({ code: 'resource-exhausted', message: expect.stringContaining('이 기관') });
        mockBySubject.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        await expect(call(admin)).rejects.toMatchObject({ code: 'resource-exhausted', message: expect.stringContaining('같은 주소') });
        expect(mockSendMail).not.toHaveBeenCalled();
        expect(mockBySubject).toHaveBeenCalledWith('sendStaffInvite:to', 'staff@example.com', 3, 86400);
    });

    it('기관명·이름의 HTML은 글자로 들어간다', async () => {
        orgData = { status: 'approved', inviteCode: 'ABC123', name: '<b>복지관</b>' };
        preData = { name: '<script>x</script>', email: 'staff@example.com' };
        await call(admin);
        const { html } = mockSendMail.mock.calls[0][0];
        expect(html).not.toContain('<script>');
        expect(html).toContain('&lt;b&gt;복지관&lt;/b&gt;');
    });
});
