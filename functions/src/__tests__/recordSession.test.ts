/**
 * recordSession.test.ts — 로그인 접속기록 콜러블
 *
 * 고정하는 계약:
 *   - 로그인 안 한 호출·잘못된 세션 식별자는 거부
 *   - 문서 ID는 session_{uid}_{sessionId} — 같은 세션의 재호출은 같은 문서를 덮어쓴다
 *   - IP는 resolveClientIp(오른쪽에서 두 번째)로, User-Agent는 "브라우저 / OS"로만 남긴다
 */
const mockWrite = jest.fn().mockResolvedValue(undefined);
jest.mock('../services/audit/writeAuditEntry', () => ({
    writeAuditEntry: mockWrite,
    resolveOrgId: jest.fn().mockResolvedValue('org1'),
}));
jest.mock('../utils/rateLimit', () => ({ checkRateLimitByUid: jest.fn().mockResolvedValue(undefined) }));
jest.mock('firebase-functions/v2/https', () => {
    class HttpsError extends Error {
        constructor(public code: string, message: string) {
            super(message);
        }
    }
    return { onCall: (_opts: unknown, handler: (req: unknown) => unknown) => handler, HttpsError };
});

import { recordSession, summarizeUserAgent } from '../handlers/callable/recordSession';

const handler = recordSession as unknown as (req: Record<string, unknown>) => Promise<{ success: boolean }>;
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

describe('summarizeUserAgent', () => {
    it.each([
        [CHROME_WIN, 'Chrome / Windows'],
        ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0', 'Edge / Windows'],
        ['Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36', 'Samsung Internet / Android'],
        ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/128.0 Whale/3.28 Safari/537.36', 'Whale / Windows'],
        ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1', 'Safari / iOS'],
        ['Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36 KAKAOTALK 10.8.0', '카카오톡 인앱 / Android'],
        [undefined, 'unknown'],
    ])('%s → %s', (ua, want) => {
        expect(summarizeUserAgent(ua)).toBe(want);
    });
});

describe('recordSession', () => {
    beforeEach(() => mockWrite.mockClear());

    it('로그인 안 한 호출은 거부', async () => {
        await expect(handler({ auth: null, data: { sessionId: 'abcdef12' } })).rejects.toMatchObject({ code: 'unauthenticated' });
    });

    it.each([undefined, 'short', 'has space 123', 'a/b/c/d/e/f', 'x'.repeat(65)])('세션 식별자 %p는 거부', async (sessionId) => {
        await expect(handler({ auth: { uid: 'u1' }, data: { sessionId } })).rejects.toMatchObject({ code: 'invalid-argument' });
        expect(mockWrite).not.toHaveBeenCalled();
    });

    it('세션 ID로 문서를 고정하고 IP·접속 환경을 줄여 남긴다', async () => {
        await handler({
            auth: { uid: 'u1' },
            data: { sessionId: 'abcdef1234' },
            rawRequest: { headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.7, 10.0.0.1', 'user-agent': CHROME_WIN }, ip: '10.0.0.1' },
        });
        expect(mockWrite).toHaveBeenCalledWith(
            expect.objectContaining({
                docId: 'session_u1_abcdef1234',
                organizationId: 'org1',
                action: 'login',
                actorUid: 'u1',
                ip: '203.0.113.7',
                userAgent: 'Chrome / Windows',
            }),
        );
    });
});
