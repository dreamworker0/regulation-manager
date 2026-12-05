/**
 * anonymizeDeletedUser.test.ts — Auth 계정이 지워진 사용자의 users 문서 익명화 + 규정 편집자 정리
 * (2026-12-05 onUserDelete 트리거에서 떼어 낸 공용 함수. 끝에 트리거가 이 함수를 부르는지도 본다)
 */

const mockGet = jest.fn();
const mockUpdate = jest.fn().mockResolvedValue(undefined);
const mockDoc = jest.fn((_id: string) => ({ get: mockGet, update: mockUpdate }));
const mockCollection = jest.fn((_name: string) => ({ doc: mockDoc }));
const mockLog = jest.fn();
const mockRemoveEditor = jest.fn().mockResolvedValue(0);

jest.mock('firebase-admin/firestore', () => ({
    getFirestore: () => ({ collection: mockCollection }),
    FieldValue: { serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP') },
}));
jest.mock('../utils/helpers', () => ({ log: (...args: unknown[]) => mockLog(...args) }));
jest.mock('../services/organization/removeRegulationEditor', () => ({
    removeEditorFromOrgRegulations: (...args: unknown[]) => mockRemoveEditor(...args),
}));
// v1 auth 트리거: region().auth.user().onDelete(handler) → handler
jest.mock('firebase-functions/v1', () => ({
    region: () => ({ auth: { user: () => ({ onDelete: (handler: unknown) => handler }) } }),
}));

import { anonymizeDeletedUser } from '../services/user/anonymizeDeletedUser';
import { onUserDelete } from '../handlers/triggers/onUserDelete';

const run = (uid: string) => anonymizeDeletedUser(uid, 'onUserDelete');
const userDoc = (data: Record<string, unknown> | null) =>
    mockGet.mockResolvedValueOnce({ exists: data !== null, data: () => data ?? undefined });

describe('anonymizeDeletedUser — 탈퇴 계정 익명화', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockUpdate.mockResolvedValue(undefined);
        mockRemoveEditor.mockResolvedValue(0);
    });

    it('users 문서의 이름·이메일·전화·사진을 지우고 비활성으로 표시한다', async () => {
        userDoc({ organizationId: 'orgA', name: '홍길동' });
        await expect(run('u1')).resolves.toBe(true);
        expect(mockCollection).toHaveBeenCalledWith('users');
        expect(mockDoc).toHaveBeenCalledWith('u1');
        expect(mockUpdate).toHaveBeenCalledWith({
            name: '*** (탈퇴된 사용자)',
            email: 'deleted-user-u1@example.com',
            phone: '***-****-****',
            status: 'disabled',
            photoURL: '',
            deletedAt: 'SERVER_TIMESTAMP',
        });
        expect(mockLog).toHaveBeenCalledWith('INFO', 'onUserDelete', expect.any(String), { uid: 'u1' });
    });

    it('소속 기관이 있으면 그 기관 규정의 편집자 목록에서 뺀다', async () => {
        userDoc({ organizationId: 'orgA' });
        await run('u1');
        expect(mockRemoveEditor).toHaveBeenCalledWith('orgA', 'u1');
    });

    it('소속 기관이 없으면 편집자 정리를 하지 않는다', async () => {
        userDoc({ role: 'superAdmin' });
        await run('u1');
        expect(mockRemoveEditor).not.toHaveBeenCalled();
    });

    it('문서가 없으면 익명화·정리 없이 정보로 남긴다', async () => {
        userDoc(null);
        await expect(run('u2')).resolves.toBe(false);
        expect(mockUpdate).not.toHaveBeenCalled();
        expect(mockRemoveEditor).not.toHaveBeenCalled();
        expect(mockLog).toHaveBeenCalledWith('INFO', 'onUserDelete', expect.stringContaining('존재하지 않아'), { uid: 'u2' });
    });

    it('조회 뒤 문서가 지워졌으면(NOT_FOUND) 오류가 아니라 정보로 남긴다', async () => {
        userDoc({ organizationId: 'orgA' });
        mockUpdate.mockRejectedValueOnce({ code: 5, message: 'NOT_FOUND' });
        await expect(run('u2')).resolves.toBe(false);
        expect(mockLog).toHaveBeenCalledWith('INFO', 'onUserDelete', expect.stringContaining('존재하지 않아'), { uid: 'u2' });
        // 익명화가 실패해도 편집 권한은 회수한다
        expect(mockRemoveEditor).toHaveBeenCalledWith('orgA', 'u2');
    });

    it.each([
        ['다른 오류 객체', new Error('unavailable'), 'unavailable'],
        ['원시값으로 던진 오류', 'boom', 'boom'],
        ['null', null, 'null'],
    ])('%s는 ERROR로 남기고 오류를 던지지 않는다', async (_label, thrown, message) => {
        userDoc({});
        mockUpdate.mockRejectedValueOnce(thrown);
        await expect(run('u3')).resolves.toBe(false);
        expect(mockLog).toHaveBeenCalledWith('ERROR', 'onUserDelete', expect.any(String), { uid: 'u3', error: message });
    });

    it('편집자 정리 실패는 ERROR로 남기고 오류를 던지지 않는다', async () => {
        userDoc({ organizationId: 'orgA' });
        mockRemoveEditor.mockRejectedValueOnce(new Error('firestore down'));
        await expect(run('u4')).resolves.toBe(true);
        expect(mockLog).toHaveBeenCalledWith('ERROR', 'onUserDelete', expect.stringContaining('편집자'), expect.objectContaining({ uid: 'u4', orgId: 'orgA' }));
    });
});

describe('onUserDelete — 1세대 트리거(없앨 예정)', () => {
    it('삭제된 계정의 uid로 공용 익명화를 부른다', async () => {
        jest.clearAllMocks();
        mockUpdate.mockResolvedValue(undefined);
        userDoc({ organizationId: 'orgA' });
        await (onUserDelete as unknown as (u: { uid: string }) => Promise<void>)({ uid: 'u9' });
        expect(mockDoc).toHaveBeenCalledWith('u9');
        expect(mockRemoveEditor).toHaveBeenCalledWith('orgA', 'u9');
    });
});
