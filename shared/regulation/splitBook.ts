/**
 * 규정집 나누기 — 규정 여러 개가 한 원문에 들어 있으면 규정별로 나눈다(2026-11-26).
 *
 * 기관은 규정집(운영규정·인사규정·복무규정…) 한 파일을 통째로 붙여 넣는 일이 많다. 이 시스템은 규정 하나를 한 건으로
 * 관리하므로, 가져오기 화면이 이 함수로 경계를 찾아 "규정 n개가 들어 있습니다"라고 알리고 나눠 만들게 한다.
 *
 * ## 경계를 찾는 법
 * 1. 앞 규정의 부칙을 지난 뒤, 제목처럼 보이는 줄(짧고 문장으로 끝나지 않는 줄 — 예: "인사규정")이 있고
 *    그 다음 구조 줄이 `제1장` 또는 `제1조(제목)`이면 그 제목 줄부터 새 규정이다.
 * 2. 부칙이 없어도(2026-12-03, 실제 규정집 — 10개 중 9개가 부칙 없이 끝났다) 앞 규정에 조가 있었고, 사이 줄에
 *    '…규정·…지침'으로 끝나는 제목 줄이나 규정마다 되풀이되는 머리글(법인·기관 이름)이 있으면 제1장·제1조에서 나눈다.
 * 3. 맨 앞에 목차("01. 운영규정 ......... 1")가 있으면 그 이름과 같은 줄(띄어쓰기 무시, 두 줄로 나뉜 제목 포함)을
 *    경계로 쓴다 — 조가 없는 "1. 목적" 형식의 지침도 찾는다. 이때 목차 앞 표지·목차는 첫 규정에서 뺀다.
 * - 부칙 개수로 세지 않는다 — 규정 하나에 개정 부칙이 여러 개일 수 있다.
 * - 부칙 안의 "제1조(시행일)"은 바로 앞이 부칙 머리줄이거나 문장이라 제목 줄이 없어 경계가 되지 않는다.
 * - 경계를 놓치거나 잘못 잡을 수 있으므로 화면이 목록을 보여 주고 사람이 확인한 뒤 만든다.
 *
 * 순수 함수 — Firebase·DOM 의존 없음. 원문 글자는 바꾸지 않는다(표 표시 줄 번호만 규정별로 다시 매긴다).
 */
import { IMAGE_MARK, TABLE_MARK } from './importTables';
import { RE_YEAR_LINE, undecorateHeading } from './parser';
import type { RichImage, RichTable } from './richNote';

export interface BookPart {
    /** 찾은 규정 이름(제목 줄). 첫 규정은 제목 줄이 없으면 '' */
    name: string;
    /** 1부터 시작하는 원문 줄 번호(포함) — 맨 앞 표지·목차를 뺐으면 첫 규정도 1보다 크다 */
    startLine: number;
    endLine: number;
    /** 이 규정의 원문 — 제목 줄 포함, 표 표시 줄은 규정 안에서 1부터 다시 매김 */
    text: string;
    /** 제목 줄을 뺀 원문(새 규정으로 가져올 때 — 제목은 규정 이름이 된다) */
    body: string;
    /** 이 규정에 붙을 표(원문의 [표 n] 순서) */
    tables: RichTable[];
    /** 이 규정에 붙을 그림(원문의 [그림 n] 순서, 못 꺼낸 그림은 null) — 표처럼 규정 안에서 1부터 다시 매긴다(2026-11-26) */
    images: (RichImage | null)[];
}

const RE_SUPP = /^부\s*칙(?![가-힣])/;
const RE_FIRST = /^제\s*1\s*(?:장(?!\s*의)|조\s*[(【[])/;
/** 제목 괄호 없는 제1조("제 1 조 개인정보의 처리 목적") — 부칙 없이 다시 시작할 때만 본다 */
const RE_FIRST_BARE = /^제\s*1\s*조\s+[가-힣]/;
const RE_ARTICLE = /^제\s*\d+\s*조/;
const RE_STRUCT = [
    /^제\s*\d+\s*[장절](?![가-힣]*의\s*\d)/,
    /^제\s*\d+\s*조(?:\s*의\s*\d+)?(?=\s|\(|【|\[|$)/,
    /^[①-⑳㉑-㉟]/,
    /^\(\d+\)/,
    /^\d+(?:\s*의\s*\d+)?\s*[.)．]/,
    /^[가나다라마바사아자차카타파하]\s*[.)]/,
    /^[<[]?\s*(?:별표|별지)/,
];
const TITLE_SUFFIX = /(?:규정|규칙|지침|세칙|정관|요령|기준|내규|규약|방침|요강)$/;
/** 맨 앞 목차 줄 — "01. 운영규정 ........ 1" (점선이 있어야 한다) */
const RE_TOC = /^\d{1,2}\s*[.)．]\s*(.+?)\s*[.·…‥ㆍ]{4,}\s*\d{0,4}$/;

/** 연도로 시작하는 날짜 줄은 구조 줄이 아니다 — "2022. 8. 26. 개정"을 호로 보면 제목 줄 뒤 개정 날짜가 제목을 지워
 * 앞 규정에 합쳐졌다(2026-12-16, 노원1복지관 규정집 10개가 8개로 읽힘) */
const isStruct = (l: string) => !RE_YEAR_LINE.test(l) && (RE_SUPP.test(l) || RE_STRUCT.some((re) => re.test(l)));
/** 띄어쓰기를 지운 글 — "운 영 규 정"과 목차의 "운영규정"을 같게 본다 */
const squash = (l: string) => l.replace(/\s+/g, '');

/** 제목처럼 보이는 줄 — 짧고, 문장·괄호·날짜 줄이 아니다 */
export function isTitleLike(l: string): boolean {
    if (!l || l.length > 40) return false;
    if (TABLE_MARK.test(l)) return false;
    if (/[.。다:;,]$/.test(l)) return false;
    if (/^[<([【〈「『\-–—·※*]/.test(l)) return false;
    if (/^(?:제정|개정|전부\s*개정|일부\s*개정|시행|공포|의결)(?:\s|[:：]|\d|$)/.test(l)) return false;
    if (/^\d/.test(l)) return false;
    return true;
}

/** 규정 이름으로 쓸 글 — 글자마다 띄어 쓴 제목("운 영 규 정")은 붙인다 */
function displayName(l: string): string {
    const t = l.trim().replace(/\s+/g, ' ');
    return t.split(' ').every((w) => w.length === 1) ? t.replace(/ /g, '') : t;
}

/**
 * 제목 후보 줄 가운데 이름으로 쓸 줄의 위치 — '…규정'으로 끝나는 줄을 먼저, 없으면 마지막 후보.
 * 앞쪽 후보는 앞 규정 별표의 칸 글("구분")일 수 있고, 제목 뒤에는 보통 제정·개정 날짜 줄만 온다.
 * 규정마다 되풀이되는 머리글(법인·기관 이름)은 제목이 아니다(2026-12-03).
 */
function pickTitle(lines: readonly string[], idx: readonly number[], repeated: ReadonlySet<string>, preferLast = false): number | undefined {
    const titles = idx.filter((i) => isTitleLike(lines[i]!.trim()) && !repeated.has(lines[i]!.trim()));
    const named = titles.filter((i) => TITLE_SUFFIX.test(squash(lines[i]!)));
    return (preferLast ? named[named.length - 1] : named[0]) ?? titles[titles.length - 1];
}

interface Start {
    /** 시작 줄 위치(0부터) */
    at: number;
    /** 제목 줄 위치 — 없으면 undefined */
    title: number | undefined;
    /** 제목이 차지하는 줄 수(두 줄로 나뉜 제목은 2) */
    titleLines: number;
}

/** 맨 앞 목차의 규정 이름과, 목차가 끝난 줄 위치 — 목차가 없으면 null */
function readToc(lines: readonly string[]): { names: string[]; end: number } | null {
    const names: string[] = [];
    let end = -1;
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i]!.trim();
        if (!l) continue;
        const m = l.match(RE_TOC);
        if (m) {
            names.push(squash(m[1]!));
            end = i;
            continue;
        }
        // 목차는 첫 조·장보다 앞에 있다
        if (/^제\s*\d+\s*[조장]/.test(l)) break;
        if (names.length && i - end > 3) break;
    }
    return names.length >= 2 ? { names, end } : null;
}

/** 목차 이름과 같은 제목 줄(한 줄 또는 이어진 두 줄)을 차례로 찾는다 */
function findTocTitles(lines: readonly string[], toc: { names: string[]; end: number }): Start[] {
    const found: Start[] = [];
    let from = toc.end + 1;
    for (const name of toc.names) {
        for (let i = from; i < lines.length; i++) {
            const l = lines[i]!.trim();
            if (!isTitleLike(l)) continue;
            const s = squash(l);
            if (s === name) {
                found.push({ at: i, title: i, titleLines: 1 });
                from = i + 1;
                break;
            }
            const next = lines[i + 1]?.trim() ?? '';
            if (name.startsWith(s) && next && isTitleLike(next) && s + squash(next) === name) {
                found.push({ at: i, title: i, titleLines: 2 });
                from = i + 2;
                break;
            }
        }
    }
    return found;
}

/**
 * 원문을 규정별로 나눈다. 규정이 하나뿐이면 길이 1인 배열.
 * tables는 원문의 "[표 n]" 표시 줄이 가리키는 표(파일에서 읽은 순서).
 */
export function splitRegulationBook(text: string, tables: readonly RichTable[] = [], images: readonly (RichImage | null)[] = []): BookPart[] {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    // 규정마다 되풀이되는 머리글 — 같은 줄이 세 번 이상 나오는 짧은 제목 모양 줄(법인·기관 이름 등)
    const freq = new Map<string, number>();
    for (const raw of lines) {
        const l = raw.trim();
        if (isTitleLike(l) && !isStruct(l)) freq.set(l, (freq.get(l) ?? 0) + 1);
    }
    const repeated = new Set([...freq].filter(([, n]) => n >= 3).map(([l]) => l));

    const starts: Start[] = [];
    let sawSupp = false;
    let sawArticle = false;
    let gap: number[] = []; // 마지막 구조 줄 뒤의 일반 줄 위치
    let sawStruct = false;
    let firstTitle: number | undefined;

    for (let i = 0; i < lines.length; i++) {
        const l = undecorateHeading(lines[i]!.trim());
        if (!l) continue;
        if (!isStruct(l)) {
            gap.push(i);
            continue;
        }
        if (!sawStruct) {
            sawStruct = true;
            // 첫 규정 앞에는 표지(규정집 이름 "운영규정" 등)가 올 수 있다 — 첫 조·장에 가장 가까운 '…규정' 줄을 이름으로(2026-12-16)
            firstTitle = pickTitle(lines, gap, repeated, true);
        } else if (sawSupp && RE_FIRST.test(l)) {
            // 경계: 사이 줄 가운데 제목 줄이 있어야 한다 — 새 규정은 제목 줄부터(앞 문장·별표 칸 글은 앞 규정에 남긴다)
            const title = pickTitle(lines, gap, repeated);
            if (title !== undefined) {
                starts.push({ at: title, title, titleLines: 1 });
                sawSupp = sawArticle = false;
            }
        } else if (sawArticle && (RE_FIRST.test(l) || RE_FIRST_BARE.test(l))) {
            // 부칙 없이 다시 제1장·제1조 — 장마다 조를 다시 매기는 규정과 헷갈리지 않게, 제목이 '…규정'으로 끝나거나
            // 규정마다 되풀이되는 머리글이 사이에 있을 때만 나눈다(2026-12-03)
            const title = pickTitle(lines, gap, repeated);
            const header = gap.some((g) => repeated.has(lines[g]!.trim()));
            if (title !== undefined && (header || TITLE_SUFFIX.test(squash(lines[title]!)))) {
                starts.push({ at: title, title, titleLines: 1 });
                sawSupp = sawArticle = false;
            }
        }
        if (RE_SUPP.test(l)) sawSupp = true;
        if (RE_ARTICLE.test(l)) sawArticle = true;
        gap = [];
    }

    let bounds: Start[] = [{ at: 0, title: firstTitle, titleLines: 1 }, ...starts];

    // 맨 앞 목차가 있으면 그 이름으로 찾은 제목을 함께 쓴다 — 같은 곳을 구조로도 찾았으면 목차 쪽(두 줄 제목까지 안다)
    const toc = readToc(lines);
    const tocTitles = toc ? findTocTitles(lines, toc) : [];
    if (tocTitles.length >= 2) {
        const merged = new Map<number, Start>();
        for (const b of starts) merged.set(b.at, b);
        for (const t of tocTitles) {
            // 구조로 찾은 경계가 이 제목 바로 뒤(머리글 몇 줄 안)에 있으면 그 경계를 목차 제목으로 바꾼다
            for (const [at] of merged) if (at > t.at && at - t.at <= 5) merged.delete(at);
            merged.set(t.at, t);
        }
        const rest = [...merged.values()].filter((b) => b.at > tocTitles[0]!.at).sort((a, b) => a.at - b.at);
        // 목차 앞 표지·목차는 어느 규정에도 넣지 않는다
        bounds = [tocTitles[0]!, ...rest.filter((b, k) => k === 0 || b.at !== rest[k - 1]!.at)];
    }

    return bounds.map((b, k) => {
        const end = k + 1 < bounds.length ? bounds[k + 1]!.at : lines.length;
        let slice = lines.slice(b.at, end);
        // 끝의 빈 줄은 다음 규정과의 사이 — 빼고 줄 번호를 센다
        while (slice.length && !slice[slice.length - 1]!.trim()) slice = slice.slice(0, -1);
        const own: RichTable[] = [];
        const ownImages: (RichImage | null)[] = [];
        const renum = slice.map((line) => {
            const g = line.match(IMAGE_MARK);
            if (g) {
                const n = Number(g[1]) - 1;
                if (n >= images.length) return line; // 그림 목록 밖 번호(붙여 넣은 글 등)는 원문대로 — 분석기가 자리만 알린다
                ownImages.push(images[n] ?? null);
                return line.replace(/\[그림\s*\d+\]/, `[그림 ${ownImages.length}]`);
            }
            const m = line.match(TABLE_MARK);
            if (!m) return line;
            const t = tables[Number(m[1]) - 1];
            if (!t) return line; // 없는 표는 원문대로 — 분석기가 경고한다
            own.push(t);
            return line.replace(/\[표\s*\d+\]/, `[표 ${own.length}]`);
        });
        const titleAt = b.title !== undefined ? b.title - b.at : -1;
        const titleEnd = titleAt >= 0 ? titleAt + b.titleLines : -1;
        const name = titleAt >= 0 ? displayName(renum.slice(titleAt, titleEnd).map((l) => l.trim()).join(' ')) : '';
        const body = renum.filter((_, i) => i < titleAt || i >= titleEnd).join('\n').replace(/^\n+/, '');
        return { name, startLine: b.at + 1, endLine: b.at + slice.length, text: renum.join('\n'), body, tables: own, images: ownImages };
    });
}
