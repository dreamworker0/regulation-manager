/**
 * 규정 보기에서 어느 판을 보여 줄지(2026-11-16) — 왼쪽 판 목록(현행·시행 예정·지난 판)과 날짜로 찾기.
 * 예전엔 조회 기준일에 시행 중인 판만 보여, 판이 있어도 모두 시행 전이면 "시행 중인 규정이 없습니다"만 나왔다.
 *
 * - 처음(auto): 오늘 현행 판. 현행 판이 없으면(모두 시행 전) 가장 최근 판을 안내와 함께. 오늘 폐지 상태면 폐지 안내.
 *   마지막 판을 먼저 보이면 직원이 시행 전 내용을 지금 규정으로 읽을 수 있어 현행 판을 먼저 둔다(사용자 결정).
 * - 판을 고르면 그 판, 날짜로 찾으면 그 날짜에 시행 중이던 판(CORE-04·05 effectiveMetaAt과 같은 기준).
 */
import { isAbolishedAt, type Abolition } from '../../shared/regulation';
import type { CommitMeta, RegulationMeta } from './regulationData';

export type VersionPick = { kind: 'auto' } | { kind: 'version'; id: string } | { kind: 'date'; date: string };
export type VersionStatus = 'now' | 'soon' | 'old';

type Meta = Pick<CommitMeta, 'id' | 'sequence' | 'effective'>;

/** 그 날짜에 시행 중인 판 — 시행일 ≤ 날짜 가운데 확정 순번이 가장 큰 것 */
export function effectiveAt<T extends Meta>(commits: readonly T[], date: string): T | null {
    let found: T | null = null;
    for (const c of [...commits].sort((a, b) => a.sequence - b.sequence)) if (c.effective <= date) found = c;
    return found;
}

/** 판마다 오늘 기준 상태 — 오늘 폐지 상태면 현행이 없다 */
export function versionStatus<T extends Meta>(commits: readonly T[], today: string, abolition?: Pick<Abolition, 'effective'> | null): Map<string, VersionStatus> {
    const cur = isAbolishedAt(abolition, today) ? null : effectiveAt(commits, today);
    return new Map(commits.map((c) => [c.id, c.effective > today ? 'soon' : c.id === cur?.id ? 'now' : 'old']));
}

/** 오늘 기준 요약 — 지금 효력 있는 판(없으면 null)과 아직 시행 전인 판들(시행일이 가까운 순) */
export function versionSummary<T extends Meta>(commits: readonly T[], today: string, abolition?: Pick<Abolition, 'effective'> | null): { current: T | null; pending: T[] } {
    return {
        current: isAbolishedAt(abolition, today) ? null : effectiveAt(commits, today),
        pending: commits.filter((c) => c.effective > today).sort((a, b) => a.effective.localeCompare(b.effective) || a.sequence - b.sequence),
    };
}

/**
 * 규정 목록 한 줄 설명(2026-12-22) — 현행 판 기준. 예전엔 마지막 확정본의 시행일을 '최근 시행일'로 적어,
 * 아직 오지 않은 날짜가 이미 시행된 것처럼 읽혔다. 휴대폰에서 토막째 줄바꿈되게 나눠 돌려준다.
 * 규정 문서에는 마지막 판의 시행일만 있어, 시행 예정이면 확정본 목록(commits)을 받아 현행 판을 적는다. 받기 전(null)에는 아는 것만 적는다.
 */
export function listVersionParts(
    r: Pick<RegulationMeta, 'headSequence' | 'headEffective' | 'status'>,
    today: string,
    commits: readonly Pick<CommitMeta, 'id' | 'sequence' | 'effective' | 'version'>[] | null,
): string[] {
    const count = `확정본 ${r.headSequence}건`;
    if (!r.headEffective) return [count];
    if (r.status === 'archived') return [count, `마지막 시행일 ${r.headEffective}`];
    if (r.headEffective <= today) return [count, `${r.headEffective}부터 시행 중`];
    if (!commits?.length) return [count, `${r.headEffective} 시행 예정`];
    const { current, pending } = versionSummary(commits, today);
    const next = pending[0]?.effective ?? r.headEffective;
    return [count, current ? `현행 ${current.version}` : '아직 시행 전', pending.length > 1 ? `${next}부터 시행 예정 ${pending.length}건` : `${next} 시행 예정`];
}

export interface ResolvedPick<T> {
    commit: T | null;
    /** 폐지 안내를 보일 때(처음 화면이 오늘 폐지 상태이거나, 날짜로 찾은 날이 폐지 뒤) */
    abolished: boolean;
    /** 현행 판이 없어 가장 최근 판을 보여 주는 중 */
    fallbackLatest: boolean;
}

export function resolvePick<T extends Meta>(commits: readonly T[], today: string, abolition: Pick<Abolition, 'effective'> | null | undefined, pick: VersionPick): ResolvedPick<T> {
    if (pick.kind === 'version') {
        const c = commits.find((x) => x.id === pick.id);
        if (c) return { commit: c, abolished: false, fallbackLatest: false };
    }
    if (pick.kind === 'date') {
        if (isAbolishedAt(abolition, pick.date)) return { commit: null, abolished: true, fallbackLatest: false };
        return { commit: effectiveAt(commits, pick.date), abolished: false, fallbackLatest: false };
    }
    if (isAbolishedAt(abolition, today)) return { commit: null, abolished: true, fallbackLatest: false };
    const cur = effectiveAt(commits, today);
    if (cur) return { commit: cur, abolished: false, fallbackLatest: false };
    const latest = [...commits].sort((a, b) => b.sequence - a.sequence)[0] ?? null;
    return { commit: latest, abolished: false, fallbackLatest: !!latest };
}

/**
 * 법령 대조 점검에 넘길 날짜 — 서버는 날짜로 판을 고르므로, 고른 판이 시행 중인 날을 넘긴다.
 * 현행 판은 오늘, 그 밖에는 그 판의 시행일(그날 다른 판이 이기면 점검하지 않는다: null).
 */
export function reviewDateFor<T extends Meta>(commits: readonly T[], commit: T, today: string): string | null {
    if (effectiveAt(commits, today)?.id === commit.id) return today;
    return effectiveAt(commits, commit.effective)?.id === commit.id ? commit.effective : null;
}
