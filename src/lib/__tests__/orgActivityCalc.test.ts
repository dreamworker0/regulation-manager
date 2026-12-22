/**
 * 기관관리자 대시보드·통계 계산 (차량운행일지 기관 대시보드·통계를 규정 업무에 맞게 이식)
 */
import { describe, expect, it } from 'vitest';
import { kstStartOf, presetRange, previousRange, summarizeOrgActivity, type CommitRow, type OrgActivity } from '../orgActivityCalc';
import type { RegulationMeta } from '../regulationData';

const kst = (iso: string) => Date.parse(`${iso}+09:00`);
const reg = (id: string, over: Partial<RegulationMeta> = {}) =>
    ({ id, orgId: 'o', name: id === 'r1' ? '운영규정' : '인사규정', status: 'active', editorUids: [], draftHash: 'h', headCommitId: null, headEffective: null, draftCount: 0, ...over }) as RegulationMeta;
const commit = (regId: string, id: string, at: string, over: Partial<CommitRow> = {}): CommitRow => ({
    regId,
    regName: regId === 'r1' ? '운영규정' : '인사규정',
    id,
    sequence: 1,
    version: 'v1',
    mode: 'AMENDMENT',
    approved: at.slice(0, 10),
    effective: at.slice(0, 10),
    reason: '',
    changeSummary: { added: 1, modified: 2, deleted: 0, moved: 0, total: 3 },
    draftHash: 'h',
    createdBy: { uid: 'u1', name: '김관리' },
    createdAtMs: kst(at),
    ...over,
});

describe('summarizeOrgActivity', () => {
    const now = kst('2026-11-14T12:00:00');
    const data: OrgActivity = {
        regulations: [
            reg('r1', { headCommitId: 'c2', draftHash: 'changed', editorUids: ['u2'], headEffective: '2026-12-01' }),
            reg('r2', { headCommitId: 'c3' }),
            reg('r3'),
            reg('r4', { status: 'archived' }),
        ],
        commits: [
            commit('r1', 'c1', '2026-10-05T10:00:00', { mode: 'BASELINE' }),
            commit('r1', 'c2', '2026-11-03T10:00:00', { effective: '2026-12-01', sequence: 2 }),
            commit('r2', 'c3', '2026-11-10T10:00:00', { createdBy: { uid: 'u2', name: '이직원' } }),
        ],
        members: [
            { id: 'u1', role: 'admin' },
            { id: 'u2', role: 'employee' },
            { id: 'u3', role: 'employee', status: 'disabled' },
        ],
    };
    const nov = summarizeOrgActivity(data, now, { start: kst('2026-11-01T00:00:00'), end: now });

    it('보관한 규정은 빼고, 현행 미확정·확정 뒤 고친 규정을 센다', () => {
        expect(nov.regulations).toEqual({ active: 3, archived: 1, abolished: 0, withDraft: 1, noCommit: 1 });
    });

    it('최근 시행일은 오늘까지 시행된 판 기준 — 시행 예정(2026-12-01)인 마지막 판은 적지 않는다(2026-12-22)', () => {
        expect(nov.byRegulation.map((r) => [r.regId, r.lastEffective])).toEqual(expect.arrayContaining([['r1', '2026-10-05'], ['r2', '2026-11-10'], ['r3', null]]));
    });

    it('기간 안의 확정만 기간 집계에 넣는다', () => {
        expect(nov.commits.inPeriod).toBe(2);
        expect(nov.commits.total).toBe(3);
        expect(nov.commits.changes).toEqual({ added: 2, modified: 4, deleted: 0, moved: 0 });
        expect(nov.byAuthor).toEqual([
            { name: '김관리', commits: 1 },
            { name: '이직원', commits: 1 },
        ]);
    });

    it('비활성 직원은 인원에서 빼고, 편집자는 관리자가 아닌 지정 편집자만 센다', () => {
        expect(nov.members).toEqual({ total: 2, admins: 1, employees: 1, disabled: 1, editors: 1 });
    });

    it('시행일이 오늘 뒤인 개정은 시행 예정으로, 최근 확정은 최신 순으로', () => {
        expect(nov.upcoming.map((c) => c.id)).toEqual(['c2']);
        expect(nov.recent.map((c) => c.id)).toEqual(['c3', 'c2', 'c1']);
    });

    it('월별 추이는 오늘 기준 12개월이고 바뀐 조문 수를 더한다', () => {
        expect(nov.byMonth).toHaveLength(12);
        expect(nov.byMonth.at(-1)).toEqual({ month: '2026-11', commits: 2, changes: 6 });
        expect(nov.byMonth.at(-2)).toEqual({ month: '2026-10', commits: 1, changes: 3 });
    });
});

describe('기간 선택', () => {
    const now = kst('2026-01-14T09:00:00');

    it('지난달·최근 3개월은 해가 바뀌어도 맞게 계산한다', () => {
        expect(presetRange('thisMonth', now)).toEqual({ from: '2026-01-01', to: '2026-01-14' });
        expect(presetRange('lastMonth', now)).toEqual({ from: '2025-12-01', to: '2025-12-31' });
        expect(presetRange('last3Months', now)).toEqual({ from: '2025-11-01', to: '2026-01-14' });
        expect(presetRange('thisYear', now)).toEqual({ from: '2026-01-01', to: '2026-01-14' });
    });

    it('비교 기간은 바로 앞 같은 길이 (종료일 포함)', () => {
        const r = previousRange('2026-11-01', '2026-11-30');
        expect(r.end).toBe(kstStartOf('2026-11-01'));
        expect(r.start).toBe(kstStartOf('2026-10-02'));
    });
});

// 2026-11-15 폐지된 규정(오늘 기준)은 사용 중 수·규정별 표에서 빼고 따로 센다. 폐지 예정은 아직 사용 중
describe('폐지된 규정 수치', () => {
    it('폐지일이 지난 규정은 abolished로, 폐지 예정·보관은 따로', () => {
        const now = kst('2026-11-15T12:00:00');
        const data: OrgActivity = {
            regulations: [
                reg('r1', { headCommitId: 'c1' }),
                reg('r2', { headCommitId: 'c2', abolition: { effective: '2026-11-15', approved: '2026-11-10', reason: '통합', basis: '이사회' } }),
                reg('r3', { headCommitId: 'c3', abolition: { effective: '2027-01-01', approved: '2026-11-10', reason: '통합', basis: '이사회' } }),
                reg('r4', { status: 'archived' }),
            ],
            commits: [],
            members: [],
        } as unknown as OrgActivity;
        const s = summarizeOrgActivity(data, now, { start: kst('2026-11-01T00:00:00'), end: now });
        expect(s.regulations).toMatchObject({ active: 2, archived: 1, abolished: 1 });
        expect(s.byRegulation.map((r) => r.regId)).toEqual(['r1', 'r3']);
    });
});
