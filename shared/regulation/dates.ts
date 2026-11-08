/**
 * 날짜 — 모든 날짜는 `YYYY-MM-DD`, 시간대 Asia/Seoul (명세 01 §1.2).
 */

/** 실제로 존재하는 날짜만 true (2025-02-30 → false) */
export function isValidDate(d: unknown): d is string {
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const v = new Date(d + 'T00:00:00Z');
    return !Number.isNaN(v.getTime()) && v.toISOString().slice(0, 10) === d;
}

/** 법제처 표기: 2020-01-01 → "2020. 1. 1." */
export function formatLawDate(d: string): string {
    const [y, m, day] = d.split('-');
    return `${y}. ${Number(m)}. ${Number(day)}.`;
}

/** 오늘 날짜 (Asia/Seoul) */
export function todayKST(now: Date = new Date()): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(now);
}
