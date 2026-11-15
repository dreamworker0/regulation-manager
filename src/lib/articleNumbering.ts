/**
 * 편집 화면의 "하위 추가·같은 수준 다음 조항" — 구분과 번호를 미리 채운다(2026-11-15).
 * 추천일 뿐이라 사용자가 고칠 수 있다. 번호를 해석할 수 없으면 빈칸으로 둔다.
 */
import { ALLOWED_PARENTS, type Article, type ArticleType } from '../../shared/regulation';

const CIRCLED_START = 0x2460;
const KOREAN = '가나다라마바사아자차카타파하';

/** 이 구분 바로 아래에 흔히 오는 구분 — 조→항, 항→호, 호→목, 장→절(없으면 조), 절→조, 부칙→조 */
export function childTypeOf(type: ArticleType): ArticleType | null {
    const pref: Partial<Record<ArticleType, ArticleType[]>> = { 조: ['항', '호'], 항: ['호'], 호: ['목'], 장: ['절', '조'], 절: ['조'], 부칙: ['조', '항'] };
    for (const t of pref[type] ?? []) if (ALLOWED_PARENTS[t].includes(type)) return t;
    return null;
}

/** 번호 하나 다음 — 제3조→제4조, 제3조의2→제3조의3, ③→④, 2.→3., 다.→라., 제2장→제3장 */
export function nextNumberAfter(number: string): string {
    const n = number.trim();
    let m: RegExpMatchArray | null;
    if ((m = n.match(/^제(\d+)(조|장|절)의(\d+)$/))) return `제${m[1]}${m[2]}의${Number(m[3]) + 1}`;
    if ((m = n.match(/^제(\d+)(조|장|절)$/))) return `제${Number(m[1]) + 1}${m[2]}`;
    const c = n.codePointAt(0) ?? 0;
    if (n.length === 1 && c >= CIRCLED_START && c < CIRCLED_START + 19) return String.fromCodePoint(c + 1);
    if ((m = n.match(/^(\d+)([.)．])$/))) return `${Number(m[1]) + 1}${m[2]}`;
    if ((m = n.match(/^([가-하])([.)])$/))) {
        const i = KOREAN.indexOf(m[1]!);
        if (i >= 0 && i < KOREAN.length - 1) return `${KOREAN[i + 1]}${m[2]}`;
    }
    return '';
}

/** 첫 번호 — 항 ①, 호 1., 목 가., 조·장·절은 빈칸(규정 전체 번호를 이어야 해서 추측하지 않는다) */
export function firstNumberOf(type: ArticleType): string {
    return type === '항' ? '①' : type === '호' ? '1.' : type === '목' ? '가.' : '';
}

/** parent 아래 type의 마지막 형제 다음 번호(형제가 없으면 첫 번호) */
export function suggestNumber(rows: readonly Article[], parent: string, type: ArticleType): string {
    const sibs = rows.filter((a) => a.parent === parent && a.type === type).sort((a, b) => a.order - b.order);
    const last = sibs.at(-1);
    return last ? nextNumberAfter(last.number) : firstNumberOf(type);
}
