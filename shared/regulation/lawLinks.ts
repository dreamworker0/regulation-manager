/**
 * 규정 ↔ 법령 연결과 '법령 개정 확인' 판단(2026-12-02).
 *
 * 규정 본문에 적힌 법령 인용(lawCitations)을 "법령 조문 → 그 조문을 인용한 규정 조문들"로 묶고,
 * 법제처에서 받은 현행 조문을 보고 규정 승인일 뒤에 바뀌었는지 판단한다. AI를 쓰지 않는다.
 *
 * 연결은 따로 저장하지 않는다 — 확정본 본문에서 매번 다시 뽑으므로 언제나 본문과 맞고, 확정본 불변·해시에 닿지 않는다.
 * (AI가 고른 연결 — 법령 이름을 적지 않은 조항 — 은 넣지 않는다. 그건 법령 대조 점검의 몫이다.)
 *
 * 개정 판단 근거(둘 중 늦은 날):
 *  - 조문 원문의 개정 표기: <개정 2012. 2. 1., 2018. 3. 20.>·<신설 …>·[본조신설 …]·[전문개정 …]·삭제 <…>·[시행일: …]
 *    — 날짜는 개정 법령의 공포일이다(시행일과 다를 수 있다).
 *  - 법제처가 '이 조문이 지금 판에서 바뀜'(조문변경여부 Y)이라 하면 지금 판의 시행일.
 * 승인일보다 늦으면 '승인 뒤 개정'. 같은 날은 이미 반영했다고 본다.
 */
import type { Article } from './types';
import { allLawCitations } from './lawCitations';

type CitationRow = Pick<Article, 'id' | 'title' | 'body'> & Partial<Pick<Article, 'type'>>;

export interface LawLink {
    /** 법령 이름(인용에 적힌 대로, 띄어쓰기 하나로 맞춤) */
    law: string;
    /** 조 번호 — 없으면 법령 단위 인용(「근로기준법」에 따른) */
    jo?: number;
    branch?: number;
    /** 이 법령(조문)을 인용한 규정 조문 id — 본문 차례대로, 중복 없음 */
    articleIds: string[];
}

/** 이름 비교 키 — 공백·가운뎃점을 지운다(같은 법령을 띄어쓰기만 다르게 적어도 하나로 묶게) */
const nameKey = (s: string) => s.replace(/[\s·ㆍ・]/g, '');

/**
 * 규정 조문 → 법령 연결. 같은 법령·같은 조는 하나로 묶는다.
 * 법령 단위 인용은 같은 법령의 조 인용이 있으면 뺀다(그 조들로 이미 확인한다).
 */
export function lawLinks(rows: readonly CitationRow[]): LawLink[] {
    const byKey = new Map<string, LawLink>();
    for (const c of allLawCitations(rows)) {
        const key = `${nameKey(c.law)}|${c.jo ?? ''}|${c.branch ?? 0}`;
        let link = byKey.get(key);
        if (!link) {
            link = { law: c.law, ...(c.jo !== undefined ? { jo: c.jo } : {}), ...(c.branch ? { branch: c.branch } : {}), articleIds: [] };
            byKey.set(key, link);
        }
        if (c.articleId && !link.articleIds.includes(c.articleId)) link.articleIds.push(c.articleId);
    }
    const withArticle = new Set([...byKey.values()].filter((l) => l.jo !== undefined).map((l) => nameKey(l.law)));
    return [...byKey.values()].filter((l) => l.jo !== undefined || !withArticle.has(nameKey(l.law)));
}

/** 조문 표기 — 제50조, 제3조의2 */
export const lawArticleNo = (jo: number, branch?: number) => (branch ? `제${jo}조의${branch}` : `제${jo}조`);

const DATE = /(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})/g;
// 꺾쇠·대괄호 한 묶음 — 법령 원문에서 날짜가 든 묶음은 개정·신설·삭제·시행일 표기뿐이다
const BRACKET = /[<[]([^<>[\]]{1,300})[>\]]/g;

/** 법령 조문 원문의 개정 표기에 나온 날짜들(YYYY-MM-DD, 오래된 것부터, 중복 없음) */
export function amendDates(text: string): string[] {
    const out = new Set<string>();
    for (const b of text.matchAll(BRACKET)) {
        for (const d of b[1]!.matchAll(DATE)) {
            const [y, m, day] = [Number(d[1]), Number(d[2]), Number(d[3])];
            if (m < 1 || m > 12 || day < 1 || day > 31 || y < 1948) continue;
            out.add(`${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
        }
    }
    return [...out].sort();
}

/** 삭제된 조문인가 — 원문이 "삭제 <2020. 5. 26.>"처럼 '삭제'로 시작한다 */
export const isDeletedLawArticle = (text: string) => /^\s*삭제\s*(?:<|\[|$)/.test(text);

/** YYYYMMDD → YYYY-MM-DD(이미 그 꼴이면 그대로, 아니면 빈 글) */
export function lawYmd(s: string | undefined): string {
    const t = (s ?? '').trim();
    if (/^\d{8}$/.test(t)) return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}`;
    return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : '';
}

/**
 * 연결 하나의 상태(화면은 이 글로 구분한다 — 색만으로 구분하지 않는다)
 *  - changed: 규정 승인 뒤에 그 조문이 개정됨
 *  - deleted: 그 조문이 삭제됨
 *  - lawChanged: 조 번호 없는 인용인데 법령이 승인 뒤 개정 시행됨(어느 조문인지는 사람이 확인)
 *  - notFound: 법제처에 그 법령·조문이 없음(이름이 바뀌었거나 폐지, 조 번호가 틀림)
 *  - unavailable: 법제처 응답 오류·조회 한도로 확인하지 못함
 *  - ok: 승인 뒤 바뀐 표시 없음
 */
export type LawLinkStatus = 'changed' | 'deleted' | 'lawChanged' | 'notFound' | 'unavailable' | 'ok';

export interface LawLinkFacts {
    /** 규정 확정본 승인일(YYYY-MM-DD) — 없으면 개정 여부를 판단하지 않는다 */
    approved: string;
    /** 조 번호가 있는 인용인가 */
    hasArticle: boolean;
    /** 확인하지 못함(오류·한도) */
    unavailable?: boolean;
    /** 법제처에 법령이 있는가 */
    lawFound: boolean;
    /** 법령의 지금 시행일(YYYY-MM-DD) */
    lawEffective?: string;
    /** 조문 원문(조 번호가 있는 인용이고 찾았을 때) — 없으면 조문을 찾지 못한 것 */
    articleText?: string;
    /** 법제처가 이 조문이 지금 판에서 바뀌었다고 함(조문변경여부 Y) */
    articleChangedInCurrent?: boolean;
}

/** 상태와 바뀐 날(알 수 있으면) */
export function lawLinkStatus(f: LawLinkFacts): { status: LawLinkStatus; changedOn?: string } {
    if (f.unavailable) return { status: 'unavailable' };
    if (!f.lawFound) return { status: 'notFound' };
    const lawEff = lawYmd(f.lawEffective);
    if (!f.hasArticle) {
        return f.approved && lawEff > f.approved ? { status: 'lawChanged', changedOn: lawEff } : { status: 'ok' };
    }
    if (f.articleText === undefined) return { status: 'notFound' };
    const dates = amendDates(f.articleText);
    if (f.articleChangedInCurrent && lawEff) dates.push(lawEff);
    const last = dates.sort().at(-1);
    if (isDeletedLawArticle(f.articleText)) return { status: 'deleted', ...(last ? { changedOn: last } : {}) };
    if (f.approved && last && last > f.approved) return { status: 'changed', changedOn: last };
    return { status: 'ok' };
}

/** 살펴볼 것부터(삭제 → 개정 → 법령 개정 → 찾지 못함 → 확인 못 함 → 이상 없음) */
export const LAW_LINK_ORDER: Record<LawLinkStatus, number> = { deleted: 0, changed: 1, lawChanged: 2, notFound: 3, unavailable: 4, ok: 5 };
