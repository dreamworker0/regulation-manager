/**
 * 마크다운 글 표시 — 의견(문의·건의) 질문·답변에 쓴다 (2026-12-10, 차량운행일지에서 옮김)
 *
 * 해석은 shared/feedback/miniMarkdown.ts가 하고, 여기서는 구조를 React 요소로만 옮긴다.
 * 글자는 전부 텍스트 노드로 들어가므로(dangerouslySetInnerHTML 없음) 사용자가 쓴 질문에
 * HTML이 섞여도 실행되지 않는다. 링크는 새 탭(noopener noreferrer)으로 연다.
 *
 * 이 서비스에는 알림함이 없어 링크 클릭을 막는 옵션(차량운행일지 stopLinkPropagation)은 두지 않았다.
 */
import { Fragment, useMemo, type ReactNode } from 'react';
import { parseMarkdown, type MdInline } from '../../../shared/feedback/miniMarkdown';

function renderInline(nodes: MdInline[]): ReactNode[] {
    return nodes.map((n, i) => {
        switch (n.type) {
            case 'text':
                return <Fragment key={i}>{n.text}</Fragment>;
            case 'strong':
                return <strong key={i} className="font-semibold text-surface-900 dark:text-surface-50">{renderInline(n.children)}</strong>;
            case 'em':
                return <em key={i}>{renderInline(n.children)}</em>;
            case 'code':
                return <code key={i} className="rounded bg-surface-100 px-1 py-0.5 font-mono text-[0.9em] dark:bg-surface-800">{n.text}</code>;
            case 'link':
                return (
                    <a key={i} href={n.href} target="_blank" rel="noopener noreferrer" className="break-all text-primary-700 underline underline-offset-2 dark:text-primary-300">
                        {renderInline(n.children)}
                    </a>
                );
        }
    });
}

function withBreaks(lines: MdInline[][]): ReactNode[] {
    return lines.map((line, i) => (
        <Fragment key={i}>
            {i > 0 && <br />}
            {renderInline(line)}
        </Fragment>
    ));
}

const HEADING_SIZE = ['text-lg', 'text-base', 'text-sm'] as const;

export function MarkdownText({ text, className = '' }: { text: string; className?: string }) {
    // 같은 글을 다시 그릴 때는 다시 해석하지 않는다(2026-12-13, 의견 목록이 다시 그려질 때마다 해석하던 것)
    const blocks = useMemo(() => parseMarkdown(text), [text]);
    return (
        <div className={`space-y-2 break-words ${className}`}>
            {blocks.map((b, i) => {
                switch (b.type) {
                    case 'paragraph':
                        return <p key={i}>{withBreaks(b.lines)}</p>;
                    case 'heading':
                        // 화면 제목 순서(h1~h3)를 흐트러뜨리지 않게 p로 그리고 크기·굵기만 준다
                        return <p key={i} className={`${HEADING_SIZE[b.level - 1]} font-bold text-surface-900 dark:text-surface-50`}>{renderInline(b.children)}</p>;
                    case 'quote':
                        return <blockquote key={i} className="border-l-2 border-surface-300 pl-3 text-surface-600 dark:border-surface-600 dark:text-surface-400">{withBreaks(b.lines)}</blockquote>;
                    case 'list': {
                        const items = b.items.map((it, k) => <li key={k}>{renderInline(it)}</li>);
                        return b.ordered
                            ? <ol key={i} start={b.start} className="list-decimal space-y-0.5 pl-5">{items}</ol>
                            : <ul key={i} className="list-disc space-y-0.5 pl-5">{items}</ul>;
                    }
                    case 'hr':
                        return <hr key={i} className="border-surface-200 dark:border-surface-700" />;
                }
            })}
        </div>
    );
}
