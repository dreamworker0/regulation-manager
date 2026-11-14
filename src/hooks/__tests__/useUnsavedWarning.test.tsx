// @vitest-environment jsdom
/**
 * 저장하지 않은 입력 보호 — 실제 데이터 라우터(createMemoryRouter)로 이동을 시험한다(2026-11-15).
 *  - 링크 이동·코드의 navigate()·뒤로 가기 모두 확인 모달을 띄운다
 *  - 취소하면 화면과 입력이 그대로, '버리고 이동'이면 이동한다
 *  - 같은 화면의 #이동은 막지 않고, 저장해서 입력이 없어지면 경고도 풀린다
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, Link, RouterProvider, useNavigate } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ConfirmHost } from '../../components/common/ConfirmDialog';
import { isLeaving, useUnsavedWarning } from '../useUnsavedWarning';

beforeAll(() => {
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    proto.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    proto.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
});
afterEach(cleanup);

function Editor() {
    const [text, setText] = useState('');
    useUnsavedWarning(text !== '');
    const navigate = useNavigate();
    return (
        <div>
            <label>
                본문
                <input value={text} onChange={(e) => setText(e.target.value)} />
            </label>
            <button type="button" onClick={() => setText('')}>
                저장
            </button>
            <button type="button" onClick={() => navigate('/other')}>
                코드로 이동
            </button>
            <Link to="/other">다른 화면</Link>
            <Link to="#f-body">본문으로</Link>
        </div>
    );
}

function setup() {
    const router = createMemoryRouter(
        [
            { path: '/start', element: <p>시작 화면</p> },
            { path: '/edit', element: <Editor /> },
            { path: '/other', element: <p>다른 화면입니다</p> },
        ],
        { initialEntries: ['/start', '/edit'], initialIndex: 1 },
    );
    render(
        <>
            <RouterProvider router={router} />
            <ConfirmHost />
        </>,
    );
    const type = (v: string) => fireEvent.change(screen.getByLabelText('본문'), { target: { value: v } });
    const settle = () => act(async () => {});
    return { router, type, settle };
}

describe('isLeaving', () => {
    it('경로·조건이 바뀌면 떠나는 것, #만 바뀌면 아니다', () => {
        expect(isLeaving({ pathname: '/a', search: '' }, { pathname: '/b', search: '' })).toBe(true);
        expect(isLeaving({ pathname: '/a', search: '' }, { pathname: '/a', search: '?x=1' })).toBe(true);
        expect(isLeaving({ pathname: '/a', search: '' }, { pathname: '/a', search: '' })).toBe(false);
    });
});

describe('useUnsavedWarning — 실제 라우터 이동', () => {
    it('링크 이동: 취소하면 화면·입력이 그대로, 버리고 이동하면 이동한다', async () => {
        const { router, type, settle } = setup();
        type('고치던 내용');
        fireEvent.click(screen.getByText('다른 화면'));
        await settle();
        expect(screen.getByRole('heading', { name: '저장하지 않은 내용을 버리고 이동할까요?' })).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: '취소' }));
        await settle();
        expect(router.state.location.pathname).toBe('/edit');
        expect((screen.getByLabelText('본문') as HTMLInputElement).value).toBe('고치던 내용');

        fireEvent.click(screen.getByText('다른 화면'));
        await settle();
        fireEvent.click(screen.getByRole('button', { name: '버리고 이동' }));
        await settle();
        expect(router.state.location.pathname).toBe('/other');
        expect(screen.getByText('다른 화면입니다')).toBeTruthy();
    });

    it('코드의 navigate()도 막는다', async () => {
        const { router, type, settle } = setup();
        type('고치던 내용');
        fireEvent.click(screen.getByRole('button', { name: '코드로 이동' }));
        await settle();
        expect(screen.getByRole('heading', { name: '저장하지 않은 내용을 버리고 이동할까요?' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: '취소' }));
        await settle();
        expect(router.state.location.pathname).toBe('/edit');
    });

    it('브라우저 뒤로 가기도 막는다', async () => {
        const { router, type, settle } = setup();
        type('고치던 내용');
        await act(async () => {
            void router.navigate(-1);
        });
        await settle();
        expect(screen.getByRole('heading', { name: '저장하지 않은 내용을 버리고 이동할까요?' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: '취소' }));
        await settle();
        expect(router.state.location.pathname).toBe('/edit');
        expect((screen.getByLabelText('본문') as HTMLInputElement).value).toBe('고치던 내용');
    });

    it('같은 화면의 #이동은 막지 않고, 저장해 입력이 없어지면 경고가 풀린다', async () => {
        const { router, type, settle } = setup();
        type('고치던 내용');
        fireEvent.click(screen.getByText('본문으로'));
        await settle();
        expect(screen.queryByRole('heading', { name: '저장하지 않은 내용을 버리고 이동할까요?' })).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: '저장' }));
        fireEvent.click(screen.getByText('다른 화면'));
        await settle();
        expect(screen.queryByRole('heading', { name: '저장하지 않은 내용을 버리고 이동할까요?' })).toBeNull();
        expect(router.state.location.pathname).toBe('/other');
    });
});
