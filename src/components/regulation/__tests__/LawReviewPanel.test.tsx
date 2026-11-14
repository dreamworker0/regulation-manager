// @vitest-environment jsdom
/**
 * 법령 대조 점검 결과와 조회 조건 일치 (2026-11-15)
 *  - 결과에 점검 기준일·판을 보여 준다
 *  - 조회일이 바뀌면 이전 결과를 지운다
 *  - 점검 중에 조회일이 바뀌면 늦게 온 응답을 지금 결과로 보이지 않는다
 *  - 법제처 응답 오류(unavailable)는 '찾지 못함'과 따로 안내한다
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const callFn = vi.fn();
vi.mock('../../../lib/callables', () => ({ callFn: (...a: unknown[]) => callFn(...a), errorMessage: (e: unknown) => String((e as Error).message) }));
vi.mock('../../../lib/orgPublic', () => ({ useOrgFeature: () => true }));

import { LawReviewPanel } from '../LawReviewPanel';

afterEach(() => {
    cleanup();
    callFn.mockReset();
});

const base = { orgId: 'o1', regId: 'r1', commitId: 'c1', correctionSeq: 0, canEdit: true };
const RESULT = (date: string, version: string) => ({ date, correctionSeq: 0, version, findings: [], checked: [], notFound: [], unavailable: [], partial: false });

function deferred<T>() {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
}

describe('LawReviewPanel', () => {
    it('결과에 점검 기준일·판을 보여 주고, 조회일이 바뀌면 이전 결과를 지운다', async () => {
        callFn.mockResolvedValueOnce(RESULT('2027-01-01', 'v1.1'));
        const { rerender } = render(<LawReviewPanel {...base} date="2027-01-01" />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령 대조 점검' })));
        expect(screen.getByText(/점검 기준일 2027-01-01 · v1.1/)).toBeTruthy();

        rerender(<LawReviewPanel {...base} date="2026-12-01" commitId="c0" />);
        expect(screen.queryByText(/점검 기준일/)).toBeNull();
        expect(screen.getByRole('button', { name: '법령 대조 점검' })).toBeTruthy();
    });

    it('점검 중 조회일이 바뀌면 늦게 온 응답을 버린다', async () => {
        const slow = deferred<ReturnType<typeof RESULT>>();
        callFn.mockReturnValueOnce(slow.promise);
        const { rerender } = render(<LawReviewPanel {...base} date="2027-01-01" />);
        fireEvent.click(screen.getByRole('button', { name: '법령 대조 점검' }));
        rerender(<LawReviewPanel {...base} date="2026-12-01" commitId="c0" />);
        await act(async () => slow.resolve(RESULT('2027-01-01', 'v1.1')));
        expect(screen.queryByText(/점검 기준일/)).toBeNull();
        // 새 조건에서는 버튼이 다시 눌릴 수 있다(이전 점검의 '점검하는 중'이 남지 않는다)
        expect((screen.getByRole('button', { name: '법령 대조 점검' }) as HTMLButtonElement).disabled).toBe(false);
    });

    it('정정이 반영되면(정정 순번이 바뀌면) 이전 결과를 지운다', async () => {
        callFn.mockResolvedValueOnce(RESULT('2027-01-01', 'v1.1'));
        const { rerender } = render(<LawReviewPanel {...base} date="2027-01-01" />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령 대조 점검' })));
        rerender(<LawReviewPanel {...base} date="2027-01-01" correctionSeq={1} />);
        expect(screen.queryByText(/점검 기준일/)).toBeNull();
    });

    it('법제처 응답 오류는 찾지 못함과 따로 안내한다', async () => {
        callFn.mockResolvedValueOnce({ ...RESULT('2027-01-01', 'v1.1'), notFound: ['근로기준법 제999조'], unavailable: ['근로기준법 제50조'] });
        render(<LawReviewPanel {...base} date="2027-01-01" />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령 대조 점검' })));
        expect(screen.getByText(/찾지 못한 것: 근로기준법 제999조/)).toBeTruthy();
        expect(screen.getByText(/응답 오류로 확인하지 못한 조문: 근로기준법 제50조/)).toBeTruthy();
    });
});
