/**
 * setCustomClaims.test.ts
 * - 사용자 문서 변경 시 Custom Claims 자동 설정 로직 테스트
 * - getAuth().setCustomUserClaims mock 처리
 */

// ── Firebase Auth Mock ──
const mockSetCustomUserClaims = jest.fn().mockResolvedValue(undefined);
const mockRevokeRefreshTokens = jest.fn().mockResolvedValue(undefined);

jest.mock('firebase-admin/auth', () => ({
    getAuth: jest.fn(() => ({
        setCustomUserClaims: mockSetCustomUserClaims,
        revokeRefreshTokens: mockRevokeRefreshTokens,
    })),
}));

const mockCapture = jest.fn();
jest.mock('../core/sentry', () => ({ captureError: (...a: unknown[]) => mockCapture(...a), flushSentry: jest.fn().mockResolvedValue(undefined) }));

jest.mock('firebase-functions/firestore', () => ({
    onDocumentWritten: (_options: any, handler: any) => {
        capturedHandler = handler;
    },
}));

let capturedHandler: any;

// 규정 편집자 정리 — 판정(orgToCleanupOnUserChange)은 실제 코드, Firestore 쓰기만 mock
const mockRemoveEditor = jest.fn().mockResolvedValue(0);
jest.mock('../services/organization/removeRegulationEditor', () => ({
    ...jest.requireActual('../services/organization/removeRegulationEditor'),
    removeEditorFromOrgRegulations: (...args: unknown[]) => mockRemoveEditor(...args),
}));

// 모듈 로드 (capturedHandler에 핸들러 저장)
require("../handlers/triggers/setCustomClaims");

// ──────────────────────────────────────────────────
describe('setCustomClaims — Custom Claims 자동 설정', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(console, 'log').mockImplementation();
        jest.spyOn(console, 'warn').mockImplementation();
        jest.spyOn(console, 'error').mockImplementation();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('문서 삭제 시 (after=null) Claims를 빈 객체로 초기화', async () => {
        const event = {
            params: { uid: 'user-123' },
            data: {
                before: { data: () => ({ role: 'admin', organizationId: 'org1' }) },
                after: { data: () => null },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-123', {});
    });

    it('새 문서 생성 시 role과 orgId Claims 설정', async () => {
        const event = {
            params: { uid: 'user-456' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        role: 'admin',
                        organizationId: 'org2',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-456', {
            role: 'admin',
            orgId: 'org2',
        });
    });

    it('role, orgId 변경이 없으면 setCustomUserClaims 호출 안 함 (불필요한 업데이트 방지)', async () => {
        const event = {
            params: { uid: 'user-789' },
            data: {
                before: {
                    data: () => ({
                        role: 'employee',
                        organizationId: 'org3',
                        displayName: '이름변경전',
                    }),
                },
                after: {
                    data: () => ({
                        role: 'employee',
                        organizationId: 'org3',
                        displayName: '이름변경후',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
    });

    it('role이 변경되면 Claims 업데이트', async () => {
        const event = {
            params: { uid: 'user-101' },
            data: {
                before: {
                    data: () => ({
                        role: 'employee',
                        organizationId: 'org4',
                    }),
                },
                after: {
                    data: () => ({
                        role: 'admin',
                        organizationId: 'org4',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-101', {
            role: 'admin',
            orgId: 'org4',
        });
    });

    it('orgId가 없을 때 role만 있으면 orgId는 null로 설정', async () => {
        const event = {
            params: { uid: 'user-202' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        role: 'superAdmin',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-202', {
            role: 'superAdmin',
            orgId: null,
        });
    });

    it('정의되지 않은 role은 employee로 강등 (권한 상승 방지)', async () => {
        const event = {
            params: { uid: 'user-204' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        role: 'hacker-made-up-role',
                        organizationId: 'org7',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-204', {
            role: 'employee',
            orgId: 'org7',
        });
    });

    it('role이 없으면 기본값 "employee"로 설정', async () => {
        const event = {
            params: { uid: 'user-303' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        organizationId: 'org5',
                    }),
                },
            },
        };

        await capturedHandler(event);

        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('user-303', {
            role: 'employee',
            orgId: 'org5',
        });
    });

    it('auth/user-not-found 에러 발생 시 경고 로그 후 정상 종료', async () => {
        mockSetCustomUserClaims.mockRejectedValueOnce({ code: 'auth/user-not-found' });

        const event = {
            params: { uid: 'ghost-user' },
            data: {
                before: { data: () => null },
                after: {
                    data: () => ({
                        role: 'employee',
                        organizationId: 'org6',
                    }),
                },
            },
        };

        await expect(capturedHandler(event)).resolves.not.toThrow();
        expect(console.warn).toHaveBeenCalled();
    });
});

// ──────────────────────────────────────────────────
describe('setCustomClaims — 기관을 떠나면 규정 편집자 목록에서 뺀다', () => {
    const run = (before: Record<string, unknown> | null, after: Record<string, unknown> | null) => capturedHandler({
        params: { uid: 'u1' },
        data: { before: { data: () => before }, after: { data: () => after } },
    });

    beforeEach(() => {
        jest.clearAllMocks();
        mockRemoveEditor.mockResolvedValue(0);
        jest.spyOn(console, 'log').mockImplementation();
        jest.spyOn(console, 'warn').mockImplementation();
        jest.spyOn(console, 'error').mockImplementation();
    });
    afterEach(() => jest.restoreAllMocks());

    it.each([
        ['소속 기관이 비워짐', { role: 'employee', organizationId: 'orgA' }, { role: 'employee', organizationId: null }, 'orgA', false],
        ['다른 기관으로 옮김', { role: 'employee', organizationId: 'orgA' }, { role: 'employee', organizationId: 'orgB' }, 'orgA', false],
        // 일시 비활성화는 본인 연습용 규정을 남긴다(다시 활성화되면 이어서 쓴다, 2026-11-15)
        ['비활성화', { role: 'employee', organizationId: 'orgA', status: 'active' }, { role: 'employee', organizationId: 'orgA', status: 'disabled' }, 'orgA', true],
        ['사용자 문서 삭제', { role: 'admin', organizationId: 'orgA' }, null, 'orgA', false],
    ])('%s → 이전 기관(%s)에서 정리', async (_label, before, after, orgId, keepOwnPractice) => {
        await run(before, after);
        expect(mockRemoveEditor).toHaveBeenCalledTimes(1);
        expect(mockRemoveEditor).toHaveBeenCalledWith(orgId, 'u1', { keepOwnPractice });
    });

    it.each([
        ['신규 가입', null, { role: 'employee', organizationId: 'orgA' }],
        ['이름만 수정', { role: 'employee', organizationId: 'orgA', name: 'a' }, { role: 'employee', organizationId: 'orgA', name: 'b' }],
        ['역할만 변경', { role: 'employee', organizationId: 'orgA' }, { role: 'admin', organizationId: 'orgA' }],
        ['이미 비활성인 문서 수정', { organizationId: 'orgA', status: 'disabled' }, { organizationId: 'orgA', status: 'disabled', name: 'x' }],
        ['기관 없는 사용자 삭제', { role: 'superAdmin' }, null],
    ])('%s → 정리하지 않는다', async (_label, before, after) => {
        await run(before, after);
        expect(mockRemoveEditor).not.toHaveBeenCalled();
    });

    it('정리가 실패해도 Claims 동기화는 진행하고 트리거는 실패하지 않는다', async () => {
        mockRemoveEditor.mockRejectedValueOnce(new Error('firestore down'));
        await expect(run({ role: 'employee', organizationId: 'orgA' }, { role: 'employee', organizationId: null })).resolves.toBeUndefined();
        expect(mockSetCustomUserClaims).toHaveBeenCalledWith('u1', { role: 'employee', orgId: null });
        expect(console.error).toHaveBeenCalled();
    });

    it('Auth 계정이 없어 Claims가 실패해도 정리는 이미 끝나 있다', async () => {
        mockSetCustomUserClaims.mockRejectedValueOnce({ code: 'auth/user-not-found' });
        await run({ role: 'employee', organizationId: 'orgA' }, null);
        expect(mockRemoveEditor).toHaveBeenCalledWith('orgA', 'u1', { keepOwnPractice: false });
    });

    describe('비활성 사용자 — 기관 권한 회수', () => {
        const ev = (before: unknown, after: unknown) => ({
            params: { uid: 'u-dis' },
            data: { before: { data: () => before }, after: { data: () => after } },
        });

        it('비활성화하면 orgId를 비우고 employee로 낮추며 갱신 토큰을 폐기한다', async () => {
            await capturedHandler(ev(
                { role: 'admin', organizationId: 'org1', status: 'active' },
                { role: 'admin', organizationId: 'org1', status: 'disabled' },
            ));
            expect(mockSetCustomUserClaims).toHaveBeenCalledWith('u-dis', { role: 'employee', orgId: null, disabled: true });
            expect(mockRevokeRefreshTokens).toHaveBeenCalledWith('u-dis');
        });

        it('다시 활성화하면 문서 값대로 복원하고 토큰은 건드리지 않는다', async () => {
            await capturedHandler(ev(
                { role: 'admin', organizationId: 'org1', status: 'disabled' },
                { role: 'admin', organizationId: 'org1', status: 'active' },
            ));
            expect(mockSetCustomUserClaims).toHaveBeenCalledWith('u-dis', { role: 'admin', orgId: 'org1' });
            expect(mockRevokeRefreshTokens).not.toHaveBeenCalled();
        });

        it('비활성 상태에서 다른 필드만 바뀌면 아무것도 하지 않는다', async () => {
            await capturedHandler(ev(
                { role: 'employee', organizationId: 'org1', status: 'disabled', name: 'a' },
                { role: 'employee', organizationId: 'org1', status: 'disabled', name: 'b' },
            ));
            expect(mockSetCustomUserClaims).not.toHaveBeenCalled();
            expect(mockRevokeRefreshTokens).not.toHaveBeenCalled();
        });
    });

    describe('권한을 낮추면 로그인을 끊는다 (2026-12-13 보안 점검)', () => {
        const ev = (before: unknown, after: unknown) => ({
            params: { uid: 'u-low' },
            data: { before: { data: () => before }, after: { data: () => after } },
        });

        it('다른 사람이 기관관리자를 직원으로 내리면 갱신 토큰을 폐기한다', async () => {
            await capturedHandler(ev(
                { role: 'admin', organizationId: 'org1' },
                { role: 'employee', organizationId: 'org1', lastEditedByUid: 'boss' },
            ));
            expect(mockRevokeRefreshTokens).toHaveBeenCalledWith('u-low');
        });

        it('시스템관리자 해제도 끊는다', async () => {
            await capturedHandler(ev(
                { role: 'superAdmin', organizationId: null },
                { role: 'employee', organizationId: null, lastEditedByUid: 'other-sup' },
            ));
            expect(mockRevokeRefreshTokens).toHaveBeenCalledWith('u-low');
        });

        it('본인이 스스로 기관을 떠나며 직원이 된 경우는 끊지 않는다 — 바로 다른 기관에 가입해야 한다', async () => {
            await capturedHandler(ev(
                { role: 'admin', organizationId: 'org1' },
                { role: 'employee', organizationId: null, lastEditedByUid: 'u-low' },
            ));
            expect(mockRevokeRefreshTokens).not.toHaveBeenCalled();
        });

        it('직원을 관리자로 올리면 끊지 않는다', async () => {
            await capturedHandler(ev(
                { role: 'employee', organizationId: 'org1' },
                { role: 'admin', organizationId: 'org1', lastEditedByUid: 'boss' },
            ));
            expect(mockRevokeRefreshTokens).not.toHaveBeenCalled();
        });
    });
});

describe('권한 표시 동기화 재시도 (2026-12-13 보안 점검)', () => {
    const { withAuthRetry } = require('../handlers/triggers/setCustomClaims');
    it('잠깐 실패하면 다시 해서 성공한다', async () => {
        const fn = jest.fn().mockRejectedValueOnce(new Error('일시 오류')).mockResolvedValueOnce('ok');
        await expect(withAuthRetry(fn, [0, 0])).resolves.toBe('ok');
        expect(fn).toHaveBeenCalledTimes(2);
    });
    it('세 번 다 실패하면 오류를 넘긴다', async () => {
        const fn = jest.fn().mockRejectedValue(new Error('계속 오류'));
        await expect(withAuthRetry(fn, [0, 0])).rejects.toThrow('계속 오류');
        expect(fn).toHaveBeenCalledTimes(3);
    });
    it('계정이 없으면 다시 하지 않는다', async () => {
        const fn = jest.fn().mockRejectedValue(Object.assign(new Error('없음'), { code: 'auth/user-not-found' }));
        await expect(withAuthRetry(fn, [0, 0])).rejects.toThrow('없음');
        expect(fn).toHaveBeenCalledTimes(1);
    });
});
