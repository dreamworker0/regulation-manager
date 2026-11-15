/**
 * 규정 편집 (DRAFT-01·02) — 작업 초안의 조문을 하나씩 추가·수정·삭제한다.
 *
 * - 편집 폼은 열 때의 초안 해시(baseHash)를 함께 들고 있다. 저장 요청에 그 해시를 보내므로,
 *   그 사이 다른 화면에서 초안이 바뀌었으면 서버가 거부한다.
 * - 초안이 바뀌어도 열려 있는 폼에 새 해시를 몰래 끼워 넣지 않는다(DRAFT-02). "다시 불러오기"를 눌러야 한다.
 * - 초안은 공식 규정이 아니다. 저장해도 현행 규정은 바뀌지 않는다(CORE-01).
 * - 2026-11-15: [저장 후 다음 조문], 하위·같은 수준 추가, 단축키(Ctrl/⌘+S 저장, Alt+↑/↓ 이전·다음 조문),
 *   저장하지 않은 입력의 임시 보관(sessionStorage — 탭을 닫으면 사라진다), 리치 비고의 표 보기·일반 비고 편집·표 비우기.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useUnsavedWarning } from '../../../hooks/useUnsavedWarning';
import { ARTICLE_TYPES, ALLOWED_PARENTS, isRichNote, parseRichNote, serializeRichNote, type Article, type ArticleType } from '../../../../shared/regulation';
import { useReg } from '../RegulationPage';
import { loadDraft } from '../../../lib/regulationData';
import { callFn, CallError, errorMessage } from '../../../lib/callables';
import { articleHead, RichTableView } from '../../../components/regulation/articleView';
import { matchesTerms, searchTerms } from '../../../lib/regulationSearch';
import { childTypeOf, suggestNumber } from '../../../lib/articleNumbering';
import { EmptyState, Notice, Spinner, BusySpinner } from '../../../components/common/ui';
import { markPractice } from '../../../lib/practice';
import { confirmDialog } from '../../../components/common/ConfirmDialog';
import { copyText } from '../../../lib/orgTypes';

interface FormState {
    id?: string;
    type: ArticleType;
    number: string;
    title: string;
    body: string;
    note: string;
    parent: string;
    baseHash: string;
}

const emptyForm = (baseHash: string): FormState => ({ type: '조', number: '', title: '', body: '', note: '', parent: '', baseHash });
/** 수정 여부 비교용 — 입력 칸 값만 */
const fieldsOf = (f: FormState) => JSON.stringify([f.type, f.number, f.title, f.body, f.note, f.parent]);

/** 저장하지 않은 입력 임시 보관 — (기관, 규정, 조문) 단위. 탭을 닫으면 사라진다 */
const backupKey = (orgId: string, regId: string, articleId: string | undefined) => `editBackup:${orgId}:${regId}:${articleId ?? 'new'}`;
function readBackup(key: string): Omit<FormState, 'baseHash' | 'id'> | null {
    try {
        const v = JSON.parse(sessionStorage.getItem(key) ?? 'null') as unknown;
        return v && typeof v === 'object' && typeof (v as FormState).body === 'string' ? (v as FormState) : null;
    } catch {
        return null;
    }
}
function writeBackup(key: string, f: FormState | null) {
    try {
        if (f) sessionStorage.setItem(key, JSON.stringify({ type: f.type, number: f.number, title: f.title, body: f.body, note: f.note, parent: f.parent }));
        else sessionStorage.removeItem(key);
    } catch {
        // 저장소를 못 쓰는 환경(사생활 보호 창 등) — 보관 없이 계속
    }
}

export default function EditTab() {
    const { orgId, reg } = useReg();
    const [draft, setDraft] = useState<Article[] | null>(null);
    const [loadedHash, setLoadedHash] = useState<string | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [form, setForm] = useState<FormState | null>(null);
    // 폼을 열었을 때의 값 — 지금 값과 다르면 저장하지 않은 수정이 있는 것
    const [origin, setOrigin] = useState('');
    const formRef = useRef<HTMLElement>(null);
    const [q, setQ] = useState('');
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<{ tone: 'success' | 'error' | 'warning'; text: string; issues?: string[] } | null>(null);
    // [저장 후 다음 조문] — 저장 뒤 초안을 다시 읽으면 이 조문(또는 새 조항 틀)을 연다
    const [pendingOpen, setPendingOpen] = useState<{ id?: string; template?: Omit<FormState, 'baseHash'> } | null>(null);
    // 이 조문에 지난번 저장하지 않은 입력이 남아 있으면 복구를 묻는다
    const [restorable, setRestorable] = useState<Omit<FormState, 'baseHash' | 'id'> | null>(null);
    const formEl = useRef<HTMLFormElement>(null);

    // 초안이 바뀌면 목록만 새로 읽는다 (열린 폼은 그대로 둔다)
    useEffect(() => {
        let alive = true;
        setLoadError(null);
        loadDraft(orgId, reg)
            .then((rows) => {
                if (!alive) return;
                setDraft(rows);
                setLoadedHash(reg.draftHash);
            })
            .catch((e) => alive && setLoadError(errorMessage(e)));
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orgId, reg.id, reg.draftHash]);

    const byId = useMemo(() => new Map((draft ?? []).map((a) => [a.id, a])), [draft]);
    const depth = (a: Article) => {
        let d = 0;
        let p = a.parent;
        while (p && byId.has(p) && d < 10) {
            d++;
            p = byId.get(p)!.parent;
        }
        return d;
    };
    // 검색은 규정 보기와 같은 기준(띄어쓰기 무시, 낱말 모두 포함)
    const visible = useMemo(() => {
        const rows = draft ?? [];
        const terms = searchTerms(q).map((t) => t.replace(/\s+/g, ''));
        if (!terms.length) return rows;
        return rows.filter((a) => matchesTerms(`${a.number} ${a.title} ${a.body}`, terms));
    }, [draft, q]);

    const stale = form && loadedHash && form.baseHash !== loadedHash;
    const dirty = !!form && fieldsOf(form) !== origin;
    useUnsavedWarning(dirty);

    // 고친 내용을 임시 보관(저장·취소·버리기 하면 지운다)
    const formKey = form ? backupKey(orgId, reg.id, form.id) : null;
    useEffect(() => {
        if (formKey && dirty && form) writeBackup(formKey, form);
    }, [formKey, dirty, form]);

    // 저장 뒤 초안을 다시 읽으면(해시가 바뀌면) 예약해 둔 조문을 연다
    useEffect(() => {
        if (!pendingOpen || !draft || !loadedHash) return;
        if (pendingOpen.id) {
            const a = draft.find((x) => x.id === pendingOpen.id);
            if (a) open(a, true);
        } else if (pendingOpen.template) show({ ...pendingOpen.template, baseHash: loadedHash }, true);
        setPendingOpen(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [draft, loadedHash]);

    /** 저장하지 않은 수정이 있으면 버릴지 묻는다 — 다른 조문을 눌러 조용히 사라지던 문제(2026-11-14) */
    const discardOk = async () => {
        if (!dirty) return true;
        const ok = await confirmDialog({ title: '저장하지 않은 수정 내용을 버릴까요?', confirmLabel: '버리기', danger: true });
        if (ok && form) writeBackup(backupKey(orgId, reg.id, form.id), null);
        return ok;
    };

    function show(next: FormState, keepResult = false) {
        if (!keepResult) setResult(null);
        setForm(next);
        setOrigin(fieldsOf(next));
        const saved = readBackup(backupKey(orgId, reg.id, next.id));
        setRestorable(saved && JSON.stringify([saved.type, saved.number, saved.title, saved.body, saved.note, saved.parent]) !== fieldsOf(next) ? saved : null);
        // 좁은 화면에서는 폼이 목록 아래에 있어 눌러도 보이지 않는다 — 폼으로 스크롤한다
        if (window.matchMedia('(max-width: 1023.98px)').matches) {
            const smooth = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
            requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }));
        }
    }
    function open(a: Article, keepResult = false) {
        show({ id: a.id, type: a.type, number: a.number, title: a.title, body: a.body, note: a.note, parent: a.parent, baseHash: loadedHash! }, keepResult);
    }
    async function reopen() {
        if (!form) return;
        const latest = form.id ? byId.get(form.id) : null;
        // 최신 내용으로 바꾸면 내 입력이 사라진다 — 고친 것이 있으면 먼저 묻는다(2026-11-15)
        if (dirty && !(await confirmDialog({ title: '내 입력을 버리고 최신 내용을 불러올까요?', body: '먼저 [내 입력 복사]로 옮겨 두면 다시 붙여 넣을 수 있습니다.', confirmLabel: '최신 내용 불러오기', danger: true }))) return;
        if (form.id && !latest) {
            setForm(null);
            setResult({ tone: 'warning', text: '이 조문은 다른 화면에서 삭제되었습니다.' });
            return;
        }
        if (latest) open(latest); // 다시 열기는 사용자가 누른 것 — 최신 내용으로 바꾼다
        else setForm({ ...form, baseHash: loadedHash! });
    }
    /** 충돌했을 때 내 입력을 그대로 두고 최신 초안 기준으로 저장할 수 있게 한다 — 저장하면 이 조문은 내 입력으로 바뀐다 */
    async function keepMine() {
        if (!form || !loadedHash) return;
        if (form.id && !byId.get(form.id)) {
            setResult({ tone: 'warning', text: '이 조문은 다른 화면에서 삭제되었습니다. [내 입력 복사]로 옮긴 뒤 새 조항으로 추가하세요.' });
            return;
        }
        if (!(await confirmDialog({ title: '내 입력으로 이어서 저장할까요?', body: '저장하면 다른 화면에서 바꾼 이 조문의 내용은 내 입력으로 바뀝니다. 다른 조문의 변경은 그대로 둡니다.', confirmLabel: '내 입력 유지' }))) return;
        setForm({ ...form, baseHash: loadedHash });
    }
    async function copyMine() {
        if (!form) return;
        const text = [[form.number, form.title && `(${form.title})`].filter(Boolean).join(''), form.body, form.note && `비고: ${form.note}`].filter(Boolean).join('\n');
        const ok = await copyText(text);
        setResult({ tone: ok ? 'success' : 'error', text: ok ? '내 입력을 복사했습니다.' : '복사하지 못했습니다. 본문 칸을 직접 선택해 복사하세요.' });
    }
    const latestOfForm = form?.id ? byId.get(form.id) : undefined;

    const parentOptions = useMemo(() => {
        if (!form || !draft) return [];
        const allowed = ALLOWED_PARENTS[form.type];
        return draft.filter((a) => allowed.includes(a.type) && a.id !== form.id);
    }, [form, draft]);

    /** 지금 조문 다음(초안 순서) 조문 — [저장 후 다음 조문]·Alt+↓ */
    const neighbor = (dir: 1 | -1): Article | undefined => {
        const rows = draft ?? [];
        if (!form?.id) return dir === 1 ? undefined : rows.at(-1);
        const i = rows.findIndex((a) => a.id === form.id);
        return i < 0 ? undefined : rows[i + dir];
    };
    /** 선택한 조문 아래에 하위 항목 / 같은 수준 다음 항목을 새로 만든다(구분·상위·번호를 미리 채움) */
    async function addRelative(a: Article, kind: 'child' | 'sibling') {
        if (!(await discardOk()) || !loadedHash) return;
        const rows = draft ?? [];
        const type = kind === 'child' ? childTypeOf(a.type) : a.type;
        if (!type) return;
        const parent = kind === 'child' ? a.id : a.parent;
        show({ type, number: suggestNumber(rows, parent, type), title: '', body: '', note: '', parent, baseHash: loadedHash });
    }

    async function save(e: FormEvent, then: 'close' | 'next' = 'close') {
        e.preventDefault();
        if (!form) return;
        setBusy(true);
        setResult(null);
        try {
            const r = await callFn<unknown, { articleId: string; changed: boolean }>('saveDraftArticle', {
                orgId,
                regId: reg.id,
                expectedHash: form.baseHash,
                article: { id: form.id, type: form.type, number: form.number, title: form.title, body: form.body, note: form.note, parent: form.parent },
            });
            if (reg.practice && r.changed) markPractice(reg.id, 'edit');
            writeBackup(backupKey(orgId, reg.id, form.id), null);
            if (then === 'next') {
                // 수정이면 다음 조문, 새 조항이면 같은 상위 아래 다음 번호의 새 조항 — 초안을 다시 읽은 뒤 연다
                const nextRow = form.id ? neighbor(1) : undefined;
                if (form.id && !nextRow) setForm(null);
                else if (nextRow && !r.changed) open(nextRow);
                else {
                    const tpl = form.id
                        ? null
                        : { type: form.type, number: suggestNumber([...(draft ?? []), { ...form, id: r.articleId, order: Number.MAX_SAFE_INTEGER } as Article], form.parent, form.type), title: '', body: '', note: '', parent: form.parent };
                    setPendingOpen(nextRow ? { id: nextRow.id } : tpl ? { template: tpl } : null);
                    if (!r.changed && tpl) show({ ...tpl, baseHash: loadedHash! });
                }
            } else setForm(null);
            setResult({ tone: 'success', text: r.changed ? '초안에 저장했습니다. (공식 규정은 확정 전까지 바뀌지 않습니다)' : '바뀐 내용이 없습니다.' });
        } catch (err) {
            const issues = err instanceof CallError ? err.issues.map((i) => i.message) : [];
            setResult({ tone: err instanceof CallError && err.isConflict ? 'warning' : 'error', text: errorMessage(err), issues });
        } finally {
            setBusy(false);
        }
    }

    async function remove() {
        if (!form?.id) return;
        if (!await confirmDialog({ title: `'${articleHead(form) || form.type}'을(를) 초안에서 삭제할까요?`, body: '확정본에는 영향이 없습니다.', confirmLabel: '삭제', danger: true })) return;
        setBusy(true);
        setResult(null);
        try {
            await callFn('deleteDraftArticle', { orgId, regId: reg.id, articleId: form.id, expectedHash: form.baseHash });
            writeBackup(backupKey(orgId, reg.id, form.id), null);
            setResult({ tone: 'success', text: '초안에서 삭제했습니다.' });
            setForm(null);
        } catch (err) {
            setResult({ tone: err instanceof CallError && err.isConflict ? 'warning' : 'error', text: errorMessage(err) });
        } finally {
            setBusy(false);
        }
    }

    // 단축키 — Ctrl/⌘+S 저장, Alt+↑/↓ 이전·다음 조문(버릴 수정이 있으면 먼저 묻는다)
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === 's') {
                if (!formEl.current) return;
                ev.preventDefault();
                if (!busy) formEl.current.requestSubmit();
            } else if (ev.altKey && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
                const target = neighbor(ev.key === 'ArrowDown' ? 1 : -1);
                if (!target) return;
                ev.preventDefault();
                void (async () => (await discardOk()) && open(target))();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    if (loadError) return <Notice tone="error" title="초안을 불러오지 못했습니다">{loadError}</Notice>;
    if (!draft) return <Spinner />;

    const rich = form && isRichNote(form.note) ? parseRichNote(form.note) : null;
    /** 리치 비고의 일반 비고·표를 바꾼다(원문 연혁은 그대로) */
    const setRich = (patch: { plainNote?: string; clearTables?: boolean }) => {
        if (!form || !rich?.ok) return;
        const v = rich.value;
        setForm({ ...form, note: serializeRichNote({ ...v, plainNote: patch.plainNote ?? v.plainNote, tables: patch.clearTables ? [] : v.tables }) });
    };
    const selected = form?.id ? byId.get(form.id) : undefined;

    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <section className="rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-4">
                <div className="mb-3 flex gap-2">
                    <label className="sr-only" htmlFor="draft-q">
                        초안 검색
                    </label>
                    <input id="draft-q" className="input" placeholder="초안 검색" value={q} onChange={(e) => setQ(e.target.value)} />
                    <button type="button" className="btn-primary shrink-0" onClick={async () => (await discardOk()) && show(emptyForm(loadedHash!))}>
                        새 조항
                    </button>
                </div>
                <p className="mb-2 text-xs text-surface-500 dark:text-surface-400">작업 초안 {draft.length}개 항목</p>
                {draft.length === 0 ? (
                    <EmptyState title="초안이 비어 있습니다">‘가져오기’로 기존 규정 원문을 한 번에 등록하거나, ‘새 조항’으로 하나씩 추가하세요.</EmptyState>
                ) : (
                    <ul className="max-h-[65vh] space-y-0.5 overflow-y-auto pr-1">
                        {visible.map((a) => (
                            <li key={a.id}>
                                <button
                                    type="button"
                                    onClick={async () => form?.id !== a.id && (await discardOk()) && open(a)}
                                    className={`w-full truncate rounded-lg px-2 py-1.5 text-left text-sm hover:bg-primary-50 dark:hover:bg-primary-900/30 ${form?.id === a.id ? 'bg-primary-100 dark:bg-primary-900/50 font-medium' : ''}`}
                                    style={{ paddingLeft: `${0.5 + depth(a) * 0.9}rem` }}
                                    aria-current={form?.id === a.id ? 'true' : undefined}
                                    aria-label={`${depth(a) + 1}단계 ${a.type} ${articleHead(a) || a.body.slice(0, 30)}`}
                                >
                                    <span className="mr-1 text-xs text-surface-500 dark:text-surface-400">{a.type}</span>
                                    {articleHead(a) || a.body.slice(0, 30)}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <section ref={formRef} className="scroll-mt-20 space-y-3">
                {result && (
                    <Notice tone={result.tone}>
                        {result.text}
                        {result.issues && result.issues.length > 0 && (
                            <ul className="mt-1 list-disc pl-5">
                                {result.issues.slice(0, 8).map((m, i) => <li key={i}>{m}</li>)}
                            </ul>
                        )}
                    </Notice>
                )}
                {!form ? (
                    <EmptyState title="왼쪽에서 조문을 고르거나 ‘새 조항’을 누르세요" />
                ) : (
                    <form ref={formEl} onSubmit={(e) => void save(e)} className="space-y-3 rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="font-semibold">{form.id ? '조문 수정' : '새 조항'}</h2>
                            {selected && (
                                <div className="flex flex-wrap gap-1">
                                    {childTypeOf(selected.type) && (
                                        <button type="button" className="btn-ghost text-sm" onClick={() => void addRelative(selected, 'child')}>
                                            + 하위 {childTypeOf(selected.type)} 추가
                                        </button>
                                    )}
                                    <button type="button" className="btn-ghost text-sm" onClick={() => void addRelative(selected, 'sibling')}>
                                        + 다음 {selected.type} 추가
                                    </button>
                                </div>
                            )}
                        </div>
                        <p className="text-xs text-surface-500 dark:text-surface-400">단축키: Ctrl(⌘)+S 저장 · Alt+↑/↓ 이전·다음 조문</p>
                        {restorable && (
                            <Notice tone="info" title="저장하지 않은 입력이 남아 있습니다">
                                <p>이 조문을 고치다 저장하지 않고 떠난 입력이 이 탭에 보관되어 있습니다.</p>
                                <div className="mt-2 flex gap-4">
                                    <button type="button" className="font-semibold underline" onClick={() => { setForm({ ...form, ...restorable }); setRestorable(null); }}>
                                        보관한 입력으로 복구
                                    </button>
                                    <button type="button" className="font-semibold underline" onClick={() => { writeBackup(backupKey(orgId, reg.id, form.id), null); setRestorable(null); }}>
                                        버리기
                                    </button>
                                </div>
                            </Notice>
                        )}
                        {stale && (
                            <Notice tone="warning" title="다른 화면에서 초안이 바뀌었습니다">
                                <p>이 폼은 이전 초안을 기준으로 열렸습니다. 그대로 저장하면 거부됩니다. 내 입력은 아래 칸에 그대로 있습니다.</p>
                                {latestOfForm && (
                                    <details className="mt-2">
                                        <summary className="cursor-pointer font-medium">최신 내용과 비교</summary>
                                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                            <div className="diff-del rounded p-2 pl-3">
                                                <b>내 입력</b>
                                                <p className="whitespace-pre-wrap">{form.body}</p>
                                            </div>
                                            <div className="diff-add rounded p-2 pl-3">
                                                <b>최신 초안</b>
                                                <p className="whitespace-pre-wrap">{latestOfForm.body}</p>
                                            </div>
                                        </div>
                                    </details>
                                )}
                                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                                    <button type="button" className="font-semibold underline" onClick={() => void copyMine()}>
                                        내 입력 복사
                                    </button>
                                    <button type="button" className="font-semibold underline" onClick={() => void keepMine()}>
                                        내 입력으로 이어서 저장
                                    </button>
                                    <button type="button" className="font-semibold underline" onClick={() => void reopen()}>
                                        최신 내용 다시 불러오기
                                    </button>
                                </div>
                            </Notice>
                        )}
                        <div className="grid gap-3 sm:grid-cols-3">
                            <div>
                                <label className="label" htmlFor="f-type">구분</label>
                                <select id="f-type" className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as ArticleType, parent: '' })}>
                                    {ARTICLE_TYPES.map((t) => <option key={t}>{t}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="label" htmlFor="f-number">번호</label>
                                <input id="f-number" className="input" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} placeholder="제3조, ①, 1., 가." />
                            </div>
                            <div>
                                <label className="label" htmlFor="f-title">제목</label>
                                <input id="f-title" className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={form.type === '조' ? '조는 제목 필수' : ''} />
                            </div>
                        </div>
                        <div>
                            <label className="label" htmlFor="f-parent">상위 항목</label>
                            <select id="f-parent" className="input" value={form.parent} onChange={(e) => setForm({ ...form, parent: e.target.value })}>
                                <option value="">(최상위)</option>
                                {parentOptions.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {'· '.repeat(depth(p))}
                                        {p.type} {articleHead(p) || p.body.slice(0, 20)}
                                    </option>
                                ))}
                            </select>
                            <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                                {ALLOWED_PARENTS[form.type].length ? `${form.type}의 상위 항목: ${ALLOWED_PARENTS[form.type].join('·')}` : `${form.type}은(는) 최상위 항목입니다.`}
                            </p>
                        </div>
                        <div>
                            <label className="label" htmlFor="f-body">본문</label>
                            <textarea id="f-body" className="input min-h-40 font-[inherit]" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
                            <p className="mt-1 text-right text-xs text-surface-500 dark:text-surface-400">{form.body.length.toLocaleString()} / 45,000자</p>
                        </div>
                        {rich ? (
                            rich.ok ? (
                                <div className="space-y-2">
                                    <Notice tone="info" title="별지 표·원문 연혁이 있는 비고">
                                        표 {rich.value.tables.length}개, 원문 연혁 {rich.value.originalHistory.length}개가 연결되어 있습니다. 표 칸은 이 화면에서 고칠 수 없으며, 저장해도 그대로 유지됩니다.
                                    </Notice>
                                    {rich.value.tables.length > 0 && (
                                        <details className="rounded-xl border border-surface-200 p-2 dark:border-surface-700">
                                            <summary className="cursor-pointer text-sm font-medium">첨부 표 보기 ({rich.value.tables.length}개)</summary>
                                            <div className="mt-2 space-y-3 overflow-x-auto">
                                                {rich.value.tables.map((t, i) => (
                                                    <div key={i}>
                                                        <p className="mb-1 text-xs font-semibold">[표 {i + 1}{t.caption ? ` ${t.caption}` : ''}]</p>
                                                        <RichTableView table={t} />
                                                    </div>
                                                ))}
                                            </div>
                                            <button
                                                type="button"
                                                className="btn-soft-red mt-2 text-sm"
                                                onClick={async () => {
                                                    if (await confirmDialog({ title: '첨부 표를 모두 비울까요?', body: '저장해야 반영됩니다. 원문 연혁과 일반 비고는 남습니다.', confirmLabel: '표 비우기', danger: true })) setRich({ clearTables: true });
                                                }}
                                            >
                                                첨부 표 비우기
                                            </button>
                                        </details>
                                    )}
                                    <div>
                                        <label className="label" htmlFor="f-plain-note">일반 비고</label>
                                        <textarea id="f-plain-note" className="input min-h-16" value={rich.value.plainNote} onChange={(e) => setRich({ plainNote: e.target.value })} />
                                    </div>
                                </div>
                            ) : (
                                <Notice tone="warning" title="비고 데이터 형식이 올바르지 않습니다">저장이 거부될 수 있습니다. 비고를 비우려면 관리자에게 알려 주세요.</Notice>
                            )
                        ) : (
                            <div>
                                <label className="label" htmlFor="f-note">비고</label>
                                <textarea id="f-note" className="input min-h-16" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                            </div>
                        )}
                        <div className="flex flex-wrap justify-between gap-2">
                            <div className="flex flex-wrap gap-2">
                                <button className="btn-primary" disabled={busy}><BusySpinner on={busy} />{busy ? '저장 중…' : '초안 저장'}</button>
                                <button type="button" className="btn-secondary" disabled={busy} onClick={(e) => void save(e as unknown as FormEvent, 'next')}>
                                    {form.id ? '저장 후 다음 조문' : '저장 후 다음 조항 추가'}
                                </button>
                                <button
                                    type="button"
                                    className="btn-ghost"
                                    onClick={async () => {
                                        if (!(await discardOk())) return;
                                        writeBackup(backupKey(orgId, reg.id, form.id), null);
                                        setForm(null);
                                    }}
                                    disabled={busy}
                                >
                                    취소
                                </button>
                            </div>
                            {form.id && (
                                <button type="button" className="btn-soft-red" onClick={() => void remove()} disabled={busy}>
                                    초안에서 삭제
                                </button>
                            )}
                        </div>
                    </form>
                )}
            </section>
        </div>
    );
}

