/**
 * 가져오기 형식 확인 — 원문을 고치지 않고 알려만 준다(2026-11-15).
 *
 * 가져오기는 이미 승인된 규정을 그대로 옮겨 기준본을 만드는 일이라 내용을 바꾸면 안 된다.
 * 그래서 형식이 어긋난 곳은 고치지 않고 "확정 뒤 개정으로 다듬을 것"으로 보여 주기만 한다.
 * AI·외부 API 없이 규칙으로만 본다(같은 입력이면 늘 같은 결과, 아무 데도 보내지 않음).
 *
 * 보는 것
 *  - 번호: 같은 자리 형제끼리 번호가 건너뛰거나(제5조 다음 제7조) 거꾸로 가는 곳
 *  - 인용: 본문의 "제12조에 따라"·"제3조제4항"이 가리키는 조·항이 이 규정에 없는 곳(상위 법령 인용은 뺀다)
 *  - 표기: 항(①/(1))·호(1./1))·목(가./가)) 번호 꼴이 섞인 곳
 *  - 부칙: 부칙이 없거나, 부칙에 시행 문구가 없는 곳
 * 이미 분석기가 경고하는 것(조 번호 중복·조 제목 없음 등)은 다시 말하지 않는다.
 */
import type { Article } from './types';
import { compactNumber, numberKey } from './numbering';
import { duplicateMainArticleNumbers } from './validate';

export type FormatNoteKind = '번호' | '인용' | '표기' | '부칙';

export interface FormatNote {
    kind: FormatNoteKind;
    message: string;
    /** 문제가 보이는 조문(원문 줄로 이동할 때 쓴다) */
    articleId?: string;
}

export interface FormatCheckOptions {
    /** 이미 초안에 있는 조문 — 부분 입력이 기존 조를 인용해도 '없음'으로 보지 않게 */
    known?: readonly Pick<Article, 'type' | 'number' | 'parent' | 'id'>[];
    /** 일부만 붙여 넣은 경우(붙일 위치를 골랐을 때) — '부칙이 없음'은 말하지 않는다 */
    partial?: boolean;
}

const MOK = '가나다라마바사아자차카타파하';

/** 조문 → "제9조 ② 3." 꼴 위치 이름 */
function locator(byId: Map<string, Article>) {
    return (a: Article): string => {
        const parts: string[] = [];
        let cur: Article | undefined = a;
        const guard = new Set<string>();
        while (cur && !guard.has(cur.id)) {
            guard.add(cur.id);
            if (['조', '항', '호', '목', '부칙', '별표'].includes(cur.type)) parts.unshift(cur.type === '부칙' ? '부칙' : compactNumber(cur.number) || cur.type);
            if (cur.type === '조' || cur.type === '부칙' || cur.type === '별표') break;
            cur = cur.parent ? byId.get(cur.parent) : undefined;
        }
        return parts.join(' ');
    };
}

/** 부칙·별표 안인지 — 옛 부칙은 지금 없는 조를 인용하는 게 자연스럽고, 부칙 조 번호는 따로 매긴다 */
function insideOf(byId: Map<string, Pick<Article, 'id' | 'type' | 'parent'>>, types: readonly string[]) {
    return (a: Pick<Article, 'id' | 'type' | 'parent'>): boolean => {
        const guard = new Set<string>();
        let cur: Pick<Article, 'id' | 'type' | 'parent'> | undefined = a;
        while (cur && !guard.has(cur.id)) {
            if (types.includes(cur.type)) return true;
            guard.add(cur.id);
            cur = cur.parent ? byId.get(cur.parent) : undefined;
        }
        return false;
    };
}

const numberName = (a: Article) => compactNumber(a.number);
/** 다음에 올 번호 이름 — 빠진 번호를 알려 줄 때 */
function nameOf(type: Article['type'], sample: string, n: number): string {
    switch (type) {
        case '장':
        case '절':
        case '조':
            return `제${n}${type}`;
        case '항':
            return /^\(/.test(sample) ? `(${n})` : n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : String.fromCodePoint(0x3251 + n - 21);
        case '호':
            return `${n}${sample.replace(/^\d+(?:의\d+)?/, '') || '.'}`;
        case '목':
            return `${MOK[n] ?? '?'}${sample.slice(1) || '.'}`;
        default:
            return String(n);
    }
}

/** 형제 번호 순서 — 건너뜀·거꾸로 */
function numberNotes(rows: readonly Article[], byId: Map<string, Article>, where: (a: Article) => string): FormatNote[] {
    const notes: FormatNote[] = [];
    const inSupp = insideOf(byId, ['부칙', '별표']);
    const restartsPerChapter = duplicateMainArticleNumbers(rows).length > 0; // 장마다 새로 매긴 규정 — 분석기가 이미 경고
    const groups = new Map<string, Article[]>();
    for (const a of rows) {
        if (!['장', '절', '조', '항', '호', '목'].includes(a.type)) continue;
        // 본칙의 장·조는 장·절을 넘어 이어서 매긴다. 나머지는 같은 부모 아래끼리
        let key: string;
        if (a.type === '장') key = '장';
        else if (a.type === '조' && !inSupp(a)) {
            if (restartsPerChapter) continue;
            key = '본칙조';
        } else key = `${a.type}|${a.parent}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(a);
    }
    for (const list of groups.values()) {
        list.sort((x, y) => x.order - y.order);
        for (let i = 1; i < list.length; i++) {
            const prev = list[i - 1]!;
            const cur = list[i]!;
            const pk = numberKey(prev);
            const ck = numberKey(cur);
            if (!pk || !ck) continue;
            const head = cur.type === '항' || cur.type === '호' || cur.type === '목' ? `${where(cur).split(' ').slice(0, -1).join(' ')}: ` : '';
            if (ck[0] > pk[0] + 1) {
                const missing = ck[0] - pk[0] === 2 ? nameOf(cur.type, numberName(cur), pk[0] + 1) : `${nameOf(cur.type, numberName(cur), pk[0] + 1)}~${nameOf(cur.type, numberName(cur), ck[0] - 1)}`;
                notes.push({ kind: '번호', articleId: cur.id, message: `${head}${numberName(prev)} 다음이 ${numberName(cur)}입니다 — ${missing} 자리가 비어 있습니다. 빠졌는지 원문을 확인하세요.` });
            } else if (ck[0] < pk[0] || (ck[0] === pk[0] && ck[1] < pk[1])) {
                notes.push({ kind: '번호', articleId: cur.id, message: `${head}${numberName(prev)} → ${numberName(cur)} 순서가 거꾸로입니다 — 원문을 확인하세요.` });
            }
        }
    }
    return notes;
}

// 이 규정 안 조문 인용: 제N조(의M)(제K항)
const REF = /제\s*(\d+)\s*조(?:\s*의\s*(\d+))?(?:\s*제\s*(\d+)\s*항)?/g;
// 바로 앞이 법령·다른 규정 이름이면 이 규정 밖 인용이다(「근로기준법」 제50조, 같은 법 제5조, 시행령 제3조, 인사규정 제5조, 정관 제5조)
// '이 규정'·'본 규정'은 THIS_REG가 먼저 이 규정으로 본다
const LAW_BEFORE = /(?:[」』]|[가-힣·]*(?:법률|법|시행령|시행규칙|령|규칙|조례|규정|지침|정관|세칙|규약)|같은\s*법|동법|같은\s*영|동령|같은\s*규칙|부\s*칙)\s*$/;
const THIS_REG = /(?:이|본)\s*(?:법|규정)\s*$/;
// 앞 인용과 이 인용 사이가 이음말뿐이면 앞 인용과 같은 법령이다(「근로기준법」 제50조 및 제51조)
const JOINER = /^[\s,·ㆍ및또는와과부터까지내지에서의·]*$/;

function citationNotes(rows: readonly Article[], byId: Map<string, Article>, where: (a: Article) => string, known: FormatCheckOptions['known']): FormatNote[] {
    const notes: FormatNote[] = [];
    const all = [...rows, ...(known ?? [])];
    const allById = new Map<string, Pick<Article, 'id' | 'type' | 'parent'>>(all.map((a) => [a.id, a]));
    const inSuppAll = insideOf(allById, ['부칙', '별표']);
    const mainArticles = new Set(all.filter((a) => a.type === '조' && !inSuppAll(a)).map((a) => compactNumber(a.number)));
    // 입력한 조의 항 번호(초안에만 있는 조는 항까지 보지 않는다)
    const parsedArticle = new Map<string, Article>();
    for (const a of rows) if (a.type === '조' && !insideOf(byId, ['부칙', '별표'])(a)) parsedArticle.set(compactNumber(a.number), a);
    const paragraphsOf = (art: Article) => rows.filter((r) => r.parent === art.id && r.type === '항').map((r) => numberKey(r)?.[0]);
    const inSupp = insideOf(byId, ['부칙', '별표']);
    const seen = new Set<string>();

    for (const a of [...rows].sort((x, y) => x.order - y.order)) {
        if (inSupp(a) || !['조', '항', '호', '목'].includes(a.type)) continue;
        const text = a.type === '조' ? `${a.title} ${a.body}` : a.body;
        let lastEnd = 0;
        let lastExternal = false;
        for (const m of text.matchAll(REF)) {
            const gap = text.slice(lastEnd, m.index!);
            const before = text.slice(0, m.index!);
            let external: boolean;
            if (THIS_REG.test(before)) external = false;
            else if (LAW_BEFORE.test(before)) external = true;
            else external = lastEnd > 0 && lastExternal && JOINER.test(gap);
            lastEnd = m.index! + m[0].length;
            lastExternal = external;
            if (external) continue;
            const jo = `제${m[1]}조${m[2] ? `의${m[2]}` : ''}`;
            const hang = m[3] ? Number(m[3]) : undefined;
            const key = `${a.id}|${jo}|${hang ?? ''}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const raw = m[0].replace(/\s+/g, '');
            if (!mainArticles.has(jo)) {
                notes.push({ kind: '인용', articleId: a.id, message: `${where(a)}의 "${raw}" — 이 규정에 ${jo}가 없습니다. 조 번호가 바뀌었는지 확인하세요.` });
            } else if (hang !== undefined) {
                const art = parsedArticle.get(jo);
                if (!art) continue;
                const ps = paragraphsOf(art);
                if (ps.length > 0 && !ps.includes(hang)) {
                    notes.push({ kind: '인용', articleId: a.id, message: `${where(a)}의 "${raw}" — ${jo}에 제${hang}항이 없습니다(항 ${ps.length}개).` });
                }
            }
        }
    }
    return notes;
}

/** 번호 꼴이 섞인 곳 — 적은 쪽 꼴을 쓴 조를 몇 개 보여 준다 */
function styleNotes(rows: readonly Article[], byId: Map<string, Article>): FormatNote[] {
    const notes: FormatNote[] = [];
    const articleOf = (a: Article): Article | undefined => {
        let cur: Article | undefined = a;
        const guard = new Set<string>();
        while (cur && !guard.has(cur.id)) {
            if (cur.type === '조') return cur;
            guard.add(cur.id);
            cur = cur.parent ? byId.get(cur.parent) : undefined;
        }
        return undefined;
    };
    const check = (type: Article['type'], styleOf: (n: string) => string | null, label: string, names: Record<string, string>) => {
        const by = new Map<string, Article[]>();
        for (const a of rows) {
            if (a.type !== type) continue;
            const s = styleOf(compactNumber(a.number));
            if (!s) continue;
            if (!by.has(s)) by.set(s, []);
            by.get(s)!.push(a);
        }
        if (by.size < 2) return;
        const sorted = [...by.entries()].sort((x, y) => y[1].length - x[1].length);
        const [major] = sorted[0]!;
        for (const [style, list] of sorted.slice(1)) {
            const arts = [...new Set(list.map((a) => articleOf(a)).filter((x): x is Article => !!x).map((x) => compactNumber(x.number)))];
            const shown = arts.slice(0, 3).join('·');
            const more = arts.length > 3 ? ` 외 ${arts.length - 3}곳` : '';
            notes.push({
                kind: '표기',
                articleId: list[0]!.id,
                message: `${label} 번호가 ${names[major]}과 ${names[style]} 두 가지로 섞여 있습니다${shown ? ` — ${names[style]} 꼴: ${shown}${more}` : ''}.`,
            });
        }
    };
    check('항', (n) => (/^[①-⑳㉑-㉟]/.test(n) ? 'circle' : /^\(\d+\)/.test(n) ? 'paren' : null), '항', { circle: '①', paren: '(1)' });
    check('호', (n) => (/^\d+(?:의\d+)?[.．]/.test(n) ? 'dot' : /^\d+(?:의\d+)?\)/.test(n) ? 'paren' : null), '호', { dot: '1.', paren: '1)' });
    check('목', (n) => (/^[가-하][.．]/.test(n) ? 'dot' : /^[가-하]\)/.test(n) ? 'paren' : null), '목', { dot: '가.', paren: '가)' });
    return notes;
}

function supplementNotes(rows: readonly Article[], partial: boolean): FormatNote[] {
    const supps = rows.filter((a) => a.type === '부칙');
    if (supps.length === 0) {
        if (partial || !rows.some((a) => a.type === '조')) return [];
        return [{ kind: '부칙', message: '부칙이 없습니다 — 시행일을 적은 부칙이 원문에 있는지 확인하세요.' }];
    }
    const children = new Map<string, Article[]>();
    for (const a of rows) {
        if (!children.has(a.parent)) children.set(a.parent, []);
        children.get(a.parent)!.push(a);
    }
    const textOf = (a: Article): string => [a.title, a.body, ...(children.get(a.id) ?? []).map(textOf)].join(' ');
    return supps
        .filter((s) => !/시행/.test(textOf(s)))
        .map((s) => {
            // 번호 칸에 '부칙 <2020. 1. 1.>'처럼 '부칙'이 들어 있으면 떼고 쓴다(부칙(부칙 …) 겹침 방지)
            const name = [s.number.trim(), s.title.trim()].filter(Boolean).join(' ').replace(/^부\s*칙\s*/, '');
            return { kind: '부칙' as const, articleId: s.id, message: `부칙${name ? `(${name})` : ''}에 시행일 문구가 없습니다 — 언제부터 시행했는지 확인하세요.` };
        });
}

/** 형식 확인 — 고칠 것 목록(원문은 바꾸지 않는다). 순서: 번호 → 인용 → 표기 → 부칙 */
export function checkImportFormat(rows: readonly Article[], options: FormatCheckOptions = {}): FormatNote[] {
    if (rows.length === 0) return [];
    const byId = new Map(rows.map((a) => [a.id, a]));
    const where = locator(byId);
    return [
        ...numberNotes(rows, byId, where),
        ...citationNotes(rows, byId, where, options.known),
        ...styleNotes(rows, byId),
        ...supplementNotes(rows, options.partial ?? false),
    ];
}
