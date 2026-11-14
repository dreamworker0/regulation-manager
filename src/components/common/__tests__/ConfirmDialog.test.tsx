// @vitest-environment jsdom
/**
 * 확인 모달 — 브라우저 확인 창 대신 (2026-11-14)
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ConfirmHost, confirmDialog } from '../ConfirmDialog';

beforeAll(() => {
    // jsdom에는 <dialog>의 showModal·close가 없다
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    proto.showModal ??= function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
    };
    proto.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open');
    };
});
afterEach(cleanup);

describe('confirmDialog', () => {
    it('제목·설명·버튼을 보여 주고, 확인은 true', async () => {
        render(<ConfirmHost />);
        let p!: Promise<boolean>;
        act(() => {
            p = confirmDialog({ title: '이 의견을 삭제할까요?', body: '되돌릴 수 없습니다.', confirmLabel: '삭제', danger: true });
        });
        expect(screen.getByRole('heading', { name: '이 의견을 삭제할까요?' })).toBeTruthy();
        expect(screen.getByText('되돌릴 수 없습니다.')).toBeTruthy();
        act(() => fireEvent.click(screen.getByRole('button', { name: '삭제' })));
        await expect(p).resolves.toBe(true);
        expect(screen.queryByRole('heading')).toBeNull();
    });

    it('취소는 false, 열려 있을 때 또 부르면 앞의 요청은 false', async () => {
        render(<ConfirmHost />);
        let first!: Promise<boolean>;
        let second!: Promise<boolean>;
        act(() => {
            first = confirmDialog({ title: '첫 번째' });
        });
        act(() => {
            second = confirmDialog({ title: '두 번째' });
        });
        await expect(first).resolves.toBe(false);
        expect(screen.getByRole('heading', { name: '두 번째' })).toBeTruthy();
        act(() => fireEvent.click(screen.getByRole('button', { name: '취소' })));
        await expect(second).resolves.toBe(false);
    });
});
