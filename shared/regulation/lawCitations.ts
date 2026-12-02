/**
 * 법령 인용 찾기 — 규정 본문에서 상위 법령 인용을 뽑는다(2026-11-14, 상위 법령 연동).
 *
 * 인정하는 꼴:
 *  - 「근로기준법」 제50조, 「사회복지사업법 시행령」 제2조제1항, 「○○법」 제3조의2
 *  - 근로기준법 제60조 — 낫표가 없으면 바로 뒤에 조문 번호가 있을 때만(일반 낱말 오인 방지)
 *  - 같은 법·동법·같은 영·같은 규칙 제5조 — 같은 조문 안에서 바로 앞에 나온 법령
 *    "같은 법 시행령 제18조"·"같은 법 시행규칙"은 앞 법령의 시행령·시행규칙, "같은 영"은 앞에 나온 시행령,
 *    "같은 규칙"은 앞에 나온 시행규칙(2026-11-15). 앞 항(①)에서 든 법령을 뒤 항(②)에서 "같은 법"으로 받아도 잇는다
 *  - 「근로기준법」에 따른 — 조문 없이 법령만(법령 단위 인용)
 *  - 겹낫표 『근로기준법』, 자치법규(「서울특별시 사회복지기금 조례」)도 인정한다
 *  - 이어 적은 조문(2026-12-02): 「근로기준법」 제50조, 제60조 및 제999조 · 제50조·제51조 · 제50조와 제51조 · 같은 법 제5조 및 제7조
 *    — 쉼표·가운뎃점·및·또는·과/와로 이어진 '제N조'는 같은 법령의 인용으로 본다. "제50조부터 제52조까지"·"제50조 내지 제52조"는
 *    처음과 끝 조문만 잡는다(사이 조문까지 펼치지 않는다). 이어지는 말 사이에 다른 낱말이 끼면 거기서 멈춘다.
 *    (예전에는 첫 조문만 잡아, 운영 시험에서 제60조·제999조를 놓쳤다)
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

const LAW_END = '(?:법률|법|시행령|시행규칙|령|규칙|조례)';
// 「…」·『…』 안의 이름(법령 이름으로 끝날 때만)
const QUOTED = new RegExp(`(?:「\\s*([^」]{1,60}?${LAW_END})\\s*」|『\\s*([^』]{1,60}?${LAW_END})\\s*』)`, 'g');
// 낫표 없는 이름 + 바로 뒤 조문 번호 — 띄어쓰기 없는 한 낱말만(앞말을 끌어오지 않게. 띄어 쓴 긴 이름은 보통 「」로 싼다)
const BARE = new RegExp(`(?<![가-힣·])([가-힣·]{1,30}${LAW_END})\\s*(제\\s*\\d+\\s*조(?:\\s*의\\s*\\d+)?)`, 'g');
// 같은 법(동법)[ 시행령|시행규칙] / 같은 영(동령) / 같은 규칙(동규칙) + 조문 번호
const SAME = /(같은\s*법|동법|같은\s*영|동령|같은\s*규칙|동\s*규칙)(?:\s*(시행령|시행규칙))?\s*(제\s*\d+\s*조(?:\s*의\s*\d+)?)/g;
const ARTICLE = /^\s*제\s*(\d+)\s*조(?:\s*의\s*(\d+))?(?:\s*제\s*(\d+)\s*항)?/;
/** 앞 조문에 이어 적은 조문 — 이음말 + 제N조[의M][제K항][까지] */
const CONTINUED = /^\s*(?:,|·|ㆍ|및|또는|과|와|부터|내지|~)\s*(제\s*\d+\s*조(?:\s*의\s*\d+)?(?:\s*제\s*\d+\s*항)?)(?:\s*까지)?/;
const NOT_LAW = /^(?:이|본|당해|해당|위|다음|각|관계|관련|그|같은)\s|^(?:이법|본법|이규정|동법|같은법|동령|같은영|동규칙)$|^(?:이 법|이 규정)$/;

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** "X법 시행령"·"X법 시행규칙" → "X법" (모법 이름) */
const baseLaw = (law: string) => law.replace(/\s*(?:시행령|시행규칙)$/, '');

/**
 * "같은 …"이 가리키는 법령. prior는 앞에 나온 인용(가까운 것이 뒤).
 *  - 같은 법 → 바로 앞 법령의 모법, 같은 법 시행령/시행규칙 → 그 모법의 시행령/시행규칙
 *  - 같은 영 → 가장 가까운 시행령(없으면 바로 앞 법령의 시행령), 같은 규칙 → 가장 가까운 시행규칙(규칙)
 */
function resolveSame(kind: string, suffix: string | undefined, prior: readonly LawCitation[]): string | null {
    const last = prior.at(-1);
    if (!last) return null;
    const k = kind.replace(/\s+/g, '');
    if (k === '같은법' || k === '동법') return suffix ? `${baseLaw(last.law)} ${suffix}` : baseLaw(last.law);
    if (k === '같은영' || k === '동령') {
        const decree = [...prior].reverse().find((c) => /시행령$|령$/.test(c.law) && !/법령$/.test(c.law));
        return decree ? decree.law : `${baseLaw(last.law)} 시행령`;
    }
    const rule = [...prior].reverse().find((c) => /규칙$/.test(c.law));
    return rule ? rule.law : `${baseLaw(last.law)} 시행규칙`;
}

/**
 * from 자리부터 이어 적은 조문들 — 나온 자리(at)·끝 자리(end)와 함께. 이음말이 끊기면 멈춘다.
 * "제50조 및 제2항"처럼 조가 아닌 것은 잡지 않는다(앞 조의 항이라서).
 */
function continuedArticles(text: string, from: number): { at: number; end: number; art: string }[] {
    const out: { at: number; end: number; art: string }[] = [];
    let pos = from;
    for (let guard = 0; guard < 30; guard++) {
        const m = text.slice(pos).match(CONTINUED);
        if (!m) break;
        const at = pos + m[0].indexOf(m[1]!);
        out.push({ at, end: pos + m[0].length, art: m[1]! });
        pos += m[0].length;
    }
    return out;
}

function parseArticle(text: string): Pick<LawCitation, 'jo' | 'branch' | 'hang'> {
    const m = text.match(ARTICLE);
    if (!m) return {};
    return { jo: Number(m[1]), ...(m[2] ? { branch: Number(m[2]) } : {}), ...(m[3] ? { hang: Number(m[3]) } : {}) };
}

/**
 * 글 한 덩어리에서 인용을 찾는다 — 나온 순서대로.
 * prior: 같은 조의 앞 항에서 나온 인용 — 이 글이 "같은 법 제N조"로 시작해도 앞 법령을 잇는다.
 */
export function citationsInText(text: string, articleId = '', prior: readonly LawCitation[] = []): LawCitation[] {
    type Hit = { at: number; c: LawCitation };
    const hits: Hit[] = [];
    const taken: [number, number][] = [];
    const overlaps = (s: number, e: number) => taken.some(([a, b]) => s < b && e > a);

    for (const m of text.matchAll(QUOTED)) {
        const law = norm((m[1] ?? m[2])!);
        if (NOT_LAW.test(law)) continue;
        const after = text.slice(m.index! + m[0].length);
        const art = parseArticle(after);
        const artText = art.jo !== undefined ? after.match(ARTICLE)![0] : '';
        let end = m.index! + m[0].length + artText.length;
        hits.push({ at: m.index!, c: { law, ...art, raw: norm(m[0] + artText), articleId } });
        if (art.jo !== undefined) {
            for (const k of continuedArticles(text, end)) {
                hits.push({ at: k.at, c: { law, ...parseArticle(k.art), raw: norm(k.art), articleId } });
                end = k.end;
            }
        }
        taken.push([m.index!, end]);
    }
    // "같은 법 시행령 제18조"의 "시행령 제18조"를 낫표 없는 법령으로 잡지 않게 "같은 …" 자리를 먼저 막는다
    for (const m of text.matchAll(SAME)) taken.push([m.index!, m.index! + m[0].length]);
    for (const m of text.matchAll(BARE)) {
        const start = m.index! + (m[0].length - m[0].trimStart().length);
        if (overlaps(m.index!, m.index! + m[0].length)) continue;
        const law = norm(m[1]!);
        if (NOT_LAW.test(law) || law.length < 2 || /^(?:시행령|시행규칙|규칙|법률|조례)$/.test(law)) continue;
        const art = parseArticle(text.slice(m.index! + m[0].length - m[2]!.length));
        let end = m.index! + m[0].length;
        hits.push({ at: start, c: { law, ...art, raw: norm(m[0]), articleId } });
        for (const k of continuedArticles(text, end)) {
            hits.push({ at: k.at, c: { law, ...parseArticle(k.art), raw: norm(k.art), articleId } });
            end = k.end;
        }
        taken.push([m.index!, end]);
    }
    hits.sort((a, b) => a.at - b.at);

    // '같은 법 제N조' — 바로 앞에 나온 법령(같은 글 안 → 없으면 앞 항). 앞에서부터 차례로 풀어 "같은 법"이 이어져도 맞춘다
    for (const m of [...text.matchAll(SAME)].sort((a, b) => a.index! - b.index!)) {
        const before = [...prior, ...hits.filter((h) => h.at < m.index!).sort((a, b) => a.at - b.at).map((h) => h.c)];
        const law = resolveSame(m[1]!, m[2], before);
        if (!law) continue;
        hits.push({ at: m.index!, c: { law, ...parseArticle(m[3]!), raw: norm(m[0]), articleId } });
        for (const k of continuedArticles(text, m.index! + m[0].length)) {
            hits.push({ at: k.at, c: { law, ...parseArticle(k.art), raw: norm(k.art), articleId } });
        }
    }
    return hits.sort((a, b) => a.at - b.at).map((h) => h.c);
}

type CitationRow = Pick<Article, 'id' | 'title' | 'body'> & Partial<Pick<Article, 'type'>>;
/** 이 구분이 나오면 "같은 법"의 문맥을 새로 시작한다(새 조·부칙·별표·장·절) */
const CONTEXT_RESET = new Set(['장', '절', '조', '부칙', '별표', '기타']);

/** 조문 차례대로 인용을 찾되, 같은 조의 항·호·목은 앞 항의 인용을 문맥으로 잇는다 */
function citationsByRow(rows: readonly CitationRow[]): LawCitation[][] {
    let context: LawCitation[] = [];
    return rows.map((a) => {
        if (a.type && CONTEXT_RESET.has(a.type)) context = [];
        const found = citationsInText(`${a.title} ${a.body}`, a.id, context);
        context = [...context, ...found];
        return found;
    });
}

/** 규정 조문 전체 → 나온 인용 모두(같은 조를 여러 곳에서 인용해도 모두) — 인용한 곳을 모아 보여 줄 때 */
export function allLawCitations(rows: readonly CitationRow[]): LawCitation[] {
    return citationsByRow(rows).flat();
}

/** 규정 조문 전체 → 인용 목록(같은 법령·같은 조는 처음 하나만, 법령 단위 인용은 조 인용이 있으면 뺀다) */
export function extractLawCitations(rows: readonly CitationRow[]): LawCitation[] {
    const seen = new Map<string, LawCitation>();
    for (const list of citationsByRow(rows)) {
        for (const c of list) {
            const key = `${c.law}|${c.jo ?? ''}|${c.branch ?? ''}`;
            if (!seen.has(key)) seen.set(key, c);
        }
    }
    const withArticle = new Set([...seen.values()].filter((c) => c.jo !== undefined).map((c) => c.law));
    return [...seen.values()].filter((c) => c.jo !== undefined || !withArticle.has(c.law));
}
