/**
 * alimtalkTemplates.test.ts — 알림톡 등록 템플릿 본문·파라미터·발송
 *
 * 알림톡은 등록 템플릿과 본문이 한 글자라도 다르면 발송이 거부된다. 아래 기대 본문은
 * 알리고에 등록된 템플릿(UN_4742·UN_4743·UN_4744)을 변수만 치환해 그대로 옮긴 것이다 —
 * 템플릿을 다시 등록하면 여기와 templates.ts를 함께 고친다.
 */
import { buildAligoParams, sendAlimtalk, sendApprovalAlimtalk, sendReminderAlimtalk, sendRejectionAlimtalk } from '../services/alimtalk/sendAlimtalk';
import { ALIMTALK_TEMPLATES, ALIGO_MESSAGE_MAX_LENGTH, REASON_TRUNCATION_SUFFIX } from '../services/alimtalk/templates';

const SERVICE = 'https://regulation.socialprism.co.kr';

const EXPECTED_APPROVAL = `안녕하세요. 홍길동님!
행복복지관에서 신청해주셔서 감사합니다.

아래 정보를 사용하여 기관관리자로 등록해주세요.
서비스 링크 : https://regulation.socialprism.co.kr?code=AB12CD
로그인 방법 : 구글 계정으로 로그인
초대 코드 : AB12CD

안내사항
- 이 초대 코드로 처음 등록하는 Google 계정이 기관관리자로 등록됩니다.
- 초대 코드는 안전하게 보관해주세요.`;

const EXPECTED_REMINDER = `안녕하세요. 홍길동님!
행복복지관의 관리자로 등록해주세요.

승인된 기관이지만 아직 관리자 등록이 완료되지 않았습니다.
아래 정보를 사용하여 등록을 완료해주세요.

서비스 링크 : https://regulation.socialprism.co.kr?code=AB12CD
로그인 방법 : 구글 계정으로 로그인
초대 코드 : AB12CD

문의사항이 있으시면 언제든 연락주세요.`;

const EXPECTED_REJECTION = `안녕하세요, 홍길동님.
운영규정 관리 프로그램에 신청하신 기관 등록이 아래와 같은 사유로 반려되었습니다.
내용을 확인하신 후 정보를 수정하여 다시 신청해 주시기 바랍니다.
■ 신청 기관: 행복복지관
■ 신청 일자: 2026-10-15
■ 반려 사유:
고유번호증 확인 불가`;

const recipient = { phone: '010-1234-5678', name: '홍길동' };
const invite = { orgName: '행복복지관', inviteCode: 'AB12CD' };
const rejection = { orgName: '행복복지관', applicationDate: '2026-10-15', reason: '고유번호증 확인 불가' };

describe('등록 템플릿 본문 — 변수 치환 결과가 등록 본문과 정확히 같다', () => {
    it('승인(UN_4742)', () => {
        const p = buildAligoParams('APPROVAL', recipient, invite);
        expect(p.message_1).toBe(EXPECTED_APPROVAL);
        expect(p.message_1).not.toContain('\r');
    });

    it('리마인드(UN_4743)', () => {
        expect(buildAligoParams('REMINDER', recipient, invite).message_1).toBe(EXPECTED_REMINDER);
    });

    it('반려(UN_4744)', () => {
        expect(buildAligoParams('REJECTION', recipient, rejection).message_1).toBe(EXPECTED_REJECTION);
    });
});

describe('알리고 파라미터', () => {
    const button = JSON.stringify({ button: [{ name: '운영규정 관리 바로가기', linkType: 'WL', linkM: SERVICE, linkP: SERVICE }] });

    it.each([
        ['APPROVAL', 'UN_4742', '기관 신청이 승인됐습니다.'],
        ['REMINDER', 'UN_4743', '기관 관리자 등록해주세요.'],
    ] as const)('%s → %s, 강조 제목·고정 URL 버튼', (key, code, emtitle) => {
        expect(buildAligoParams(key, recipient, invite)).toEqual({
            tpl_code: code,
            receiver_1: '01012345678',
            recvname_1: '홍길동',
            subject_1: '운영규정 관리',
            emtitle_1: emtitle,
            message_1: expect.any(String),
            button_1: button,
        });
    });

    it('버튼 링크에는 초대 코드 쿼리를 붙이지 않는다(템플릿 불일치 방지)', () => {
        const btn = JSON.parse(buildAligoParams('APPROVAL', recipient, invite).button_1).button[0];
        expect(btn.linkM).toBe(SERVICE);
        expect(btn.linkP).toBe(SERVICE);
    });

    it('반려(UN_4744)는 버튼 없는 템플릿이라 button_1을 보내지 않는다', () => {
        const p = buildAligoParams('REJECTION', recipient, rejection);
        expect(p).toMatchObject({ tpl_code: 'UN_4744', subject_1: '운영규정 관리', emtitle_1: '기관 신청 결과 안내' });
        expect(p).not.toHaveProperty('button_1');
    });

    it('부제목은 기록만 하고 파라미터로 보내지 않는다(알리고 파라미터 확인 전 — TODO(확인))', () => {
        expect(ALIMTALK_TEMPLATES.APPROVAL.subtitle).toBe('운영규정 관리 기관 승인 안내');
        expect(ALIMTALK_TEMPLATES.REMINDER.subtitle).toBe('운영규정 관리 관리자 등록 안내');
        expect(ALIMTALK_TEMPLATES.REJECTION.subtitle).toBe('운영규정 관리 기관 신청 결과');
        const sent = Object.values(buildAligoParams('APPROVAL', recipient, invite));
        expect(sent).not.toContain('운영규정 관리 기관 승인 안내');
    });
});

describe('반려 사유 길이 상한 — 본문 1,000자', () => {
    it('짧은 사유는 그대로 싣는다', () => {
        expect(buildAligoParams('REJECTION', recipient, rejection).message_1.endsWith('고유번호증 확인 불가')).toBe(true);
    });

    it('긴 사유는 1,000자에 맞춰 자르고 이메일 안내로 끝맺는다', () => {
        const message = buildAligoParams('REJECTION', recipient, { ...rejection, reason: '가'.repeat(2000) }).message_1;
        expect(message.length).toBe(ALIGO_MESSAGE_MAX_LENGTH);
        expect(message.endsWith(REASON_TRUNCATION_SUFFIX)).toBe(true);
        // 고정 부분은 등록 본문 그대로다
        expect(message.startsWith(EXPECTED_REJECTION.slice(0, EXPECTED_REJECTION.lastIndexOf('\n') + 1))).toBe(true);
    });

    it('정확히 상한에 맞는 사유는 자르지 않는다', () => {
        const fixed = buildAligoParams('REJECTION', recipient, { ...rejection, reason: '' }).message_1.length;
        const reason = '나'.repeat(ALIGO_MESSAGE_MAX_LENGTH - fixed);
        const message = buildAligoParams('REJECTION', recipient, { ...rejection, reason }).message_1;
        expect(message.length).toBe(ALIGO_MESSAGE_MAX_LENGTH);
        expect(message.endsWith(reason)).toBe(true);
    });
});

describe('sendAlimtalk — 프록시 호출', () => {
    const env = { ...process.env };
    const mockFetch = jest.fn();

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.ALIMTALK_PROXY_URL = 'https://proxy.example/alimtalk.php';
        process.env.ALIMTALK_PROXY_TOKEN = 'proxy-token';
        mockFetch.mockResolvedValue({ json: async () => ({ success: true, code: 0, message: 'ok' }) });
        global.fetch = mockFetch as unknown as typeof fetch;
        jest.spyOn(console, 'log').mockImplementation(() => {});
        jest.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
        process.env = { ...env };
        jest.restoreAllMocks();
    });

    it('토큰 헤더와 aligo_params로 프록시에 POST한다', async () => {
        await expect(sendAlimtalk('APPROVAL', recipient, invite)).resolves.toEqual({ success: true, code: 0, message: 'ok' });
        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe('https://proxy.example/alimtalk.php');
        expect(init.method).toBe('POST');
        expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'X-API-Token': 'proxy-token' });
        expect(JSON.parse(init.body)).toEqual({ aligo_params: buildAligoParams('APPROVAL', recipient, invite) });
    });

    it('프록시 환경변수가 없으면 호출하지 않고 실패를 돌려준다', async () => {
        delete process.env.ALIMTALK_PROXY_TOKEN;
        await expect(sendAlimtalk('REMINDER', recipient, invite)).resolves.toEqual({ success: false, message: '프록시 환경변수 미설정' });
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it('프록시 예외는 throw하지 않고 실패로 돌려준다', async () => {
        mockFetch.mockRejectedValueOnce(new Error('ECONNRESET'));
        await expect(sendAlimtalk('APPROVAL', recipient, invite)).resolves.toEqual({ success: false, message: 'ECONNRESET' });
    });

    it('기관명이 비정상적으로 길어 1,000자를 넘으면 보내지 않는다', async () => {
        const result = await sendAlimtalk('APPROVAL', recipient, { ...invite, orgName: '다'.repeat(1000) });
        expect(result.success).toBe(false);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it('호환 래퍼는 같은 시그니처로 각 템플릿을 보낸다', async () => {
        await sendApprovalAlimtalk('010-1234-5678', '홍길동', '행복복지관', 'AB12CD');
        await sendReminderAlimtalk('010-1234-5678', '홍길동', '행복복지관', 'AB12CD');
        await sendRejectionAlimtalk('010-1234-5678', '홍길동', '행복복지관', '2026-10-15', '고유번호증 확인 불가');
        const sent = mockFetch.mock.calls.map(([, init]) => JSON.parse(init.body).aligo_params);
        expect(sent.map((p) => p.tpl_code)).toEqual(['UN_4742', 'UN_4743', 'UN_4744']);
        expect(sent[0].message_1).toBe(EXPECTED_APPROVAL);
        expect(sent[1].message_1).toBe(EXPECTED_REMINDER);
        expect(sent[2].message_1).toBe(EXPECTED_REJECTION);
    });
});
