// @vitest-environment jsdom
/**
 * AI와 상의 (2026-11-15)
 *  - 추천 질문을 누르면 consultDraft에 묻고, 답·근거 조문을 보여 준다(근거를 누르면 그 조문을 연다)
 *  - [초안에 넣기]는 평소 저장(saveDraftArticle)에 초안 해시를 기준값으로 보낸다
 *  - 그 사이 조문이 바뀌었으면 넣지 않고 [고쳐서 넣기]로 안내한다
 *  - 법령 질문이면 법제처 원문 비교(작업 초안 법령 대조 점검)로 잇는다
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Article } from '../../../../shared/regulation';

const callFn = vi.fn();
vi.mock('../../../lib/callables', () => ({
    callFn: (...a: unknown[]) => callFn(...a),
    errorMessage: (e: unknown) => String((e as Error).message),
    CallError: class extends Error {
        isConflict = false;
    },
}));
const lawProps = vi.fn();
vi.mock('../LawReviewPanel', () => ({
    LawReviewPanel: (p: Record<string, unknown>) => {
        lawProps(p);
        return <p>법령 대조 점검 패널</p>;
    },
}));

import { ConsultPanel, type ConsultSuggestion } from '../ConsultPanel';

afterEach(() => {
    cleanup();
    callFn.mockReset();
    lawProps.mockReset();
});

const row = (id: string, type: Article['type'], number: string, title: string, body: string, parent = ''): Article => ({ id, order: 0, type, number, title, body, note: '', parent });
const ROWS = [row('a2', '조', '제2조', '출장', ''), row('p1', '항', '①', '', '출장은 필요시 등 기관장 승인을 받는다.', 'a2')];
const MODIFY: ConsultSuggestion = {
    action: 'modify',
    articleId: 'p1',
    label: '제2조 ①',
    type: '항',
    before: { title: '', body: '출장은 필요시 등 기관장 승인을 받는다.' },
    after: { title: '', body: '출장은 업무상 필요한 경우 기관장 승인을 받는다.' },
    reason: '모호한 표현',
};
const answer = (over: Record<string, unknown> = {}) => ({ answer: "'필요시 등'이 모호합니다.", citations: [{ articleId: 'p1', label: '제2조 ①' }], suggestions: [MODIFY], law: false, partial: false, ...over });

function renderPanel(over: Partial<Parameters<typeof ConsultPanel>[0]> = {}) {
    const props = {
        orgId: 'o1',
        regId: 'r1',
        rows: ROWS,
        draftHash: 'h1',
        hasCommit: false,
        lawEnabled: true,
        onOpenArticle: vi.fn(),
        onEditSuggestion: vi.fn(),
        onSaved: vi.fn(),
        onClose: vi.fn(),
        ...over,
    };
    render(<ConsultPanel {...props} />);
    return props;
}

describe('ConsultPanel', () => {
    it('추천 질문 → 답·근거, 근거를 누르면 그 조문을 연다', async () => {
        callFn.mockResolvedValueOnce(answer());
        const p = renderPanel();
        expect(screen.getByText(/처음 만드는 규정을 AI와 함께 다듬습니다/)).toBeTruthy();
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '뜻이 모호하거나 해석이 갈릴 표현을 찾아 주세요.' })));
        expect(callFn).toHaveBeenCalledWith('consultDraft', { orgId: 'o1', regId: 'r1', question: '뜻이 모호하거나 해석이 갈릴 표현을 찾아 주세요.', history: [] });
        expect(screen.getByText("'필요시 등'이 모호합니다.")).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: '제2조 ①' }));
        expect(p.onOpenArticle).toHaveBeenCalledWith('p1');
    });

    it('[초안에 넣기]는 초안 해시를 기준값으로 저장하고, 넣은 뒤 표시한다', async () => {
        callFn.mockResolvedValueOnce(answer()).mockResolvedValueOnce({ articleId: 'p1', changed: true });
        const p = renderPanel();
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '빠진 조항이나 꼭 넣어야 할 내용이 있나요?' })));
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '초안에 넣기' })));
        expect(callFn).toHaveBeenLastCalledWith('saveDraftArticle', {
            orgId: 'o1',
            regId: 'r1',
            expectedHash: 'h1',
            article: { id: 'p1', type: '항', number: '①', title: '', body: '출장은 업무상 필요한 경우 기관장 승인을 받는다.', note: '', parent: 'a2' },
        });
        expect(screen.getByText(/초안에 넣었습니다/)).toBeTruthy();
        expect(p.onSaved).toHaveBeenCalled();
    });

    it('그 사이 조문이 바뀌었으면 저장하지 않고, [고쳐서 넣기]는 편집 폼으로 넘긴다', async () => {
        callFn.mockResolvedValueOnce(answer());
        const changed = [ROWS[0]!, { ...ROWS[1]!, body: '다른 사람이 고친 본문' }];
        const p = renderPanel({ rows: changed });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '빠진 조항이나 꼭 넣어야 할 내용이 있나요?' })));
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '초안에 넣기' })));
        expect(callFn).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('alert').textContent).toContain('그 사이 이 조문이 바뀌었습니다');
        fireEvent.click(screen.getByRole('button', { name: '고쳐서 넣기' }));
        expect(p.onEditSuggestion).toHaveBeenCalledWith(MODIFY);
    });

    it('법령 질문이면 작업 초안 법령 대조 점검으로 잇는다', async () => {
        callFn.mockResolvedValueOnce(answer({ law: true, suggestions: [], citations: [] }));
        renderPanel();
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령과 어긋나는 곳이 있나요?' })));
        expect(screen.getByText('법령과 맞는지는 법제처 원문으로 확인하세요')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: '작업 초안 법령 대조 점검 열기' }));
        expect(screen.getByText('법령 대조 점검 패널')).toBeTruthy();
        expect(lawProps).toHaveBeenLastCalledWith(expect.objectContaining({ source: 'draft', commitId: 'draft:h1' }));
    });

    it('법령 대조 점검이 꺼진 기관은 켜는 곳을 안내하고, 실패하면 질문을 되돌려 둔다', async () => {
        callFn.mockResolvedValueOnce(answer({ law: true, suggestions: [] })).mockRejectedValueOnce(new Error('오늘은 사용량이 많습니다.'));
        renderPanel({ lawEnabled: false });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령과 어긋나는 곳이 있나요?' })));
        expect(screen.getByText(/설정 › 기능 사용에서 ‘법령 대조 점검’을 켜면/)).toBeTruthy();
        fireEvent.change(screen.getByLabelText('AI에게 물어보기'), { target: { value: '휴가 일수는?' } });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '묻기' })));
        expect(screen.getByRole('alert').textContent).toBe('오늘은 사용량이 많습니다.');
        expect((screen.getByLabelText('AI에게 물어보기') as HTMLInputElement).value).toBe('휴가 일수는?');
    });
    // 2026-11-15 빈 초안 — 새 장과 그 아래 조를 한 답에서. 위 제안을 넣어 만든 조문 id를 아래 제안의 상위로 쓴다
    const NEST: ConsultSuggestion[] = [
        { action: 'add', type: '장', number: '제1장', title: '총칙', body: '', parent: '', parentLabel: '', reason: '' },
        { action: 'add', type: '조', number: '제1조', title: '목적', body: '이 규정은 인사를 정한다.', parent: '', parentLabel: '제1장 총칙', parentRef: 0, reason: '' },
    ];

    it('새 장 아래 조는 장을 먼저 넣어야 하고, 넣은 장의 id와 새 초안 해시로 저장한다', async () => {
        callFn.mockResolvedValueOnce(answer({ suggestions: NEST, citations: [] })).mockResolvedValueOnce({ articleId: 'NEW-CH', draftHash: 'h2', changed: true }).mockResolvedValueOnce({ articleId: 'NEW-A1', draftHash: 'h3', changed: true });
        renderPanel({ rows: [] });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '처음 만들 때 꼭 정해야 할 것과 주의할 점은 무엇인가요?' })));
        expect(screen.getByText('제안 — 위 제안 ‘제1장 총칙’ 아래에 새 조 제1조(목적)')).toBeTruthy();
        const addBtns = () => screen.getAllByRole('button', { name: '초안에 넣기' });
        await act(async () => fireEvent.click(addBtns()[1]!));
        expect(screen.getByRole('alert').textContent).toContain('먼저 위의 ‘제1장 총칙’ 제안을 넣으세요');
        expect(callFn).toHaveBeenCalledTimes(1);
        await act(async () => fireEvent.click(addBtns()[0]!));
        await act(async () => fireEvent.click(addBtns()[0]!));
        expect(callFn).toHaveBeenLastCalledWith('saveDraftArticle', {
            orgId: 'o1',
            regId: 'r1',
            expectedHash: 'h2',
            article: { type: '조', number: '제1조', title: '목적', body: '이 규정은 인사를 정한다.', note: '', parent: 'NEW-CH' },
        });
    });

    it('[남은 제안 모두 넣기]는 위에서부터 차례로 넣는다', async () => {
        callFn.mockResolvedValueOnce(answer({ suggestions: NEST, citations: [] })).mockResolvedValueOnce({ articleId: 'NEW-CH', draftHash: 'h2', changed: true }).mockResolvedValueOnce({ articleId: 'NEW-A1', draftHash: 'h3', changed: true });
        const p = renderPanel({ rows: [] });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '처음 만들 때 꼭 정해야 할 것과 주의할 점은 무엇인가요?' })));
        // 제안 2개면 위 띠에만 있고, 남은 개수를 보여 준다(2026-11-16)
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '남은 제안 2개 모두 넣기' })));
        expect(callFn.mock.calls.filter((c) => c[0] === 'saveDraftArticle').map((c) => (c[1] as { article: { parent: string } }).article.parent)).toEqual(['', 'NEW-CH']);
        expect(screen.getAllByText(/초안에 넣었습니다/)).toHaveLength(2);
        expect(p.onSaved).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('button', { name: /남은 제안 \d+개 모두 넣기/ })).toBeNull();
    });
    // 2026-11-15 편집 칸의 [이 조문 AI와 상의] — 열린 조문 다듬기 질문을 채워만 둔다(보내지 않음)
    it('prefillSelected가 바뀌면 열린 조문 다듬기 질문을 묻기 칸에 채우고, 보내지는 않는다', () => {
        const props = { orgId: 'o1', regId: 'r1', rows: ROWS, draftHash: 'h1', hasCommit: true, lawEnabled: false, selected: ROWS[1], onOpenArticle: vi.fn(), onEditSuggestion: vi.fn(), onSaved: vi.fn(), onClose: vi.fn() };
        const { rerender } = render(<ConsultPanel {...props} prefillSelected={0} />);
        const box = () => screen.getByLabelText('AI에게 물어보기') as HTMLInputElement;
        expect(box().value).toBe('');
        rerender(<ConsultPanel {...props} prefillSelected={1} />);
        expect(box().value).toBe('‘제2조(출장) ①’ 조문을 더 분명하게 다듬어 주세요.');
        expect(document.activeElement).toBe(box());
        expect(callFn).not.toHaveBeenCalled();
    });
    // 2026-11-15 목차 만들기·장 채우기(평가로 고른 방식)
    const OUTLINE: ConsultSuggestion[] = [
        { action: 'add', type: '장', number: '제1장', title: '총칙', body: '', parent: '', parentLabel: '', reason: '' },
        { action: 'add', type: '조', number: '제1조', title: '목적', body: '', parent: '', parentLabel: '제1장 총칙', parentRef: 0, reason: '' },
        { action: 'add', type: '장', number: '제2장', title: '채용', body: '', parent: '', parentLabel: '', reason: '' },
        { action: 'add', type: '조', number: '제2조', title: '채용 원칙', body: '', parent: '', parentLabel: '제2장 채용', parentRef: 2, reason: '' },
    ];

    it('장이 없으면 [목차 만들기] — 고르기 목록에서 장을 빼면 그 아래 조도 빠지고, 고른 것만 차례로 넣는다', async () => {
        callFn
            .mockResolvedValueOnce(answer({ suggestions: OUTLINE, citations: [] }))
            .mockResolvedValueOnce({ articleId: 'CH1', draftHash: 'h2' })
            .mockResolvedValueOnce({ articleId: 'A1', draftHash: 'h3' });
        renderPanel({ rows: [] });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '목차(장·조) 만들기' })));
        expect(callFn).toHaveBeenCalledWith('consultDraft', expect.objectContaining({ mode: 'outline' }));
        expect(screen.queryByRole('button', { name: '초안에 넣기' })).toBeNull();
        fireEvent.click(screen.getByLabelText(/제2장 채용/));
        expect((screen.getByLabelText(/제2조 \(채용 원칙\)/) as HTMLInputElement).disabled).toBe(true);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '고른 목차 넣기(2개)' })));
        const saved = callFn.mock.calls.filter((c) => c[0] === 'saveDraftArticle').map((c) => (c[1] as { article: { number: string; parent: string } }).article);
        expect(saved).toEqual([expect.objectContaining({ number: '제1장', parent: '' }), expect.objectContaining({ number: '제1조', parent: 'CH1' })]);
        expect(screen.getByText(/고른 목차를 넣었습니다/)).toBeTruthy();
    });

    it('본문이 빈 조가 있는 장마다 [제N장 채우기] — fill 방식으로 묻는다', async () => {
        callFn.mockResolvedValueOnce(answer({ suggestions: [], citations: [] }));
        const rows = [row('c2', '장', '제2장', '채용', ''), row('a3', '조', '제3조', '채용 원칙', '', 'c2'), row('c3', '장', '제3장', '복무', ''), row('a4', '조', '제4조', '복무 의무', '직원은 성실히 직무를 수행하여야 한다.', 'c3')];
        renderPanel({ rows });
        expect(screen.queryByRole('button', { name: '목차(장·조) 만들기' })).toBeNull();
        expect(screen.queryByRole('button', { name: '제3장 복무 채우기' })).toBeNull();
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '제2장 채용 채우기' })));
        expect(callFn).toHaveBeenCalledWith('consultDraft', expect.objectContaining({ mode: 'fill', question: '제2장 채용의 조문 본문을 채워 주세요.' }));
    });
});

describe('추천 질문은 초안 상태에 따라(2026-11-16)', () => {
    it('빈 초안이면 처음 만들 때 질문 하나만, 모호·법령 질문은 없다', () => {
        renderPanel({ rows: [] });
        expect(screen.getByRole('button', { name: '처음 만들 때 꼭 정해야 할 것과 주의할 점은 무엇인가요?' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: '뜻이 모호하거나 해석이 갈릴 표현을 찾아 주세요.' })).toBeNull();
        expect(screen.queryByRole('button', { name: '법령과 어긋나는 곳이 있나요?' })).toBeNull();
        expect(screen.getByPlaceholderText('예: 목적 조항을 써 주세요.')).toBeTruthy();
    });

    it('조문이 있으면 세 질문', () => {
        renderPanel();
        expect(screen.getByRole('button', { name: '법령과 어긋나는 곳이 있나요?' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: '처음 만들 때 꼭 정해야 할 것과 주의할 점은 무엇인가요?' })).toBeNull();
        expect(screen.getByPlaceholderText('예: 제5조를 더 쉽게 바꿔 주세요.')).toBeTruthy();
    });
});

describe('[남은 제안 n개 모두 넣기] 강조(2026-11-16)', () => {
    const add = (n: number): ConsultSuggestion => ({ action: 'add', type: '조', number: `제${n}조`, title: `조${n}`, body: '본문입니다.', parent: '', parentLabel: '', reason: '' });

    it('제안이 3개 이상이면 카드 아래에도 있고, 하나 넣으면 개수가 준다', async () => {
        callFn.mockResolvedValueOnce(answer({ suggestions: [add(3), add(4), add(5)], citations: [] })).mockResolvedValueOnce({ articleId: 'N3', draftHash: 'h2', changed: true });
        renderPanel();
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '빠진 조항이나 꼭 넣어야 할 내용이 있나요?' })));
        expect(screen.getAllByRole('button', { name: '남은 제안 3개 모두 넣기' })).toHaveLength(2);
        expect(screen.getByText(/하나씩 넣거나 한 번에 넣을 수 있어요/)).toBeTruthy();
        await act(async () => fireEvent.click(screen.getAllByRole('button', { name: '초안에 넣기' })[0]!));
        expect(screen.getAllByRole('button', { name: '남은 제안 2개 모두 넣기' })).toHaveLength(2);
    });
});

describe('장 채우기 단추 이름(2026-11-16)', () => {
    it('번호와 제목이 같으면 한 번만 — 부칙 부칙 채우기가 아니라 부칙 채우기', () => {
        renderPanel({ rows: [row('c9', '장', '부칙', '부칙', ''), row('a9', '조', '제1조', '시행일', '', 'c9')] });
        expect(screen.getByRole('button', { name: '부칙 채우기' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: '부칙 부칙 채우기' })).toBeNull();
    });
});
