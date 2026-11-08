/**
 * 조항ID 발급 — 명세 01 §3.1.
 * 일반 신규: `A-` + UUID(하이픈 제외) 앞 12자리. 이미 쓰는 ID와 겹치면 다시 뽑는다.
 * 가져오기 신규(`N-` + 해시 18자리)는 가져오기 계획 모듈에서 만든다.
 */
import type { Article } from './types';

export function newArticleId(existing: ReadonlySet<string>): string {
    for (;;) {
        const id = 'A-' + globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12);
        if (!existing.has(id)) return id;
    }
}

/** ID가 빈 조문에 새 ID를 붙인 새 배열 */
export function assignMissingIds(rows: readonly Article[]): Article[] {
    const used = new Set(rows.map((a) => a.id).filter(Boolean));
    return rows.map((a) => {
        if (a.id) return a;
        const id = newArticleId(used);
        used.add(id);
        return { ...a, id };
    });
}
