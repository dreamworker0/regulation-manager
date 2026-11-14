/**
 * 규정 편집 (DRAFT-01·02) — 작업 초안의 조문을 하나씩 추가·수정·삭제한다.
 *
 * - 편집 폼은 열 때의 초안 해시(baseHash)를 함께 들고 있다. 저장 요청에 그 해시를 보내므로,
 *   그 사이 다른 화면에서 초안이 바뀌었으면 서버가 거부한다.
 * - 초안이 바뀌어도 열려 있는 폼에 새 해시를 몰래 끼워 넣지 않는다(DRAFT-02). "다시 불러오기"를 눌러야 한다.
 * - 초안은 공식 규정이 아니다. 저장해도 현행 규정은 바뀌지 않는다(CORE-01).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useUnsavedWarning } from '../../../hooks/useUnsavedWarning';
import { ARTICLE_TYPES, ALLOWED_PARENTS, isRichNote, parseRichNote, type Article, type ArticleType } from '../../../../shared/regulation';
import { useReg } from '../RegulationPage';
import { loadDraft } from '../../../lib/regulationData';
import { callFn, CallError, errorMessage } from '../../../lib/callables';
import { articleHead } from '../../../components/regulation/articleView';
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
    const visible = useMemo(() => {
        const rows = draft ?? [];
        if (!q.trim()) return rows;
        const s = q.trim().toLowerCase();
        return rows.filter((a) => `${a.number} ${a.title} ${a.body}`.toLowerCase().includes(s));
    }, [draft, q]);

    const stale = form && loadedHash && form.baseHash !== loadedHash;
    const dirty = !!form && fieldsOf(form) !== origin;
    useUnsavedWarning(dirty);

    /** 저장하지 않은 수정이 있으면 버릴지 묻는다 — 다른 조문을 눌러 조용히 사라지던 문제(2026-11-14) */
    const discardOk = async () =>
        !dirty || (await confirmDialog({ title: '저장하지 않은 수정 내용을 버릴까요?', confirmLabel: '버리기', danger: true }));

    function show(next: FormState) {
        setResult(null);
        setForm(next);
        setOrigin(fieldsOf(next));
        // 좁은 화면에서는 폼이 목록 아래에 있어 눌러도 보이지 않는다 — 폼으로 스크롤한다
        if (window.matchMedia('(max-width: 1023.98px)').matches) {
            const smooth = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
            requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }));
        }
    }
    function open(a: Article) {
        show({ id: a.id, type: a.type, number: a.number, title: a.title, body: a.body, note: a.note, parent: a.parent, baseHash: loadedHash! });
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

    async function save(e: FormEvent) {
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
            setResult({ tone: 'success', text: r.changed ? '초안에 저장했습니다. (공식 규정은 확정 전까지 바뀌지 않습니다)' : '바뀐 내용이 없습니다.' });
            if (reg.practice && r.changed) markPractice(reg.id, 'edit');
            setForm(null);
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
            setResult({ tone: 'success', text: '초안에서 삭제했습니다.' });
            setForm(null);
        } catch (err) {
            setResult({ tone: err instanceof CallError && err.isConflict ? 'warning' : 'error', text: errorMessage(err) });
        } finally {
            setBusy(false);
        }
    }

    if (loadError) return <Notice tone="error" title="초안을 불러오지 못했습니다">{loadError}</Notice>;
    if (!draft) return <Spinner />;

    const rich = form && isRichNote(form.note) ? parseRichNote(form.note) : null;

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
                                >
                                    <span className="mr-1 text-xs text-surface-400 dark:text-surface-500">{a.type}</span>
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
                    <form onSubmit={save} className="space-y-3 rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-4">
                        <h2 className="font-semibold">{form.id ? '조문 수정' : '새 조항'}</h2>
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
                            <p className="mt-1 text-right text-xs text-surface-400 dark:text-surface-500">{form.body.length.toLocaleString()} / 45,000자</p>
                        </div>
                        {rich ? (
                            <Notice tone="info" title="별지 표·원문 연혁이 있는 비고">
                                {rich.ok
                                    ? `표 ${rich.value.tables.length}개, 원문 연혁 ${rich.value.originalHistory.length}개가 연결되어 있습니다. 표는 이 화면에서 고칠 수 없으며, 저장해도 그대로 유지됩니다.`
                                    : '비고 데이터 형식이 올바르지 않습니다. 저장이 거부될 수 있습니다.'}
                            </Notice>
                        ) : (
                            <div>
                                <label className="label" htmlFor="f-note">비고</label>
                                <textarea id="f-note" className="input min-h-16" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                            </div>
                        )}
                        <div className="flex flex-wrap justify-between gap-2">
                            <div className="flex gap-2">
                                <button className="btn-primary" disabled={busy}><BusySpinner on={busy} />{busy ? '저장 중…' : '초안 저장'}</button>
                                <button type="button" className="btn-ghost" onClick={async () => (await discardOk()) && setForm(null)} disabled={busy}>취소</button>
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

