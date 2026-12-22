/**
 * 기관관리자 대시보드·통계의 계산 — 순수 함수 (Firebase를 부르지 않아 테스트할 수 있다)
 * 읽기는 orgActivity.ts(loadOrgActivity·useOrgActivity)가 한다.
 */
import type { Timestamp } from 'firebase/firestore';
import type { CommitMeta, RegulationMeta } from './regulationData';
import { isAbolishedAt } from '../../shared/regulation';
import { effectiveAt } from './versionPick';

export interface MemberRow {
    id: string;
    name?: string;
    email?: string;
    role?: string;
    status?: string;
    createdAt?: Timestamp | null;
}

export interface CommitRow {
    regId: string;
    regName: string;
    id: string;
    sequence: number;
    version: string;
    mode: 'AMENDMENT' | 'BASELINE';
    approved: string;
    effective: string;
    reason: string;
    changeSummary: CommitMeta['changeSummary'];
    /** 확정할 때의 초안 해시 — 지금 초안과 다르면 확정 뒤에 고친 내용이 있다 */
    draftHash: string;
    createdBy?: { uid: string; name: string };
    createdAtMs: number | null;
}

export interface OrgActivity {
    regulations: RegulationMeta[];
    commits: CommitRow[];
    members: MemberRow[];
}

export const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;

/** 한국 날짜 'YYYY-MM-DD' */
export function kstDay(ms: number): string {
    return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export interface OrgSummary {
    /** active — 보관·폐지(오늘 기준)를 뺀 사용 중 규정. abolished — 오늘 기준 폐지된 규정(2026-11-15) */
    regulations: { active: number; archived: number; abolished: number; withDraft: number; noCommit: number };
    members: { total: number; admins: number; employees: number; disabled: number; editors: number };
    commits: { total: number; amendments: number; baselines: number; inPeriod: number; changes: { added: number; modified: number; deleted: number; moved: number } };
    /** 시행일이 오늘 이후인 개정 (예정) */
    upcoming: CommitRow[];
    /** 최근 확정 순 */
    recent: CommitRow[];
    /** 기간 안에 확정한 개정 (최근 순) */
    periodCommits: CommitRow[];
    byMonth: { month: string; commits: number; changes: number }[];
    byRegulation: { regId: string; name: string; commits: number; changes: number; lastEffective: string | null; draftCount: number; editors: number }[];
    byAuthor: { name: string; commits: number }[];
}

/**
 * @param range 통계 기간 [start, end) — 이 사이에 확정한 개정만 기간 집계(commits.inPeriod·byRegulation·byAuthor)에 넣는다
 * @param months 월별 추이 개월 수 (기간과 상관없이 오늘 기준)
 */
export function summarizeOrgActivity(a: OrgActivity, now: number, range: { start: number; end: number }, months = 12): OrgSummary {
    const today = kstDay(now);
    // 폐지된 규정(오늘 기준)은 사용 중 수·규정별 표·편집자 수에서 뺀다(2026-11-15) — 개정 이력(확정 건수·월별 추이)에는 그대로 남는다
    const archivedRegs = a.regulations.filter((r) => r.status === 'archived');
    const abolishedRegs = a.regulations.filter((r) => r.status !== 'archived' && isAbolishedAt(r.abolition, today));
    const active = a.regulations.filter((r) => r.status !== 'archived' && !isAbolishedAt(r.abolition, today));
    const activeIds = new Set(active.map((r) => r.id));
    const commits = [...a.commits].sort((x, y) => (y.createdAtMs ?? 0) - (x.createdAtMs ?? 0));
    const inPeriod = commits.filter((c) => c.createdAtMs !== null && c.createdAtMs >= range.start && c.createdAtMs < range.end);

    const changes = { added: 0, modified: 0, deleted: 0, moved: 0 };
    for (const c of inPeriod) {
        changes.added += c.changeSummary?.added ?? 0;
        changes.modified += c.changeSummary?.modified ?? 0;
        changes.deleted += c.changeSummary?.deleted ?? 0;
        changes.moved += c.changeSummary?.moved ?? 0;
    }

    const monthKey = (ms: number) => kstDay(ms).slice(0, 7);
    const thisMonth = monthKey(now);
    const y = Number(thisMonth.slice(0, 4));
    const m = Number(thisMonth.slice(5, 7));
    const byMonth: OrgSummary['byMonth'] = [];
    for (let i = months - 1; i >= 0; i--) {
        const d = new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7);
        const list = commits.filter((c) => c.createdAtMs !== null && monthKey(c.createdAtMs) === d);
        byMonth.push({ month: d, commits: list.length, changes: list.reduce((s, c) => s + (c.changeSummary?.total ?? 0), 0) });
    }

    const byRegulation = active.map((r) => {
        const list = inPeriod.filter((c) => c.regId === r.id);
        return {
            regId: r.id,
            name: r.name,
            commits: list.length,
            changes: list.reduce((s, c) => s + (c.changeSummary?.total ?? 0), 0),
            // 오늘까지 실제로 시행된 판의 시행일 — 마지막 확정본이 시행 전이면 그 날짜를 적지 않는다(2026-12-22)
            lastEffective: effectiveAt(a.commits.filter((c) => c.regId === r.id), today)?.effective ?? null,
            draftCount: r.draftCount ?? 0,
            editors: r.editorUids?.length ?? 0,
        };
    });

    const authors = new Map<string, number>();
    for (const c of inPeriod) {
        const name = c.createdBy?.name || '알 수 없음';
        authors.set(name, (authors.get(name) ?? 0) + 1);
    }

    const editorSet = new Set(active.flatMap((r) => r.editorUids ?? []));
    const live = a.members.filter((u) => u.status !== 'disabled');

    return {
        regulations: {
            active: active.length,
            archived: archivedRegs.length,
            abolished: abolishedRegs.length,
            // 마지막 확정 때의 초안 해시와 지금 초안 해시가 다르면 아직 확정하지 않은 수정이 있다
            withDraft: active.filter((r) => {
                const head = r.headCommitId ? a.commits.find((c) => c.regId === r.id && c.id === r.headCommitId) : null;
                return !!head && head.draftHash !== r.draftHash;
            }).length,
            noCommit: active.filter((r) => !r.headCommitId).length,
        },
        members: {
            total: live.length,
            admins: live.filter((u) => u.role === 'admin').length,
            employees: live.filter((u) => u.role === 'employee').length,
            disabled: a.members.length - live.length,
            editors: live.filter((u) => u.role !== 'admin' && editorSet.has(u.id)).length,
        },
        commits: {
            total: commits.filter((c) => activeIds.has(c.regId)).length,
            amendments: inPeriod.filter((c) => c.mode === 'AMENDMENT').length,
            baselines: inPeriod.filter((c) => c.mode === 'BASELINE').length,
            inPeriod: inPeriod.length,
            changes,
        },
        upcoming: commits.filter((c) => c.effective > today).sort((x, y) => x.effective.localeCompare(y.effective)),
        recent: commits.slice(0, 5),
        periodCommits: inPeriod,
        byMonth,
        byRegulation: byRegulation.sort((p, q) => q.commits - p.commits || p.name.localeCompare(q.name, 'ko')),
        byAuthor: [...authors.entries()].map(([name, n]) => ({ name, commits: n })).sort((p, q) => q.commits - p.commits || p.name.localeCompare(q.name, 'ko')),
    };
}



/** 한국 날짜 'YYYY-MM-DD'의 0시(한국) → ms */
export function kstStartOf(day: string): number {
    return Date.parse(`${day}T00:00:00+09:00`);
}

export type PeriodPreset = 'thisMonth' | 'lastMonth' | 'last3Months' | 'thisYear';

/** 빠른 기간 선택 → 한국 날짜 [시작일, 종료일] (종료일 포함) */
export function presetRange(preset: PeriodPreset, now: number): { from: string; to: string } {
    const today = kstDay(now);
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7));
    const first = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1)).toISOString().slice(0, 10);
    const lastDay = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10);
    switch (preset) {
        case 'thisMonth':
            return { from: first(y, m), to: today };
        case 'lastMonth':
            return { from: first(y, m - 1), to: lastDay(y, m - 1) };
        case 'last3Months':
            return { from: first(y, m - 2), to: today };
        case 'thisYear':
            return { from: `${y}-01-01`, to: today };
    }
}

/** [from, to] (종료일 포함) → 같은 길이의 바로 앞 기간 */
export function previousRange(from: string, to: string): { start: number; end: number } {
    const start = kstStartOf(from);
    const end = kstStartOf(to) + DAY_MS;
    return { start: start - (end - start), end: start };
}
