/**
 * 기관 규정 목록 (설계 04 D-1 — 기관당 여러 규정).
 * 기관관리자는 제목 옆 [+ 새 규정]으로 새 규정을 만든다(이름 입력 창 → 만들면 원문 가져오기로 이동).
 * 보관된 규정은 아래에 따로 보여준다.
 * 맨 위 검색창은 모든 규정의 오늘 시행 중인 확정본 조문을 찾는다(useRegulationSearch·lib/regulationSearch).
 */
import { useDeferredValue, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { canViewRegulation, isOthersPractice, useRegulationList, type RegulationMeta } from '../../lib/regulationData';
import { PracticeStartButton } from '../../components/regulation/Practice';
import { callFn, errorMessage } from '../../lib/callables';
import { EmptyState, Modal, Notice, PageHeader, Spinner, BusySpinner } from '../../components/common/ui';
import { searchRegulations, termsPattern, type SearchGroup } from '../../lib/regulationSearch';
import { useRegulationSearchSources } from './useRegulationSearch';
import { isAbolishedAt, todayKST } from '../../../shared/regulation';

/** 검색어 강조 */
function Marked({ text, q }: { text: string; q: string }) {
    const re = termsPattern(q);
    if (!re) return <>{text}</>;
    return (
        <>
            {text.split(re).map((part, i) =>
                i % 2 === 1 ? (
                    <mark key={i} className="rounded bg-amber-200 px-0.5 dark:bg-amber-700/60">
                        {part}
                    </mark>
                ) : (
                    part
                ),
            )}
        </>
    );
}

function SearchResults({ groups, q }: { groups: SearchGroup[]; q: string }) {
    const total = groups.reduce((n, g) => n + g.total, 0);
    if (groups.length === 0) {
        return <EmptyState title="찾는 조문이 없습니다">다른 낱말로 찾아보세요. 띄어쓰기는 상관없습니다.</EmptyState>;
    }
    const link = (regId: string, id?: string) => `/app/r/${regId}?q=${encodeURIComponent(q)}${id ? `#a-${id}` : ''}`;
    return (
        <div className="space-y-4">
            <p className="text-sm text-surface-500 dark:text-surface-400">
                규정 {groups.length}개에서 조문 {total}곳을 찾았습니다. 오늘 시행 중인 규정 기준입니다.
            </p>
            {groups.map((g) => (
                <section key={g.regId} className="overflow-hidden rounded-2xl border border-surface-200 bg-white dark:border-surface-700 dark:bg-surface-900">
                    <Link to={link(g.regId)} className="flex items-center justify-between gap-2 border-b border-surface-100 px-4 py-3 hover:bg-surface-50 dark:border-surface-800 dark:hover:bg-surface-800/50">
                        <span className="font-semibold text-surface-900 dark:text-surface-100">
                            <Marked text={g.regName} q={q} />
                        </span>
                        <span className="text-xs text-surface-500 dark:text-surface-400">{g.total ? `${g.total}곳` : '규정 이름이 맞음'}</span>
                    </Link>
                    {g.hits.length > 0 && (
                        <ul className="divide-y divide-surface-100 dark:divide-surface-800">
                            {g.hits.map((h) => (
                                <li key={h.id}>
                                    <Link to={link(g.regId, h.id)} className="block px-4 py-2.5 hover:bg-primary-50/40 dark:hover:bg-primary-900/20">
                                        <p className="text-sm font-medium text-surface-800 dark:text-surface-200">
                                            <Marked text={h.article} q={q} />
                                            {h.sub && <span className="ml-1 text-surface-500">› {h.sub}</span>}
                                        </p>
                                        {h.snippet && (
                                            <p className="mt-0.5 text-sm text-surface-600 dark:text-surface-300">
                                                <Marked text={h.snippet} q={q} />
                                            </p>
                                        )}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                    {g.total > g.hits.length && (
                        <Link to={link(g.regId)} className="block border-t border-surface-100 px-4 py-2 text-center text-sm text-primary-700 hover:underline dark:border-surface-800 dark:text-primary-300">
                            {g.total - g.hits.length}곳 더 보기
                        </Link>
                    )}
                </section>
            ))}
        </div>
    );
}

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
                {r.visibility === 'restricted' && !r.practice && <span className="badge-neutral" title="공개 범위: 지정한 직원만">🔒 일부 공개</span>}
                {r.status === 'archived' && <span className="badge-neutral">보관됨</span>}
                {r.abolition && (isAbolishedAt(r.abolition, todayKST()) ? <span className="badge-neutral">폐지됨</span> : <span className="badge-warning">{r.abolition.effective} 폐지 예정</span>)}
                {r.practice ? <span className="badge-warning">연습</span> : !r.headCommitId && r.status !== 'archived' && <span className="badge-warning">준비 중</span>}
            </div>
        </Link>
    );
}

/** 새 규정 이름 입력 창 — 만들면 바로 원문 가져오기 화면으로 간다 */
function NewRegulationDialog({ orgId, onClose }: { orgId: string; onClose: () => void }) {
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const navigate = useNavigate();

    async function create(e: FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const { regId } = await callFn<{ orgId: string; name: string }, { regId: string }>('createRegulation', { orgId, name });
            navigate(`/app/r/${regId}/import`);
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    return (
        // 열리면 브라우저가 첫 입력칸(규정 이름)에 포커스를 둔다
        <Modal labelledBy="new-reg-title" onClose={onClose} className="max-w-md">
            <form onSubmit={create} className="space-y-4 p-5">
                <div>
                    <h2 id="new-reg-title" className="text-lg font-semibold text-surface-900 dark:text-surface-100">새 규정 만들기</h2>
                    <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">이름을 정하면 다음 화면에서 지금 쓰는 규정 원문을 가져올 수 있습니다.</p>
                </div>
                <label className="block text-sm font-medium text-surface-700 dark:text-surface-300">
                    규정 이름
                    <input
                        className="input mt-1"
                        placeholder="예: 운영규정, 인사규정"
                        maxLength={140}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                    />
                </label>
                {error && <Notice tone="error">{error}</Notice>}
                <div className="flex justify-end gap-2">
                    <button type="button" className="btn-secondary" onClick={onClose}>
                        취소
                    </button>
                    <button className="btn-primary" disabled={busy || !name.trim()}>
                        <BusySpinner on={busy} />{busy ? '만드는 중…' : '만들기'}
                    </button>
                </div>
            </form>
        </Modal>
    );
}

export default function RegulationListPage() {
    const { orgId, isAdmin, user } = useAuth();
    const { list, error } = useRegulationList(orgId);
    const [creating, setCreating] = useState(false);
    const [q, setQ] = useState('');
    const deferredQ = useDeferredValue(q);
    // 공개 범위 밖 규정은 목록·검색에서 숨긴다 (본문은 보안 규칙이 막는다)
    // 남이 만든 연습용 규정도 숨긴다
    const visible = useMemo(() => (list ?? []).filter((r) => canViewRegulation(r, user?.uid, isAdmin) && !isOthersPractice(r, user?.uid)), [list, user?.uid, isAdmin]);
    // 폐지된 규정(오늘 기준)은 따로 접어 둔다 — 과거 날짜로 볼 때 쓴다. 전체 검색에서도 뺀다(2026-11-15)
    const active = useMemo(() => visible.filter((r) => r.status !== 'archived' && !isAbolishedAt(r.abolition, todayKST())), [visible]);
    const real = useMemo(() => active.filter((r) => !r.practice), [active]);
    // 전체 검색은 실제 규정만
    const search = useRegulationSearchSources(orgId, real);
    const groups = useMemo(() => (search.sources && deferredQ.trim() ? searchRegulations(search.sources, deferredQ) : []), [search.sources, deferredQ]);
    const searching = q.trim().length > 0;

    if (error) return <Notice tone="error" title="규정 목록을 불러오지 못했습니다">{error}</Notice>;
    if (!list) return <Spinner />;
    const archived = visible.filter((r) => r.status === 'archived');
    const abolishedList = visible.filter((r) => r.status !== 'archived' && isAbolishedAt(r.abolition, todayKST()));

    return (
        <div className="space-y-6">
            <PageHeader
                title="규정"
                subtitle="기관의 운영규정·인사규정 등을 버전별로 관리합니다."
                actions={
                    <>
                        {orgId && !active.some((r) => r.practice) && <PracticeStartButton orgId={orgId} label="연습해 보기" />}
                        {isAdmin && real.length > 0 && (
                            <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
                                + 새 규정
                            </button>
                        )}
                    </>
                }
            />
            {real.some((r) => r.headCommitId) && (
                <div>
                    <label className="label" htmlFor="reg-search">
                        규정 전체에서 찾기
                    </label>
                    <input
                        id="reg-search"
                        type="search"
                        className="input"
                        placeholder="예: 출장비, 육아휴직, 제12조"
                        value={q}
                        onFocus={search.ensure}
                        onChange={(e) => {
                            setQ(e.target.value);
                            search.ensure();
                        }}
                    />
                </div>
            )}
            {searching ? (
                search.error ? (
                    <Notice tone="error" title="규정 본문을 불러오지 못했습니다">{search.error}</Notice>
                ) : !search.sources ? (
                    <Spinner label="규정 본문을 불러오는 중…" />
                ) : (
                    <>
                        {search.failed.length > 0 && (
                            <Notice tone="warning">
                                {search.failed.join(', ')}의 본문을 불러오지 못해 검색에서 빠졌습니다. 그 규정을 직접 열어 확인하고, 계속되면 운영자에게 알려 주세요.
                            </Notice>
                        )}
                        <SearchResults groups={groups} q={deferredQ.trim()} />
                    </>
                )
            ) : real.length === 0 && !active.some((r) => r.practice) ? (
                <EmptyState title="등록된 규정이 없습니다">
                    {isAdmin ? (
                        <>
                            <p>첫 규정을 만들고, 지금 쓰는 규정 원문을 가져오세요.</p>
                            <button type="button" className="btn-primary mt-4" onClick={() => setCreating(true)}>
                                + 첫 규정 만들기
                            </button>
                        </>
                    ) : (
                        '기관관리자가 규정을 등록하면 여기에 표시됩니다.'
                    )}
                </EmptyState>
            ) : (
                <div className="space-y-2">{active.map((r) => <RegulationRow key={r.id} r={r} />)}</div>
            )}

            {abolishedList.length > 0 && !searching && (
                <details>
                    <summary className="cursor-pointer text-sm text-surface-500 dark:text-surface-400">폐지된 규정 {abolishedList.length}개 — 폐지 전 날짜로 조회할 때</summary>
                    <div className="mt-2 space-y-2">{abolishedList.map((r) => <RegulationRow key={r.id} r={r} />)}</div>
                </details>
            )}
            {archived.length > 0 && !searching && (
                <details>
                    <summary className="cursor-pointer text-sm text-surface-500 dark:text-surface-400">보관된 규정 {archived.length}개</summary>
                    <div className="mt-2 space-y-2">{archived.map((r) => <RegulationRow key={r.id} r={r} />)}</div>
                </details>
            )}
            {creating && orgId && <NewRegulationDialog orgId={orgId} onClose={() => setCreating(false)} />}
        </div>
    );
}
