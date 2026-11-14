/**
 * 법령 인용 찾기 — 규정 본문에서 상위 법령 인용을 뽑는다(2026-11-14, 상위 법령 연동).
 *
 * 인정하는 꼴:
 *  - 「근로기준법」 제50조, 「사회복지사업법 시행령」 제2조제1항, 「○○법」 제3조의2
 *  - 근로기준법 제60조 — 낫표가 없으면 바로 뒤에 조문 번호가 있을 때만(일반 낱말 오인 방지)
 *  - 같은 법·동법·같은 영·같은 규칙 제5조 — 같은 조문 안에서 바로 앞에 나온 법령
 *  - 「근로기준법」에 따른 — 조문 없이 법령만(법령 단위 인용)
 * 이 규정 자체를 가리키는 '이 규정'·'이 법'은 인용으로 보지 않는다.
 */
import type { Article } from './types';

export interface LawCitation {
    /** 법령 이름(띄어쓰기 하나로 맞춤) */
    law: string;
    /** 조 번호 — 없으면 법령 단위 인용 */
    jo?: number;
    /** 가지 번호(제3조의2 → 2) */
    branch?: number;
    /** 항 번호(제2조제1항 → 1) — 표시용 */
    hang?: number;
    /** 원문에 적힌 꼴 */
    raw: string;
    /** 인용이 나온 규정 조문 */
    articleId: string;
}

const LAW_END = '(?:법률|법|시행령|시행규칙|령|규칙)';
// 「…」 안의 이름(법령 이름으로 끝날 때만)
const QUOTED = new RegExp(`「\\s*([^」]{1,60}?${LAW_END})\\s*」`, 'g');
// 낫표 없는 이름 + 바로 뒤 조문 번호 — 띄어쓰기 없는 한 낱말만(앞말을 끌어오지 않게. 띄어 쓴 긴 이름은 보통 「」로 싼다)
const BARE = new RegExp(`(?<![가-힣·])([가-힣·]{1,30}${LAW_END})\\s*(제\\s*\\d+\\s*조(?:\\s*의\\s*\\d+)?)`, 'g');
const SAME = /(?:같은\s*법|동법|같은\s*영|같은\s*규칙|같은\s*법\s*시행령|같은\s*법\s*시행규칙)\s*(제\s*\d+\s*조(?:\s*의\s*\d+)?)/g;
const ARTICLE = /^\s*제\s*(\d+)\s*조(?:\s*의\s*(\d+))?(?:\s*제\s*(\d+)\s*항)?/;
const NOT_LAW = /^(?:이|본|당해|해당|위|다음|각|관계|관련|그|같은)\s|^(?:이법|본법|이규정|동법|같은법|동령|같은영|동규칙)$|^(?:이 법|이 규정)$/;

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

function parseArticle(text: string): Pick<LawCitation, 'jo' | 'branch' | 'hang'> {
    const m = text.match(ARTICLE);
    if (!m) return {};
    return { jo: Number(m[1]), ...(m[2] ? { branch: Number(m[2]) } : {}), ...(m[3] ? { hang: Number(m[3]) } : {}) };
}

/** 글 한 덩어리에서 인용을 찾는다 — 나온 순서대로 */
export function citationsInText(text: string, articleId = ''): LawCitation[] {
    type Hit = { at: number; c: LawCitation };
    const hits: Hit[] = [];
    const taken: [number, number][] = [];
    const overlaps = (s: number, e: number) => taken.some(([a, b]) => s < b && e > a);

    for (const m of text.matchAll(QUOTED)) {
        const law = norm(m[1]!);
        if (NOT_LAW.test(law)) continue;
        const after = text.slice(m.index! + m[0].length);
        const art = parseArticle(after);
        const artText = art.jo !== undefined ? after.match(ARTICLE)![0] : '';
        const end = m.index! + m[0].length + artText.length;
        taken.push([m.index!, end]);
        hits.push({ at: m.index!, c: { law, ...art, raw: norm(m[0] + artText), articleId } });
    }
    for (const m of text.matchAll(BARE)) {
        const start = m.index! + (m[0].length - m[0].trimStart().length);
        if (overlaps(m.index!, m.index! + m[0].length)) continue;
        const law = norm(m[1]!);
        if (NOT_LAW.test(law) || law.length < 2) continue;
        const art = parseArticle(text.slice(m.index! + m[0].length - m[2]!.length));
        taken.push([m.index!, m.index! + m[0].length]);
        hits.push({ at: start, c: { law, ...art, raw: norm(m[0]), articleId } });
    }
    hits.sort((a, b) => a.at - b.at);

    // '같은 법 제N조' — 바로 앞에 나온 법령
    for (const m of text.matchAll(SAME)) {
        const prev = [...hits].reverse().find((h) => h.at < m.index!);
        if (!prev) continue;
        hits.push({ at: m.index!, c: { law: prev.c.law, ...parseArticle(m[1]!), raw: norm(m[0]), articleId } });
    }
    return hits.sort((a, b) => a.at - b.at).map((h) => h.c);
}

/** 규정 조문 전체 → 나온 인용 모두(같은 조를 여러 곳에서 인용해도 모두) — 인용한 곳을 모아 보여 줄 때 */
export function allLawCitations(rows: readonly Pick<Article, 'id' | 'title' | 'body'>[]): LawCitation[] {
    return rows.flatMap((a) => citationsInText(`${a.title} ${a.body}`, a.id));
}

/** 규정 조문 전체 → 인용 목록(같은 법령·같은 조는 처음 하나만, 법령 단위 인용은 조 인용이 있으면 뺀다) */
export function extractLawCitations(rows: readonly Pick<Article, 'id' | 'title' | 'body'>[]): LawCitation[] {
    const seen = new Map<string, LawCitation>();
    for (const a of rows) {
        for (const c of citationsInText(`${a.title} ${a.body}`, a.id)) {
            const key = `${c.law}|${c.jo ?? ''}|${c.branch ?? ''}`;
            if (!seen.has(key)) seen.set(key, c);
        }
    }
    const withArticle = new Set([...seen.values()].filter((c) => c.jo !== undefined).map((c) => c.law));
    return [...seen.values()].filter((c) => c.jo !== undefined || !withArticle.has(c.law));
}
