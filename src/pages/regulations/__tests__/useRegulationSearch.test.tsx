// @vitest-environment jsdom
/**
 * 규정 검색 결과의 최신성 (2026-11-15)
 *  - 시행일이 바뀌는 날(자정·탭 다시 열기): 그날 시행 중인 판으로 다시 받는다
 *  - 볼 수 있는 규정(권한)·확정본이 바뀌면 이전 결과를 바로 지운다
 *  - 늦게 도착한 이전 요청이 최신 결과를 덮어쓰지 않는다
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RegulationMeta } from '../../../lib/regulationData';

// 규정마다 확정본: v1(시행 2026-12-01), v2(시행 2027-01-01)
const COMMITS = [
    { id: 'c1', sequence: 1, version: 'v1.0', effective: '2026-12-01', status: 'COMMITTED' },
    { id: 'c2', sequence: 2, version: 'v1.1', effective: '2027-01-01', status: 'COMMITTED' },
];
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: () => ({}),
    query: () => ({}),
    where: () => ({}),
    orderBy: () => ({}),
    getDocs: async () => ({ docs: COMMITS.map((c) => ({ data: () => c })) }),
}));
const loadCurrentArticles = vi.fn();
vi.mock('../../../lib/regulationData', () => ({ loadCurrentArticles: (...a: unknown[]) => loadCurrentArticles(...a) }));
vi.mock('../tabs/useVersionView', () => ({
    effectiveMetaAt: (commits: typeof COMMITS, date: string) => [...commits].reverse().find((c) => c.effective <= date) ?? null,
}));

import { msUntilNextKstMidnight, useRegulationSearchSources } from '../useRegulationSearch';

const reg = (id: string, extra: Partial<RegulationMeta> = {}) => ({ id, name: `규정 ${id}`, headCommitId: 'c2', historyVersion: 0, correctionSeq: 0, ...extra }) as RegulationMeta;
const rowsOf = (version: string) => [{ id: 'a1', order: 10, type: '조', number: '제1조', title: '', body: version, note: '', parent: '' }];

afterEach(() => {
    vi.useRealTimers();
    loadCurrentArticles.mockReset();
});

describe('msUntilNextKstMidnight', () => {
    it('KST 23:59:00이면 60초 남았다', () => {
        expect(msUntilNextKstMidnight(Date.parse('2026-12-31T14:59:00Z'))).toBe(60_000);
    });
});

describe('useRegulationSearchSources', () => {
    it('시행일이 바뀌는 날 탭을 다시 열면 그날 시행 중인 판으로 다시 받는다', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-31T14:00:00Z')); // KST 12-31 23:00 → v1.0 시행 중
        loadCurrentArticles.mockImplementation(async (_o: string, _r: string, eff: { version: string }) => rowsOf(eff.version));
        const regs = [reg('r1')];
        const { result } = renderHook(() => useRegulationSearchSources('o1', regs));
        act(() => result.current.ensure());
        await waitFor(() => expect(result.current.sources?.[0]?.rows[0]?.body).toBe('v1.0'));

        vi.setSystemTime(new Date('2026-12-31T15:30:00Z')); // KST 01-01 00:30 → v1.1 시행
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        act(() => document.dispatchEvent(new Event('visibilitychange')));
        await waitFor(() => expect(result.current.sources?.[0]?.rows[0]?.body).toBe('v1.1'));
    });

    it('볼 수 있는 규정이 바뀌면(권한) 이전 결과를 바로 지우고 새 기준으로 다시 받는다', async () => {
        loadCurrentArticles.mockImplementation(async (_o: string, regId: string) => rowsOf(regId));
        let regs = [reg('r1'), reg('secret')];
        const { result, rerender } = renderHook(() => useRegulationSearchSources('o1', regs));
        act(() => result.current.ensure());
        await waitFor(() => expect(result.current.sources?.map((s) => s.regId)).toEqual(['r1', 'secret']));

        regs = [reg('r1')]; // 열람 권한이 빠졌다
        rerender();
        expect(result.current.sources?.some((s) => s.regId === 'secret') ?? false).toBe(false);
        await waitFor(() => expect(result.current.sources?.map((s) => s.regId)).toEqual(['r1']));
    });

    it('늦게 도착한 이전 요청은 최신 결과를 덮어쓰지 않는다', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2027-02-01T03:00:00Z')); // 두 판 모두 시행된 뒤
        let releaseOld!: () => void;
        loadCurrentArticles
            .mockImplementationOnce(() => new Promise((r) => (releaseOld = () => r(rowsOf('옛 확정본')))))
            .mockImplementationOnce(async () => rowsOf('새 확정본'));
        let regs = [reg('r1', { headCommitId: 'c1' })];
        const { result, rerender } = renderHook(() => useRegulationSearchSources('o1', regs));
        act(() => result.current.ensure()); // 첫 요청(느림)
        regs = [reg('r1', { headCommitId: 'c2', correctionSeq: 1 })]; // 그 사이 정정·새 확정본
        rerender();
        act(() => result.current.ensure()); // 새 요청(빠름)
        await waitFor(() => expect(result.current.sources?.[0]?.rows[0]?.body).toBe('새 확정본'));
        await act(async () => releaseOld());
        expect(result.current.sources?.[0]?.rows[0]?.body).toBe('새 확정본');
    });
});
