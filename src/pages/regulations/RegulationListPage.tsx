/**
 * 기관 규정 목록 (설계 04 D-1 — 기관당 여러 규정).
 * 기관관리자는 제목 옆 [+ 새 규정]으로 새 규정을 만든다(이름 입력 창 → 만들면 원문 가져오기로 이동).
 * 목록 위 상태 단추로 사용 중·폐지 예정·폐지·보관·전체를 골라 본다(2026-11-16, lib/regulationStatus — 예전엔 맨 아래 접힌 칸 두 개).
 * 맨 위 검색창은 모든 규정의 오늘 시행 중인 확정본 조문을 찾는다(useRegulationSearch·lib/regulationSearch).
 */
import { useDeferredValue, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { canViewRegulation, isOthersPractice, useCommits, useRegulationList, type RegulationMeta } from '../../lib/regulationData';
import { PracticeStartButton } from '../../components/regulation/Practice';
import { callFn, errorMessage } from '../../lib/callables';
import { EmptyState, Modal, Notice, PageHeader, Spinner, BusySpinner } from '../../components/common/ui';
import { searchRegulations, termsPattern, type SearchGroup } from '../../lib/regulationSearch';
import { useRegulationSearchSources } from './useRegulationSearch';
import { isAbolishedAt, todayKST } from '../../../shared/regulation';
import { RegBadge } from '../../components/regulation/RegBadge';
import { FILTER_HINT, FILTER_LABEL, filterTabs, matchesFilter, regulationStatus, type RegFilter } from '../../lib/regulationStatus';
import { baselineCandidates } from '../../lib/baselineDates';
import { listVersionParts } from '../../lib/versionPick';
import { BookDownload, type BookNotice } from '../../components/regulation/BookDownload';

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
    const { orgId } = useAuth();
    const today = todayKST();
    // 시행 예정 판이 있는 규정만 확정본 목록을 읽어 현행 판을 적는다 — 나머지는 규정 문서만으로 알 수 있다(2026-12-22)
    const upcoming = !!r.headEffective && r.headEffective > today && r.status !== 'archived' && !r.abolition;
    const { commits } = useCommits(upcoming ? orgId : null, r.id);
    const parts =
        r.abolition && r.status !== 'archived'
            ? // 폐지(예정) 규정은 언제 폐지되는지·무엇이 대신하는지가 먼저다(2026-11-16)
              [
                  `${r.abolition.effective} ${isAbolishedAt(r.abolition, today) ? '폐지' : '폐지 예정'}`,
                  `의결 ${r.abolition.approved}`,
                  ...(r.abolition.replacedByName ? [`대신할 규정: ${r.abolition.replacedByName}`] : []),
              ]
            : r.headCommitId
              ? listVersionParts(r, today, commits)
              : ['아직 확정본이 없습니다'];
    return (
        <Link
            to={`/app/r/${r.id}`}
            className="flex items-center justify-between gap-3 rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-4 py-3 hover:border-primary-300 dark:hover:border-primary-700 hover:bg-primary-50/40 dark:hover:bg-primary-900/20"
        >
            <div className="min-w-0">
                <p className="font-semibold text-surface-900 dark:text-surface-100">{r.name}</p>
                <p className="mt-0.5 text-sm text-surface-500 dark:text-surface-400">
                    {/* 휴대폰에서 날짜 가운데서 꺾이지 않게 토막마다 묶는다 */}
                    {parts.map((t, i) => (
                        <span key={i}>
                            {i > 0 && ' · '}
                            <span className="whitespace-nowrap">{t}</span>
                        </span>
                    ))}
                </p>
            </div>
            <div className="flex shrink-0 gap-1">
                {/* 상태는 색, 성질은 테두리+아이콘(2026-11-16, RegBadge) */}
                {r.visibility === 'restricted' && !r.practice && <RegBadge kind="restricted" title="공개 범위: 지정한 직원만" />}
                {r.status === 'archived' && <RegBadge kind="archived" />}
                {r.abolition && <RegBadge kind={isAbolishedAt(r.abolition, todayKST()) ? 'abolished' : 'pending'} />}
                {r.practice ? <RegBadge kind="practice" /> : !r.headCommitId && r.status !== 'archived' && <RegBadge kind="draft" />}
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
    const [bookNotice, setBookNotice] = useState<BookNotice>(null);
    const [q, setQ] = useState('');
    const [filter, setFilter] = useState<RegFilter>('use');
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
    // 규정집에서 가져와 기준본을 기다리는 규정이 여럿이면 한 번에 등록하는 화면으로 안내한다(2026-12-04)
    const waiting = useMemo(() => (isAdmin ? baselineCandidates(visible) : []), [visible, isAdmin]);

    if (error) return <Notice tone="error" title="규정 목록을 불러오지 못했습니다">{error}</Notice>;
    if (!list) return <Spinner />;
    const today = todayKST();
    const withStatus = visible.map((r) => ({ r, s: regulationStatus(r, today) }));
    const tabs = filterTabs(withStatus.map((x) => x.s));
    // 고른 묶음이 사라졌으면(예: 마지막 보관 규정을 해제) 사용 중으로 돌아간다
    const shown = tabs.some((t) => t.key === filter) ? filter : 'use';
    const rows = withStatus.filter((x) => matchesFilter(x.s, shown)).map((x) => x.r);

    return (
        <div className="space-y-6">
            <PageHeader
                title="규정"
                subtitle="기관의 운영규정·인사규정 등을 버전별로 관리합니다."
                actions={
                    <>
                        {/* 규정집 내려받기(2026-12-21) — 볼 수 있는 실제 규정의 현행 판을 한 파일로 */}
                        {orgId && real.some((r) => r.headCommitId) && <BookDownload orgId={orgId} regs={real} onNotice={setBookNotice} />}
                        {orgId && !active.some((r) => r.practice) && <PracticeStartButton orgId={orgId} label="연습해 보기" />}
                        {isAdmin && real.length > 0 && (
                            <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
                                + 새 규정
                            </button>
                        )}
                    </>
                }
            />
            {bookNotice && (
                <Notice tone={bookNotice.tone === 'error' ? 'error' : 'success'}>{bookNotice.text}</Notice>
            )}
            {waiting.length >= 2 && !searching && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary-300 bg-primary-50 px-4 py-3 text-sm dark:border-primary-700 dark:bg-primary-900/20" role="note">
                    <span className="min-w-0 flex-1">
                        <b>기준본을 기다리는 규정 {waiting.length}개</b> — 이미 시행 중인 규정이면 이관 사유·근거·출처는 한 번만 쓰고, 규정마다 날짜만 확인해 한 번에 등록할 수 있습니다.
                    </span>
                    <Link to="/app/baseline" className="btn-primary btn-sm">
                        한 번에 기준본 등록
                    </Link>
                </div>
            )}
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
            ) : (
                <div className="space-y-3">
                    {/* 사용 중 말고 다른 상태가 있을 때만 단추를 보인다 — 폐지·보관이 없는 기관엔 군더더기 */}
                    {tabs.length > 2 && (
                        <div>
                            {/* 칸을 똑같이 나누는 SegmentTabs는 휴대폰에서 '폐지 예정 1'이 두 줄로 꺾여, 줄바꿈되는 작은 단추로 둔다 */}
                            <div className="flex flex-wrap gap-2" role="group" aria-label="상태로 골라 보기">
                                {tabs.map((t) => (
                                    <button key={t.key} type="button" aria-pressed={shown === t.key} onClick={() => setFilter(t.key)} className={`${shown === t.key ? 'btn-primary' : 'btn-secondary'} btn-sm whitespace-nowrap`}>
                                        {FILTER_LABEL[t.key]} {t.count}
                                    </button>
                                ))}
                            </div>
                            <p className="mt-2 text-sm text-surface-500 dark:text-surface-400">{FILTER_HINT[shown]}</p>
                        </div>
                    )}
                    {shown !== 'use' ? (
                        <div className="space-y-2">{rows.map((r) => <RegulationRow key={r.id} r={r} />)}</div>
                    ) : real.length === 0 && !active.some((r) => r.practice) ? (
                        <EmptyState title={tabs.length > 2 ? '사용 중인 규정이 없습니다' : '등록된 규정이 없습니다'}>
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
                        <div className="space-y-2">{rows.map((r) => <RegulationRow key={r.id} r={r} />)}</div>
                    )}
                </div>
            )}
            {creating && orgId && <NewRegulationDialog orgId={orgId} onClose={() => setCreating(false)} />}
        </div>
    );
}
