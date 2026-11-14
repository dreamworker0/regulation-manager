/**
 * 통계 — 기간별 규정 개정 보고서 (차량운행일지 MonthlyReport를 규정 업무에 맞게 이식)
 *
 * 기간 빠른 선택·날짜 범위 → 바로 앞 같은 길이 기간과 비교한 카드 → 차트 분석 / 상세 표 탭.
 * 엑셀(CSV, 한글이 깨지지 않게 BOM 포함)과 PDF 인쇄(A4 가로, 인쇄하는 동안만 라이트 모드)를 지원한다.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../../hooks/useAuth';
import {
    DAY_MS,
    kstDay,
    kstStartOf,
    presetRange,
    previousRange,
    summarizeOrgActivity,
    useOrgActivity,
    type PeriodPreset,
} from '../../lib/orgActivity';
import { Card, EmptyState, Notice, PageHeader, SegmentTabs, Spinner } from '../../components/common/ui';

const PRESETS: { key: PeriodPreset; label: string }[] = [
    { key: 'thisMonth', label: '이번 달' },
    { key: 'lastMonth', label: '지난달' },
    { key: 'last3Months', label: '최근 3개월' },
    { key: 'thisYear', label: '올해' },
];
const AXIS = { fontSize: 11, fill: '#9ca3af' };
const TOOLTIP = {
    contentStyle: { background: '#1f2937', border: '1px solid #374151', borderRadius: 8, fontSize: 13 },
    labelStyle: { color: '#e5e7eb', fontWeight: 600 },
    itemStyle: { color: '#e5e7eb' },
};
const CHANGE_COLORS = { added: '#22c55e', modified: '#3b82f6', deleted: '#ef4444', moved: '#f59e0b' };
const CHANGE_LABELS = { added: '신설', modified: '수정', deleted: '삭제', moved: '이동' };

function Change({ now, prev }: { now: number; prev: number }) {
    if (prev === 0 && now === 0) return <span className="text-xs text-surface-400">변화 없음</span>;
    if (prev === 0) return <span className="text-xs text-emerald-600 dark:text-emerald-400">이전 기간 0 → {now}</span>;
    const pct = Math.round(((now - prev) / prev) * 100);
    if (pct === 0) return <span className="text-xs text-surface-400">이전 기간과 같음</span>;
    return (
        <span className={`text-xs ${pct > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
            {pct > 0 ? '▲' : '▼'} {Math.abs(pct)}% (이전 {prev})
        </span>
    );
}

function SummaryCard({ icon, label, value, unit, prev, sub }: { icon: string; label: string; value: number; unit: string; prev?: number; sub?: string }) {
    return (
        <div className="glass-card p-4">
            <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-medium text-surface-500 dark:text-surface-400">{label}</span>
                <span aria-hidden>{icon}</span>
            </div>
            <p className="text-2xl font-bold text-surface-900 dark:text-surface-100">
                {value.toLocaleString()}
                <span className="ml-1 text-sm font-normal text-surface-400">{unit}</span>
            </p>
            {prev !== undefined && <Change now={value} prev={prev} />}
            {sub && <p className="text-xs text-surface-500 dark:text-surface-400">{sub}</p>}
        </div>
    );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <Card className="break-inside-avoid">
            <h2 className="mb-3 text-base font-semibold text-surface-800 dark:text-surface-200">{title}</h2>
            {children}
        </Card>
    );
}

/** CSV 한 칸 — 쉼표·따옴표·줄바꿈이 있으면 따옴표로 감싼다 */
const cell = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function downloadCsv(name: string, rows: unknown[][]) {
    const text = '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
}

/** 인쇄하는 동안만 라이트 모드 — 다크 배경이 종이에 찍히지 않게 */
function printLight() {
    const html = document.documentElement;
    const wasDark = html.classList.contains('dark');
    if (wasDark) html.classList.remove('dark');
    const restore = () => {
        if (wasDark) html.classList.add('dark');
        window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
}

export default function AdminStatsPage() {
    const { orgId } = useAuth();
    const { data, error, loading } = useOrgActivity(orgId);
    const [preset, setPreset] = useState<PeriodPreset | null>('thisMonth');
    const initial = presetRange('thisMonth', Date.now());
    const [from, setFrom] = useState(initial.from);
    const [to, setTo] = useState(initial.to);
    const [tab, setTab] = useState<'charts' | 'tables'>('charts');

    const valid = !!from && !!to && from <= to;
    const result = useMemo(() => {
        if (!data || !valid) return null;
        const now = Date.now();
        const cur = summarizeOrgActivity(data, now, { start: kstStartOf(from), end: kstStartOf(to) + DAY_MS });
        const prev = summarizeOrgActivity(data, now, previousRange(from, to));
        return { cur, prev, prevRange: previousRange(from, to) };
    }, [data, from, to, valid]);

    const choose = (p: PeriodPreset) => {
        const r = presetRange(p, Date.now());
        setPreset(p);
        setFrom(r.from);
        setTo(r.to);
    };

    const exportCsv = () => {
        if (!result) return;
        const rows: unknown[][] = [
            [`규정 개정 통계 ${from} ~ ${to}`],
            [],
            ['규정', '확정 건수', '바뀐 조문', '최근 시행일', '지정 편집자'],
            ...result.cur.byRegulation.map((r) => [r.name, r.commits, r.changes, r.lastEffective ?? '', r.editors]),
            [],
            ['규정', '구분', '차수', '공포일', '시행일', '사유', '신설', '수정', '삭제', '이동', '확정한 사람', '확정일'],
            ...result.cur.periodCommits.map((c) => [
                c.regName,
                c.mode === 'BASELINE' ? '제정·현행' : '개정',
                c.sequence,
                c.approved,
                c.effective,
                c.reason,
                c.changeSummary?.added ?? 0,
                c.changeSummary?.modified ?? 0,
                c.changeSummary?.deleted ?? 0,
                c.changeSummary?.moved ?? 0,
                c.createdBy?.name ?? '',
                c.createdAtMs ? kstDay(c.createdAtMs) : '',
            ]),
        ];
        downloadCsv(`규정통계_${from}_${to}.csv`, rows);
    };

    if (loading && !data) return <Spinner />;

    const s = result?.cur;
    const p = result?.prev;
    const changePie = s ? (Object.keys(CHANGE_LABELS) as (keyof typeof CHANGE_LABELS)[]).map((k) => ({ key: k, name: CHANGE_LABELS[k], value: s.commits.changes[k] })).filter((x) => x.value > 0) : [];
    const monthly = s ? s.byMonth.map((m) => ({ ...m, label: `${Number(m.month.slice(5))}월` })) : [];
    const empty = s && s.commits.inPeriod === 0;

    return (
        <div id="stats-print">
            <style>{'@media print { @page { size: A4 landscape; margin: 12mm; } }'}</style>
            <PageHeader
                title="규정 개정 통계"
                subtitle={
                    <>
                        <span className="print:hidden">기간을 고르면 그동안 확정한 개정을 규정·사람·변경 유형별로 봅니다.</span>
                        <span className="hidden print:inline">
                            {from} ~ {to}
                        </span>
                    </>
                }
                actions={
                    <div className="flex gap-2 print:hidden">
                        <button type="button" className="btn-secondary" disabled={!s || empty} onClick={printLight}>
                            🖨️ PDF 인쇄
                        </button>
                        <button type="button" className="btn-secondary" disabled={!s || empty} onClick={exportCsv}>
                            📥 엑셀 다운로드
                        </button>
                    </div>
                }
            />

            <Card className="mb-4 print:hidden">
                <div className="flex flex-wrap items-end gap-3">
                    <div className="flex flex-wrap gap-1" role="group" aria-label="빠른 기간 선택">
                        {PRESETS.map((x) => (
                            <button key={x.key} type="button" aria-pressed={preset === x.key} onClick={() => choose(x.key)} className={preset === x.key ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}>
                                {x.label}
                            </button>
                        ))}
                    </div>
                    <div className="flex items-end gap-2">
                        <label className="text-xs text-surface-500 dark:text-surface-400">
                            시작일
                            <input type="date" className="input mt-1 py-1.5" value={from} max={to} onChange={(e) => { setFrom(e.target.value); setPreset(null); }} />
                        </label>
                        <span className="pb-2 text-surface-400">~</span>
                        <label className="text-xs text-surface-500 dark:text-surface-400">
                            종료일
                            <input type="date" className="input mt-1 py-1.5" value={to} min={from} onChange={(e) => { setTo(e.target.value); setPreset(null); }} />
                        </label>
                    </div>
                </div>
                {result && (
                    <p className="mt-2 text-xs text-surface-500 dark:text-surface-400">
                        비교: 바로 앞 같은 길이 기간 ({kstDay(result.prevRange.start)} ~ {kstDay(result.prevRange.end - DAY_MS)})
                    </p>
                )}
                {!valid && <p className="mt-2 text-xs text-red-500">시작일이 종료일보다 늦습니다.</p>}
            </Card>

            {error && <div className="mb-4"><Notice tone="error" title="통계를 불러오지 못했습니다">{error}</Notice></div>}

            {s && p && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <SummaryCard icon="✍️" label="확정한 개정" value={s.commits.inPeriod} unit="건" prev={p.commits.inPeriod} sub={s.commits.baselines ? `제정·현행 ${s.commits.baselines} 포함` : undefined} />
                        <SummaryCard icon="📄" label="바뀐 조문" value={s.periodCommits.reduce((n, c) => n + (c.changeSummary?.total ?? 0), 0)} unit="곳" prev={p.periodCommits.reduce((n, c) => n + (c.changeSummary?.total ?? 0), 0)} />
                        <SummaryCard icon="📘" label="개정한 규정" value={s.byRegulation.filter((r) => r.commits > 0).length} unit="개" prev={p.byRegulation.filter((r) => r.commits > 0).length} sub={`전체 ${s.regulations.active}개 중`} />
                        <SummaryCard icon="🧑‍💼" label="개정에 참여한 사람" value={s.byAuthor.length} unit="명" prev={p.byAuthor.length} />
                    </div>

                    {empty ? (
                        <EmptyState title="이 기간에 확정한 개정이 없습니다">
                            기간을 넓혀 보거나, <Link to="/app" className="text-primary-600 underline">규정</Link>에서 개정을 확정해 보세요.
                        </EmptyState>
                    ) : (
                        <>
                            <div className="print:hidden">
                                <SegmentTabs label="통계 보기" value={tab} onChange={setTab} tabs={[{ key: 'charts', label: '차트 분석' }, { key: 'tables', label: '상세 표' }]} />
                            </div>

                            <div className={tab === 'charts' ? 'grid gap-4 lg:grid-cols-2' : 'hidden print:grid print:grid-cols-2 print:gap-4'}>
                                <ChartCard title="📘 규정별 개정">
                                    <ResponsiveContainer width="100%" height={Math.max(160, s.byRegulation.filter((r) => r.commits > 0).length * 36)} minWidth={1}>
                                        <BarChart data={s.byRegulation.filter((r) => r.commits > 0)} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} horizontal={false} />
                                            <XAxis type="number" tick={AXIS} allowDecimals={false} />
                                            <YAxis type="category" dataKey="name" tick={AXIS} width={100} />
                                            <Tooltip {...TOOLTIP} formatter={(v, n) => [n === 'commits' ? `${v}건` : `${v}곳`, n === 'commits' ? '확정' : '바뀐 조문']} />
                                            <Bar dataKey="commits" fill="#8b5cf6" radius={[0, 4, 4, 0]} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </ChartCard>
                                <ChartCard title="🧩 변경 유형">
                                    <ResponsiveContainer width="100%" height={220} minWidth={1}>
                                        <PieChart>
                                            <Pie data={changePie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={2}>
                                                {changePie.map((x) => (
                                                    <Cell key={x.key} fill={CHANGE_COLORS[x.key]} />
                                                ))}
                                            </Pie>
                                            <Tooltip {...TOOLTIP} formatter={(v) => `${v}곳`} />
                                            <Legend wrapperStyle={{ fontSize: 13, color: '#9ca3af' }} />
                                        </PieChart>
                                    </ResponsiveContainer>
                                </ChartCard>
                                <ChartCard title="🧑‍💼 확정한 사람">
                                    <ResponsiveContainer width="100%" height={Math.max(140, s.byAuthor.length * 36)} minWidth={1}>
                                        <BarChart data={s.byAuthor} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} horizontal={false} />
                                            <XAxis type="number" tick={AXIS} allowDecimals={false} />
                                            <YAxis type="category" dataKey="name" tick={AXIS} width={80} />
                                            <Tooltip {...TOOLTIP} formatter={(v) => [`${v}건`, '확정']} />
                                            <Bar dataKey="commits" fill="#3b82f6" radius={[0, 4, 4, 0]} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </ChartCard>
                                <ChartCard title="📈 월별 개정 추이 (최근 12개월)">
                                    <ResponsiveContainer width="100%" height={220} minWidth={1}>
                                        <LineChart data={monthly} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#374151" opacity={0.3} />
                                            <XAxis dataKey="label" tick={AXIS} tickLine={false} />
                                            <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                                            <Tooltip {...TOOLTIP} formatter={(v, n) => [n === 'commits' ? `${v}건` : `${v}곳`, n === 'commits' ? '확정' : '바뀐 조문']} />
                                            <Line type="monotone" dataKey="commits" stroke="#8b5cf6" strokeWidth={2} dot={false} />
                                        </LineChart>
                                    </ResponsiveContainer>
                                </ChartCard>
                            </div>

                            <div className={tab === 'tables' ? 'space-y-4' : 'hidden print:block print:space-y-4'}>
                                <ChartCard title="규정별 상세">
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[520px] text-sm">
                                            <thead className="border-b border-surface-200 text-left text-surface-500 dark:border-surface-700 dark:text-surface-400">
                                                <tr>
                                                    <th className="px-3 py-2 font-medium">규정</th>
                                                    <th className="px-3 py-2 text-right font-medium">확정</th>
                                                    <th className="px-3 py-2 text-right font-medium">바뀐 조문</th>
                                                    <th className="px-3 py-2 text-right font-medium">최근 시행일</th>
                                                    <th className="px-3 py-2 text-right font-medium">지정 편집자</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                                                {s.byRegulation.map((r) => (
                                                    <tr key={r.regId} className="text-surface-800 dark:text-surface-200">
                                                        <td className="px-3 py-2">{r.name}</td>
                                                        <td className="px-3 py-2 text-right">{r.commits}</td>
                                                        <td className="px-3 py-2 text-right">{r.changes}</td>
                                                        <td className="px-3 py-2 text-right">{r.lastEffective ?? '-'}</td>
                                                        <td className="px-3 py-2 text-right">{r.editors}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </ChartCard>
                                <ChartCard title="개정 목록">
                                    <div className="overflow-x-auto">
                                        <table className="w-full min-w-[720px] text-sm">
                                            <thead className="border-b border-surface-200 text-left text-surface-500 dark:border-surface-700 dark:text-surface-400">
                                                <tr>
                                                    <th className="px-3 py-2 font-medium">규정</th>
                                                    <th className="px-3 py-2 font-medium">구분</th>
                                                    <th className="px-3 py-2 font-medium">시행일</th>
                                                    <th className="px-3 py-2 font-medium">사유</th>
                                                    <th className="px-3 py-2 text-right font-medium">신설·수정·삭제·이동</th>
                                                    <th className="px-3 py-2 font-medium">확정</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                                                {s.periodCommits.map((c) => (
                                                    <tr key={`${c.regId}-${c.id}`} className="align-top text-surface-800 dark:text-surface-200">
                                                        <td className="px-3 py-2">{c.regName}</td>
                                                        <td className="px-3 py-2 whitespace-nowrap">{c.mode === 'BASELINE' ? '제정·현행' : `${c.sequence}차 개정`}</td>
                                                        <td className="px-3 py-2 whitespace-nowrap">{c.effective}</td>
                                                        <td className="px-3 py-2">{c.reason || '-'}</td>
                                                        <td className="px-3 py-2 text-right whitespace-nowrap">
                                                            {c.changeSummary ? `${c.changeSummary.added}·${c.changeSummary.modified}·${c.changeSummary.deleted}·${c.changeSummary.moved}` : '-'}
                                                        </td>
                                                        <td className="px-3 py-2 whitespace-nowrap text-surface-500 dark:text-surface-400">
                                                            {c.createdBy?.name ?? ''} {c.createdAtMs ? kstDay(c.createdAtMs) : ''}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                </ChartCard>
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
