/**
 * AI와 상의 — 편집 화면에서 작업 초안을 두고 AI에게 묻는다(서버 consultDraft, 2026-11-15).
 *
 * - 추천 질문(빠진 조항·모호한 표현·법령·열린 조문 다듬기)을 눌러 바로 묻거나 직접 쓴다.
 * - 답의 근거 조문을 누르면 그 조문을 편집 폼으로 연다.
 * - 제안은 [초안에 넣기]·[고쳐서 넣기]·[건너뛰기]. 넣기는 평소 저장(saveDraftArticle)과 같아 서버가 초안 기준값을 확인한다.
 *   고치기 제안은 그 사이 조문이 바뀌었으면 넣지 않고 [고쳐서 넣기]로 확인하게 한다.
 * - 법령과 맞는지는 AI 기억으로 답하지 않는다 — 그런 질문이면 법령 대조 점검(법제처 원문 비교, 작업 초안 대상)으로 이어 준다.
 * - 대화는 저장하지 않는다(화면을 떠나면 사라진다). 초안 조문과 질문이 Google Gemini 또는 Anthropic Claude로 전송된다(화면 아래 안내).
 * - 새 장과 그 아래 조를 한 답에서 제안하면(parentRef, 2026-11-15) 위 제안을 먼저 넣어야 아래 제안을 넣을 수 있다 — 넣을 때 만든 조문 id를
 *   상위로 쓴다. [모두 넣기]는 남은 제안을 위에서부터 차례로 넣고, 막히면 멈춘다. 연달아 저장하므로 저장 응답의 새 초안 해시를 이어 쓴다.
 * - 목차 만들기·장 채우기(2026-11-15, 평가로 고름): 장이 없는 초안이면 [목차 만들기](mode outline — 장과 조 제목을 빠짐없이),
 *   본문이 빈 조가 있는 장마다 [제N장 채우기](mode fill). 목차 답은 카드 대신 고르기 목록으로 보여 주고 [고른 목차 넣기]로 차례로 넣는다.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Article, ArticleType } from '../../../shared/regulation';
import { callFn, CallError, errorMessage } from '../../lib/callables';
import { BusySpinner } from '../common/ui';
import { CloseButton } from '../common/icons';
import { BeforeAfter } from './WordDiff';
import { articleHead } from './articleView';
import { LawReviewPanel } from './LawReviewPanel';

export type ConsultSuggestion =
    | { action: 'modify'; articleId: string; label: string; type: ArticleType; before: { title: string; body: string }; after: { title: string; body: string }; reason: string }
    | { action: 'add'; type: ArticleType; number: string; title: string; body: string; parent: string; parentLabel: string; parentRef?: number; reason: string };

interface ConsultResult {
    answer: string;
    citations: { articleId: string; label: string }[];
    suggestions: ConsultSuggestion[];
    law: boolean;
    partial: boolean;
}

type ConsultMode = 'consult' | 'outline' | 'fill';
type Turn = { role: 'user'; text: string } | { role: 'assistant'; text: string; result: ConsultResult; mode: ConsultMode };
type SuggestionState = { done: 'added' | 'skipped' } | { error: string };

const muted = 'text-surface-500 dark:text-surface-400';
export const CONSULT_QUESTION_MAX = 500;

/** [남은 제안 n개 모두 넣기] — 위 띠와 카드 아래에 같은 모양으로 */
function ApplyAllButton({ count, disabled, progress, onClick }: { count: number; disabled: boolean; progress: { done: number; total: number } | null; onClick: () => void }) {
    return (
        <span className="flex items-center gap-2">
            {progress && (
                <span className="text-xs text-primary-800 dark:text-primary-200" role="status">
                    넣는 중 {progress.done}/{progress.total}
                </span>
            )}
            <button type="button" className="btn-primary btn-sm" disabled={disabled} onClick={onClick}>
                남은 제안 {count}개 모두 넣기
            </button>
        </span>
    );
}

/** 초안이 비어 있을 때의 추천 질문 */
export const EMPTY_DRAFT_QUESTION = '처음 만들 때 꼭 정해야 할 것과 주의할 점은 무엇인가요?';

export function ConsultPanel({
    orgId,
    regId,
    rows,
    draftHash,
    hasCommit,
    lawEnabled,
    selected,
    prefillSelected = 0,
    onOpenArticle,
    onEditSuggestion,
    onSaved,
    onClose,
}: {
    orgId: string;
    regId: string;
    /** 지금 작업 초안(편집 화면이 읽은 것) */
    rows: readonly Article[];
    /** 그 초안의 해시 — 넣기 저장의 기준값 */
    draftHash: string;
    hasCommit: boolean;
    /** 기관이 법령 대조 점검을 켰는가 */
    lawEnabled: boolean;
    /** 편집 폼에 열린 조문 — '이 조문 다듬기' 추천 질문 */
    selected?: Article;
    /** 바뀔 때마다 열린 조문 다듬기 질문을 묻기 칸에 채운다(편집 칸의 [이 조문 AI와 상의], 2026-11-15). 보내지는 않는다 */
    prefillSelected?: number;
    onOpenArticle: (articleId: string) => void;
    onEditSuggestion: (s: ConsultSuggestion) => void;
    onSaved: () => void;
    onClose: () => void;
}) {
    const [turns, setTurns] = useState<Turn[]>([]);
    const [input, setInput] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [states, setStates] = useState<Record<string, SuggestionState>>({});
    const [saving, setSaving] = useState<string | null>(null);
    const [showLaw, setShowLaw] = useState(false);
    // 목차 고르기 — 뺀 항목만 적는다(기본은 모두 고름)
    const [unpicked, setUnpicked] = useState<Record<string, boolean>>({});
    const [progress, setProgress] = useState<{ ti: number; done: number; total: number } | null>(null);
    const endRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const byId = new Map(rows.map((a) => [a.id, a]));
    // 연달아 넣을 때 쓸 최신 초안 해시 — 저장 응답으로 바로 바꾸고, 초안을 다시 읽으면 그 값으로 맞춘다
    const hashRef = useRef(draftHash);
    useEffect(() => {
        hashRef.current = draftHash;
    }, [draftHash]);
    // 넣은 새 조문 id(제안 id → 조문 id) — 같은 답의 아래 제안이 상위로 쓴다
    const createdRef = useRef<Record<string, string>>({});

    useEffect(() => {
        if (turns.length === 0) return;
        const smooth = window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches;
        endRef.current?.scrollIntoView?.({ behavior: smooth ? 'smooth' : 'auto', block: 'nearest' });
    }, [turns.length]);

    async function ask(question: string, mode: ConsultMode = 'consult') {
        const q = question.trim();
        if (!q || busy) return;
        if (q.length > CONSULT_QUESTION_MAX) {
            setError(`질문은 ${CONSULT_QUESTION_MAX}자까지 쓸 수 있습니다.`);
            return;
        }
        setError(null);
        setBusy(true);
        const history = turns.map((t) => ({ role: t.role, text: t.text }));
        setTurns((ts) => [...ts, { role: 'user', text: q }]);
        setInput('');
        try {
            const r = await callFn<unknown, ConsultResult>('consultDraft', { orgId, regId, question: q, history, ...(mode !== 'consult' ? { mode } : {}) });
            setTurns((ts) => [...ts, { role: 'assistant', text: r.answer, result: r, mode }]);
        } catch (e) {
            setError(errorMessage(e));
            setTurns((ts) => ts.slice(0, -1));
            setInput(q);
        } finally {
            setBusy(false);
        }
    }

    function submit(e: FormEvent) {
        e.preventDefault();
        void ask(input);
    }

    /** 같은 답의 위 제안(새 장·절)을 넣어 만든 조문 id — 아직 안 넣었으면 undefined */
    const refParent = (ti: number, s: ConsultSuggestion) => (s.action === 'add' && s.parentRef !== undefined ? createdRef.current[`${ti}-${s.parentRef}`] : undefined);
    const fail = (id: string, error: string) => {
        setStates((x) => ({ ...x, [id]: { error } }));
        return false;
    };

    /** 제안 하나를 초안에 넣는다. 넣었으면 true */
    async function apply(ti: number, si: number, s: ConsultSuggestion): Promise<boolean> {
        const id = `${ti}-${si}`;
        let article: Record<string, unknown>;
        if (s.action === 'modify') {
            const cur = byId.get(s.articleId);
            if (!cur) return fail(id, '이 조문은 초안에서 삭제되었습니다.');
            if (cur.title !== s.before.title || cur.body !== s.before.body) return fail(id, '그 사이 이 조문이 바뀌었습니다. [고쳐서 넣기]로 지금 내용과 비교해 넣으세요.');
            article = { id: cur.id, type: cur.type, number: cur.number, title: s.after.title, body: s.after.body, note: cur.note, parent: cur.parent };
        } else {
            let parent = s.parent;
            if (s.parentRef !== undefined) {
                const made = refParent(ti, s);
                if (!made) return fail(id, `먼저 위의 ‘${s.parentLabel || '새 장'}’ 제안을 넣으세요. 그 아래에 들어갑니다.`);
                parent = made;
            } else if (parent && !byId.has(parent)) return fail(id, '넣을 자리(상위 조문)가 초안에서 삭제되었습니다.');
            article = { type: s.type, number: s.number, title: s.title, body: s.body, note: '', parent };
        }
        setSaving(id);
        try {
            const r = await callFn<unknown, { draftHash?: string; articleId?: string }>('saveDraftArticle', { orgId, regId, expectedHash: hashRef.current, article });
            if (r?.draftHash) hashRef.current = r.draftHash;
            if (r?.articleId) createdRef.current[id] = r.articleId;
            setStates((x) => ({ ...x, [id]: { done: 'added' } }));
            onSaved();
            return true;
        } catch (e) {
            const conflict = e instanceof CallError && e.isConflict;
            return fail(id, conflict ? '다른 화면에서 초안이 바뀌었습니다. 잠시 뒤 다시 누르거나 [고쳐서 넣기]를 쓰세요.' : errorMessage(e));
        } finally {
            setSaving(null);
        }
    }

    /** 아직 넣지도 건너뛰지도 않은 제안 수(실패한 제안은 다시 넣을 수 있어 센다) */
    const remainingOf = (ti: number, list: readonly ConsultSuggestion[]) =>
        list.filter((_, si) => !createdRef.current[`${ti}-${si}`] && !(states[`${ti}-${si}`] && 'done' in states[`${ti}-${si}`]!)).length;

    /** [모두 넣기]·[고른 목차 넣기] — 아직 넣지 않은 제안을 위에서부터 차례로. 하나라도 막히면 멈춘다 */
    async function applyAll(ti: number, list: readonly ConsultSuggestion[], only?: (si: number) => boolean) {
        const todo = list.map((_, si) => si).filter((si) => (!only || only(si)) && !createdRef.current[`${ti}-${si}`] && !(states[`${ti}-${si}`] && 'done' in states[`${ti}-${si}`]!));
        setProgress({ ti, done: 0, total: todo.length });
        try {
            for (let k = 0; k < todo.length; k++) {
                if (!(await apply(ti, todo[k]!, list[todo[k]!]!))) break;
                setProgress({ ti, done: k + 1, total: todo.length });
            }
        } finally {
            setProgress(null);
        }
    }
    /** 목차 항목을 뺐는가 — 상위 장을 빼면 그 아래 조도 빠진다 */
    const isUnpicked = (ti: number, list: readonly ConsultSuggestion[], si: number): boolean => {
        if (unpicked[`${ti}-${si}`]) return true;
        const s = list[si];
        return !!s && s.action === 'add' && s.parentRef !== undefined && isUnpicked(ti, list, s.parentRef);
    };

    // 열린 조문의 위치 — 항·호·목은 '①'만으로는 어디인지 몰라 속한 조부터 적는다(제2조 ①)
    const where = (a: Article): string => {
        const parts: string[] = [];
        let cur: Article | undefined = a;
        for (let i = 0; cur && i < 6; i++) {
            parts.unshift(cur.type === '조' ? articleHead(cur) : cur.number.trim() || cur.type);
            if (['조', '장', '절', '부칙', '별표'].includes(cur.type)) break;
            cur = cur.parent ? byId.get(cur.parent) : undefined;
        }
        return parts.join(' ');
    };
    const polishQuestion = (a: Article) => `‘${where(a)}’ 조문을 더 분명하게 다듬어 주세요.`;
    // [이 조문 AI와 상의] — 질문을 채워 두고 묻기 칸에 초점(고쳐 묻거나 그대로 [묻기])
    useEffect(() => {
        if (!prefillSelected || !selected) return;
        setInput(polishQuestion(selected));
        inputRef.current?.focus({ preventScroll: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [prefillSelected]);
    // 만들기 버튼 — 장이 없으면 [목차 만들기], 본문이 빈 조가 있는 장마다 [제N장 채우기](최대 6개)
    const hasChapter = rows.some((a) => a.type === '장');
    const chapterOf = (a: Article): Article | undefined => {
        let cur: Article | undefined = a;
        for (let i = 0; cur && i < 6; i++) {
            if (cur.type === '장') return cur;
            cur = cur.parent ? byId.get(cur.parent) : undefined;
        }
        return undefined;
    };
    const hasChild = new Set(rows.map((a) => a.parent));
    const gapChapters: Article[] = [];
    for (const a of rows) {
        if (a.type !== '조' || a.body.trim().length >= 10 || hasChild.has(a.id)) continue;
        const ch = chapterOf(a);
        if (ch && !gapChapters.includes(ch)) gapChapters.push(ch);
    }
    // 번호와 제목이 같으면 한 번만('부칙 부칙 채우기'로 보이던 것, 2026-11-16)
    const chapterName = (c: Article) => [...new Set([c.number.trim(), c.title.trim()].filter(Boolean))].join(' ');
    // 2026-11-16 초안이 비어 있으면 '모호한 표현'·'법령' 질문은 살펴볼 문장이 없어 AI 호출만 버린다 — 처음 만들 때 맞는 질문 하나만
    const emptyDraft = rows.length === 0;
    const quick = emptyDraft
        ? [EMPTY_DRAFT_QUESTION]
        : ['빠진 조항이나 꼭 넣어야 할 내용이 있나요?', '뜻이 모호하거나 해석이 갈릴 표현을 찾아 주세요.', '법령과 어긋나는 곳이 있나요?', ...(selected ? [polishQuestion(selected)] : [])];

    return (
        <section className="relative space-y-3 rounded-2xl border border-surface-200 bg-white p-4 pr-11 dark:border-surface-700 dark:bg-surface-900" aria-labelledby="consult-title">
            <CloseButton onClick={onClose} label="AI와 상의 닫기" />
            <div>
                <h2 id="consult-title" className="font-semibold">
                    AI와 상의 <span className="badge-neutral align-middle">AI</span>
                </h2>
                <p className={`mt-0.5 text-xs ${muted}`}>
                    {hasCommit ? '개정안을' : '처음 만드는 규정을'} AI와 함께 다듬습니다. 제안은 누르기 전까지 초안에 들어가지 않습니다.
                </p>
            </div>

            {(!hasChapter || gapChapters.length > 0) && (
                <div className="flex flex-wrap items-center gap-1.5">
                    {!hasChapter && (
                        <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void ask('이 규정에 필요한 장과 조의 목차를 만들어 주세요.', 'outline')}>
                            목차(장·조) 만들기
                        </button>
                    )}
                    {gapChapters.slice(0, 6).map((c) => (
                        <button key={c.id} type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => void ask(`${chapterName(c)}의 조문 본문을 채워 주세요.`, 'fill')}>
                            {chapterName(c)} 채우기
                        </button>
                    ))}
                </div>
            )}

            <div className="flex flex-wrap gap-1.5">
                {quick.map((q) => (
                    <button key={q} type="button" className="rounded-full border border-surface-300 px-3 py-1 text-xs hover:bg-surface-100 disabled:opacity-60 dark:border-surface-600 dark:hover:bg-surface-800" disabled={busy} onClick={() => void ask(q)}>
                        {q}
                    </button>
                ))}
            </div>

            {turns.length > 0 && (
                <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1" aria-live="polite">
                    {turns.map((t, ti) =>
                        t.role === 'user' ? (
                            <p key={ti} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl bg-primary-50 px-3 py-2 text-sm text-primary-900 dark:bg-primary-900/40 dark:text-primary-100">
                                <span className="sr-only">내 질문: </span>
                                {t.text}
                            </p>
                        ) : (
                            <div key={ti} className="space-y-2 rounded-2xl bg-surface-50 px-3 py-2 text-sm dark:bg-surface-800/60">
                                <p className="whitespace-pre-wrap leading-relaxed">
                                    <span className="sr-only">AI 답: </span>
                                    {t.text}
                                </p>
                                {t.result.citations.length > 0 && (
                                    <p className="flex flex-wrap items-center gap-1.5 text-xs">
                                        <span className={muted}>근거</span>
                                        {t.result.citations.map((c) => (
                                            <button key={c.articleId} type="button" className="rounded-full bg-primary-100 px-2 py-0.5 font-semibold text-primary-800 hover:underline dark:bg-primary-900/50 dark:text-primary-200" onClick={() => onOpenArticle(c.articleId)} disabled={!byId.has(c.articleId)}>
                                                {c.label}
                                            </button>
                                        ))}
                                    </p>
                                )}
                                {t.result.partial && <p className={`text-xs ${muted}`}>초안이 길어 질문과 관련 있어 보이는 조문만 보고 답했습니다.</p>}
                                {t.result.law && (
                                    <div className="rounded-lg border border-primary-200 bg-primary-50/60 px-3 py-2 text-xs dark:border-primary-800 dark:bg-primary-950/40">
                                        <p className="font-semibold">법령과 맞는지는 법제처 원문으로 확인하세요</p>
                                        <p className="mt-0.5">AI 기억으로 법령 내용을 단정하지 않습니다. 법령 대조 점검은 법제처의 현행 조문을 받아 작업 초안과 비교합니다.</p>
                                        {lawEnabled ? (
                                            <button type="button" className="mt-1.5 font-semibold underline" onClick={() => setShowLaw(true)}>
                                                작업 초안 법령 대조 점검 열기
                                            </button>
                                        ) : (
                                            <p className="mt-1">기관관리자가 설정 › 기능 사용에서 ‘법령 대조 점검’을 켜면 쓸 수 있습니다.</p>
                                        )}
                                    </div>
                                )}
                                {t.mode === 'outline' && t.result.suggestions.length > 0 && (
                                    <OutlinePicker
                                        list={t.result.suggestions}
                                        isDone={(si) => !!createdRef.current[`${ti}-${si}`] || (!!states[`${ti}-${si}`] && 'done' in states[`${ti}-${si}`]!)}
                                        errorOf={(si) => {
                                            const st = states[`${ti}-${si}`];
                                            return st && 'error' in st ? st.error : null;
                                        }}
                                        isUnpicked={(si) => isUnpicked(ti, t.result.suggestions, si)}
                                        parentUnpicked={(si) => {
                                            const s = t.result.suggestions[si];
                                            return !!s && s.action === 'add' && s.parentRef !== undefined && isUnpicked(ti, t.result.suggestions, s.parentRef);
                                        }}
                                        onToggle={(si) => setUnpicked((u) => ({ ...u, [`${ti}-${si}`]: !u[`${ti}-${si}`] }))}
                                        busy={saving !== null}
                                        progress={progress?.ti === ti ? progress : null}
                                        onApply={() => void applyAll(ti, t.result.suggestions, (si) => !isUnpicked(ti, t.result.suggestions, si))}
                                    />
                                )}
                                {/* 2026-11-16 [남은 제안 모두 넣기]가 작은 회색 버튼이라 카드마다 있는 파란 [초안에 넣기]보다 약해 못 찾았다 —
                                    옅은 파란 띠·파란 버튼·남은 개수로 키우고, 카드가 3개 이상이면 카드 아래에도 한 번 더(읽고 나면 위 버튼이 화면 밖) */}
                                {t.mode !== 'outline' && t.result.suggestions.length >= 2 && remainingOf(ti, t.result.suggestions) > 0 && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary-200 bg-primary-50 px-3 py-2 dark:border-primary-800 dark:bg-primary-900/30">
                                        <span className="text-sm text-primary-800 dark:text-primary-200">제안 {t.result.suggestions.length}개 · 하나씩 넣거나 한 번에 넣을 수 있어요</span>
                                        <ApplyAllButton count={remainingOf(ti, t.result.suggestions)} disabled={saving !== null} progress={progress?.ti === ti ? progress : null} onClick={() => void applyAll(ti, t.result.suggestions)} />
                                    </div>
                                )}
                                {t.mode !== 'outline' && t.result.suggestions.map((s, si) => {
                                    const id = `${ti}-${si}`;
                                    const st = states[id];
                                    const parent = s.action === 'add' && s.parent ? byId.get(s.parent) : undefined;
                                    const where =
                                        s.action !== 'add'
                                            ? ''
                                            : parent
                                              ? `${articleHead(parent) || s.parentLabel} 아래에`
                                              : s.parentRef !== undefined
                                                ? `위 제안 ‘${s.parentLabel}’ 아래에`
                                                : '맨 위 수준에';
                                    return (
                                        <div key={id} className="rounded-lg border border-surface-300 bg-white p-3 dark:border-surface-600 dark:bg-surface-900">
                                            <p className="text-xs font-semibold">
                                                {s.action === 'modify'
                                                    ? `제안 — ${s.label} 고치기`
                                                    : `제안 — ${where} 새 ${s.type} ${s.number}${s.title ? `(${s.title})` : ''}`}
                                            </p>
                                            {s.action === 'modify' ? (
                                                <BeforeAfter
                                                    before={[s.before.title && s.type === '조' ? `(${s.before.title})` : '', s.before.body].filter(Boolean).join(' ')}
                                                    after={[s.after.title && s.type === '조' ? `(${s.after.title})` : '', s.after.body].filter(Boolean).join(' ')}
                                                />
                                            ) : (
                                                <p className="diff-add mt-2 whitespace-pre-wrap rounded p-2 pl-3 text-sm">
                                                    <b className="block text-xs">새로 넣을 내용</b>
                                                    {[s.number, s.title && `(${s.title})`].filter(Boolean).join('')} {s.body}
                                                </p>
                                            )}
                                            {s.reason && <p className={`mt-1.5 text-xs ${muted}`}>이유: {s.reason}</p>}
                                            {st && 'done' in st ? (
                                                <p className="mt-2 text-xs font-semibold" role="status">
                                                    {st.done === 'added' ? '✓ 초안에 넣었습니다 — 작업 초안 목록에서 확인하세요.' : '건너뛰었습니다.'}
                                                </p>
                                            ) : (
                                                <>
                                                    {st && 'error' in st && (
                                                        <p className="mt-2 text-xs text-red-700 dark:text-red-300" role="alert">
                                                            {st.error}
                                                        </p>
                                                    )}
                                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                                        <button type="button" className="btn-primary btn-sm" disabled={saving !== null} onClick={() => void apply(ti, si, s)}>
                                                            <BusySpinner on={saving === id} />
                                                            초안에 넣기
                                                        </button>
                                                        <button type="button" className="btn-secondary btn-sm" onClick={() => onEditSuggestion(s.action === 'add' && s.parentRef !== undefined ? { ...s, parent: refParent(ti, s) ?? '' } : s)}>
                                                            고쳐서 넣기
                                                        </button>
                                                        <button type="button" className="btn-ghost btn-sm" onClick={() => setStates((x) => ({ ...x, [id]: { done: 'skipped' } }))}>
                                                            건너뛰기
                                                        </button>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                                {t.mode !== 'outline' && t.result.suggestions.length >= 3 && remainingOf(ti, t.result.suggestions) > 0 && (
                                    <div className="flex justify-end">
                                        <ApplyAllButton count={remainingOf(ti, t.result.suggestions)} disabled={saving !== null} progress={null} onClick={() => void applyAll(ti, t.result.suggestions)} />
                                    </div>
                                )}
                            </div>
                        ),
                    )}
                    {busy && (
                        <p className={`flex items-center gap-2 text-sm ${muted}`} role="status">
                            <BusySpinner on />
                            초안을 읽고 답을 쓰는 중…
                        </p>
                    )}
                    <div ref={endRef} />
                </div>
            )}

            {error && (
                <p className="text-sm text-red-700 dark:text-red-300" role="alert">
                    {error}
                </p>
            )}

            <form onSubmit={submit} className="flex gap-2">
                <label htmlFor="consult-q" className="sr-only">
                    AI에게 물어보기
                </label>
                <input
                    ref={inputRef}
                    id="consult-q"
                    className="input"
                    // 없는 조를 가리키거나 '적당한가요?'처럼 판단을 맡기는 예시 대신 다듬기 요청으로(2026-11-16)
                    placeholder={emptyDraft ? '예: 목적 조항을 써 주세요.' : '예: 제5조를 더 쉽게 바꿔 주세요.'}
                    value={input}
                    maxLength={CONSULT_QUESTION_MAX}
                    onChange={(e) => setInput(e.target.value)}
                />
                <button type="submit" className="btn-primary shrink-0" disabled={busy || !input.trim()}>
                    <BusySpinner on={busy} />
                    묻기
                </button>
            </form>
            <p className={`text-xs ${muted}`}>
                초안 조문과 질문이 Google Gemini 또는 Anthropic Claude로 전송되며 저장하지 않습니다(대화도 화면을 떠나면 사라집니다). AI 답은 참고용이며 법률 자문이 아닙니다 — 징계·임금·해고는 노무사 등
                전문가 검토를 권합니다.
            </p>

            {lawEnabled && showLaw && (
                <LawReviewPanel
                    orgId={orgId}
                    regId={regId}
                    date={new Date().toISOString().slice(0, 10)}
                    commitId={`draft:${draftHash}`}
                    correctionSeq={0}
                    canEdit
                    rows={rows}
                    source="draft"
                    onClose={() => setShowLaw(false)}
                />
            )}
        </section>
    );
}

/** 목차 답 — 장·조를 고르기 목록으로(기본은 모두 고름). 장을 빼면 그 아래 조도 빠진다 */
function OutlinePicker({
    list,
    isDone,
    errorOf,
    isUnpicked,
    parentUnpicked,
    onToggle,
    busy,
    progress,
    onApply,
}: {
    list: readonly ConsultSuggestion[];
    isDone: (si: number) => boolean;
    errorOf: (si: number) => string | null;
    isUnpicked: (si: number) => boolean;
    parentUnpicked: (si: number) => boolean;
    onToggle: (si: number) => void;
    busy: boolean;
    progress: { done: number; total: number } | null;
    onApply: () => void;
}) {
    const picked = list.filter((_, si) => !isUnpicked(si) && !isDone(si)).length;
    const doneAll = list.every((_, si) => isDone(si) || isUnpicked(si));
    return (
        <div className="rounded-lg border border-surface-300 bg-white p-3 dark:border-surface-600 dark:bg-surface-900">
            <p className="text-xs font-semibold">제안 목차 — 넣을 장·조를 고르세요(조 본문은 넣은 뒤 [제N장 채우기]로)</p>
            <ul className="mt-2 space-y-0.5 text-sm">
                {list.map((s, si) => {
                    if (s.action !== 'add') return null;
                    const done = isDone(si);
                    const err = errorOf(si);
                    const id = `outline-${si}-${s.number}`;
                    return (
                        <li key={si} className={s.type === '장' ? 'pt-1 font-semibold' : 'pl-5'}>
                            <label htmlFor={id} className="flex items-start gap-2">
                                <input id={id} type="checkbox" className="mt-1" checked={done || !isUnpicked(si)} disabled={done || busy || parentUnpicked(si)} onChange={() => onToggle(si)} />
                                <span>
                                    {s.number}
                                    {s.title ? ` ${s.type === '조' ? `(${s.title})` : s.title}` : ''}
                                    {done && <span className="ml-1.5 text-xs font-normal text-emerald-700 dark:text-emerald-300">✓ 넣음</span>}
                                </span>
                            </label>
                            {err && (
                                <p className="ml-6 text-xs text-red-700 dark:text-red-300" role="alert">
                                    {err}
                                </p>
                            )}
                        </li>
                    );
                })}
            </ul>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                {doneAll ? (
                    <span className="font-semibold" role="status">
                        ✓ 고른 목차를 넣었습니다 — 이제 장마다 [제N장 채우기]로 본문을 채우세요.
                    </span>
                ) : (
                    <button type="button" className="btn-primary btn-sm" disabled={busy || picked === 0} onClick={onApply}>
                        고른 목차 넣기({picked}개)
                    </button>
                )}
                {progress && (
                    <span className="text-surface-500 dark:text-surface-400" role="status">
                        넣는 중 {progress.done}/{progress.total}
                    </span>
                )}
            </div>
        </div>
    );
}
