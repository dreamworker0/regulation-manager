/**
 * 접속기록 목록 — 기관관리자(자기 기관)·시스템관리자(전체 기관) 공용
 *
 * 근거: 「개인정보의 안전성 확보조치 기준」 제16조 — 접속기록을 1년 이상 보관하고 월 1회 이상 점검한다.
 * 기간·종류·검색으로 좁히고, 점검 근거로 남기도록 CSV로 내려받을 수 있다.
 */
import { useEffect, useMemo, useState } from 'react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import {
    actionLabel,
    detailOf,
    formatLogTime,
    kindOf,
    loadAccessLogs,
    loadNames,
    loadOrgPeople,
    SYSTEM_ORG_ID,
    type AccessLog,
    type AccessLogKind,
    type Person,
} from '../../lib/accessLog';
import { errorMessage } from '../../lib/callables';
import { EmptyState, Notice, SegmentTabs, Spinner, BusySpinner } from './ui';

const DAYS = [
    { key: '7', label: '7일' },
    { key: '30', label: '30일' },
    { key: '90', label: '90일' },
    { key: '365', label: '1년' },
] as const;
type DayKey = (typeof DAYS)[number]['key'];

const KINDS: { key: AccessLogKind; label: string }[] = [
    { key: 'all', label: '전체' },
    { key: 'login', label: '로그인' },
    { key: 'change', label: '변경' },
    { key: 'read', label: '열람·저장' },
];

const BADGE: Record<Exclude<AccessLogKind, 'all'>, string> = {
    login: 'badge-primary',
    change: 'badge-warning',
    read: 'badge-neutral',
};

const csvCell = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function AccessLogList({ orgId }: { orgId: string | null }) {
    const allOrgs = orgId === null;
    const [days, setDays] = useState<DayKey>('30');
    const [kind, setKind] = useState<AccessLogKind>('all');
    const [search, setSearch] = useState('');
    const [logs, setLogs] = useState<AccessLog[] | null>(null);
    const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
    const [more, setMore] = useState(false);
    const [error, setError] = useState('');
    const [names, setNames] = useState<{ people: Map<string, Person>; orgs: Map<string, string> }>({ people: new Map(), orgs: new Map() });

    async function withNames(list: AccessLog[], known = names) {
        if (!allOrgs) {
            const people = known.people.size ? known.people : await loadOrgPeople(orgId!);
            return { people, orgs: known.orgs };
        }
        return loadNames(
            [...new Set(list.map((l) => l.actorUid))],
            [...new Set(list.map((l) => l.organizationId))],
            known,
        );
    }

    useEffect(() => {
        let alive = true;
        setLogs(null);
        setError('');
        loadAccessLogs(orgId, Number(days))
            .then(async (r) => {
                const n = await withNames(r.logs, { people: new Map(), orgs: new Map() });
                if (!alive) return;
                setNames(n);
                setLogs(r.logs);
                setCursor(r.cursor);
            })
            .catch((e) => alive && setError(errorMessage(e)));
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orgId, days]);

    async function loadMore() {
        if (!cursor || !logs) return;
        setMore(true);
        try {
            const r = await loadAccessLogs(orgId, Number(days), cursor);
            setNames(await withNames(r.logs));
            setLogs([...logs, ...r.logs]);
            setCursor(r.cursor);
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setMore(false);
        }
    }

    // 'system' — 예약 작업(삭제 기관 파기 등)이 남긴 기록
    const person = (uid: string): Person | undefined => (uid === 'system' ? { name: '자동 처리', email: '예약 작업' } : names.people.get(uid));
    const nameOf = (uid: string) => person(uid)?.name || person(uid)?.email || '알 수 없는 계정';
    const orgOf = (id: string) => (id === SYSTEM_ORG_ID ? '시스템관리자' : names.orgs.get(id) || '…');

    const shown = useMemo(() => {
        const q = search.trim().toLowerCase();
        return (logs ?? []).filter((l) => {
            if (kind !== 'all' && kindOf(l) !== kind) return false;
            if (!q) return true;
            const p = person(l.actorUid);
            return [p?.name, p?.email, l.ip, l.userAgent, l.regTitle, l.targetName, actionLabel(l), allOrgs ? orgOf(l.organizationId) : '']
                .some((v) => v && String(v).toLowerCase().includes(q));
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [logs, kind, search, names]);

    const counts = useMemo(() => {
        const c = { all: 0, login: 0, change: 0, read: 0 } as Record<AccessLogKind, number>;
        for (const l of logs ?? []) {
            c.all++;
            c[kindOf(l)]++;
        }
        return c;
    }, [logs]);

    function download() {
        const head = ['일시(한국 시각)', ...(allOrgs ? ['기관'] : []), '이름', '이메일', '종류', '내용'];
        const rows = shown.map((l) => [
            formatLogTime(l.at),
            ...(allOrgs ? [orgOf(l.organizationId)] : []),
            person(l.actorUid)?.name ?? '',
            person(l.actorUid)?.email ?? '',
            actionLabel(l),
            detailOf(l, nameOf),
        ]);
        const text = '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
        const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `접속기록_최근${days}일_${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return (
        <div>
            <div className="mb-3 flex flex-wrap items-end gap-3">
                <div className="min-w-[220px] flex-1">
                    <label className="label" htmlFor="log-search">검색</label>
                    <input
                        id="log-search"
                        type="search"
                        className="input"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder={allOrgs ? '예: 홍길동, 211.234, 테스트복지관' : '예: 홍길동, 211.234, 복무규정'}
                    />
                </div>
                <button type="button" className="btn-secondary" onClick={download} disabled={!shown.length}>
                    CSV로 받기
                </button>
            </div>

            <SegmentTabs label="기간" tabs={DAYS.map((d) => ({ key: d.key, label: `최근 ${d.label}` }))} value={days} onChange={setDays} />
            <SegmentTabs
                label="기록 종류"
                tabs={KINDS.map((k) => ({ key: k.key, label: logs ? `${k.label} ${counts[k.key]}` : k.label }))}
                value={kind}
                onChange={setKind}
            />

            {error && <Notice tone="error" title="접속기록을 불러오지 못했습니다">{error}</Notice>}
            {!logs && !error && <Spinner />}
            {logs && shown.length === 0 && (
                <EmptyState title={logs.length ? '조건에 맞는 기록이 없습니다' : '이 기간에 남은 기록이 없습니다'}>
                    {logs.length ? '검색어나 종류를 바꿔 보세요.' : '기간을 늘려 보세요. 로그인 기록은 이 기능을 배포한 뒤부터 쌓입니다.'}
                </EmptyState>
            )}

            {logs && shown.length > 0 && (
                <ul className="divide-y divide-surface-200 overflow-hidden rounded-2xl border border-surface-200 bg-white dark:divide-surface-700 dark:border-surface-700 dark:bg-surface-900" aria-label="접속기록">
                    {shown.map((l) => {
                        const k = kindOf(l);
                        const p = person(l.actorUid);
                        const detail = detailOf(l, nameOf);
                        return (
                            <li key={l.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3 text-sm">
                                <time className="w-full shrink-0 tabular-nums sm:w-36 text-surface-500 dark:text-surface-400" dateTime={l.at?.toISOString()}>
                                    {formatLogTime(l.at)}
                                </time>
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className={`badge ${BADGE[k]}`}>{actionLabel(l)}</span>
                                        {l.practice && <span className="badge badge-neutral">연습</span>}
                                        <span className="font-medium text-surface-900 dark:text-surface-100">{p?.name || '이름 없음'}</span>
                                        <span className="break-all text-surface-500 dark:text-surface-400">{p?.email || l.actorUid}</span>
                                        {allOrgs && <span className="badge badge-neutral">{orgOf(l.organizationId)}</span>}
                                    </div>
                                    {detail && <p className="mt-1 break-words text-surface-600 dark:text-surface-300">{detail}</p>}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            {logs && cursor && (
                <div className="mt-3 flex justify-center">
                    <button type="button" className="btn-secondary" onClick={() => void loadMore()} disabled={more}>
                        <BusySpinner on={more} />{more ? '불러오는 중…' : '이전 기록 더 보기'}
                    </button>
                </div>
            )}
        </div>
    );
}
