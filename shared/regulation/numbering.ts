/**
 * 조문 번호를 정렬용 숫자 키로 바꾼다 — 명세 01 §4.3 TREE-03.
 *
 * - 장/절/조: `제N조의M` → [N, M]. 공백은 무시(`제 3 조` = `제3조`).
 * - 항: ①~⑳ → 1~20, ㉑~㉟ → 21~35, `(N)` → N
 * - 호: `N.` → [N, 0], 가지 호 `N의M.` → [N, M]
 * - 목: 가나다라마바사아자차카타파하 순
 * 해석할 수 없으면 null — 그 조문은 기존 order 자리를 유지한다(normalize 참고).
 */
import type { Article } from './types';

export type NumberKey = readonly [number, number];

const MOK = '가나다라마바사아자차카타파하';

export const compactNumber = (n: string) => n.replace(/\s/g, '');

export function numberKey(a: Pick<Article, 'type' | 'number'>): NumberKey | null {
    const n = compactNumber(a.number);
    if (!n) return null;

    switch (a.type) {
        case '장':
        case '절':
        case '조': {
            const m = n.match(/^제(\d+)[장절조](?:의(\d+))?/);
            return m ? [Number(m[1]), Number(m[2] ?? 0)] : null;
        }
        case '항': {
            const c = n.codePointAt(0)!;
            if (c >= 0x2460 && c <= 0x2473) return [c - 0x2460 + 1, 0]; // ①~⑳
            if (c >= 0x3251 && c <= 0x325f) return [c - 0x3251 + 21, 0]; // ㉑~㉟
            const m = n.match(/^\((\d+)\)/);
            return m ? [Number(m[1]), 0] : null;
        }
        case '호': {
            const m = n.match(/^(\d+)(?:의(\d+))?/);
            return m ? [Number(m[1]), Number(m[2] ?? 0)] : null;
        }
        case '목': {
            const p = MOK.indexOf(n[0]!);
            return p >= 0 ? [p, 0] : null;
        }
        default:
            return null;
    }
}

export const compareKeys = (a: NumberKey, b: NumberKey) => a[0] - b[0] || a[1] - b[1];
