/**
 * 운영규정 조문 엔진 — 공통 타입.
 *
 * 웹(미리보기)과 Cloud Functions(확정 검증)가 같은 코드를 쓴다(설계 D-7).
 * Firebase·DOM·Node 전용 API에 의존하지 않는다. 해시만 Web Crypto(`globalThis.crypto.subtle`)를 쓰며,
 * 브라우저와 Node 22 모두 기본 제공한다.
 */

export const ARTICLE_TYPES = ['장', '절', '조', '항', '호', '목', '부칙', '별표', '기타'] as const;
export type ArticleType = (typeof ARTICLE_TYPES)[number];

/**
 * 조항 — 초안·스냅샷 공통 8필드 (명세 01 §3.1).
 * 필드 순서는 해시 배열 순서와 같다. 바꾸면 기존 해시가 전부 달라진다.
 */
export interface Article {
    id: string;
    order: number;
    type: ArticleType;
    number: string;
    title: string;
    body: string;
    note: string;
    /** 최상위는 빈 문자열 */
    parent: string;
}

export const ARTICLE_FIELDS = ['id', 'order', 'type', 'number', 'title', 'body', 'note', 'parent'] as const;

/** 변경 판정에 쓰는 의미값. order는 제외한다(정렬번호만 바뀐 것은 변경이 아님). */
export const MEANING_FIELDS = ['type', 'number', 'title', 'body', 'note', 'parent'] as const;
export type MeaningField = (typeof MEANING_FIELDS)[number];
