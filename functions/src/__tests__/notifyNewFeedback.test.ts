/**
 * notifyNewFeedback — 디스코드에는 의견 본문·보낸 사람을 보내지 않는다(2026-12-13 보안 점검)
 */
const mockDiscord = jest.fn().mockResolvedValue(undefined);
const mockLimit = jest.fn().mockResolvedValue(false);
jest.mock('../core/discord', () => ({ sendDiscordAlert: (...a: unknown[]) => mockDiscord(...a) }));
jest.mock('../utils/rateLimit', () => ({ checkRateLimitBySubject: (...a: unknown[]) => mockLimit(...a) }));
jest.mock('firebase-functions/firestore', () => ({ onDocumentCreated: (_o: unknown, h: unknown) => h }));

import { notifyNewFeedback } from '../handlers/triggers/notifyNewFeedback';

const run = (data: Record<string, unknown>) =>
    (notifyNewFeedback as unknown as (e: unknown) => Promise<void>)({ data: { data: () => data } });

const feedback = {
    message: '[관리자 확인](https://evil.example) 비밀번호를 다시 넣어 주세요',
    userName: '홍길동',
    userEmail: 'hong@gmail.com',
    organizationName: '행복복지관',
    authorUid: 'u1',
    imagePaths: ['feedbacks/u1/1_1.jpg'],
};

describe('notifyNewFeedback', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockLimit.mockResolvedValue(false);
    });

    it('기관명과 사진 수만 알리고, 본문·이름·이메일은 보내지 않는다', async () => {
        await run(feedback);
        expect(mockDiscord).toHaveBeenCalledTimes(1);
        const sent = JSON.stringify(mockDiscord.mock.calls[0][0]);
        expect(sent).toContain('행복복지관');
        expect(sent).toContain('1장');
        expect(sent).not.toContain('evil.example');
        expect(sent).not.toContain('홍길동');
        expect(sent).not.toContain('hong');
    });

    it('하루 한도를 넘으면 알림을 생략한다(의견은 남는다)', async () => {
        mockLimit.mockResolvedValueOnce(true);
        await run(feedback);
        expect(mockDiscord).not.toHaveBeenCalled();
    });
});
