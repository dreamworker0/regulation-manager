/**
 * removeRegulationEditor.test.ts — 기관을 떠난 사용자의 규정 편집·열람 권한 회수
 * - 2026-11-14: 열람자(viewerUids)도 함께 빼고 viewersRevision +1
 * - 지키는 것: 그 기관의 regulations 중 **그 uid가 편집자인 문서만** 골라 arrayRemove,
 *   편집자 동시성 기준값(editorsRevision) +1, 규정 내용 타임스탬프는 건드리지 않음,
 *   500건 단위 배치, 판정 함수(orgToCleanupOnUserChange)의 경계
 */

const mockBatchUpdate = jest.fn();
const mockBatchCommit = jest.fn().mockResolvedValue(undefined);
const mockQueryGet = jest.fn();
const mockViewerGet = jest.fn().mockResolvedValue({ empty: true, size: 0, docs: [] });
const mockWhere = jest.fn((field: unknown, ..._args: unknown[]) => ({ get: field === 'viewerUids' ? mockViewerGet : mockQueryGet }));
const mockPaths: string[] = [];

jest.mock('firebase-admin/firestore', () => ({
    getFirestore: () => ({
        collection: (c1: string) => ({
            doc: (d1: string) => ({
                collection: (c2: string) => {
                    mockPaths.push(`${c1}/${d1}/${c2}`);
                    return { where: mockWhere };
                },
            }),
        }),
        batch: () => ({ update: mockBatchUpdate, commit: mockBatchCommit }),
    }),
    FieldValue: {
        arrayRemove: (...v: unknown[]) => ({ __op: 'arrayRemove', v }),
        increment: (n: number) => ({ __op: 'increment', n }),
    },
}));

import { removeEditorFromOrgRegulations, orgToCleanupOnUserChange, isDisableOnly } from '../services/organization/removeRegulationEditor';

const docs = (n: number) => Array.from({ length: n }, (_, i) => ({ ref: { id: `reg${i}` } }));

describe('removeEditorFromOrgRegulations', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockViewerGet.mockResolvedValue({ empty: true, size: 0, docs: [] });
        mockPaths.length = 0;
        jest.spyOn(console, 'log').mockImplementation(() => {});
    });
    afterEach(() => jest.restoreAllMocks());

    it('그 기관 규정 중 uid가 편집자인 문서만 조회해 arrayRemove + editorsRevision +1', async () => {
        mockQueryGet.mockResolvedValueOnce({ empty: false, size: 2, docs: docs(2) });

        await expect(removeEditorFromOrgRegulations('orgA', 'u1')).resolves.toBe(2);

        expect(mockPaths).toEqual(['organizations/orgA/regulations']);
        expect(mockWhere).toHaveBeenCalledWith('editorUids', 'array-contains', 'u1');
        expect(mockBatchUpdate).toHaveBeenCalledTimes(2);
        expect(mockBatchUpdate).toHaveBeenCalledWith({ id: 'reg0' }, {
            editorUids: { __op: 'arrayRemove', v: ['u1'] },
            editorsRevision: { __op: 'increment', n: 1 },
        });
        // 규정 내용을 고친 것이 아니므로 updatedAt·updatedBy는 쓰지 않는다
        const written = mockBatchUpdate.mock.calls[0][1];
        expect(written).not.toHaveProperty('updatedAt');
        expect(written).not.toHaveProperty('updatedBy');
        expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    });

    it('열람자로 지정된 규정은 viewerUids에서 빼고 viewersRevision +1 — 둘 다면 한 번에 고친다', async () => {
        mockQueryGet.mockResolvedValueOnce({ empty: false, size: 1, docs: docs(1) });
        mockViewerGet.mockResolvedValueOnce({ empty: false, size: 2, docs: docs(2) });

        await expect(removeEditorFromOrgRegulations('orgA', 'u1')).resolves.toBe(2);

        expect(mockWhere).toHaveBeenCalledWith('viewerUids', 'array-contains', 'u1');
        expect(mockBatchUpdate).toHaveBeenCalledTimes(2);
        expect(mockBatchUpdate).toHaveBeenCalledWith({ id: 'reg0' }, {
            editorUids: { __op: 'arrayRemove', v: ['u1'] },
            editorsRevision: { __op: 'increment', n: 1 },
            viewerUids: { __op: 'arrayRemove', v: ['u1'] },
            viewersRevision: { __op: 'increment', n: 1 },
        });
        expect(mockBatchUpdate).toHaveBeenCalledWith({ id: 'reg1' }, {
            viewerUids: { __op: 'arrayRemove', v: ['u1'] },
            viewersRevision: { __op: 'increment', n: 1 },
        });
    });

    it('편집자로 등록된 규정이 없으면 쓰지 않는다', async () => {
        mockQueryGet.mockResolvedValueOnce({ empty: true, size: 0, docs: [] });
        await expect(removeEditorFromOrgRegulations('orgA', 'u1')).resolves.toBe(0);
        expect(mockBatchCommit).not.toHaveBeenCalled();
    });

    it('일시 비활성화(keepOwnPractice)면 본인 연습용 규정은 남기고 나머지만 뺀다', async () => {
        const mk = (id: string, data: Record<string, unknown>) => ({ ref: { id }, get: (k: string) => data[k] });
        mockQueryGet.mockResolvedValueOnce({ empty: false, size: 3, docs: [
            mk('practice_u1', { practice: true, practiceOwnerUid: 'u1' }),
            mk('practice_u2', { practice: true, practiceOwnerUid: 'u2' }),
            mk('real', {}),
        ] });
        await expect(removeEditorFromOrgRegulations('orgA', 'u1', { keepOwnPractice: true })).resolves.toBe(2);
        expect(mockBatchUpdate.mock.calls.map((c) => (c[0] as { id: string }).id)).toEqual(['practice_u2', 'real']);
    });

    it('500건을 넘으면 배치를 나눠 커밋한다', async () => {
        mockQueryGet.mockResolvedValueOnce({ empty: false, size: 1001, docs: docs(1001) });
        await expect(removeEditorFromOrgRegulations('orgA', 'u1')).resolves.toBe(1001);
        expect(mockBatchUpdate).toHaveBeenCalledTimes(1001);
        expect(mockBatchCommit).toHaveBeenCalledTimes(3);
    });

    it.each([['', 'u1'], ['orgA', '']])('기관(%p)·uid(%p)가 비면 조회하지 않는다', async (orgId, uid) => {
        await expect(removeEditorFromOrgRegulations(orgId, uid)).resolves.toBe(0);
        expect(mockQueryGet).not.toHaveBeenCalled();
    });
});

describe('isDisableOnly', () => {
    it('같은 기관에서 비활성으로만 바뀐 경우만 참', () => {
        expect(isDisableOnly({ organizationId: 'A', status: 'active' }, { organizationId: 'A', status: 'disabled' })).toBe(true);
        expect(isDisableOnly({ organizationId: 'A' }, { organizationId: 'B', status: 'disabled' })).toBe(false);
        expect(isDisableOnly({ organizationId: 'A' }, undefined)).toBe(false);
        expect(isDisableOnly({ organizationId: 'A', status: 'disabled' }, { organizationId: 'A', status: 'disabled' })).toBe(false);
    });
});

describe('orgToCleanupOnUserChange', () => {
    it.each([
        ['새 문서', undefined, { organizationId: 'A' }, null],
        ['문서 삭제', { organizationId: 'A' }, undefined, 'A'],
        ['기관 없는 문서 삭제', { role: 'superAdmin' }, undefined, null],
        ['기관 비움(null)', { organizationId: 'A' }, { organizationId: null }, 'A'],
        ['기관 비움(빈 문자열)', { organizationId: 'A' }, { organizationId: '' }, 'A'],
        ['기관 이동', { organizationId: 'A' }, { organizationId: 'B' }, 'A'],
        ['기관 없음 → 가입', { organizationId: null }, { organizationId: 'B' }, null],
        ['비활성 전환', { organizationId: 'A', status: 'active' }, { organizationId: 'A', status: 'disabled' }, 'A'],
        ['비활성 유지', { organizationId: 'A', status: 'disabled' }, { organizationId: 'A', status: 'disabled' }, null],
        ['재활성', { organizationId: 'A', status: 'disabled' }, { organizationId: 'A', status: 'active' }, null],
        ['역할 변경만', { organizationId: 'A', role: 'employee' }, { organizationId: 'A', role: 'admin' }, null],
    ])('%s → %p', (_label, before, after, expected) => {
        expect(orgToCleanupOnUserChange(before as Record<string, unknown> | undefined, after as Record<string, unknown> | undefined)).toBe(expected);
    });
});
