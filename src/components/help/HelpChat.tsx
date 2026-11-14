/**
 * 물어보기 창 — 두 탭(2026-11-14):
 *  - 사용법: 설명서(shared/help/guide.ts)에 근거해 Gemini가 답한다(서버 askHelp).
 *  - 우리 규정: 기관이 '규정 질문 답변'을 켰을 때만. 오늘 시행 중인 기관 규정에서 근거 조문을 찾아 답하고,
 *    근거 조문 링크(규정 보기의 해당 조문)를 붙인다(서버 askRegulation).
 *
 * 대화는 이 탭에만 남는다(AppShell이 들고 있어 창을 닫았다 열어도 이어진다). 서버는 질문·답을 저장하지 않는다.
 * 어디서든 openHelpChat()으로 연다(오른쪽 아래 '사용법 묻기' 버튼은 AppShell, 사용 안내 페이지 상자).
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { callFn, errorMessage } from '../../lib/callables';
import { Modal } from '../common/ui';

export interface ChatTurn {
    role: 'user' | 'assistant';
    text: string;
    sections?: string[];
    /** 우리 규정 탭 — 근거 조문 */
    citations?: { regId: string; regName: string; articleId: string; label: string; date?: string }[];
    /** 규정이 길어 일부 조문만 보고 답했는가 */
    partial?: boolean;
    error?: boolean;
}

export type ChatTab = 'reg' | 'help';

const EVENT = 'open-help-chat';
export const openHelpChat = () => window.dispatchEvent(new Event(EVENT));
export function useHelpChatOpener(open: () => void) {
    useEffect(() => {
        window.addEventListener(EVENT, open);
        return () => window.removeEventListener(EVENT, open);
    }, [open]);
}

const SECTION_LABEL: Record<string, string> = {
    concepts: '처음 알아 둘 개념',
    staff: '직원: 규정 찾아보기',
    editor: '편집 담당자: 고치고 확정하기',
    admin: '기관관리자: 설정과 관리',
    faq: '자주 묻는 질문',
};

/** 번호·글머리 줄: "1. 글", "- 글" → [표시, 글] */
function splitListMarker(line: string): [string, string] | null {
    const m = line.match(/^\s*(\d{1,2}\.|[-•·])\s+(.*)$/);
    return m ? [m[1]!, m[2]!] : null;
}

/**
 * 도우미 답 — 줄마다 나눠 보여 준다(2026-11-14).
 *  - 한국어는 단어 중간에서 줄이 넘어가지 않게(break-keep, 아주 긴 낱말만 overflow-wrap으로 끊음)
 *  - "1. …"·"- …" 줄은 번호 뒤 글자에 맞춰 둘째 줄을 들여 써 단계가 한눈에 구분되게
 *  - 빈 줄은 단락 간격으로
 */
function AnswerText({ text }: { text: string }) {
    return (
        <div className="break-keep leading-relaxed [overflow-wrap:anywhere]">
            {text.split('\n').map((line, i) => {
                if (!line.trim()) return <div key={i} className="h-2" aria-hidden />;
                const item = splitListMarker(line);
                if (!item) return <p key={i}>{line}</p>;
                return (
                    <p key={i} className="flex gap-1.5">
                        <span className="shrink-0 tabular-nums">{item[0]}</span>
                        <span className="min-w-0">{item[1]}</span>
                    </p>
                );
            })}
        </div>
    );
}

const TAB = {
    help: {
        samples: ['기존 규정을 처음 등록하려면 어떻게 하나요?', '확정을 잘못했어요. 지울 수 있나요?', '직원이 규정을 볼 수 없다고 해요', '신구조문대비표를 한글 파일로 받으려면?'],
        max: 500,
        intro: '사용 설명서 내용으로 답합니다. 질문은 답을 만들려고 Google Gemini로 보내며 저장하지 않으니, 개인정보는 적지 마세요.',
        placeholder: '예: 개정한 규정을 이사회 자료로 받으려면?',
    },
    reg: {
        samples: ['출장 갈 때 승인은 누구에게 받나요?', '연차휴가는 며칠인가요?', '근무시간은 어떻게 되나요?'],
        max: 300,
        intro: '오늘 시행 중인 우리 기관 규정으로 답합니다(확정했지만 시행일 전인 규정은 시행 예정이라고 알려 줍니다). AI 답은 참고용이니 근거 조문을 눌러 원문을 꼭 확인하세요. 질문과 규정 조문이 Google Gemini로 전송되며 저장하지 않습니다.',
        placeholder: '예: 경조사 휴가는 며칠인가요?',
    },
} as const;

type SetTurns = (f: (t: ChatTurn[]) => ChatTurn[]) => void;

export function HelpChat({
    turns,
    setTurns,
    regTurns,
    setRegTurns,
    qaEnabled,
    onClose,
}: {
    turns: ChatTurn[];
    setTurns: SetTurns;
    regTurns: ChatTurn[];
    setRegTurns: SetTurns;
    /** 기관이 '규정 질문 답변'을 켰는가 — 켰으면 '우리 규정' 탭부터 연다 */
    qaEnabled: boolean;
    onClose: () => void;
}) {
    const [tab, setTab] = useState<ChatTab>(qaEnabled ? 'reg' : 'help');
    const cur = tab === 'reg' ? regTurns : turns;
    const setCur = tab === 'reg' ? setRegTurns : setTurns;
    const conf = TAB[tab];
    const [q, setQ] = useState('');
    const [busy, setBusy] = useState(false);
    const listRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const navigate = useNavigate();

    useEffect(() => {
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
    }, [cur, busy, tab]);
    useEffect(() => inputRef.current?.focus(), []);

    async function ask(question: string) {
        const text = question.trim();
        if (!text || busy) return;
        const history = cur.filter((t) => !t.error).map(({ role, text }) => ({ role, text }));
        const set = setCur; // 답을 기다리는 사이 탭을 바꿔도 물어본 탭에 답이 붙게
        set((t) => [...t, { role: 'user', text }]);
        setQ('');
        setBusy(true);
        try {
            if (tab === 'reg') {
                const r = await callFn<unknown, { answer: string; citations: NonNullable<ChatTurn['citations']>; partial: boolean }>('askRegulation', { question: text, history });
                set((t) => [...t, { role: 'assistant', text: r.answer, citations: r.citations, partial: r.partial }]);
            } else {
                const r = await callFn<{ question: string; history: { role: string; text: string }[] }, { answer: string; sections: string[] }>('askHelp', { question: text, history });
                set((t) => [...t, { role: 'assistant', text: r.answer, sections: r.sections }]);
            }
        } catch (e) {
            set((t) => [...t, { role: 'assistant', text: errorMessage(e), error: true }]);
        } finally {
            setBusy(false);
            inputRef.current?.focus();
        }
    }

    function submit(e: FormEvent) {
        e.preventDefault();
        void ask(q);
    }
    function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
        // Enter로 보내고 Shift+Enter로 줄바꿈 (한글 조합 중 Enter는 무시)
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void ask(q);
        }
    }

    return (
        <Modal labelledBy="help-chat-title" onClose={onClose} className="flex h-[min(42rem,calc(100dvh-2rem))] max-w-xl flex-col overflow-hidden!">
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-surface-200 p-4 dark:border-surface-700">
                <div>
                    <h2 id="help-chat-title" className="text-lg font-semibold">
                        {qaEnabled ? '물어보기' : '사용법 도우미'}
                    </h2>
                    {qaEnabled && (
                        <div role="tablist" aria-label="물어볼 내용" className="mt-2 inline-flex rounded-lg bg-surface-100 p-0.5 dark:bg-surface-800">
                            {(['reg', 'help'] as const).map((t) => (
                                <button
                                    key={t}
                                    type="button"
                                    role="tab"
                                    aria-selected={tab === t}
                                    className={`rounded-md px-3 py-1 text-sm font-medium ${tab === t ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-700 dark:text-surface-100' : 'text-surface-500 dark:text-surface-400'}`}
                                    onClick={() => {
                                        setTab(t);
                                        setQ('');
                                        inputRef.current?.focus();
                                    }}
                                >
                                    {t === 'reg' ? '우리 규정' : '사용법'}
                                </button>
                            ))}
                        </div>
                    )}
                    <p className="mt-1.5 text-xs text-surface-500 dark:text-surface-400">{conf.intro}</p>
                </div>
                <button type="button" className="btn-ghost btn-sm shrink-0" onClick={onClose}>
                    닫기
                </button>
            </div>

            <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
                {cur.length === 0 && (
                    <div className="space-y-2">
                        <p className="text-sm text-surface-600 dark:text-surface-300">무엇이든 물어보세요. 예를 들면:</p>
                        <div className="flex flex-wrap gap-2">
                            {conf.samples.map((s) => (
                                <button key={s} type="button" className="btn-secondary btn-sm text-left" onClick={() => void ask(s)}>
                                    {s}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                {cur.map((t, i) =>
                    t.role === 'user' ? (
                        <div key={i} className="ml-auto max-w-[85%] whitespace-pre-line break-keep rounded-2xl rounded-br-md bg-primary-600 px-3.5 py-2 text-sm text-white">
                            {t.text}
                        </div>
                    ) : (
                        <div
                            key={i}
                            className={`max-w-[92%] rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm ${t.error ? 'bg-red-50 text-red-800 dark:bg-red-900/30 dark:text-red-200' : 'bg-surface-100 text-surface-900 dark:bg-surface-800 dark:text-surface-100'}`}
                        >
                            <AnswerText text={t.text} />
                            {t.citations && t.citations.length > 0 && (
                                <div className="mt-2 border-t border-surface-200 pt-2 dark:border-surface-700">
                                    <p className="text-xs font-medium text-surface-500 dark:text-surface-400">근거 조문 (눌러서 원문 확인)</p>
                                    <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                                        {t.citations.map((c) => (
                                            <li key={`${c.regId}/${c.articleId}`}>
                                                <button
                                                    type="button"
                                                    className="font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300"
                                                    onClick={() => {
                                                        onClose();
                                                        // 시행 예정 조문은 그 시행일 기준으로 연다(오늘 기준이면 아직 보이지 않는다)
                                                        navigate(`/app/r/${c.regId}${c.date ? `?date=${c.date}` : ''}#a-${c.articleId}`);
                                                    }}
                                                >
                                                    {c.regName} {c.label}
                                                    {c.date && <span className="ml-1 font-normal no-underline">({c.date} 시행 예정)</span>}
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                            {t.partial && <p className="mt-2 text-xs text-surface-500 dark:text-surface-400">규정이 길어 질문과 관련 있어 보이는 조문만 보고 답했습니다.</p>}
                            {t.sections && t.sections.length > 0 && (
                                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                                    {t.sections.map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            className="font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300"
                                            onClick={() => {
                                                onClose();
                                                navigate(`/app/help#${s}`);
                                            }}
                                        >
                                            사용 안내: {SECTION_LABEL[s] ?? s}
                                        </button>
                                    ))}
                                </p>
                            )}
                        </div>
                    ),
                )}
                <div role="status" className={busy ? 'flex items-center gap-2 text-sm text-surface-500 dark:text-surface-400' : 'sr-only'}>
                    {busy && <span className="spinner h-4 w-4 shrink-0" aria-hidden />}
                    {busy ? '답을 만드는 중…' : ''}
                </div>
            </div>

            <form onSubmit={submit} className="shrink-0 border-t border-surface-200 p-3 dark:border-surface-700">
                <label htmlFor="help-q" className="sr-only">
                    질문
                </label>
                <div className="flex items-end gap-2">
                    <textarea
                        id="help-q"
                        ref={inputRef}
                        rows={2}
                        maxLength={conf.max}
                        className="input min-h-[2.75rem] flex-1 resize-none"
                        placeholder={conf.placeholder}
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        onKeyDown={onKey}
                    />
                    <button type="submit" className="btn-primary shrink-0" disabled={busy || !q.trim()}>
                        보내기
                    </button>
                </div>
                <div className="mt-1 flex justify-between text-xs text-surface-500 dark:text-surface-400">
                    <span>Enter 보내기 · Shift+Enter 줄바꿈</span>
                    <span>
                        {q.length} / {conf.max}
                    </span>
                </div>
            </form>
        </Modal>
    );
}
