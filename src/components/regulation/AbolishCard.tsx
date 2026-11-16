/**
 * 규정 폐지(관리·설정, 기관관리자, 2026-11-15) — 판단 규칙은 shared/regulation/abolition.ts, 저장은 abolishRegulation·cancelAbolition.
 * '보관'(목록 정리, 되돌리기 가능)과 달리 공식 결정이다: 폐지일부터 효력이 없고, 그 전 날짜로 조회하면 예전 규정이 보인다.
 * 폐지일 전에는 취소할 수 있고(취소도 기록), 지나면 되돌리지 않는다.
 */
import { useState } from 'react';
import { earliestAbolitionDate, isAbolishedAt, todayKST, validateAbolition } from '../../../shared/regulation';
import { callFn, errorMessage } from '../../lib/callables';
import { useRegulationList, type RegulationMeta } from '../../lib/regulationData';
import { Card, Notice, BusySpinner } from '../common/ui';
import { confirmDialog } from '../common/ConfirmDialog';

export function AbolishCard({ orgId, reg }: { orgId: string; reg: RegulationMeta }) {
    const today = todayKST();
    const regs = useRegulationList(orgId);
    const [effective, setEffective] = useState('');
    const [approved, setApproved] = useState(today);
    const [reason, setReason] = useState('');
    const [basis, setBasis] = useState('');
    const [replacedBy, setReplacedBy] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const [confirmName, setConfirmName] = useState('');
    const [cancelReason, setCancelReason] = useState('');
    const [problems, setProblems] = useState<string[]>([]);
    const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
    const [busy, setBusy] = useState(false);

    const a = reg.abolition;
    const candidates = (regs.list ?? []).filter((r) => r.id !== reg.id && r.status === 'active' && !r.practice && !isAbolishedAt(r.abolition, today));
    const draftChanged = !!reg.headSnapshotHash && reg.draftHash !== reg.headSnapshotHash;

    async function abolish() {
        const errs = validateAbolition(
            { effective, approved, reason, basis, replacedBy: replacedBy || null, confirmName },
            { today, regId: reg.id, regName: reg.name, hasCommit: !!reg.headCommitId, headEffective: reg.headEffective },
        );
        if (!confirmed) errs.push('실제로 의결을 마쳤는지 확인란에 표시해 주세요.');
        setProblems(errs);
        if (errs.length) return;
        if (!(await confirmDialog({ title: `「${reg.name}」을(를) ${effective}에 폐지할까요?`, body: '폐지일부터 효력이 없고 편집할 수 없습니다. 폐지일 전에는 취소할 수 있습니다.', confirmLabel: '폐지 확정', danger: true }))) return;
        setBusy(true);
        setMsg(null);
        try {
            await callFn('abolishRegulation', { orgId, regId: reg.id, effective, approved, reason, basis, replacedBy: replacedBy || null, confirmName: confirmName.trim() });
            setMsg({ tone: 'success', text: `${effective} 폐지로 정했습니다.` });
        } catch (e) {
            setMsg({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }

    async function cancel() {
        if (!(await confirmDialog({ title: '폐지를 취소할까요?', body: '취소한 사실은 기록에 남습니다. 취소하면 다시 편집할 수 있습니다.', confirmLabel: '폐지 취소' }))) return;
        setBusy(true);
        setMsg(null);
        try {
            await callFn('cancelAbolition', { orgId, regId: reg.id, reason: cancelReason });
            setMsg({ tone: 'success', text: '폐지를 취소했습니다.' });
        } catch (e) {
            setMsg({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(false);
        }
    }

    return (
        <Card>
            <h2 className="font-semibold">규정 폐지</h2>
            {a ? (
                <>
                    <p className="mt-1 text-sm">
                        {isAbolishedAt(a, today) ? (
                            <b className="font-semibold">{a.effective}에 폐지되었습니다.</b>
                        ) : (
                            <b className="font-semibold">{a.effective} 폐지 예정입니다.</b>
                        )}{' '}
                        사유: {a.reason} · 근거: {a.basis} · 의결 {a.approved}
                        {a.replacedByName ? ` · 대신할 규정: ${a.replacedByName}` : ''}
                    </p>
                    {isAbolishedAt(a, today) ? (
                        <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">폐지일이 지나 되돌릴 수 없습니다. 다시 필요하면 새 규정으로 제정하세요.</p>
                    ) : (
                        <>
                            <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">폐지일 전에는 취소할 수 있습니다. 폐지 예정인 동안에는 편집할 수 없습니다.</p>
                            <label className="label mt-3" htmlFor="abol-cancel-reason">
                                취소 사유(선택)
                            </label>
                            <input id="abol-cancel-reason" className="input" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="예: 의결 보류" />
                            <button type="button" className="btn-secondary mt-3" disabled={busy} onClick={() => void cancel()}>
                                <BusySpinner on={busy} />
                                폐지 취소
                            </button>
                        </>
                    )}
                </>
            ) : (
                <>
                    <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                        이사회 의결 등으로 이 규정을 없앨 때 씁니다. 폐지일부터 효력이 없어지고, 그 전 날짜로 조회하면 예전 규정이 그대로 보입니다. 이력은 지우지 않습니다.
                        목록만 정리하려면 위의 보관을 쓰세요.
                    </p>
                    {draftChanged && (
                        <div className="mt-3">
                            <Notice tone="warning">확정하지 않은 초안 변경이 있습니다. 폐지하면 더 고칠 수 없습니다(초안은 지워지지 않고 남습니다).</Notice>
                        </div>
                    )}
                    {/* 2026-11-16 의결 → 효력 상실의 실제 순서대로 의결일을 먼저 받는다(개정 확정의 승인일 → 시행일과 같은 순서).
                        폐지일 달력은 의결일·마지막 판 시행일보다 앞 날짜를 고르지 못하게 해, 저장을 눌러서야 오류를 보는 일을 줄인다 */}
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="label" htmlFor="abol-approved">
                                의결일
                            </label>
                            <input id="abol-approved" type="date" className="input" value={approved} max={today} onChange={(e) => setApproved(e.target.value)} />
                            <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">이사회 등에서 폐지를 결정한 날</p>
                        </div>
                        <div>
                            <label className="label" htmlFor="abol-effective">
                                폐지일(이날부터 효력 없음)
                            </label>
                            <input id="abol-effective" type="date" className="input" value={effective} min={earliestAbolitionDate(approved, reg.headEffective) || undefined} onChange={(e) => setEffective(e.target.value)} />
                            <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">의결일과 같거나 뒤, 마지막 판 시행일보다 뒤</p>
                        </div>
                    </div>
                    <label className="label mt-3" htmlFor="abol-reason">
                        폐지 사유
                    </label>
                    <input id="abol-reason" className="input" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="예: 출장 관련 조항을 복무규정에 통합" />
                    <label className="label mt-3" htmlFor="abol-basis">
                        승인 근거
                    </label>
                    <input id="abol-basis" className="input" value={basis} maxLength={200} onChange={(e) => setBasis(e.target.value)} placeholder="예: 제5차 이사회 의결" />
                    <label className="label mt-3" htmlFor="abol-replaced">
                        대신할 규정(선택)
                    </label>
                    <select id="abol-replaced" className="input" value={replacedBy} onChange={(e) => setReplacedBy(e.target.value)}>
                        <option value="">없음</option>
                        {candidates.map((r) => (
                            <option key={r.id} value={r.id}>
                                {r.name}
                            </option>
                        ))}
                    </select>
                    <label className="mt-3 flex items-start gap-2 text-sm">
                        <input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                        <span>실제로 의결을 마쳤습니다(시스템은 의결이 진짜인지 확인하지 않습니다).</span>
                    </label>
                    <label className="label mt-3" htmlFor="abol-name">
                        확인을 위해 규정 이름 「{reg.name}」을 그대로 입력하세요
                    </label>
                    <input id="abol-name" className="input" autoComplete="off" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={reg.name} />
                    {problems.length > 0 && (
                        <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-red-700 dark:text-red-300" role="alert">
                            {problems.map((p) => (
                                <li key={p}>{p}</li>
                            ))}
                        </ul>
                    )}
                    <button type="button" className="btn-soft-red mt-3" disabled={busy} onClick={() => void abolish()}>
                        <BusySpinner on={busy} />
                        폐지 확정
                    </button>
                </>
            )}
            {msg && (
                <div className="mt-3">
                    <Notice tone={msg.tone}>{msg.text}</Notice>
                </div>
            )}
        </Card>
    );
}
