/**
 * 운영 대시보드 (차량운행일지 ServiceDashboard를 규정 도메인에 맞게 이식)
 *
 * 숫자는 서버가 매일 새벽(nightlyStatsBatch)과 [통계 갱신] 버튼(refreshDashboardStats)으로 계산해
 * system/dashboardStats 한 문서에 둔다. 화면은 그 문서만 읽는다(시스템관리자 Rules).
 * 아직 문서가 없으면(첫 배포·에뮬레이터) 화면이 한 번 집계를 요청한다.
 */
import { chartTextColor, useIsDark } from '../../lib/theme';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { db } from '../../lib/firebase';
import { callFn, errorMessage } from '../../lib/callables';
import { Card, Notice, PageHeader, SegmentTabs, Spinner, BusySpinner } from '../../components/common/ui';

interface PeriodCounts { approvals: number; newUsers: number; commits: number }
interface DashboardStats {
    overview: {
        orgs: { pending: number; approved: number; rejected: number; deleted: number; active: number; inactive: number };
        users: { total: number; admins: number; employees: number; superAdmins: number; disabled: number };
        regulations: { active: number; archived: number; abolished?: number };
        commits: { total: number; amendments: number; baselines: number; last30d: number };
    };
    monthly: { thisMonth: PeriodCounts; lastMonth: PeriodCounts };
    trend: ({ date: string; applications: number } & PeriodCounts)[];
    growth: ({ month: string } & PeriodCounts)[];
    funnel: { key: string; label: string; count: number }[];
    orgTable: { id: string; name: string; members: number; regulations: number; commits: number; lastCommitAt: number | null; approvedAt: number | null }[];
    generatedAt: number;
}

type Tab = 'summary' | 'activity';
type SortKey = 'name' | 'members' | 'regulations' | 'commits' | 'lastCommitAt';

const PAGE_SIZE = 10;
/** 차트 축 — 글자색은 화면 모드에 맞춰 컴포넌트 안에서 정한다(라이트 명암비, 2026-11-15) */
const axisStyle = (dark: boolean) => ({ fontSize: 11, fill: chartTextColor(dark) });
const TOOLTIP = {
    contentStyle: { background: '#1f2937', border: '1px solid #374151', borderRadius: 8, fontSize: 13 },
    labelStyle: { color: '#e5e7eb', fontWeight: 600 },
    itemStyle: { color: '#e5e7eb' },
};
const COLOR = { approvals: '#22c55e', newUsers: '#3b82f6', commits: '#8b5cf6', applications: '#f59e0b' };
const SERIES_LABEL: Record<string, string> = { approvals: '기관 승인', newUsers: '사용자 가입', commits: '개정 확정', applications: '기관 신청' };

const fmtDate = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString('ko-KR', { year: '2-digit', month: 'numeric', day: 'numeric' }) : '-');
const fmtTime = (ms: number) => new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const CARD_COLOR = {
    blue: 'from-blue-50 to-blue-100 border-blue-200 dark:from-blue-950/50 dark:to-blue-900/30 dark:border-blue-800/50',
    green: 'from-emerald-50 to-emerald-100 border-emerald-200 dark:from-emerald-950/50 dark:to-emerald-900/30 dark:border-emerald-800/50',
    purple: 'from-purple-50 to-purple-100 border-purple-200 dark:from-purple-950/50 dark:to-purple-900/30 dark:border-purple-800/50',
    orange: 'from-orange-50 to-orange-100 border-orange-200 dark:from-orange-950/50 dark:to-orange-900/30 dark:border-orange-800/50',
};

function StatCard({ label, value, unit, icon, color, sub }: { label: string; value: number; unit: string; icon: string; color: keyof typeof CARD_COLOR; sub?: string }) {
    return (
        <div className={`rounded-2xl border bg-gradient-to-br p-4 ${CARD_COLOR[color]}`}>
            <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-surface-500 dark:text-surface-400">{label}</span>
                <span className="text-lg" aria-hidden>{icon}</span>
            </div>
            <p className="text-2xl font-bold text-surface-800 dark:text-surface-100">
                {value.toLocaleString()}
                <span className="ml-1 text-sm font-normal text-surface-400">{unit}</span>
            </p>
            {sub && <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">{sub}</p>}
        </div>
    );
}

function ChartCard({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
    return (
        <Card>
            <h2 className="text-base font-semibold text-surface-800 dark:text-surface-200">{title}</h2>
            {note && <p className="mb-3 mt-0.5 text-xs text-surface-500 dark:text-surface-400">{note}</p>}
            {children}
        </Card>
    );
}

function Delta({ now, prev }: { now: number; prev: number }) {
    const d = now - prev;
    if (d === 0) return <span className="text-xs text-surface-400">전월과 같음</span>;
    return <span className={`text-xs ${d > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>{d > 0 ? '▲' : '▼'} {Math.abs(d)} (전월 {prev})</span>;
}

function OrgTable({ rows }: { rows: DashboardStats['orgTable'] }) {
    const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'lastCommitAt', desc: true });
    const [page, setPage] = useState(0);
    const [q, setQ] = useState('');

    const sorted = useMemo(() => {
        const needle = q.trim().toLowerCase();
        const list = rows.filter((r) => !needle || r.name.toLowerCase().includes(needle));
        const dir = sort.desc ? -1 : 1;
        return [...list].sort((a, b) => {
            if (sort.key === 'name') return dir * a.name.localeCompare(b.name, 'ko');
            return dir * ((a[sort.key] ?? 0) - (b[sort.key] ?? 0));
        });
    }, [rows, sort, q]);
    const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
    const shown = sorted.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

    const head = (key: SortKey, label: string, right = false) => (
        <th scope="col" className={`px-3 py-2 font-medium ${right ? 'text-right' : 'text-left'}`} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
            <button
                type="button"
                className="hover:text-surface-900 dark:hover:text-surface-100"
                onClick={() => {
                    setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== 'name' }));
                    setPage(0);
                }}
            >
                {label} {sort.key === key ? (sort.desc ? '↓' : '↑') : ''}
            </button>
        </th>
    );

    return (
        <ChartCard title="🏢 기관별 활동" note="승인된 기관의 소속 인원·규정·확정한 개정 수입니다. 머리글을 누르면 정렬합니다.">
            <label className="sr-only" htmlFor="dash-org-q">기관 검색</label>
            <input id="dash-org-q" className="input mb-3" placeholder="기관명 검색" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
            <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                    <thead className="border-b border-surface-200 text-surface-500 dark:border-surface-700 dark:text-surface-400">
                        <tr>
                            {head('name', '기관')}
                            {head('members', '인원', true)}
                            {head('regulations', '규정', true)}
                            {head('commits', '개정', true)}
                            {head('lastCommitAt', '최근 개정', true)}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                        {shown.map((r) => (
                            <tr key={r.id} className="text-surface-800 dark:text-surface-200">
                                <td className="px-3 py-2">
                                    <span className={`mr-2 inline-block h-2 w-2 rounded-full ${r.members === 0 ? 'bg-amber-400' : r.commits > 0 ? 'bg-emerald-500' : 'bg-blue-400'}`} aria-hidden />
                                    {r.name}
                                </td>
                                <td className="px-3 py-2 text-right">{r.members}</td>
                                <td className="px-3 py-2 text-right">{r.regulations}</td>
                                <td className="px-3 py-2 text-right">{r.commits}</td>
                                <td className="px-3 py-2 text-right text-surface-500 dark:text-surface-400">{fmtDate(r.lastCommitAt)}</td>
                            </tr>
                        ))}
                        {shown.length === 0 && (
                            <tr>
                                <td colSpan={5} className="px-3 py-8 text-center text-surface-500">기관이 없습니다</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-surface-500 dark:text-surface-400">
                <span>🟢 개정 확정 · 🔵 사용 중 · 🟡 합류 전 — {sorted.length}곳</span>
                {pages > 1 && (
                    <span className="flex items-center gap-2">
                        <button type="button" className="btn-secondary btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>이전</button>
                        {page + 1} / {pages}
                        <button type="button" className="btn-secondary btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>다음</button>
                    </span>
                )}
            </div>
        </ChartCard>
    );
}

function Summary({ s }: { s: DashboardStats }) {
    const o = s.overview;
    const top = s.funnel[0]?.count || 1;
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <StatCard label="승인 기관" value={o.orgs.approved} unit="개" icon="🏢" color="blue" sub={[`활성 ${o.orgs.active}`, `미활성 ${o.orgs.inactive}`, o.orgs.pending ? `대기 ${o.orgs.pending}` : ''].filter(Boolean).join(' · ')} />
                <StatCard label="기관 사용자" value={o.users.admins + o.users.employees} unit="명" icon="👤" color="green" sub={`관리자 ${o.users.admins} · 직원 ${o.users.employees}`} />
                <StatCard label="등록 규정" value={o.regulations.active} unit="개" icon="📘" color="purple" sub={[o.regulations.archived ? `보관 ${o.regulations.archived}` : '', o.regulations.abolished ? `폐지 ${o.regulations.abolished}` : ''].filter(Boolean).join(' · ') || undefined} />
                <StatCard label="확정 개정" value={o.commits.total} unit="회" icon="✍️" color="orange" sub={`최근 30일 ${o.commits.last30d} · 제정 ${o.commits.baselines}`} />
            </div>

            <ChartCard title="📅 이번 달" note="한국 시각 기준 이번 달과 지난달 비교">
                <div className="grid gap-3 sm:grid-cols-3">
                    {(['approvals', 'newUsers', 'commits'] as const).map((k) => (
                        <div key={k} className="rounded-xl bg-surface-50 p-3 dark:bg-surface-800/60">
                            <p className="text-xs text-surface-500 dark:text-surface-400">{SERIES_LABEL[k]}</p>
                            <p className="text-xl font-bold text-surface-800 dark:text-surface-100">{s.monthly.thisMonth[k]}</p>
                            <Delta now={s.monthly.thisMonth[k]} prev={s.monthly.lastMonth[k]} />
                        </div>
                    ))}
                </div>
            </ChartCard>

            <ChartCard title="🪜 활용 흐름" note="승인 기관이 어디까지 써 봤는지 — 직원 합류는 소속 인원 2명 이상">
                <ol className="space-y-2">
                    {s.funnel.map((f, i) => {
                        const pct = Math.round((f.count / top) * 100);
                        const prev = i > 0 ? (s.funnel[i - 1]?.count ?? 0) : 0;
                        return (
                            <li key={f.key}>
                                <div className="mb-1 flex justify-between text-sm">
                                    <span className="text-surface-700 dark:text-surface-300">{f.label}</span>
                                    <span className="font-medium text-surface-900 dark:text-surface-100">
                                        {f.count}곳{i > 0 && prev > 0 && <span className="ml-1 text-xs font-normal text-surface-500">({Math.round((f.count / prev) * 100)}%)</span>}
                                    </span>
                                </div>
                                <div className="h-2.5 rounded-full bg-surface-100 dark:bg-surface-800">
                                    <div className="h-2.5 rounded-full bg-primary-500" style={{ width: `${pct}%` }} />
                                </div>
                            </li>
                        );
                    })}
                </ol>
            </ChartCard>

            <OrgTable rows={s.orgTable} />
        </div>
    );
}

function Activity({ s }: { s: DashboardStats }) {
    const isDark = useIsDark();
    const AXIS = axisStyle(isDark);
    const trend = s.trend.map((t) => ({ ...t, label: t.date.slice(5).replace('-', '/') }));
    const growth = s.growth.map((g) => ({ ...g, label: `${Number(g.month.slice(5))}월` }));
    const legend = { formatter: (v: string) => SERIES_LABEL[v] ?? v, wrapperStyle: { fontSize: 13, color: chartTextColor(isDark) } };
    return (
        <div className="space-y-4">
            <ChartCard title="📈 일별 활동 (최근 30일)" note="개정 확정 건수와 사용자 가입">
                <ResponsiveContainer width="100%" height={260} minWidth={1}>
                    <BarChart data={trend} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                        <XAxis dataKey="label" tick={AXIS} tickLine={false} interval={4} />
                        <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                        <Tooltip {...TOOLTIP} formatter={(v, n) => [`${v}건`, SERIES_LABEL[String(n)] ?? n]} />
                        <Legend {...legend} />
                        <Bar dataKey="commits" fill={COLOR.commits} radius={[4, 4, 0, 0]} />
                        <Bar dataKey="newUsers" fill={COLOR.newUsers} radius={[4, 4, 0, 0]} />
                    </BarChart>
                </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="🏢 기관 신청·승인 (최근 30일)">
                <ResponsiveContainer width="100%" height={220} minWidth={1}>
                    <AreaChart data={trend} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                        <XAxis dataKey="label" tick={AXIS} tickLine={false} interval={4} />
                        <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                        <Tooltip {...TOOLTIP} formatter={(v, n) => [`${v}곳`, SERIES_LABEL[String(n)] ?? n]} />
                        <Legend {...legend} />
                        <Area type="monotone" dataKey="applications" stroke={COLOR.applications} fill={COLOR.applications} fillOpacity={0.15} strokeWidth={2} />
                        <Area type="monotone" dataKey="approvals" stroke={COLOR.approvals} fill={COLOR.approvals} fillOpacity={0.15} strokeWidth={2} />
                    </AreaChart>
                </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="📊 월별 성장 (최근 12개월)">
                <ResponsiveContainer width="100%" height={260} minWidth={1}>
                    <LineChart data={growth} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                        <XAxis dataKey="label" tick={AXIS} tickLine={false} />
                        <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                        <Tooltip {...TOOLTIP} formatter={(v, n) => [`${v}`, SERIES_LABEL[String(n)] ?? n]} />
                        <Legend {...legend} />
                        <Line type="monotone" dataKey="approvals" stroke={COLOR.approvals} strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="newUsers" stroke={COLOR.newUsers} strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="commits" stroke={COLOR.commits} strokeWidth={2} dot={false} />
                    </LineChart>
                </ResponsiveContainer>
            </ChartCard>
        </div>
    );
}

export default function DashboardPage() {
    const [stats, setStats] = useState<DashboardStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [info, setInfo] = useState('');
    const [tab, setTab] = useState<Tab>('summary');

    const read = useCallback(async () => {
        const snap = await getDoc(doc(db, 'system', 'dashboardStats'));
        return snap.exists() ? (snap.data() as DashboardStats) : null;
    }, []);

    const refresh = useCallback(async () => {
        setBusy(true);
        setError('');
        setInfo('');
        try {
            const r = await callFn<object, { skipped?: boolean; retryAfterSec?: number }>('refreshDashboardStats', {});
            if (r.skipped) setInfo(`방금 갱신했습니다. ${Math.ceil((r.retryAfterSec ?? 60) / 60)}분 뒤에 다시 갱신할 수 있습니다.`);
            setStats(await read());
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setBusy(false);
        }
    }, [read]);

    useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const s = await read();
                if (!alive) return;
                if (s) setStats(s);
                else await refresh(); // 집계 문서가 아직 없으면 한 번 만든다
            } catch (e) {
                if (alive) setError(errorMessage(e));
            } finally {
                if (alive) setLoading(false);
            }
        })();
        return () => {
            alive = false;
        };
    }, [read, refresh]);

    return (
        <div>
            <PageHeader
                title="운영 대시보드"
                subtitle={stats ? `${fmtTime(stats.generatedAt)} 기준 · 매일 새벽 2시에 다시 계산합니다` : '서비스 이용 현황을 한눈에 봅니다'}
                actions={
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => void refresh()}>
                        <BusySpinner on={busy} />{busy ? '갱신 중…' : '통계 갱신'}
                    </button>
                }
            />
            {error && <div className="mb-3"><Notice tone="error" title="통계를 불러오지 못했습니다">{error}</Notice></div>}
            {info && <div className="mb-3"><Notice tone="info">{info}</Notice></div>}
            {loading || (!stats && busy) ? (
                <Spinner label="통계를 계산하는 중…" />
            ) : !stats ? null : (
                <>
                    <SegmentTabs label="대시보드 보기" value={tab} onChange={setTab} tabs={[{ key: 'summary', label: '운영 요약' }, { key: 'activity', label: '활동 추이' }]} />
                    <div role="tabpanel">{tab === 'summary' ? <Summary s={stats} /> : <Activity s={stats} />}</div>
                </>
            )}
        </div>
    );
}
