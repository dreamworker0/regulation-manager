/**
 * 검토·확정 (COMMIT-01, BASE-01).
 *
 * 1. 변경사항 비교 — 직전 확정본(정정 반영) 대비 초안의 신설·수정·삭제·이동
 * 2. 승인 정보 입력 후 확정 — 검토 때 받은 기준값 3종(초안 해시·직전 커밋·직전 스냅샷 해시)을 함께 보낸다.
 *    그 사이 초안이 바뀌거나 다른 확정·정정이 생기면 서버가 거부하고 재검토를 요구한다.
 * 확정본이 하나도 없으면 "기준본 이관"(이미 시행 중인 규정 1회 등록)을 고를 수 있다.
 * 시스템은 승인 문서의 진위를 검증하지 않는다(CORE-06) — 화면에 분명히 안내한다.
 */
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { todayKST, type CommitChange, type DiffSummary } from '../../../../shared/regulation';
import { useReg } from '../RegulationPage';
import { callFn, CallError, errorMessage } from '../../../lib/callables';
import { articleHead, KIND_BADGE, FIELD_LABEL } from '../../../components/regulation/articleView';
import { Card, Notice, BusySpinner } from '../../../components/common/ui';
import { AiSummaryButton } from '../../../components/regulation/AiSummary';
import { confirmDialog } from '../../../components/common/ConfirmDialog';
import { BeforeAfter } from '../../../components/regulation/WordDiff';
import { articleText } from '../../../components/regulation/articleView';
import { useUnsavedWarning } from '../../../hooks/useUnsavedWarning';

interface Preview {
    mode: 'AMENDMENT' | 'BASELINE';
    changes: CommitChange[];
    summary: DiffSummary;
    draftHash: string;
    baseCommitId: string | null;
    baseSnapshotHash: string | null;
    nextVersion: string;
}

export default function CommitTab() {
    const { orgId, reg, commits, isAdmin } = useReg();
    const canBaseline = commits.length === 0;
    const [mode, setMode] = useState<'AMENDMENT' | 'BASELINE'>(canBaseline ? 'BASELINE' : 'AMENDMENT');
    const [preview, setPreview] = useState<Preview | null>(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ tone: 'success' | 'error' | 'warning'; text: string; issues?: string[] } | null>(null);
    const today = todayKST();
    const last = commits[commits.length - 1];
    const [f, setF] = useState({ reason: '', basis: '', approved: today, effective: today, source: '', compared: false });
    // 승인 정보를 적다가 확정하지 않고 떠나면 묻는다(확정에 성공하면 묻지 않는다)
    useUnsavedWarning(!!(f.reason.trim() || f.basis.trim() || f.source.trim()) && msg?.tone !== 'success');

    async function review() {
        setBusy(true);
        setMsg(null);
        try {
            setPreview(await callFn<unknown, Preview>('previewCommit', { orgId, regId: reg.id, mode }));
        } catch (e) {
            setMsg({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!preview) return;
        const label = mode === 'BASELINE' ? '기준본으로 이관' : `${preview.nextVersion}로 확정`;
        if (!await confirmDialog({ title: `${label}할까요?`, body: '확정본은 수정·삭제할 수 없습니다. 실제 결재·의결을 마친 내용인지 확인하세요.' , confirmLabel: mode === 'BASELINE' ? '이관' : '확정' })) return;
        setBusy(true);
        setMsg(null);
        try {
            const base = { orgId, regId: reg.id, reason: f.reason, basis: f.basis, approved: f.approved, effective: f.effective, draftHash: preview.draftHash, baseCommitId: preview.baseCommitId, baseSnapshotHash: preview.baseSnapshotHash };
            const r = await callFn<unknown, { version: string }>(mode === 'BASELINE' ? 'createBaseline' : 'createCommit', mode === 'BASELINE' ? { ...base, source: f.source, compared: f.compared } : base);
            setMsg({ tone: 'success', text: `${r.version}로 확정했습니다. 시행일(${f.effective})부터 ‘규정 보기’에 적용됩니다.` });
            setPreview(null);
            setF({ ...f, reason: '', basis: '', source: '', compared: false });
        } catch (err) {
            const conflict = err instanceof CallError && err.isConflict;
            setMsg({ tone: conflict ? 'warning' : 'error', text: errorMessage(err), issues: err instanceof CallError ? err.issues.map((i) => i.message) : [] });
            if (conflict) setPreview(null);
        } finally {
            setBusy(false);
        }
    }

    const stale = preview && preview.draftHash !== reg.draftHash;

    return (
        <div className="space-y-4">
            {reg.practice ? (
                <Notice tone="info" title="연습용 규정입니다">
                    실제 규정에 영향이 없으니 마음껏 확정해 보세요. 실제 규정에서는 결재·의결을 마친 뒤에만 확정하고, 확정본은 고치거나 지울 수 없습니다.
                </Notice>
            ) : (
                <Notice tone="warning" title="실제 결재·의결을 마친 뒤 등록하세요">
                    이 시스템은 승인 문서가 진짜인지, 법적으로 유효한지 확인하지 않습니다. 확정은 실제 승인을 대신하지 않으며, 확정본은 나중에 수정·삭제할 수 없습니다.
                </Notice>
            )}

            <Card>
                <h2 className="font-semibold">1. 변경사항 검토</h2>
                {canBaseline && (
                    <fieldset className="mt-3 space-y-2 text-sm">
                        <legend className="sr-only">등록 유형</legend>
                        <label className="flex items-start gap-2">
                            <input type="radio" name="mode" checked={mode === 'BASELINE'} onChange={() => { setMode('BASELINE'); setPreview(null); }} />
                            <span><b>기준본 이관</b> — 이미 시행 중인 기존 규정을 처음 등록합니다. 한 번만 할 수 있습니다.</span>
                        </label>
                        <label className="flex items-start gap-2">
                            <input type="radio" name="mode" checked={mode === 'AMENDMENT'} onChange={() => { setMode('AMENDMENT'); setPreview(null); }} />
                            <span><b>제정</b> — 새로 만든 규정을 처음 확정합니다. 모든 조문이 ‘신설’로 기록됩니다.</span>
                        </label>
                        {/* 규정집에서 여러 규정을 가져왔으면 같은 칸을 한 번만 쓰는 화면이 있다(2026-12-04) */}
                        {isAdmin && !reg.practice && mode === 'BASELINE' && (
                            <p className="text-surface-600 dark:text-surface-300">
                                규정집에서 여러 규정을 가져왔다면 <Link to="/app/baseline" className="underline">한 번에 기준본 등록</Link>에서 사유·근거·출처를 한 번만 쓰고 규정마다 날짜만 확인할 수 있습니다.
                            </p>
                        )}
                    </fieldset>
                )}
                <button type="button" className="btn-primary mt-3" onClick={() => void review()} disabled={busy}>
                    <BusySpinner on={busy && !preview} />{busy && !preview ? '비교 중…' : '변경사항 비교하기'}
                </button>

                {preview && (
                    <div className="mt-4">
                        {stale && <Notice tone="warning">검토한 뒤 초안이 바뀌었습니다. 다시 비교하세요.</Notice>}
                        <p className="text-sm">
                            {mode === 'BASELINE'
                                ? `기준본 이관 대상 ${preview.summary.total}개 항목`
                                : `신설 ${preview.summary.added} · 수정 ${preview.summary.modified} · 삭제 ${preview.summary.deleted} · 이동 ${preview.summary.moved}`}
                        </p>
                        {mode === 'AMENDMENT' && (
                            <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto text-sm">
                                {preview.changes.map((c) => {
                                    const a = (c.after ?? c.before)!;
                                    return (
                                        <li key={c.articleId}>
                                            {/* 눌러서 전후 본문을 펼쳐 본다 — 바뀐 어절은 따로 강조(2026-11-15) */}
                                            <details>
                                                <summary className="flex cursor-pointer items-start gap-2">
                                                    <span className={KIND_BADGE[c.kind] ?? 'badge-neutral'}>{c.kind}</span>
                                                    <span>
                                                        {a.type} {articleHead(a) || a.body.slice(0, 30)}
                                                        {c.fields.length > 0 && <span className="text-surface-500 dark:text-surface-400"> ({c.fields.map((x) => FIELD_LABEL[x]).join('·')})</span>}
                                                    </span>
                                                </summary>
                                                <BeforeAfter before={articleText(c.before)} after={articleText(c.after)} />
                                            </details>
                                        </li>
                                    );
                                })}
                                {preview.changes.length === 0 && <li className="text-surface-500 dark:text-surface-400">직전 확정본과 달라진 내용이 없습니다.</li>}
                            </ul>
                        )}
                    </div>
                )}
            </Card>

            {preview && !stale && (mode === 'BASELINE' || preview.changes.length > 0) && (
                <Card>
                    <h2 className="font-semibold">2. 승인 정보 입력 후 {mode === 'BASELINE' ? '기준본 등록' : `${preview.nextVersion} 확정`}</h2>
                    <form onSubmit={submit} className="mt-3 space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                                <label className="label" htmlFor="c-approved">승인일</label>
                                <input id="c-approved" type="date" className="input" max={today} value={f.approved} onChange={(e) => setF({ ...f, approved: e.target.value })} required />
                            </div>
                            <div>
                                <label className="label" htmlFor="c-effective">시행일</label>
                                <input id="c-effective" type="date" className="input" min={last?.effective} value={f.effective} onChange={(e) => setF({ ...f, effective: e.target.value })} required />
                                {last && <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">직전 {last.version} 시행일 {last.effective} 이후여야 합니다.</p>}
                            </div>
                        </div>
                        <div>
                            <label className="label" htmlFor="c-reason">{mode === 'BASELINE' ? '이관 사유' : '개정 사유'}</label>
                            <textarea id="c-reason" className="input min-h-20" maxLength={4000} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} required />
                            {/* 개정일 때만 — 기준본 이관은 모든 조문이 '신설'이라 요약할 변경이 아니다 */}
                            {mode === 'AMENDMENT' && (
                                <div className="mt-2">
                                    <AiSummaryButton orgId={orgId} regId={reg.id} current={f.reason} onApply={(text) => setF((cur) => ({ ...cur, reason: text }))} />
                                </div>
                            )}
                        </div>
                        <div>
                            <label className="label" htmlFor="c-basis">승인 근거 (결재·의결 내역)</label>
                            <input id="c-basis" className="input" maxLength={4000} value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value })} placeholder="예: 2025년 제1차 이사회 의결" required />
                        </div>
                        {mode === 'BASELINE' && (
                            <>
                                <div>
                                    <label className="label" htmlFor="c-source">원본 출처</label>
                                    <input id="c-source" className="input" maxLength={2000} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="예: 2024년 개정 운영규정 결재본(문서번호 …)" required />
                                </div>
                                <label className="flex items-start gap-2 text-sm">
                                    <input type="checkbox" checked={f.compared} onChange={(e) => setF({ ...f, compared: e.target.checked })} />
                                    기존 승인본과 전체 본문을 대조했습니다.
                                </label>
                            </>
                        )}
                        <button className="btn-primary" disabled={busy || (mode === 'BASELINE' && !f.compared)}>
                            <BusySpinner on={busy} />{busy ? '확정 중…' : mode === 'BASELINE' ? '기준본 등록' : '개정 확정'}
                        </button>
                    </form>
                </Card>
            )}

            {msg && (
                <Notice tone={msg.tone}>
                    {msg.text}
                    {msg.issues && msg.issues.length > 0 && <ul className="mt-1 list-disc pl-5">{msg.issues.slice(0, 8).map((m, i) => <li key={i}>{m}</li>)}</ul>}
                </Notice>
            )}
        </div>
    );
}
