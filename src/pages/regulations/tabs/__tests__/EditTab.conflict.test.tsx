// @vitest-environment jsdom
/**
 * 편집 충돌 — 다른 화면에서 초안이 바뀌어도 내 입력을 지키고, 비교·복사·이어서 저장을 할 수 있다(2026-11-15).
 * 실제 데이터 라우터 안에서 그린다(useUnsavedWarning이 useBlocker를 쓴다).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Article } from '../../../../../shared/regulation';

const art = (id: string, number: string, title: string, body: string): Article => ({ id, order: 10, type: '조', number, title, body, note: '', parent: '' });
const DRAFTS: Record<string, Article[]> = {
    h1: [art('a1', '제1조', '목적', '처음 본문')],
    h2: [art('a1', '제1조', '목적', '다른 사람이 고친 본문')],
};
const callFn = vi.fn();
const copied: string[] = [];
vi.mock('../../../../lib/regulationData', () => ({ loadDraft: async (_o: string, reg: { draftHash: string }) => DRAFTS[reg.draftHash] }));
vi.mock('../../../../lib/callables', () => ({
    callFn: (...a: unknown[]) => callFn(...a),
    errorMessage: (e: unknown) => String((e as Error).message),
    CallError: class extends Error {},
}));
vi.mock('../../../../lib/practice', () => ({ markPractice: () => {} }));
vi.mock('../../../../lib/orgTypes', () => ({ copyText: async (t: string) => (copied.push(t), true) }));

import EditTab from '../EditTab';
import { ConfirmHost } from '../../../../components/common/ConfirmDialog';

beforeAll(() => {
    // jsdom에는 matchMedia가 없다(폼을 열 때 좁은 화면이면 폼으로 스크롤한다)
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    proto.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    proto.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
});
afterEach(() => {
    cleanup();
    callFn.mockReset();
    copied.length = 0;
});

let ctx = { orgId: 'o1', reg: { id: 'r1', draftHash: 'h1', practice: false }, commits: [], canEdit: true, isAdmin: true };
let setShellCtx: (c: typeof ctx) => void = () => {};
/** RegulationPage 대신 — 규정 문서가 바뀌면(다른 화면의 저장) 문맥을 새로 내려 준다 */
function Shell() {
    const [c, setC] = useState(ctx);
    setShellCtx = setC;
    return <Outlet context={c} />;
}

function setup() {
    const router = createMemoryRouter([{ path: '/', element: <Shell />, children: [{ index: true, element: <EditTab /> }] }]);
    render(
        <>
            <RouterProvider router={router} />
            <ConfirmHost />
        </>,
    );
    /** 다른 화면에서 초안이 바뀜 — 규정 문서의 draftHash가 바뀐다 */
    const changeElsewhere = () => act(() => setShellCtx({ ...ctx, reg: { ...ctx.reg, draftHash: 'h2' } }));
    return { changeElsewhere };
}

describe('EditTab 충돌', () => {
    it('다른 화면에서 바뀌어도 내 입력은 남고, 비교·복사·내 입력으로 이어서 저장할 수 있다', async () => {
        ctx = { ...ctx, reg: { ...ctx.reg, draftHash: 'h1' } };
        const { changeElsewhere } = setup();
        fireEvent.click(await screen.findByText('제1조(목적)'));
        const body = (await screen.findByLabelText('본문')) as HTMLTextAreaElement;
        fireEvent.change(body, { target: { value: '내가 고친 본문' } });

        changeElsewhere();
        await screen.findByText('다른 화면에서 초안이 바뀌었습니다');
        expect((screen.getByLabelText('본문') as HTMLTextAreaElement).value).toBe('내가 고친 본문');

        // 최신 내용과 비교
        fireEvent.click(screen.getByText('최신 내용과 비교'));
        expect(screen.getByText('다른 사람이 고친 본문')).toBeTruthy();

        // 내 입력 복사
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '내 입력 복사' })));
        expect(copied[0]).toContain('내가 고친 본문');

        // 내 입력으로 이어서 저장 → 최신 초안 기준(h2)으로 내 입력을 보낸다
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '내 입력으로 이어서 저장' })));
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '내 입력 유지' })));
        await waitFor(() => expect(screen.queryByText('다른 화면에서 초안이 바뀌었습니다')).toBeNull());
        callFn.mockResolvedValueOnce({ articleId: 'a1', changed: true });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '초안 저장' })));
        expect(callFn).toHaveBeenCalledWith('saveDraftArticle', expect.objectContaining({ expectedHash: 'h2', article: expect.objectContaining({ id: 'a1', body: '내가 고친 본문' }) }));
    });

    it('최신 내용 다시 불러오기는 내 입력을 버리기 전에 묻고, 취소하면 그대로 둔다', async () => {
        ctx = { ...ctx, reg: { ...ctx.reg, draftHash: 'h1' } };
        const { changeElsewhere } = setup();
        fireEvent.click(await screen.findByText('제1조(목적)'));
        fireEvent.change(await screen.findByLabelText('본문'), { target: { value: '내가 고친 본문' } });
        changeElsewhere();
        await screen.findByText('다른 화면에서 초안이 바뀌었습니다');

        await act(async () => fireEvent.click(screen.getByRole('button', { name: '최신 내용 다시 불러오기' })));
        expect(screen.getByRole('heading', { name: '내 입력을 버리고 최신 내용을 불러올까요?' })).toBeTruthy();
        await act(async () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '취소' })));
        expect((screen.getByLabelText('본문') as HTMLTextAreaElement).value).toBe('내가 고친 본문');
    });
});

// 2026-11-15 목록 줄 메뉴 — ⋯ 또는 마우스 오른쪽 버튼으로 그 줄에서 바로 하위 추가·다음 추가·삭제
describe('EditTab 목록 줄 메뉴', () => {
    it('오른쪽 버튼으로 메뉴를 열어 다음 조 추가, ⋯로 열어 Esc로 닫기', async () => {
        ctx = { ...ctx, reg: { ...ctx.reg, draftHash: 'h1' } };
        setup();
        const rowBtn = await screen.findByText('제1조(목적)');
        fireEvent.contextMenu(rowBtn);
        const menuBtn = screen.getByRole('button', { name: '제1조(목적) 메뉴' });
        expect(menuBtn.getAttribute('aria-expanded')).toBe('true');
        // 조는 하위 항을 둘 수 있다
        expect(screen.getByRole('button', { name: '+ 하위 항 추가' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: '+ 다음 조 추가' }));
        await screen.findByRole('heading', { name: '새 조항' });
        expect((screen.getByLabelText('구분') as HTMLSelectElement).value).toBe('조');
        expect(menuBtn.getAttribute('aria-expanded')).toBe('false');

        fireEvent.click(menuBtn);
        expect(menuBtn.getAttribute('aria-expanded')).toBe('true');
        fireEvent.keyDown(window, { key: 'Escape' });
        await waitFor(() => expect(menuBtn.getAttribute('aria-expanded')).toBe('false'));
    });

    it('메뉴의 초안에서 삭제는 그 줄의 조문을 지운다(묻고 나서)', async () => {
        ctx = { ...ctx, reg: { ...ctx.reg, draftHash: 'h1' } };
        callFn.mockResolvedValue({});
        setup();
        fireEvent.click(await screen.findByRole('button', { name: '제1조(목적) 메뉴' }));
        fireEvent.click(screen.getByRole('button', { name: '초안에서 삭제' }));
        expect(await screen.findByRole('heading', { name: "'제1조(목적)'을(를) 초안에서 삭제할까요?" })).toBeTruthy();
        await act(async () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' })));
        await waitFor(() => expect(callFn).toHaveBeenCalledWith('deleteDraftArticle', { orgId: 'o1', regId: 'r1', articleId: 'a1', expectedHash: 'h1' }));
    });
});
