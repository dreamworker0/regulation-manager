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

    // 2026-11-15 목록 줄 오른쪽 조번호 버튼 → 그 자리에서 규정·법령 나란히 비교
    it('조번호 버튼을 누르면 규정 조문과 법령 조문을 나란히 보여 주고, 다시 누르거나 Esc로 닫는다', async () => {
        const law50 = { key: 'L50', name: '근로기준법', label: '제50조(근로시간)', text: '① 1주 간의 근로시간은 휴게시간을 제외하고 40시간을 초과할 수 없다.', effective: '2021-11-19', url: 'https://law.example/50', cited: false, items: [{ articleId: 'a3', label: '제3조(근무시간)' }] };
        callFn.mockResolvedValueOnce({ ...RESULT('2027-01-01', 'v1.0'), checked: [law50] });
        const rows = [
            { id: 'a3', order: 1, type: '조', number: '제3조', title: '근무시간', body: '', note: '', parent: '' },
            { id: 'p1', order: 2, type: '항', number: '①', title: '', body: '직원의 근무시간은 1일 8시간, 1주 40시간으로 한다.', note: '', parent: 'a3' },
        ] as const;
        render(<LawReviewPanel {...base} date="2027-01-01" rows={rows as never} />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령 대조 점검' })));

        // 본문 표시 바로가기 — onResult가 있을 때만(규정 보기)
        expect(screen.queryByText(/본문에 1곳 표시함/)).toBeNull();
        const chip = screen.getByRole('button', { name: '제3조(근무시간) 나란히 비교' });
        expect(chip.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(chip);
        expect(chip.getAttribute('aria-expanded')).toBe('true');
        const panel = screen.getByRole('region', { name: /제3조\(근무시간\)와 근로기준법 제50조\(근로시간\) 나란히 비교/ });
        expect(panel.textContent).toContain('직원의 근무시간은 1일 8시간');
        expect(panel.textContent).toContain('40시간을 초과할 수 없다');
        expect(panel.textContent).toContain('시행 2021-11-19');

        fireEvent.click(chip);
        expect(screen.queryByRole('region', { name: /나란히 비교/ })).toBeNull();

        fireEvent.click(chip);
        fireEvent.keyDown(screen.getByRole('region', { name: /나란히 비교/ }), { key: 'Escape' });
        expect(screen.queryByRole('region', { name: /나란히 비교/ })).toBeNull();
    });

    it('보기 화면 조문이 없으면 규정 쪽에 안내를 보이고 법령 쪽은 그대로 보인다', async () => {
        const law54 = { key: 'L54', name: '근로기준법', label: '제54조(휴게)', text: '① 사용자는 근로시간이 4시간인 경우에는 30분 이상의 휴게시간을 주어야 한다.', effective: '2021-11-19', url: 'https://law.example/54', cited: false, items: [{ articleId: 'gone', label: '제9조' }] };
        callFn.mockResolvedValueOnce({ ...RESULT('2027-01-01', 'v1.0'), checked: [law54] });
        render(<LawReviewPanel {...base} date="2027-01-01" rows={[]} />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령 대조 점검' })));
        fireEvent.click(screen.getByRole('button', { name: '제9조 나란히 비교' }));
        const panel = screen.getByRole('region', { name: /나란히 비교/ });
        expect(panel.textContent).toContain('이 화면에서 조문을 찾지 못했습니다');
        expect(panel.textContent).toContain('30분 이상의 휴게시간');
    });
});

// 2026-11-15 본문 표시 바로가기 — 규정 보기(onResult)에서 표시한 곳을 링크로
describe('LawReviewPanel 본문 표시 바로가기', () => {
    it('표시한 곳 수와 조문 링크를 보이고, 결과를 onResult로 알린다', async () => {
        const law = { key: 'L54', name: '근로기준법', label: '제54조(휴게)', text: '①', effective: '2021-11-19', url: 'u', cited: false, items: [{ articleId: 'p2', label: '제3조 ②' }, { articleId: 'a3', label: '제3조(근무시간)' }] };
        callFn.mockResolvedValueOnce({ ...RESULT('2027-01-01', 'v1.0'), checked: [law] });
        const onResult = vi.fn();
        render(<LawReviewPanel {...base} date="2027-01-01" onResult={onResult} />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령 대조 점검' })));
        expect(screen.getByText(/본문에 2곳 표시함/)).toBeTruthy();
        expect(screen.getByRole('link', { name: '제3조 ②' }).getAttribute('href')).toBe('#a-p2');
        expect(screen.getByRole('link', { name: '제3조(근무시간)' }).getAttribute('href')).toBe('#a-a3');
        expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({ checked: [law] }));
    });
    // 2026-11-15 편집 화면 'AI와 상의' — 작업 초안을 점검한다
    it("작업 초안 점검은 source를 보내고 '작업 초안을'로 알린다", async () => {
        callFn.mockResolvedValueOnce({ ...RESULT('2027-01-01', '작업 초안'), checked: [{ key: 'L1', name: '근로기준법', label: '제50조', text: '', effective: '', url: '', cited: false, items: [] }] });
        render(<LawReviewPanel {...base} commitId="draft:h1" date="2027-01-01" source="draft" />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령 대조 점검' })));
        expect(callFn).toHaveBeenCalledWith('reviewRegulationLaws', { orgId: 'o1', regId: 'r1', date: '2027-01-01', source: 'draft' });
        expect(screen.getByText(/작업 초안을 법령 조문 1개와 비교했습니다/)).toBeTruthy();
    });
});
