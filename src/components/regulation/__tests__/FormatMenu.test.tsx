// @vitest-environment jsdom
/**
 * [저장·인쇄 ▾] 버튼 하나 모드 (2026-11-15 규정 보기 화면 정리)
 *  - menuLabel이 있으면 기본 형식 버튼 없이 목록만 여는 버튼 하나
 *  - 고르면 그 형식의 run()을 부르고 onSaved에 key를 알린다(인쇄는 'print')
 *  - menuLabel이 없으면 예전처럼 [HWPX 저장 | ▾] 두 버튼(신구대비)
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FormatMenu } from '../FormatMenu';

afterEach(cleanup);

const items = (print: () => void, hwpx: () => void) => [
    { key: 'print', label: '인쇄·PDF', hint: '인쇄하거나 PDF로 저장', run: async () => print() },
    { key: 'hwpx', label: 'HWPX', hint: '한글 문서', run: async () => hwpx() },
];

describe('FormatMenu', () => {
    it('menuLabel이면 버튼 하나로 목록을 열고, 고른 형식을 실행한다', async () => {
        const print = vi.fn();
        const hwpx = vi.fn();
        const onSaved = vi.fn();
        render(<FormatMenu items={items(print, hwpx)} primaryLabel="HWPX 저장" menuLabel="저장·인쇄" onError={() => undefined} onSaved={onSaved} />);

        expect(screen.queryByRole('button', { name: 'HWPX 저장' })).toBeNull();
        const toggle = screen.getByRole('button', { name: /저장·인쇄/ });
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(toggle);
        expect(toggle.getAttribute('aria-expanded')).toBe('true');

        const options = screen.getAllByRole('listitem').map((li) => li.textContent);
        expect(options[0]).toContain('인쇄·PDF');
        await act(async () => fireEvent.click(screen.getByRole('button', { name: /인쇄·PDF/ })));
        expect(print).toHaveBeenCalledOnce();
        expect(hwpx).not.toHaveBeenCalled();
        expect(onSaved).toHaveBeenCalledWith('print');
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
    });

    it('menuLabel이 없으면 [기본 형식 | ▾] 두 버튼', async () => {
        const hwpx = vi.fn();
        render(<FormatMenu items={items(() => undefined, hwpx).slice(1)} primaryLabel="HWPX 저장" onError={() => undefined} />);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'HWPX 저장' })));
        expect(hwpx).toHaveBeenCalledOnce();
        expect(screen.getByRole('button', { name: '다른 형식으로 저장' })).toBeTruthy();
    });
});
