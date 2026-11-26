/**
 * 규정집 나누기 — 규정 여러 개가 한 원문에 들어 있으면 규정별로 나눈다(2026-11-26).
 *
 * 기관은 규정집(운영규정·인사규정·복무규정…) 한 파일을 통째로 붙여 넣는 일이 많다. 이 시스템은 규정 하나를 한 건으로
 * 관리하므로, 가져오기 화면이 이 함수로 경계를 찾아 "규정 n개가 들어 있습니다"라고 알리고 나눠 만들게 한다.
 *
 * ## 경계를 찾는 법
 * 앞 규정의 부칙을 지난 뒤, 제목처럼 보이는 줄(짧고 문장으로 끝나지 않는 줄 — 예: "인사규정")이 있고
 * 그 다음 구조 줄이 `제1장` 또는 `제1조(제목)`이면 그 제목 줄부터 새 규정이다.
 * - 부칙 개수로 세지 않는다 — 규정 하나에 개정 부칙이 여러 개일 수 있다.
 * - 부칙 안의 "제1조(시행일)"은 바로 앞이 부칙 머리줄이거나 문장이라 제목 줄이 없어 경계가 되지 않는다.
 * - 경계를 놓치거나 잘못 잡을 수 있으므로 화면이 목록을 보여 주고 사람이 확인한 뒤 만든다.
 *
 * 순수 함수 — Firebase·DOM 의존 없음. 원문 글자는 바꾸지 않는다(표 표시 줄 번호만 규정별로 다시 매긴다).
 */
import { IMAGE_MARK, TABLE_MARK } from './importTables';
import type { RichImage, RichTable } from './richNote';

export interface BookPart {
    /** 찾은 규정 이름(제목 줄). 첫 규정은 제목 줄이 없으면 '' */
    name: string;
    /** 1부터 시작하는 원문 줄 번호(포함) */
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
const RE_STRUCT = [
    /^제\s*\d+\s*[장절](?![가-힣]*의\s*\d)/,
    /^제\s*\d+\s*조(?:\s*의\s*\d+)?(?=\s|\(|【|\[|$)/,
    /^[①-⑳㉑-㉟]/,
    /^\(\d+\)/,
    /^\d+(?:\s*의\s*\d+)?\s*[.)．]/,
    /^[가나다라마바사아자차카타파하]\s*[.)]/,
    /^[<[]?\s*(?:별표|별지)/,
];
const TITLE_SUFFIX = /(?:규정|규칙|지침|세칙|정관|요령|기준|내규|규약|방침|요강)\s*$/;

const isStruct = (l: string) => RE_SUPP.test(l) || RE_STRUCT.some((re) => re.test(l));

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

/**
 * 제목 후보 줄 가운데 이름으로 쓸 줄의 위치 — '…규정'으로 끝나는 줄을 먼저, 없으면 마지막 후보.
 * 앞쪽 후보는 앞 규정 별표의 칸 글("구분")일 수 있고, 제목 뒤에는 보통 제정·개정 날짜 줄만 온다.
 */
function pickTitle(lines: readonly string[], idx: readonly number[]): number | undefined {
    const titles = idx.filter((i) => isTitleLike(lines[i]!.trim()));
    return titles.find((i) => TITLE_SUFFIX.test(lines[i]!.trim())) ?? titles[titles.length - 1];
}

/**
 * 원문을 규정별로 나눈다. 규정이 하나뿐이면 길이 1인 배열.
 * tables는 원문의 "[표 n]" 표시 줄이 가리키는 표(파일에서 읽은 순서).
 */
export function splitRegulationBook(text: string, tables: readonly RichTable[] = [], images: readonly (RichImage | null)[] = []): BookPart[] {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    // 각 규정의 [시작 줄 위치, 제목 줄 위치]
    const starts: { at: number; title: number | undefined }[] = [];
    let sawSupp = false;
    let gap: number[] = []; // 마지막 구조 줄 뒤의 일반 줄 위치
    let sawStruct = false;
    let firstTitle: number | undefined;

    for (let i = 0; i < lines.length; i++) {
        const l = lines[i]!.trim();
        if (!l) continue;
        if (!isStruct(l)) {
            gap.push(i);
            continue;
        }
        if (!sawStruct) {
            sawStruct = true;
            firstTitle = pickTitle(lines, gap);
        } else if (sawSupp && RE_FIRST.test(l)) {
            // 경계: 사이 줄 가운데 제목 줄이 있어야 한다 — 새 규정은 제목 줄부터(앞 문장·별표 칸 글은 앞 규정에 남긴다)
            const title = pickTitle(lines, gap);
            if (title !== undefined) {
                starts.push({ at: title, title });
                sawSupp = false;
            }
        }
        if (RE_SUPP.test(l)) sawSupp = true;
        gap = [];
    }

    const bounds = [{ at: 0, title: firstTitle }, ...starts];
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
        const name = titleAt >= 0 ? renum[titleAt]!.trim() : '';
        const body = renum.filter((_, i) => i !== titleAt).join('\n').replace(/^\n+/, '');
        return { name, startLine: b.at + 1, endLine: b.at + slice.length, text: renum.join('\n'), body, tables: own, images: ownImages };
    });
}
