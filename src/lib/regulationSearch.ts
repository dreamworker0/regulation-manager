/**
 * 규정 전체 조문 검색 — 순수 함수 (규정 목록의 검색창과 규정 보기의 검색이 같은 기준을 쓴다)
 *
 * - 띄어쓰기를 무시한다: "육아 휴직"으로 "육아휴직"을, "출장비"로 "출장 비"를 찾는다.
 * - 여러 단어는 모두 들어 있어야 한다(AND). 번호·제목·본문을 함께 본다.
 * - 항·호·목에서 찾았으면 어느 조에 속하는지(parent를 따라 올라간 조)를 함께 돌려준다.
 */
import type { Article } from '../../shared/regulation';

type Row = Pick<Article, 'id' | 'type' | 'number' | 'title' | 'body' | 'parent'> & { deleted?: boolean };

export interface SearchSource {
    regId: string;
    regName: string;
    /** 오늘 시행 중인 버전의 조문 (buildVersionView 결과) */
    rows: Row[];
}

export interface SearchHit {
    id: string;
    type: string;
    /** 예: "제12조(출장비)" — 항·호면 속한 조 */
    article: string;
    /** 항·호·목이면 그 번호 (예: "①") */
    sub: string;
    /** 찾은 단어 주변 본문 */
    snippet: string;
}

export interface SearchGroup {
    regId: string;
    regName: string;
    nameMatched: boolean;
    hits: SearchHit[];
    /** 잘라 내기 전 전체 건수 */
    total: number;
}

const compact = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** 검색어 → 단어 목록 (소문자) */
export function searchTerms(q: string): string[] {
    return q
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
}

/** 단어가 모두 들어 있는가 — 띄어쓰기 무시 */
export function matchesTerms(text: string, terms: string[]): boolean {
    if (terms.length === 0) return true;
    const hay = compact(text);
    return terms.every((t) => hay.includes(t));
}

const head = (r: Pick<Row, 'type' | 'number' | 'title'>) => (r.type === '조' ? `${r.number}${r.title ? `(${r.title})` : ''}` : [r.number, r.title].filter(Boolean).join(' '));

/**
 * 단어 하나의 정규식 원문 — 글자 사이 띄어쓰기를 허용한다. 검색은 띄어쓰기를 무시하므로("출장비"로 "출장 비"를 찾음)
 * 발췌 위치와 강조도 같은 기준이어야 한다. 예전에는 원문 그대로 찾아 발췌가 엉뚱한 곳을 보이고 강조가 빠졌다(2026-11-14).
 */
const termSource = (t: string) =>
    [...t.replace(/\s+/g, '')].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');

/** 본문에서 첫 단어가 나오는 곳 앞뒤를 잘라 보여 준다 */
export function makeSnippet(body: string, terms: string[], radius = 40): string {
    const text = body.replace(/\s+/g, ' ').trim();
    if (text.length <= radius * 2) return text;
    let at = -1;
    for (const t of terms) {
        if (!t) continue;
        at = text.search(new RegExp(termSource(t), 'i'));
        if (at >= 0) break;
    }
    if (at < 0) return `${text.slice(0, radius * 2)}…`;
    const start = Math.max(0, at - radius);
    const end = Math.min(text.length, at + radius);
    return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

export function searchRegulations(sources: SearchSource[], q: string, perRegulation = 30): SearchGroup[] {
    const terms = searchTerms(q).map((t) => t.replace(/\s+/g, ''));
    if (terms.length === 0) return [];
    const groups: SearchGroup[] = [];
    for (const src of sources) {
        const byId = new Map(src.rows.map((r) => [r.id, r]));
        const hits: SearchHit[] = [];
        for (const r of src.rows) {
            if (r.deleted) continue;
            if (!matchesTerms(`${r.number} ${r.title} ${r.body}`, terms)) continue;
            // 속한 조 찾기 — parent를 따라 올라간다 (순환 방지로 10단계까지)
            let article: Row | undefined = r;
            for (let i = 0; i < 10 && article && article.type !== '조' && article.parent; i++) article = byId.get(article.parent);
            const isSub = r.type === '항' || r.type === '호' || r.type === '목';
            hits.push({
                id: r.id,
                type: r.type,
                article: article && article.type === '조' ? head(article) : head(r),
                sub: isSub ? r.number : '',
                // 본문이 없는 조(항으로 나뉜 조)는 제목이 이미 위에 보이므로 비운다
                snippet: r.body ? makeSnippet(r.body, terms) : '',
            });
        }
        const nameMatched = matchesTerms(src.regName, terms);
        if (hits.length || nameMatched) groups.push({ regId: src.regId, regName: src.regName, nameMatched, hits: hits.slice(0, perRegulation), total: hits.length });
    }
    return groups;
}

/** 강조 표시용 — 단어별 정규식 (글자 사이 띄어쓰기 허용 — 검색과 같은 기준) */
export function termsPattern(q: string): RegExp | null {
    const terms = searchTerms(q);
    if (!terms.length) return null;
    return new RegExp(`(${terms.map(termSource).join('|')})`, 'gi');
}
