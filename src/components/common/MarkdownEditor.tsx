/**
 * 마크다운 입력 칸 — 서식 단추 줄 + [쓰기]/[미리보기] 탭 (2026-12-10, 차량운행일지에서 옮김)
 *
 * 운영자의 의견 답변 칸에만 쓴다(사용자 글은 표시만 마크다운).
 * 워드처럼 바로 보이는 편집기(WYSIWYG)는 쓰지 않는다. 라이브러리가 무겁고, 그 편집기가 만드는
 * 마크다운이 shared/feedback/miniMarkdown.ts의 해석과 어긋날 수 있다. 단추는 기호를 대신 쳐 줄 뿐이고,
 * 미리보기는 운영자 화면과 같은 MarkdownText로 그린다(메일도 같은 해석기를 쓴다).
 *
 * 단축키: Ctrl/⌘+B 굵게, Ctrl/⌘+I 기울임, Ctrl/⌘+K 링크.
 * 글자 수 제한(maxLength)을 넘기게 되는 서식은 넣지 않고 그 사실을 알린다(서식 빼기는 언제나 된다).
 */
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MarkdownText } from './MarkdownText';
import { Icon, ICON } from './icons';
import { fitsLimit, insertLink, toggleLinePrefix, toggleWrap, type EditResult } from '../../lib/markdownEditing';

type Action = (text: string, start: number, end: number) => EditResult;

interface Tool {
    key: string;
    label: string;
    /** 단추에 보이는 글자 (링크는 아이콘) */
    glyph: string;
    glyphClass?: string;
    action: Action;
}

const TOOLS: Tool[] = [
    { key: 'bold', label: '굵게 (Ctrl+B)', glyph: 'B', glyphClass: 'font-bold', action: (t, s, e) => toggleWrap(t, s, e, '**', '굵은 글자') },
    { key: 'italic', label: '기울임 (Ctrl+I)', glyph: 'I', glyphClass: 'font-serif italic', action: (t, s, e) => toggleWrap(t, s, e, '*', '기울인 글자') },
    { key: 'heading', label: '제목', glyph: 'H', glyphClass: 'font-bold', action: (t, s, e) => toggleLinePrefix(t, s, e, 'heading') },
    { key: 'bullet', label: '목록', glyph: '•', glyphClass: 'text-lg leading-none', action: (t, s, e) => toggleLinePrefix(t, s, e, 'bullet') },
    { key: 'ordered', label: '번호 목록', glyph: '1.', action: (t, s, e) => toggleLinePrefix(t, s, e, 'ordered') },
    { key: 'quote', label: '인용', glyph: '❝', action: (t, s, e) => toggleLinePrefix(t, s, e, 'quote') },
    { key: 'code', label: '코드', glyph: '</>', glyphClass: 'font-mono text-xs', action: (t, s, e) => toggleWrap(t, s, e, '`', '코드') },
    { key: 'link', label: '링크 (Ctrl+K)', glyph: '', action: insertLink },
];

const SHORTCUTS: Record<string, string> = { b: 'bold', i: 'italic', k: 'link' };

export function MarkdownEditor({
    id,
    value,
    onChange,
    placeholder,
    maxLength,
    describedBy,
    textareaClassName = '',
}: {
    id: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    maxLength?: number;
    /** 칸 아래 안내문 등의 id — 서식 도움말 id와 함께 textarea의 aria-describedby로 */
    describedBy?: string;
    textareaClassName?: string;
}) {
    const [mode, setMode] = useState<'write' | 'preview'>('write');
    const [limitNote, setLimitNote] = useState('');
    const ref = useRef<HTMLTextAreaElement>(null);
    // 단추로 글을 바꾼 뒤 되돌릴 선택 범위 — 값이 다시 그려진 다음에 걸어야 한다
    const pendingSelection = useRef<[number, number] | null>(null);
    const helpId = `${id}-md-help`;

    useLayoutEffect(() => {
        const sel = pendingSelection.current;
        const el = ref.current;
        if (!sel || !el) return;
        pendingSelection.current = null;
        el.focus();
        el.setSelectionRange(sel[0], sel[1]);
    }, [value]);

    const apply = (action: Action) => {
        const el = ref.current;
        if (!el) return;
        const result = action(value, el.selectionStart, el.selectionEnd);
        if (!fitsLimit(value, result, maxLength)) {
            setLimitNote(`${maxLength}자를 넘게 되어 서식을 넣지 않았습니다.`);
            el.focus();
            return;
        }
        setLimitNote('');
        pendingSelection.current = [result.selectionStart, result.selectionEnd];
        onChange(result.text);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
        const tool = TOOLS.find((t) => t.key === SHORTCUTS[e.key.toLowerCase()]);
        if (!tool) return;
        e.preventDefault();
        apply(tool.action);
    };

    const tabClass = (active: boolean) =>
        `min-h-[36px] rounded-lg px-3 text-sm font-medium ${active
            ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-700 dark:text-white'
            : 'text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-100'}`;

    return (
        <div>
            <div className="rounded-xl border border-surface-200 bg-white transition-[border-color,box-shadow] duration-200 focus-within:border-primary-500 focus-within:ring-2 focus-within:ring-primary-500/30 dark:border-surface-600 dark:bg-surface-800">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-surface-200 bg-surface-50 px-2 py-1.5 dark:border-surface-600 dark:bg-surface-900/40">
                    <div className="flex gap-1 rounded-lg bg-surface-100 p-0.5 dark:bg-surface-900">
                        <button type="button" aria-pressed={mode === 'write'} onClick={() => setMode('write')} className={tabClass(mode === 'write')}>
                            쓰기
                        </button>
                        <button type="button" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')} className={tabClass(mode === 'preview')}>
                            미리보기
                        </button>
                    </div>
                    {mode === 'write' && (
                        // 휴대폰 폭에서는 탭 아래 한 줄 전체로 펼쳐 단추 8개가 한 줄에 들어가게 한다(2026-12-10)
                        <div className="flex w-full justify-between sm:w-auto sm:flex-wrap sm:justify-start sm:gap-0.5" role="toolbar" aria-label="서식">
                            {TOOLS.map((t) => (
                                <button
                                    key={t.key}
                                    type="button"
                                    title={t.label}
                                    aria-label={t.label}
                                    // 단추를 눌러도 입력 칸의 선택이 풀리지 않게 한다
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => apply(t.action)}
                                    className="inline-flex min-h-[36px] min-w-[34px] items-center justify-center rounded-lg px-1 text-sm sm:min-w-[36px] sm:px-2 text-surface-600 hover:bg-surface-200 hover:text-surface-900 dark:text-surface-300 dark:hover:bg-surface-700 dark:hover:text-white"
                                >
                                    {t.key === 'link' ? <Icon d={ICON.link} /> : <span aria-hidden="true" className={t.glyphClass}>{t.glyph}</span>}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {mode === 'write' ? (
                    <textarea
                        id={id}
                        ref={ref}
                        value={value}
                        maxLength={maxLength}
                        onChange={(e) => {
                            setLimitNote('');
                            onChange(e.target.value);
                        }}
                        onKeyDown={onKeyDown}
                        placeholder={placeholder}
                        aria-describedby={[helpId, describedBy].filter(Boolean).join(' ')}
                        className={`block min-h-[160px] w-full resize-y rounded-b-xl border-0 bg-transparent p-3 text-surface-900 placeholder:text-surface-500 focus:outline-none dark:text-surface-100 dark:placeholder:text-surface-400 ${textareaClassName}`}
                    />
                ) : (
                    <div className="min-h-[160px] p-3" aria-live="polite">
                        {value.trim()
                            ? <MarkdownText text={value} className="text-surface-800 dark:text-surface-200" />
                            : <p className="text-sm text-surface-500 dark:text-surface-400">미리 볼 내용이 없습니다.</p>}
                    </div>
                )}
            </div>
            <p id={helpId} className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                **굵게**, *기울임*, - 목록, 1. 번호 목록, &gt; 인용, [글자](주소) 처럼 쓰면 메일에 서식대로 보입니다.
            </p>
            <p className="text-xs text-red-600 dark:text-red-400" aria-live="polite">{limitNote}</p>
        </div>
    );
}
