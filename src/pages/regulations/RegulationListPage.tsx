/**
 * 기관 규정 목록 (설계 04 D-1 — 기관당 여러 규정).
 * 기관관리자는 새 규정을 만들 수 있다. 보관된 규정은 아래에 따로 보여준다.
 */
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useRegulationList, type RegulationMeta } from '../../lib/regulationData';
import { callFn, errorMessage } from '../../lib/callables';
import { Card, EmptyState, Notice, PageHeader, Spinner } from '../../components/common/ui';

function RegulationRow({ r }: { r: RegulationMeta }) {
    return (
        <Link
            to={`/app/r/${r.id}`}
            className="flex items-center justify-between gap-3 rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-4 py-3 hover:border-primary-300 dark:hover:border-primary-700 hover:bg-primary-50/40 dark:hover:bg-primary-900/20"
        >
            <div>
                <p className="font-semibold text-surface-900 dark:text-surface-100">{r.name}</p>
                <p className="mt-0.5 text-sm text-surface-500 dark:text-surface-400">
                    {r.headCommitId ? `확정본 ${r.headSequence}건 · 최근 시행일 ${r.headEffective}` : '아직 확정본이 없습니다'}
                </p>
            </div>
            <div className="flex shrink-0 gap-1">
                {r.status === 'archived' && <span className="badge-neutral">보관됨</span>}
                {!r.headCommitId && r.status !== 'archived' && <span className="badge-warning">준비 중</span>}
            </div>
        </Link>
    );
}

export default function RegulationListPage() {
    const { orgId, isAdmin } = useAuth();
    const { list, error } = useRegulationList(orgId);
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);
    const navigate = useNavigate();

    async function create(e: FormEvent) {
        e.preventDefault();
        setBusy(true);
        setFormError(null);
        try {
            const { regId } = await callFn<{ orgId: string; name: string }, { regId: string }>('createRegulation', { orgId: orgId!, name });
            navigate(`/app/r/${regId}/import`);
        } catch (err) {
            setFormError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    if (error) return <Notice tone="error" title="규정 목록을 불러오지 못했습니다">{error}</Notice>;
    if (!list) return <Spinner />;
    const active = list.filter((r) => r.status !== 'archived');
    const archived = list.filter((r) => r.status === 'archived');

    return (
        <div className="space-y-6">
            <PageHeader title="규정" subtitle="기관의 운영규정·인사규정 등을 버전별로 관리합니다." />
            {active.length === 0 ? (
                <EmptyState title="등록된 규정이 없습니다">
                    {isAdmin ? '아래에서 첫 규정을 만들고, 기존 규정 원문을 가져오세요.' : '기관관리자가 규정을 등록하면 여기에 표시됩니다.'}
                </EmptyState>
            ) : (
                <div className="space-y-2">{active.map((r) => <RegulationRow key={r.id} r={r} />)}</div>
            )}

            {isAdmin && (
                <Card>
                    <h2 className="font-semibold">새 규정 만들기</h2>
                    <form onSubmit={create} className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <label className="sr-only" htmlFor="new-reg-name">
                            규정명
                        </label>
                        <input
                            id="new-reg-name"
                            className="input"
                            placeholder="예: 운영규정, 인사규정"
                            maxLength={140}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            required
                        />
                        <button className="btn-primary shrink-0" disabled={busy || !name.trim()}>
                            {busy ? '만드는 중…' : '만들기'}
                        </button>
                    </form>
                    {formError && <div className="mt-3"><Notice tone="error">{formError}</Notice></div>}
                </Card>
            )}

            {archived.length > 0 && (
                <details>
                    <summary className="cursor-pointer text-sm text-surface-500 dark:text-surface-400">보관된 규정 {archived.length}개</summary>
                    <div className="mt-2 space-y-2">{archived.map((r) => <RegulationRow key={r.id} r={r} />)}</div>
                </details>
            )}
        </div>
    );
}
