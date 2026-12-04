/**
 * 여러 규정 한 번에 기준본 등록(2026-12-04, 기관관리자).
 * 사용자 의견: "한 파일(규정집)에서 여러 규정이 한 번에 등록되는데, 확정은 같은 내용을 여러 번 넣어야 해서 번거롭다."
 *
 * - 처음 등록(기준본 이관)만 묶는다. 개정 확정은 규정마다 사유·날짜가 달라 지금처럼 따로 한다.
 * - 같은 칸(이관 사유·승인 근거·원본 출처)은 한 번만 쓴다.
 * - 승인일·시행일은 규정마다 다르다(마지막 개정 시점) — 규정마다 한 줄씩, 마지막 부칙에서 찾은 날짜를 미리 채우고(lib/baselineDates)
 *   근거 문구를 함께 보인다. 확정본의 날짜는 나중에 고칠 수 없으니 사람이 확인한다.
 * - '기존 승인본과 대조했다' 확인도 규정마다 받는다(체크한 규정만 등록).
 * - 서버는 기존 previewCommit·createBaseline을 규정마다 그대로 부른다 — 새 서버 함수·계약 변경 없음.
 *   한 규정이 실패해도 나머지는 등록되고, 실패한 규정과 이유를 그 줄에 보인다.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { todayKST, type Article } from '../../../shared/regulation';
import { useAuth } from '../../hooks/useAuth';
import { useRegulationList } from '../../lib/regulationData';
import { callFn, errorMessage } from '../../lib/callables';
import { baselineCandidates, baselineDateProblem, guessBaselineDates, type BaselineDateGuess } from '../../lib/baselineDates';
import { BusySpinner, Card, EmptyState, Notice, PageHeader, Spinner } from '../../components/common/ui';
import { confirmDialog } from '../../components/common/ConfirmDialog';
import { useUnsavedWarning } from '../../hooks/useUnsavedWarning';

interface Preview {
    changes: { after: Article | null }[];
    summary: { total: number };
    draftHash: string;
    baseCommitId: string | null;
    baseSnapshotHash: string | null;
}

interface Row {
    id: string;
    name: string;
    preview?: Preview;
    loadError?: string;
    guess?: BaselineDateGuess;
    approved: string;
    effective: string;
    compared: boolean;
    done?: string;
    failed?: string;
}

const PARALLEL = 3;

export default function BulkBaselinePage() {
    const { orgId } = useAuth();
    const { list, error } = useRegulationList(orgId);
    const today = todayKST();
    // 등록하면 목록에서 빠지므로(기준본이 생김) 처음 본 규정으로 줄을 고정한다
    const [rows, setRows] = useState<Row[] | null>(null);
    const [f, setF] = useState({ reason: '이미 시행 중인 규정을 옮겨 기준본으로 등록합니다.', basis: '', source: '' });
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ tone: 'success' | 'warning' | 'error'; text: string } | null>(null);

    useEffect(() => {
        if (!list || rows) return;
        setRows(baselineCandidates(list).map((r) => ({ id: r.id, name: r.name, approved: '', effective: '', compared: false })));
    }, [list, rows]);

    // 규정마다 미리 보기(기준값·초안)를 받아 날짜를 찾는다
    const ids = rows?.map((r) => r.id).join(',') ?? '';
    useEffect(() => {
        if (!orgId || !ids) return;
        let alive = true;
        const queue = ids.split(',');
        const work = async () => {
            for (let id = queue.shift(); id; id = queue.shift()) {
                try {
                    const p = await callFn<unknown, Preview>('previewCommit', { orgId, regId: id, mode: 'BASELINE' });
                    const guess = guessBaselineDates(p.changes.map((c) => c.after).filter((a): a is Article => !!a));
                    if (!alive) return;
                    setRows((cur) => cur?.map((r) => (r.id === id ? { ...r, preview: p, guess, approved: guess.approved ?? '', effective: guess.effective ?? '' } : r)) ?? cur);
                } catch (e) {
                    if (!alive) return;
                    setRows((cur) => cur?.map((r) => (r.id === id ? { ...r, loadError: errorMessage(e) } : r)) ?? cur);
                }
            }
        };
        void Promise.all(Array.from({ length: PARALLEL }, work));
        return () => {
            alive = false;
        };
    }, [orgId, ids]);

    const metaById = useMemo(() => new Map((list ?? []).map((r) => [r.id, r])), [list]);
    // 미리 본 뒤 초안이 바뀐 규정은 서버가 거부하므로 고르지 않는다
    const isStale = (r: Row) => !!(r.preview && !r.done && metaById.get(r.id) && metaById.get(r.id)!.draftHash !== r.preview.draftHash);
    const picked = (rows ?? []).filter((r) => r.compared && !r.done && r.preview && !isStale(r));
    const problems = new Map(picked.map((r) => [r.id, baselineDateProblem(r.approved, r.effective, today)]));
    const commonOk = f.reason.trim() !== '' && f.basis.trim() !== '' && f.source.trim() !== '';
    const ready = picked.length > 0 && commonOk && picked.every((r) => !problems.get(r.id));
    useUnsavedWarning(!!(f.basis.trim() || f.source.trim() || picked.length) && !busy && !rows?.every((r) => r.done || !r.compared));

    function update(id: string, patch: Partial<Row>) {
        setRows((cur) => cur?.map((r) => (r.id === id ? { ...r, ...patch } : r)) ?? cur);
    }

    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!ready || !orgId) return;
        const ok = await confirmDialog({
            title: `규정 ${picked.length}개를 기준본으로 등록할까요?`,
            body: '확정본은 수정·삭제할 수 없고 날짜도 나중에 고칠 수 없습니다. 규정마다 넣은 승인일·시행일이 결재본과 같은지 확인하세요.',
            confirmLabel: `${picked.length}개 등록`,
        });
        if (!ok) return;
        setBusy(true);
        setMsg(null);
        let done = 0;
        let failed = 0;
        for (const r of picked) {
            const p = r.preview!;
            // 미리 본 뒤 초안이 바뀌었으면 서버가 거부한다 — 그 규정만 다시 열게 알린다
            try {
                const res = await callFn<unknown, { version: string }>('createBaseline', {
                    orgId,
                    regId: r.id,
                    reason: f.reason,
                    basis: f.basis,
                    source: f.source,
                    compared: true,
                    approved: r.approved,
                    effective: r.effective,
                    draftHash: p.draftHash,
                    baseCommitId: p.baseCommitId,
                    baseSnapshotHash: p.baseSnapshotHash,
                });
                update(r.id, { done: res.version, failed: undefined });
                done++;
            } catch (err) {
                update(r.id, { failed: errorMessage(err) });
                failed++;
            }
        }
        setBusy(false);
        setMsg(
            failed
                ? { tone: 'warning', text: `${done}개를 등록했고 ${failed}개는 등록하지 못했습니다. 실패한 규정의 이유를 확인하고, 고친 뒤 이 화면을 새로 열거나 그 규정의 검토·확정에서 등록하세요.` }
                : { tone: 'success', text: `${done}개를 기준본으로 등록했습니다. 각 규정은 시행일부터 ‘규정 보기’에 적용됩니다.` },
        );
    }

    if (error) return <Notice tone="error" title="규정 목록을 불러오지 못했습니다">{error}</Notice>;
    if (!list || !rows) return <Spinner />;

    return (
        <div className="space-y-4">
            <PageHeader title="한 번에 기준본 등록" subtitle="규정집에서 가져온 규정처럼 이미 시행 중인 규정 여러 개를 처음 등록합니다." />
            {rows.length === 0 ? (
                <EmptyState title="기준본을 등록할 규정이 없습니다">
                    <p>초안이 있고 아직 확정본이 없는 규정이 여기에 나옵니다. 원문을 먼저 가져오세요.</p>
                    <Link to="/app" className="btn-secondary mt-4 inline-block">
                        규정 목록으로
                    </Link>
                </EmptyState>
            ) : (
                <form onSubmit={submit} className="space-y-4">
                    <Notice tone="warning" title="실제 결재·의결을 마친 규정만 등록하세요">
                        이 시스템은 승인 문서가 진짜인지 확인하지 않습니다. 확정본은 나중에 수정·삭제할 수 없고 날짜도 고칠 수 없습니다. 새로 만든 규정(제정)이나 개정은 규정마다
                        ‘검토·확정’에서 따로 합니다.
                    </Notice>

                    <Card>
                        <h2 className="font-semibold">1. 모든 규정에 같이 넣을 내용</h2>
                        <div className="mt-3 space-y-3">
                            <div>
                                <label className="label" htmlFor="b-reason">
                                    이관 사유
                                </label>
                                <textarea id="b-reason" className="input min-h-16" maxLength={4000} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} required />
                            </div>
                            <div>
                                <label className="label" htmlFor="b-basis">
                                    승인 근거 (결재·의결 내역)
                                </label>
                                <input id="b-basis" className="input" maxLength={4000} value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value })} placeholder="예: 규정별 최종 개정 결재(2025년 규정집)" required />
                            </div>
                            <div>
                                <label className="label" htmlFor="b-source">
                                    원본 출처
                                </label>
                                <input id="b-source" className="input" maxLength={2000} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="예: 2025년 규정집 결재본(문서번호 …)" required />
                            </div>
                            <p className="text-xs text-surface-600 dark:text-surface-300">근거·출처가 다른 규정은 아래에서 체크하지 말고, 그 규정의 ‘검토·확정’에서 따로 등록하세요.</p>
                        </div>
                    </Card>

                    <Card>
                        <h2 className="font-semibold">2. 규정마다 날짜 확인 ({rows.length}개)</h2>
                        <p className="mt-1 text-sm text-surface-600 dark:text-surface-300">
                            날짜는 각 규정의 마지막 부칙(부칙이 없으면 시행일 조)에서 찾아 미리 넣었습니다. 결재본과 대조하고 맞으면 체크하세요 — 체크한 규정만 등록합니다.
                        </p>
                        <ul className="mt-3 space-y-3">
                            {rows.map((r) => {
                                const stale = isStale(r);
                                const problem = r.compared && !r.done ? problems.get(r.id) : null;
                                return (
                                    <li key={r.id} className={`rounded-xl border px-4 py-3 text-sm ${r.done ? 'border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-900/20' : 'border-surface-200 dark:border-surface-700'}`}>
                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                                            <Link to={`/app/r/${r.id}`} className="font-semibold underline-offset-2 hover:underline">
                                                {r.name}
                                            </Link>
                                            {r.preview && <span className="text-surface-500 dark:text-surface-400">항목 {r.preview.summary.total}개</span>}
                                            {r.done && <span className="font-semibold text-green-800 dark:text-green-300">✓ {r.done} 기준본으로 등록함</span>}
                                        </div>
                                        {!r.preview && !r.loadError && <p className="mt-1 text-surface-500 dark:text-surface-400">초안을 읽는 중…</p>}
                                        {r.loadError && <p className="mt-1 text-red-700 dark:text-red-300">초안을 읽지 못했습니다: {r.loadError}</p>}
                                        {r.preview && !r.done && (
                                            <>
                                                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                                    <div>
                                                        <label className="label" htmlFor={`a-${r.id}`}>
                                                            승인일
                                                        </label>
                                                        <input id={`a-${r.id}`} type="date" className="input" max={today} value={r.approved} disabled={busy} onChange={(e) => update(r.id, { approved: e.target.value })} />
                                                    </div>
                                                    <div>
                                                        <label className="label" htmlFor={`e-${r.id}`}>
                                                            시행일
                                                        </label>
                                                        <input id={`e-${r.id}`} type="date" className="input" max={today} value={r.effective} disabled={busy} onChange={(e) => update(r.id, { effective: e.target.value })} />
                                                    </div>
                                                </div>
                                                <p className="mt-1.5 text-xs text-surface-600 dark:text-surface-300">
                                                    {r.guess?.evidence ? `찾은 곳: ${r.guess.evidence}` : '부칙에서 날짜를 찾지 못했습니다 — 결재본을 보고 넣어 주세요.'}
                                                </p>
                                                <label className="mt-2 flex items-start gap-2">
                                                    <input type="checkbox" checked={r.compared} disabled={busy || stale} onChange={(e) => update(r.id, { compared: e.target.checked })} />
                                                    <span>기존 승인본과 전체 본문·날짜를 대조했습니다.</span>
                                                </label>
                                                {stale && <p className="mt-1 text-amber-700 dark:text-amber-300">이 화면을 연 뒤 초안이 바뀌었습니다. 화면을 새로 열어 주세요.</p>}
                                                {problem && <p className="mt-1 text-amber-700 dark:text-amber-300">{problem}</p>}
                                                {r.failed && <p className="mt-1 text-red-700 dark:text-red-300">등록하지 못했습니다: {r.failed}</p>}
                                            </>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>

                    {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
                    <div className="flex flex-wrap items-center gap-3">
                        <button className="btn-primary" disabled={busy || !ready}>
                            <BusySpinner on={busy} />
                            {busy ? '등록하는 중…' : `체크한 ${picked.length}개 기준본 등록`}
                        </button>
                        {!busy && !commonOk && picked.length > 0 && <span className="text-sm text-surface-600 dark:text-surface-300">위 1번의 칸을 모두 채워 주세요.</span>}
                        {!busy && commonOk && picked.some((r) => problems.get(r.id)) && (
                            <span className="text-sm text-amber-700 dark:text-amber-300">날짜를 확인할 규정이 {picked.filter((r) => problems.get(r.id)).length}개 있습니다 — 날짜를 고치거나 체크를 풀어 주세요.</span>
                        )}
                        <Link to="/app" className="text-sm underline">
                            규정 목록으로
                        </Link>
                    </div>
                </form>
            )}
        </div>
    );
}
