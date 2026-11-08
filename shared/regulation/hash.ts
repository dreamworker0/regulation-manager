/**
 * 콘텐츠 해시 — 명세 01 §4.4 HASH-01.
 *
 * 1. 조항을 (order, id) 순으로 정렬
 * 2. 각 조항을 8필드 배열로 (ARTICLE_FIELDS 순서, order는 숫자, 나머지는 문자열)
 * 3. JSON 직렬화 → UTF-8 → SHA-256 → 소문자 16진수
 *
 * 배열 저장 순서와 객체 키 순서에 영향받지 않는다. 공백·줄바꿈은 손대지 않는다.
 * 초안 버전 태그, 스냅샷 검증, 낙관적 잠금에 모두 이 값을 쓴다.
 */
import type { Article } from './types';

export type CanonicalRow = [string, number, string, string, string, string, string, string];

/** id 비교는 localeCompare가 아니라 코드 단위 비교 — 런타임·로캘에 따라 결과가 달라지면 안 된다. */
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const compareOrderId = (a: Pick<Article, 'order' | 'id'>, b: Pick<Article, 'order' | 'id'>) =>
    a.order - b.order || cmpStr(a.id, b.id);

export function canonicalRows(rows: readonly Article[]): CanonicalRow[] {
    return [...rows]
        .sort(compareOrderId)
        .map((a) => [
            String(a.id ?? ''),
            Number(a.order),
            String(a.type ?? ''),
            String(a.number ?? ''),
            String(a.title ?? ''),
            String(a.body ?? ''),
            String(a.note ?? ''),
            String(a.parent ?? ''),
        ]);
}

const encoder = new TextEncoder();

export async function sha256Hex(text: string): Promise<string> {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(text));
    let out = '';
    for (const b of new Uint8Array(digest)) out += b.toString(16).padStart(2, '0');
    return out;
}

export function hashArticles(rows: readonly Article[]): Promise<string> {
    return sha256Hex(JSON.stringify(canonicalRows(rows)));
}

/** 직렬화(UTF-8) 바이트 수 — 설계 04 D-9 규정 크기 상한 검사용 */
export function contentBytes(rows: readonly Article[]): number {
    return encoder.encode(JSON.stringify(canonicalRows(rows))).byteLength;
}
