/**
 * 자동 정렬 — 명세 01 §4.3 TREE-03.
 *
 * 트리를 부모 먼저 깊이 우선으로 펼치고 order를 10, 20, 30…으로 다시 매긴다.
 *
 * ## 형제 정렬: "자리 유지" 방식
 * 같은 부모의 형제를 먼저 기존 (order, id) 순으로 놓는다. 그 다음 유형별로, 그 유형이 차지한 **자리**에
 * 그 유형의 조문을 번호 순으로 다시 채운다.
 * - 같은 유형끼리는 번호 순(제3조 → 제3조의2 → 제4조)
 * - 서로 다른 유형의 상대 위치(예: 조와 기타)는 기존 order 그대로
 * - 번호를 해석할 수 없는 조문은 자기 자리를 지키고, 해석되는 조문만 남은 자리에서 번호 순으로 선다
 *
 * 원본 구현은 "같은 유형이면 번호, 아니면 order"라는 비교 함수 하나로 정렬했는데, 이런 비교는
 * 추이성이 깨져(A<B, B<C인데 C<A) 입력 순서에 따라 결과가 달라질 수 있다. 자리 유지 방식은 항상 같은 결과를 낸다.
 */
import type { Article } from './types';
import { compareOrderId } from './hash';
import { compareKeys, numberKey } from './numbering';
import { RegulationValidationError } from './errors';

function sortSiblings(siblings: Article[]): Article[] {
    const base = [...siblings].sort(compareOrderId);
    const result: Article[] = new Array(base.length);

    const slotsByType = new Map<string, number[]>();
    base.forEach((a, i) => {
        const slots = slotsByType.get(a.type) ?? [];
        slots.push(i);
        slotsByType.set(a.type, slots);
    });

    for (const slots of slotsByType.values()) {
        const keyed: { a: Article; key: readonly [number, number] }[] = [];
        const freeSlots: number[] = [];
        for (const i of slots) {
            const a = base[i]!;
            const key = numberKey(a);
            if (key) {
                keyed.push({ a, key });
                freeSlots.push(i);
            } else {
                result[i] = a; // 번호를 해석할 수 없으면 자리 유지
            }
        }
        keyed.sort((x, y) => compareKeys(x.key, y.key) || compareOrderId(x.a, y.a));
        keyed.forEach(({ a }, k) => {
            result[freeSlots[k]!] = a;
        });
    }
    return result;
}

/**
 * 정렬된 새 배열을 돌려준다(입력은 바꾸지 않음).
 * 중복 ID가 있으면 예외 — 조용히 하나를 버리지 않는다(TREE-02).
 * 부모를 찾을 수 없거나 순환에 걸린 조문은 맨 뒤에 (order, id) 순으로 붙인다. 이런 입력은
 * 이어지는 validateArticles에서 거부된다.
 */
export function normalizeArticles(rows: readonly Article[]): Article[] {
    const ids = new Set<string>();
    for (const a of rows) {
        if (ids.has(a.id)) {
            throw new RegulationValidationError([
                { code: 'DUPLICATE_ID', message: `조항ID가 중복되었습니다: ${a.id}`, articleId: a.id },
            ]);
        }
        ids.add(a.id);
    }

    const children = new Map<string, Article[]>();
    for (const a of rows) {
        const key = a.parent && ids.has(a.parent) ? a.parent : a.parent ? `\u0000orphan` : '';
        const list = children.get(key) ?? [];
        list.push(a);
        children.set(key, list);
    }

    const out: Article[] = [];
    const seen = new Set<string>();
    const walk = (parentId: string) => {
        for (const a of sortSiblings(children.get(parentId) ?? [])) {
            if (seen.has(a.id)) continue;
            seen.add(a.id);
            out.push({ ...a, order: (out.length + 1) * 10 });
            walk(a.id);
        }
    };
    walk('');

    const rest = rows.filter((a) => !seen.has(a.id)).sort(compareOrderId);
    for (const a of rest) out.push({ ...a, order: (out.length + 1) * 10 });
    return out;
}
