/**
 * 규정 목록의 상태 묶음(2026-11-16) — 규정 목록 화면에서 '사용 중·폐지 예정·폐지·보관·전체'로 골라 본다.
 * 예전엔 폐지·보관 규정이 목록 맨 아래 접힌 칸 두 개에 숨어 있어 있는 줄 모르기 쉬웠고, 둘의 차이도 설명이 없었다.
 *
 * - 보관이 폐지보다 먼저다(보관한 규정은 폐지 여부와 상관없이 '보관'). 기존 목록·사이드바와 같은 기준.
 * - 폐지 예정은 아직 효력이 있으므로 '사용 중'에도 함께 보인다.
 */
import { isAbolishedAt } from '../../shared/regulation';
import type { RegulationMeta } from './regulationData';

export type RegStatus = 'active' | 'pending' | 'abolished' | 'archived';
export type RegFilter = 'use' | 'pending' | 'abolished' | 'archived' | 'all';

export function regulationStatus(r: Pick<RegulationMeta, 'status' | 'abolition'>, today: string): RegStatus {
    if (r.status === 'archived') return 'archived';
    if (r.abolition) return isAbolishedAt(r.abolition, today) ? 'abolished' : 'pending';
    return 'active';
}

export function matchesFilter(s: RegStatus, f: RegFilter): boolean {
    if (f === 'all') return true;
    if (f === 'use') return s === 'active' || s === 'pending';
    return s === f;
}

export const FILTER_LABEL: Record<RegFilter, string> = {
    use: '사용 중',
    pending: '폐지 예정',
    abolished: '폐지',
    archived: '보관',
    all: '전체',
};

/** 고른 묶음이 무엇인지 한 줄 설명 — 폐지와 보관의 차이를 화면에서 바로 알게 한다 */
export const FILTER_HINT: Record<RegFilter, string> = {
    use: '지금 효력이 있는 규정입니다. 왼쪽 메뉴에도 이 규정들만 보입니다.',
    pending: '폐지가 결정됐지만 폐지일 전이라 아직 효력이 있습니다. 편집은 막혀 있고, 폐지일 전에는 규정 설정에서 취소할 수 있습니다.',
    abolished: '공식 결정으로 효력이 없어진 규정입니다. 폐지일 전 날짜로 조회하면 그때 내용을 볼 수 있고, 되돌릴 수 없습니다.',
    archived: '목록에서 정리만 한 규정입니다. 효력과는 상관없고, 규정 설정에서 언제든 보관을 해제할 수 있습니다.',
    all: '모든 규정을 상태와 함께 봅니다.',
};

/** 상태 단추 — '사용 중'·'전체'는 늘 보이고, 나머지는 해당 규정이 있을 때만 */
export function filterTabs(statuses: RegStatus[]): { key: RegFilter; count: number }[] {
    const order: RegFilter[] = ['use', 'pending', 'abolished', 'archived', 'all'];
    return order
        .map((key) => ({ key, count: statuses.filter((s) => matchesFilter(s, key)).length }))
        .filter((t) => t.key === 'use' || t.key === 'all' || t.count > 0);
}
