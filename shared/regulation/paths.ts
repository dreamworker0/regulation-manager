/**
 * 조문 경로 — 명세 01 §6.4 IMPORT-03.
 *
 * 경로 = 최상위부터 `유형:번호`를 `/`로 이은 것. 번호의 공백은 모두 지운다.
 *   예) `장:제1장/조:제2조/항:①/호:1.`
 *
 * 같은 부모 아래 같은 유형·번호가 여러 번 나올 수 있는 유형(부칙 여러 개, 번호 없는 기타 등)은
 * 등장 순서(order 기준)대로 `#2`, `#3`을 붙여 구분한다. 첫 번째는 붙이지 않는다.
 *   예) `부칙:부칙`, `부칙:부칙#2`
 * 조·항·호·목은 같은 부모 아래 번호 중복이 검증에서 금지되므로 이 접미사가 붙을 일이 없다.
 *
 * 이 형식은 신규 ID(`N-` + 해시)의 입력이 되므로 **바꾸면 같은 입력에서 다른 ID가 나온다.**
 */
import type { Article } from './types';
import { compareOrderId } from './hash';
import { compactNumber } from './numbering';

export const pathSegment = (a: Pick<Article, 'type' | 'number'>) => `${a.type}:${compactNumber(a.number)}`;

/**
 * 조항ID → 경로. `rootPrefix`가 있으면 최상위 조문 경로 앞에 붙인다(부분 입력을 특정 범위에 붙일 때).
 * 부모를 찾을 수 없거나 순환이면 그 지점에서 끊는다(이런 입력은 검증에서 거부된다).
 */
export function buildPaths(rows: readonly Article[], rootPrefix = ''): Map<string, string> {
    const byId = new Map(rows.map((a) => [a.id, a]));
    const sorted = [...rows].sort(compareOrderId);

    // 같은 부모·같은 세그먼트 안에서의 등장 순번
    const occurrence = new Map<string, number>();
    const counter = new Map<string, number>();
    for (const a of sorted) {
        const key = `${a.parent}\u0000${pathSegment(a)}`;
        const n = (counter.get(key) ?? 0) + 1;
        counter.set(key, n);
        occurrence.set(a.id, n);
    }
    const ownSegment = (a: Article) => {
        const n = occurrence.get(a.id) ?? 1;
        return n > 1 ? `${pathSegment(a)}#${n}` : pathSegment(a);
    };

    const memo = new Map<string, string>();
    const pathOf = (a: Article, guard: Set<string>): string => {
        const cached = memo.get(a.id);
        if (cached !== undefined) return cached;
        const own = ownSegment(a);
        const parent = a.parent ? byId.get(a.parent) : undefined;
        let p: string;
        if (parent && !guard.has(parent.id)) {
            guard.add(a.id);
            p = `${pathOf(parent, guard)}/${own}`;
        } else {
            p = rootPrefix ? `${rootPrefix}/${own}` : own;
        }
        memo.set(a.id, p);
        return p;
    };

    const out = new Map<string, string>();
    for (const a of rows) out.set(a.id, pathOf(a, new Set([a.id])));
    return out;
}
