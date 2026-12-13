/**
 * 작은 마크다운 해석기 — 의견(문의·건의) 질문·답변 표시용 (2026-12-10, 차량운행일지 #688에서 옮김)
 *
 * 운영자 화면(웹)과 답변 메일(Cloud Functions)이 **같은 해석**을 쓰도록 여기 하나만 둔다.
 * 따로 해석하면 화면에서는 목록인데 메일에서는 별표가 보이는 식으로 어긋난다.
 *
 * 외부 라이브러리(react-markdown 등)를 쓰지 않는 이유: 필요한 문법이 몇 가지뿐이고,
 * 서버 메일 쪽에도 같은 것을 따로 들여야 한다.
 *
 * 지원: 문단·줄바꿈 / # 제목(1~3) / -·*·+ 목록 / 1. 번호 목록(시작 번호 유지) / > 인용 / --- 구분선 /
 *       **굵게** / *기울임* / `코드` / [글자](주소) / 맨 주소 자동 링크
 * 지원하지 않음: 표·이미지·HTML·각주.
 *
 * **HTML은 해석하지 않는다.** 결과는 문자열이 아니라 구조(AST)이고, 그리는 쪽이 글자를 글자로만
 * 넣는다(React는 자동 이스케이프, 메일은 renderMarkdownEmailHtml이 이스케이프). 사용자가 쓴 질문을
 * 그대로 그려도 스크립트가 끼어들 수 없다. 링크는 http·https·mailto만 링크로 만든다.
 *
 * Firebase·DOM 의존 없음 — 웹(Vite)과 함수(commonjs) 빌드가 함께 읽는다.
 */

export type MdInline =
    | { type: 'text'; text: string }
    | { type: 'strong'; children: MdInline[] }
    | { type: 'em'; children: MdInline[] }
    | { type: 'code'; text: string }
    | { type: 'link'; href: string; children: MdInline[] };

export type MdBlock =
    | { type: 'paragraph'; lines: MdInline[][] }
    | { type: 'heading'; level: 1 | 2 | 3; children: MdInline[] }
    | { type: 'list'; ordered: boolean; start: number; items: MdInline[][] }
    | { type: 'quote'; lines: MdInline[][] }
    | { type: 'hr' };

const HEADING_RE = /^(#{1,3})\s+(.*)$/;
const BULLET_RE = /^\s*[-*+]\s+(.*)$/;
const ORDERED_RE = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;
const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;

/** 링크로 만들어도 되는 주소인가 — javascript: 같은 것은 글자로 남긴다 */
export function isSafeHref(href: string): boolean {
    return /^(https?:\/\/|mailto:)/i.test(href.trim());
}

// ── 인라인 ──

interface InlineMatch {
    index: number;
    length: number;
    node: MdInline;
}

/**
 * 맨 주소 — 끝에 붙은 문장부호(.,)!?)는 주소에서 뺀다.
 * 별표(*)도 주소에 넣지 않는다 — 'https://a.kr**굵게**'에서 굵게 기호까지 주소로 먹히던 것을 막는다(2026-12-10).
 */
const URL_RE = /https?:\/\/[^\s<>"'`*]+[^\s<>"'`*.,;:!?)\]]/;

/** 정규식 묶음 값 — 맞은 묶음은 언제나 있지만 타입(noUncheckedIndexedAccess)을 위해 빈 글자로 받는다 */
const group = (m: RegExpExecArray, i: number): string => m[i] ?? '';

/**
 * 인라인 규칙 — 위에 적은 순서가 같은 자리에서 이기는 순서다(코드 → 링크 → 굵게 → 기울임 → 주소).
 * find는 남은 글자(rest)에서 가장 앞의 것을 찾고, index는 rest 기준이다.
 */
interface InlineRule {
    /**
     * 앞 글자에 기대지 않는 규칙인가. 그렇다면 긴 글에서 찾은 결과가 그 뒷부분(rest)에서도 그대로 맞으므로
     * 다시 찾지 않고 재사용한다 — 못 찾았으면 뒤에서도 못 찾고, 찾은 자리가 아직 남아 있으면 그 자리가 여전히 가장 앞이다.
     * 기울임은 '줄 처음(^) 또는 별표 아닌 글자' 뒤를 보므로 rest가 바뀌면 다시 찾는다.
     */
    reusable: boolean;
    find(rest: string): InlineMatch | null;
}

const INLINE_RULES: InlineRule[] = [
    {
        reusable: true,
        find(rest) {
            const code = /`([^`\n]+)`/.exec(rest);
            return code ? { index: code.index, length: code[0].length, node: { type: 'code', text: group(code, 1) } } : null;
        },
    },
    {
        reusable: true,
        find(rest) {
            const link = /\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(rest);
            if (!link) return null;
            const href = group(link, 2);
            return isSafeHref(href)
                ? { index: link.index, length: link[0].length, node: { type: 'link', href, children: parseInline(group(link, 1)) } }
                // 안전하지 않은 주소는 글자 그대로 둔다(대괄호까지) — 무엇을 적었는지는 보이게
                : { index: link.index, length: link[0].length, node: { type: 'text', text: link[0] } };
        },
    },
    {
        reusable: true,
        find(rest) {
            const strong = /\*\*(?=\S)([^\n]*?\S)\*\*/.exec(rest);
            return strong ? { index: strong.index, length: strong[0].length, node: { type: 'strong', children: parseInline(group(strong, 1)) } } : null;
        },
    },
    {
        // 기울임은 별표 하나 — 굵게(**)의 별표와 헷갈리지 않게 앞뒤가 별표가 아닌 경우만,
        // 그리고 '2 * 3'처럼 공백이 붙은 별표는 기울임이 아니다.
        reusable: false,
        find(rest) {
            const em = /(^|[^*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/.exec(rest);
            if (!em) return null;
            const lead = group(em, 1).length;
            return { index: em.index + lead, length: em[0].length - lead, node: { type: 'em', children: parseInline(group(em, 2)) } };
        },
    },
    {
        reusable: true,
        find(rest) {
            const url = URL_RE.exec(rest);
            return url ? { index: url.index, length: url[0].length, node: { type: 'link', href: url[0], children: [{ type: 'text', text: url[0] }] } } : null;
        },
    },
];

/**
 * 2026-12-13 보안 점검: 예전에는 기호 하나를 처리할 때마다 남은 글자 전체에 다섯 규칙을 다시 돌려,
 * 닫히지 않은 기호(`**`·`[`)가 많은 5,000자 의견 하나를 그리는 데 4초 넘게 걸렸다(누구나 의견을 보낼 수 있다).
 * 결과는 그대로 두고, 앞 글자에 기대지 않는 규칙의 찾은 결과를 재사용한다.
 */
export function parseInline(text: string): MdInline[] {
    const out: MdInline[] = [];
    // 규칙마다 마지막으로 찾은 결과(text 전체 기준 위치). undefined = 아직 안 찾음, null = 이 뒤로는 없음
    const cache: (InlineMatch | null | undefined)[] = INLINE_RULES.map(() => undefined);
    let pos = 0;
    while (pos < text.length) {
        const rest = text.slice(pos);
        let best: InlineMatch | null = null;
        INLINE_RULES.forEach((rule, k) => {
            let hit = cache[k];
            if (!rule.reusable || hit === undefined || (hit !== null && hit.index < pos)) {
                const m = rule.find(rest);
                hit = m ? { ...m, index: m.index + pos } : null;
                cache[k] = hit;
            }
            // 가장 앞에서 시작하는 것. 같은 자리면 먼저 적은 규칙이 이긴다
            if (hit && (!best || hit.index < best.index)) best = hit;
        });
        const m = best as InlineMatch | null;
        if (!m) {
            out.push({ type: 'text', text: rest });
            break;
        }
        if (m.index > pos) out.push({ type: 'text', text: text.slice(pos, m.index) });
        out.push(m.node);
        pos = m.index + m.length;
    }
    return out;
}

// ── 블록 ──

export function parseMarkdown(source: string): MdBlock[] {
    const lines = (source ?? '').replace(/\r\n?/g, '\n').split('\n');
    const blocks: MdBlock[] = [];
    const at = (k: number): string => lines[k] ?? '';
    let i = 0;

    while (i < lines.length) {
        const line = at(i);
        if (!line.trim()) { i++; continue; }

        if (HR_RE.test(line)) { blocks.push({ type: 'hr' }); i++; continue; }

        const h = HEADING_RE.exec(line);
        if (h) {
            blocks.push({ type: 'heading', level: group(h, 1).length as 1 | 2 | 3, children: parseInline(group(h, 2).trim()) });
            i++;
            continue;
        }

        if (QUOTE_RE.test(line)) {
            const quoted: MdInline[][] = [];
            let q: RegExpExecArray | null;
            while (i < lines.length && (q = QUOTE_RE.exec(at(i)))) {
                quoted.push(parseInline(group(q, 1)));
                i++;
            }
            blocks.push({ type: 'quote', lines: quoted });
            continue;
        }

        const bullet = BULLET_RE.exec(line);
        const ordered = ORDERED_RE.exec(line);
        if (bullet || ordered) {
            const isOrdered = !bullet;
            const re = isOrdered ? ORDERED_RE : BULLET_RE;
            const items: MdInline[][] = [];
            const start = ordered && isOrdered ? Number(group(ordered, 1)) : 1;
            let m: RegExpExecArray | null;
            while (i < lines.length && !HR_RE.test(at(i)) && (m = re.exec(at(i)))) {
                items.push(parseInline(group(m, isOrdered ? 2 : 1).trim()));
                i++;
            }
            blocks.push({ type: 'list', ordered: isOrdered, start, items });
            continue;
        }

        // 문단 — 빈 줄이나 다른 블록이 나올 때까지. 한 줄 바꿈도 줄바꿈으로 살린다
        // (지금까지 의견·답변이 줄바꿈 그대로 보였으므로, 마크다운 표준처럼 붙여 쓰면 기존 글이 뭉개진다).
        const para: MdInline[][] = [];
        while (i < lines.length && at(i).trim()
            && !HR_RE.test(at(i)) && !HEADING_RE.test(at(i)) && !QUOTE_RE.test(at(i))
            && !BULLET_RE.test(at(i)) && !ORDERED_RE.test(at(i))) {
            para.push(parseInline(at(i)));
            i++;
        }
        blocks.push({ type: 'paragraph', lines: para });
    }
    return blocks;
}

// ── 글자만 (목록 요약·푸시 미리보기 같은 한 줄 표시용) ──

function inlineText(nodes: MdInline[]): string {
    return nodes.map((n) => {
        switch (n.type) {
            case 'text': return n.text;
            case 'code': return n.text;
            case 'link': {
                const label = inlineText(n.children);
                return label === n.href ? n.href : label;
            }
            default: return inlineText(n.children);
        }
    }).join('');
}

/**
 * 기호를 걷어낸 글자 — 줄 구분은 유지한다(목록은 '• ', 번호 목록은 '3. ').
 * 링크는 글자만 남기고 주소는 버리므로, 주소가 꼭 필요한 곳(메일 평문 등)에는 쓰지 않는다.
 * 2026-12-10 기준 이 서비스에는 목록 요약·푸시가 없어 아직 쓰는 곳이 없다.
 */
export function markdownToPlainText(source: string): string {
    return parseMarkdown(source).map((b) => {
        switch (b.type) {
            case 'paragraph': return b.lines.map(inlineText).join('\n');
            case 'heading': return inlineText(b.children);
            case 'quote': return b.lines.map(inlineText).join('\n');
            case 'list': return b.items.map((it, k) => `${b.ordered ? `${b.start + k}.` : '•'} ${inlineText(it)}`).join('\n');
            case 'hr': return '';
        }
    }).filter(Boolean).join('\n');
}

// ── 메일 HTML ──

function escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function inlineHtml(nodes: MdInline[]): string {
    return nodes.map((n) => {
        switch (n.type) {
            case 'text': return escapeHtml(n.text);
            case 'strong': return `<strong>${inlineHtml(n.children)}</strong>`;
            case 'em': return `<em>${inlineHtml(n.children)}</em>`;
            case 'code': return `<code style="background:#f1f5f9;border-radius:4px;padding:1px 4px;font-family:Consolas,monospace;font-size:0.9em">${escapeHtml(n.text)}</code>`;
            case 'link': return `<a href="${escapeHtml(n.href)}" style="color:#2563eb;text-decoration:underline" target="_blank" rel="noopener noreferrer">${inlineHtml(n.children)}</a>`;
        }
    }).join('');
}

/**
 * 메일 본문용 HTML. 메일 프로그램은 <style>을 자주 버리므로 스타일은 전부 인라인으로 단다.
 * 모든 글자는 이스케이프한다. 바깥 글자색·크기는 감싸는 쪽이 정한다.
 */
export function renderMarkdownEmailHtml(source: string): string {
    const P = 'margin:0 0 10px';
    return parseMarkdown(source).map((b) => {
        switch (b.type) {
            case 'paragraph': return `<p style="${P}">${b.lines.map(inlineHtml).join('<br>')}</p>`;
            case 'heading': {
                const size = b.level === 1 ? 18 : b.level === 2 ? 16 : 15;
                return `<p style="margin:12px 0 6px;font-size:${size}px;font-weight:bold">${inlineHtml(b.children)}</p>`;
            }
            case 'quote': return `<blockquote style="margin:0 0 10px;padding:4px 12px;border-left:3px solid #cbd5e1;color:#475569">${b.lines.map(inlineHtml).join('<br>')}</blockquote>`;
            case 'list': {
                const tag = b.ordered ? 'ol' : 'ul';
                const start = b.ordered && b.start !== 1 ? ` start="${b.start}"` : '';
                return `<${tag}${start} style="margin:0 0 10px;padding-left:22px">${b.items.map((it) => `<li style="margin:2px 0">${inlineHtml(it)}</li>`).join('')}</${tag}>`;
            }
            case 'hr': return '<hr style="border:none;border-top:1px solid #e2e8f0;margin:12px 0">';
        }
    }).join('');
}
