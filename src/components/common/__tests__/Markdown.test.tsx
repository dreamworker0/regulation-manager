// @vitest-environment jsdom
/**
 * 의견 질문·답변 표시(MarkdownText)와 운영자 답변 칸(MarkdownEditor) (2026-12-10)
 * 서식은 살리고, 글 안의 HTML은 실행하지 않는다. 서식 단추·단축키·미리보기·글자 수 제한.
 */
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MarkdownText } from '../MarkdownText';
import { MarkdownEditor } from '../MarkdownEditor';

afterEach(cleanup);

describe('MarkdownText', () => {
    it('굵게·목록·번호 목록·링크를 그린다', () => {
        const { container } = render(<MarkdownText text={['**중요**', '- 하나', '- 둘', '', '3. 셋', '', '[안내](https://a.kr)'].join('\n')} />);
        expect(container.querySelector('strong')?.textContent).toBe('중요');
        expect(container.querySelectorAll('ul li')).toHaveLength(2);
        expect(container.querySelector('ol')?.getAttribute('start')).toBe('3');
        const link = screen.getByRole('link', { name: '안내' });
        expect(link.getAttribute('href')).toBe('https://a.kr');
        expect(link.getAttribute('target')).toBe('_blank');
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('글 안의 HTML은 글자로만 보인다', () => {
        const { container } = render(<MarkdownText text={'<img src=x onerror="alert(1)"> <script>alert(1)</script>'} />);
        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('script')).toBeNull();
        expect(container.textContent).toContain('<img src=x');
    });

    it('javascript: 링크는 링크로 그리지 않는다', () => {
        render(<MarkdownText text="[누르기](javascript:alert(1))" />);
        expect(screen.queryByRole('link')).toBeNull();
    });
});

function Harness({ initial = '', maxLength }: { initial?: string; maxLength?: number }) {
    const [value, setValue] = useState(initial);
    return (
        <>
            <label htmlFor="ed">답변</label>
            <MarkdownEditor id="ed" value={value} onChange={setValue} maxLength={maxLength} describedBy="count" />
            <span id="count">{value.length}자</span>
        </>
    );
}

const textarea = () => screen.getByLabelText('답변') as HTMLTextAreaElement;

describe('MarkdownEditor', () => {
    it('단추 줄은 서식 toolbar, 도움말은 aria-describedby로 이어진다', () => {
        render(<Harness />);
        expect(screen.getByRole('toolbar', { name: '서식' })).toBeTruthy();
        const ids = textarea().getAttribute('aria-describedby')!.split(' ');
        expect(ids).toContain('count');
        expect(document.getElementById(ids[0] ?? '')?.textContent).toContain('굵게');
        expect(screen.getByRole('button', { name: '쓰기' }).getAttribute('aria-pressed')).toBe('true');
    });

    it('글자를 고르고 [굵게]를 누르면 감싸고, 그 글자를 계속 선택해 둔다', () => {
        render(<Harness initial="반영했습니다" />);
        const el = textarea();
        el.setSelectionRange(0, 2);
        fireEvent.click(screen.getByRole('button', { name: /굵게/ }));
        expect(el.value).toBe('**반영**했습니다');
        expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('반영');
    });

    it('단추를 눌러도 입력 칸의 선택이 풀리지 않게 mousedown 기본 동작을 막는다', () => {
        render(<Harness />);
        const notPrevented = fireEvent.mouseDown(screen.getByRole('button', { name: /기울임/ }));
        expect(notPrevented).toBe(false);
    });

    it('[목록]은 커서가 있는 줄 앞에 기호를 붙인다', () => {
        render(<Harness initial="첫째" />);
        textarea().setSelectionRange(0, 0);
        fireEvent.click(screen.getByRole('button', { name: '목록' }));
        expect(textarea().value).toBe('- 첫째');
    });

    it('Ctrl+B·Ctrl+K 단축키', () => {
        render(<Harness initial="가나" />);
        const el = textarea();
        el.setSelectionRange(0, 2);
        fireEvent.keyDown(el, { key: 'b', ctrlKey: true });
        expect(el.value).toBe('**가나**');
        el.setSelectionRange(el.value.length, el.value.length);
        fireEvent.keyDown(el, { key: 'k', ctrlKey: true });
        expect(el.value).toBe('**가나**[링크 글자](https://)');
    });

    it('글자 수 제한을 넘기는 서식은 넣지 않고 알린다', () => {
        render(<Harness initial="가나다" maxLength={5} />);
        const el = textarea();
        el.setSelectionRange(0, 3);
        fireEvent.click(screen.getByRole('button', { name: /굵게/ }));
        expect(el.value).toBe('가나다');
        expect(screen.getByText('5자를 넘게 되어 서식을 넣지 않았습니다.')).toBeTruthy();
    });

    it('[미리보기]는 표시 컴포넌트로 그리고 단추 줄이 숨는다, [쓰기]로 돌아오면 글이 그대로다', () => {
        render(<Harness initial={'**중요**\n- 하나'} />);
        fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
        expect(screen.getByText('중요').tagName).toBe('STRONG');
        expect(screen.queryByRole('toolbar')).toBeNull();
        expect(screen.queryByLabelText('답변')).toBeNull();
        expect(screen.getByRole('button', { name: '미리보기' }).getAttribute('aria-pressed')).toBe('true');

        fireEvent.click(screen.getByRole('button', { name: '쓰기' }));
        expect(textarea().value).toBe('**중요**\n- 하나');
    });

    it('빈 글을 미리 보면 안내가 뜬다', () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
        expect(screen.getByText('미리 볼 내용이 없습니다.')).toBeTruthy();
    });
});
