/**
 * 단순 정정 (CORRECT-01) — 의미 변경이 없는 오탈자·띄어쓰기를 최신 확정본에 덧씌운다.
 * 새 버전을 만들지 않고, 버전·승인일·시행일·개정 연혁은 그대로다. 원본 스냅샷도 바뀌지 않는다.
 * 제목·본문·비고만 고칠 수 있다. 의미가 바뀌는지는 시스템이 판단하지 않는다 — 담당자가 확인한다.
 */
import { useEffect, useState } from 'react';
import { useUnsavedWarning } from '../../../hooks/useUnsavedWarning';
import { isRichNote, type Article } from '../../../../shared/regulation';
import { useReg } from '../RegulationPage';
import { callFn, CallError, errorMessage } from '../../../lib/callables';
import { loadCurrentArticles } from '../../../lib/regulationData';
import { articleHead } from '../../../components/regulation/articleView';
import { Card, Notice, Spinner, BusySpinner } from '../../../components/common/ui';

interface Plan {
    planHash: string;
    before: { title: string; body: string; note: string };
    after: { title: string; body: string; note: string };
    fields: ('title' | 'body' | 'note')[];
    draftSyncFields: ('title' | 'body' | 'note')[];
}
const LABEL = { title: '제목', body: '본문', note: '비고' } as const;

export default function CorrectionTab() {
    const { orgId, reg, commits } = useReg();
    const head = commits[commits.length - 1]!;
    // 최신 확정본 하나만 고치므로 그 묶음과 정정만 읽는다(전체 연혁은 필요 없다). 정정이 반영되면 다시 읽는다.
    const [rows, setRows] = useState<Article[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let alive = true;
        setError(null);
        loadCurrentArticles(orgId, reg.id, head)
            .then((r) => alive && setRows(r))
            .catch((e) => alive && setError(errorMessage(e)));
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orgId, reg.id, head.id, reg.correctionSeq]);

    const [articleId, setArticleId] = useState('');
    const [edit, setEdit] = useState({ title: '', body: '', note: '' });
    const [reason, setReason] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const [plan, setPlan] = useState<Plan | null>(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ tone: 'success' | 'error' | 'warning'; text: string } | null>(null);

    const current = rows?.find((a) => a.id === articleId);
    // 정정 내용을 고치다 반영하지 않고 떠나면 묻는다(2026-11-15)
    useUnsavedWarning(!!current && (edit.title !== current.title || edit.body !== current.body || edit.note !== current.note || reason.trim() !== '') && msg?.tone !== 'success');
    function pick(id: string) {
        const a = rows?.find((x) => x.id === id);
        setArticleId(id);
        setPlan(null);
        setMsg(null);
        if (a) setEdit({ title: a.title, body: a.body, note: a.note });
    }
    const input = () => ({
        orgId,
        regId: reg.id,
        commitId: head.id,
        articleId,
        changes: current && isRichNote(current.note) ? { title: edit.title, body: edit.body } : edit,
        reason,
        confirmed,
    });

    async function preview() {
        setBusy(true);
        setMsg(null);
        try {
            setPlan(await callFn<unknown, Plan>('previewCorrection', input()));
        } catch (e) {
            setMsg({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }
    async function apply() {
        if (!plan) return;
        setBusy(true);
        setMsg(null);
        try {
            await callFn('applyCorrection', { ...input(), planHash: plan.planHash });
            setMsg({ tone: 'success', text: `${head.version}에 정정을 반영했습니다. 이미 출력한 문서는 다시 출력하세요.` });
            setPlan(null);
            setArticleId('');
            setReason('');
            setConfirmed(false);
        } catch (e) {
            setMsg({ tone: e instanceof CallError && e.isConflict ? 'warning' : 'error', text: errorMessage(e) });
            setPlan(null);
        } finally {
            setBusy(false);
        }
    }

    if (error) return <Notice tone="error">{error}</Notice>;
    if (!rows) return <Spinner />;

    return (
        <div className="space-y-4">
            <Notice tone="info" title={`대상: 최신 확정본 ${head.version}`}>
                오탈자·띄어쓰기처럼 의미가 바뀌지 않는 수정만 하세요. 번호·구분·상위 항목·순서를 바꾸거나 내용이 달라지면 ‘규정 편집’ 후 개정 확정으로 처리합니다.
            </Notice>
            <Card>
                <label className="label" htmlFor="cor-article">정정할 조문</label>
                <select id="cor-article" className="input" value={articleId} onChange={(e) => pick(e.target.value)}>
                    <option value="">선택하세요</option>
                    {rows.map((a) => (
                        <option key={a.id} value={a.id}>
                            {a.type} {articleHead(a) || a.body.slice(0, 30)}
                        </option>
                    ))}
                </select>

                {current && (
                    <div className="mt-4 space-y-3">
                        <div>
                            <label className="label" htmlFor="cor-title">제목</label>
                            <input id="cor-title" className="input" value={edit.title} onChange={(e) => { setEdit({ ...edit, title: e.target.value }); setPlan(null); }} />
                        </div>
                        <div>
                            <label className="label" htmlFor="cor-body">본문</label>
                            <textarea id="cor-body" className="input min-h-32" value={edit.body} onChange={(e) => { setEdit({ ...edit, body: e.target.value }); setPlan(null); }} />
                        </div>
                        {!isRichNote(current.note) && (
                            <div>
                                <label className="label" htmlFor="cor-note">비고</label>
                                <textarea id="cor-note" className="input min-h-16" value={edit.note} onChange={(e) => { setEdit({ ...edit, note: e.target.value }); setPlan(null); }} />
                            </div>
                        )}
                        <div>
                            <label className="label" htmlFor="cor-reason">정정 사유</label>
                            <input id="cor-reason" className="input" maxLength={1000} value={reason} onChange={(e) => { setReason(e.target.value); setPlan(null); }} placeholder="예: 띄어쓰기 오류 수정" />
                        </div>
                        <label className="flex items-start gap-2 text-sm">
                            <input type="checkbox" checked={confirmed} onChange={(e) => { setConfirmed(e.target.checked); setPlan(null); }} />
                            의미 변경이 없는 단순 정정임을 확인했습니다.
                        </label>
                        <button type="button" className="btn-primary" disabled={busy || !reason.trim() || !confirmed} onClick={() => void preview()}>
                            <BusySpinner on={busy && !plan} />{busy && !plan ? '확인 중…' : '정정 전후 확인'}
                        </button>
                    </div>
                )}
            </Card>

            {plan && (
                <Card>
                    <h2 className="font-semibold">정정 전후</h2>
                    {plan.fields.map((f) => (
                        <div key={f} className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                            <div className="diff-del rounded p-2 pl-3"><b>{LABEL[f]} (전)</b><p className="whitespace-pre-wrap">{plan.before[f]}</p></div>
                            <div className="diff-add rounded p-2 pl-3"><b>{LABEL[f]} (후)</b><p className="whitespace-pre-wrap">{plan.after[f]}</p></div>
                        </div>
                    ))}
                    <p className="mt-3 text-sm text-surface-500 dark:text-surface-400">
                        {plan.draftSyncFields.length ? `작업 초안의 같은 조문 ${plan.draftSyncFields.map((f) => LABEL[f]).join('·')}도 함께 고칩니다.` : '작업 초안은 바뀌지 않습니다.'}
                    </p>
                    <button type="button" className="btn-primary mt-3" disabled={busy} onClick={() => void apply()}>
                        <BusySpinner on={busy} />{busy ? '반영 중…' : '정정 반영'}
                    </button>
                </Card>
            )}
            {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        </div>
    );
}
