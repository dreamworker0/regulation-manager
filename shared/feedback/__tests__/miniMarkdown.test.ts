/**
 * 의견 질문·답변용 작은 마크다운 해석기 (2026-12-10)
 * 운영자 화면과 답변 메일이 모두 이 해석을 쓰므로 규칙을 여기서 고정한다.
 */
import { describe, expect, it } from 'vitest';
import { markdownToPlainText, parseInline, parseMarkdown, renderMarkdownEmailHtml } from '../miniMarkdown';

describe('parseInline', () => {
    it('굵게·기울임·코드·링크를 읽는다', () => {
        expect(parseInline('**굵게** *기울임* `코드` [안내](https://a.kr)')).toEqual([
            { type: 'strong', children: [{ type: 'text', text: '굵게' }] },
            { type: 'text', text: ' ' },
            { type: 'em', children: [{ type: 'text', text: '기울임' }] },
            { type: 'text', text: ' ' },
            { type: 'code', text: '코드' },
            { type: 'text', text: ' ' },
            { type: 'link', href: 'https://a.kr', children: [{ type: 'text', text: '안내' }] },
        ]);
    });

    it('맨 주소를 링크로 만들고 끝의 문장부호는 뺀다', () => {
        expect(parseInline('주소는 https://a.kr/x. 입니다')).toEqual([
            { type: 'text', text: '주소는 ' },
            { type: 'link', href: 'https://a.kr/x', children: [{ type: 'text', text: 'https://a.kr/x' }] },
            { type: 'text', text: '. 입니다' },
        ]);
    });

    it('주소 바로 뒤의 굵게 기호는 주소에 넣지 않는다', () => {
        expect(parseInline('https://a.kr**굵게**')).toEqual([
            { type: 'link', href: 'https://a.kr', children: [{ type: 'text', text: 'https://a.kr' }] },
            { type: 'strong', children: [{ type: 'text', text: '굵게' }] },
        ]);
    });

    it('mailto 링크는 허용한다', () => {
        expect(parseInline('[메일](mailto:a@b.kr)')).toEqual([{ type: 'link', href: 'mailto:a@b.kr', children: [{ type: 'text', text: '메일' }] }]);
    });

    it('javascript:·data: 주소는 링크로 만들지 않는다', () => {
        for (const src of ['[누르기](javascript:alert(1))', '[그림](data:text/html,x)']) {
            const nodes = parseInline(src);
            expect(nodes.some((n) => n.type === 'link')).toBe(false);
        }
    });

    it('짝이 없는 별표·공백 붙은 별표는 글자 그대로', () => {
        expect(parseInline('2 * 3 = 6, **미완')).toEqual([{ type: 'text', text: '2 * 3 = 6, **미완' }]);
    });

    it('코드 안의 기호는 서식으로 읽지 않는다', () => {
        expect(parseInline('`**a**`')).toEqual([{ type: 'code', text: '**a**' }]);
    });

    it('굵게 안의 링크도 읽는다', () => {
        expect(parseInline('**https://a.kr 참고**')).toEqual([
            {
                type: 'strong',
                children: [
                    { type: 'link', href: 'https://a.kr', children: [{ type: 'text', text: 'https://a.kr' }] },
                    { type: 'text', text: ' 참고' },
                ],
            },
        ]);
    });
});

describe('parseMarkdown', () => {
    it('문단 안의 줄바꿈을 살린다 — 지금까지 의견·답변이 줄바꿈 그대로 보였다', () => {
        expect(parseMarkdown(['첫 줄', '둘째 줄', '', '새 문단'].join('\n'))).toEqual([
            { type: 'paragraph', lines: [[{ type: 'text', text: '첫 줄' }], [{ type: 'text', text: '둘째 줄' }]] },
            { type: 'paragraph', lines: [[{ type: 'text', text: '새 문단' }]] },
        ]);
    });

    it('제목(1~3)·목록·번호 목록(시작 번호 유지)·인용·구분선을 읽는다', () => {
        const blocks = parseMarkdown(['# 안내', '### 작은 제목', '- 하나', '* 둘', '', '3. 셋', '4) 넷', '> 인용', '---'].join('\n'));
        expect(blocks.map((b) => b.type)).toEqual(['heading', 'heading', 'list', 'list', 'quote', 'hr']);
        expect(blocks[1]).toMatchObject({ level: 3 });
        expect(blocks[2]).toMatchObject({ ordered: false, items: [[{ text: '하나' }], [{ text: '둘' }]] });
        expect(blocks[3]).toMatchObject({ ordered: true, start: 3 });
    });

    it('#### 이상은 제목이 아니다(지원은 1~3)', () => {
        expect(parseMarkdown('#### 넷')[0]?.type).toBe('paragraph');
    });

    it('줄 앞 굵게(**)는 목록이 아니다', () => {
        expect(parseMarkdown('**중요** 내용')[0]?.type).toBe('paragraph');
    });

    it('표·HTML은 해석하지 않고 글자로 둔다', () => {
        const blocks = parseMarkdown(['| a | b |', '<b>굵게</b>'].join('\n'));
        expect(blocks).toEqual([{ type: 'paragraph', lines: [[{ type: 'text', text: '| a | b |' }], [{ type: 'text', text: '<b>굵게</b>' }]] }]);
    });

    it('윈도우 줄바꿈(CRLF)도 같은 결과', () => {
        expect(parseMarkdown('가\r\n나')).toEqual(parseMarkdown('가\n나'));
    });

    it('빈 글은 빈 목록', () => {
        expect(parseMarkdown('')).toEqual([]);
    });
});

describe('markdownToPlainText', () => {
    it('기호를 걷고 목록은 •·번호(시작 번호부터)로 남긴다', () => {
        expect(markdownToPlainText(['# 제목', '**굵게** [안내](https://a.kr)', '- 하나', '', '3. 셋째', '4. 넷째'].join('\n')))
            .toBe(['제목', '굵게 안내', '• 하나', '3. 셋째', '4. 넷째'].join('\n'));
    });

    it('맨 주소는 주소 그대로 남는다', () => {
        expect(markdownToPlainText('https://a.kr 참고')).toBe('https://a.kr 참고');
    });
});

describe('renderMarkdownEmailHtml', () => {
    it('서식을 HTML로, 글자는 이스케이프해서 넣는다', () => {
        const html = renderMarkdownEmailHtml(['**<b>굵게</b>**', '- <script>x</script>'].join('\n'));
        expect(html).toContain('<strong>&lt;b&gt;굵게&lt;/b&gt;</strong>');
        expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
        expect(html).not.toContain('<script>');
        expect(html).toContain('<ul');
    });

    it('링크 주소의 따옴표도 이스케이프하고 새 창 속성을 붙인다', () => {
        const html = renderMarkdownEmailHtml('[a](https://a.kr/?q="x")');
        expect(html).toContain('href="https://a.kr/?q=&quot;x&quot;"');
        expect(html).toContain('target="_blank" rel="noopener noreferrer"');
    });

    it('번호 목록은 시작 번호를 지킨다', () => {
        expect(renderMarkdownEmailHtml('1. 가')).toMatch(/^<ol style/);
        expect(renderMarkdownEmailHtml('5. 가')).toContain('<ol start="5"');
    });
});

describe('느린 입력 막기 (2026-12-13 보안 점검)', () => {
    // 닫히지 않은 기호와 코드가 섞인 5,000자 의견 하나가 예전에는 4초 넘게 걸렸다(누구나 의견을 보낼 수 있다)
    it.each([
        ['굵게·링크 기호 + 코드', '**a [a `x` '],
        ['링크 기호 + 코드', '[a `x` '],
        ['굵게 기호 + 코드', '**a `x` '],
        ['기울임 기호 + 코드', '*a `x` '],
    ])('%s 5,000자도 금방 끝난다', (_label, unit) => {
        const text = unit.repeat(Math.ceil(5000 / unit.length)).slice(0, 5000);
        const t = performance.now();
        parseMarkdown(text);
        expect(performance.now() - t).toBeLessThan(1000);
    });

    it('찾은 결과를 재사용해도 해석은 같다 — 기호가 섞인 줄', () => {
        expect(parseInline('`a` **b** *c* [d](https://e.kr) *f*')).toEqual([
            { type: 'code', text: 'a' },
            { type: 'text', text: ' ' },
            { type: 'strong', children: [{ type: 'text', text: 'b' }] },
            { type: 'text', text: ' ' },
            { type: 'em', children: [{ type: 'text', text: 'c' }] },
            { type: 'text', text: ' ' },
            { type: 'link', href: 'https://e.kr', children: [{ type: 'text', text: 'd' }] },
            { type: 'text', text: ' ' },
            { type: 'em', children: [{ type: 'text', text: 'f' }] },
        ]);
        // 굵게 바로 뒤의 기울임 — 줄 처음처럼 본다(예전과 같다)
        expect(parseInline('**a***b*')).toEqual([
            { type: 'strong', children: [{ type: 'text', text: 'a' }] },
            { type: 'em', children: [{ type: 'text', text: 'b' }] },
        ]);
    });
});
