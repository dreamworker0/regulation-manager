// @vitest-environment jsdom
/**
 * 본문 조문 옆 법령 대조 표시 (2026-11-15)
 *  - 버튼 글에 단계(확인 필요 등)와 법령 이름 — 색만으로 구분하지 않는다
 *  - 누르면 짚은 내용·법령 원문이 그 자리에서 펼쳐지고, 다시 누르기·닫기·Esc로 닫힌다
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LawMarkedArticle } from '../LawMark';

afterEach(cleanup);

const mark = {
    level: 'check' as const,
    laws: [
        { key: 'L54', name: '근로기준법', label: '제54조(휴게)', url: 'https://law.example/54', text: '① 8시간이면 1시간 이상 휴게', effective: '2021-11-19' },
        { key: 'L50', name: '근로기준법', label: '제50조(근로시간)', url: 'https://law.example/50', text: '① 1주 40시간' },
    ],
    findings: [{ level: 'check' as const, regulation: '휴게 1시간', lawRule: '8시간이면 1시간', reason: '연장근로 때 휴게가 적혀 있지 않음', law: { key: 'L54', name: '근로기준법', label: '제54조(휴게)', url: '' } }],
};

describe('LawMarkedArticle', () => {
    it('단계·법령을 글로 보이고, 눌러서 자세히 본 뒤 닫는다', () => {
        render(
            <LawMarkedArticle mark={mark}>
                <p>② 휴게시간은 낮 12시부터 1시까지로 한다.</p>
            </LawMarkedArticle>,
        );
        expect(screen.getByText('② 휴게시간은 낮 12시부터 1시까지로 한다.')).toBeTruthy();
        const btn = screen.getByRole('button', { name: /확인 필요 · 근로기준법 제54조\(휴게\) 외 1/ });
        expect(btn.getAttribute('title')).toContain('연장근로 때 휴게가 적혀 있지 않음');
        expect(screen.queryByRole('region')).toBeNull();

        fireEvent.click(btn);
        const panel = screen.getByRole('region', { name: /법령 대조/ });
        expect(panel.textContent).toContain('연장근로 때 휴게가 적혀 있지 않음');
        expect(panel.textContent).toContain('8시간이면 1시간 이상 휴게');
        expect(panel.textContent).toContain('1주 40시간');
        expect(panel.textContent).toContain('시행 2021-11-19');

        fireEvent.keyDown(panel, { key: 'Escape' });
        expect(screen.queryByRole('region')).toBeNull();
        fireEvent.click(btn);
        fireEvent.click(screen.getByRole('button', { name: '닫기' }));
        expect(screen.queryByRole('region')).toBeNull();
    });
});
