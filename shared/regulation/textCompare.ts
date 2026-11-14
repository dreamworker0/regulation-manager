/**
 * 원문 정리 결과 검사 — AI가 줄바꿈·띄어쓰기만 고쳤는지 본다(2026-11-14, 가져오기 원문 정리).
 *
 * 비교에서 빼는 것: 띄어쓰기·줄바꿈, 쪽 번호만 있는 줄('- 3 -', '3 / 10', '3쪽', '3').
 * 같은 글자로 보는 것: 동그라미 번호 ①과 (1), 전각·반각(NFKC).
 * 그 밖에 글자가 하나라도 다르면 같지 않다 — 정리 결과를 버리고 원문을 쓴다.
 */

const PAGE_LINE = /^\s*(?:[-–—]\s*\d{1,4}\s*[-–—]|\d{1,4}\s*\/\s*\d{1,4}|\d{1,4}\s*(?:쪽|페이지|page)|\d{1,4})\s*$/i;

const circledToParen = (s: string) =>
    s.replace(/[①-⑳㉑-㉟]/g, (ch) => {
        const c = ch.codePointAt(0)!;
        return `(${c <= 0x2473 ? c - 0x2460 + 1 : c - 0x3251 + 21})`;
    });

/** 비교용 글자열 — 쪽 번호 줄을 빼고, 번호 표기를 맞추고, 공백을 모두 지운다 */
export function lettersOf(text: string): string {
    const body = text
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .filter((l) => !PAGE_LINE.test(l))
        .join('\n');
    return circledToParen(body).normalize('NFKC').replace(/\s+/g, '');
}

export const sameLetters = (a: string, b: string) => lettersOf(a) === lettersOf(b);

/** 줄 단위로 maxChars 이하 묶음으로 나눈다(한 줄이 더 길면 그 줄만 한 묶음) */
export function splitByLines(text: string, maxChars: number): string[] {
    const out: string[] = [];
    let cur: string[] = [];
    let size = 0;
    for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
        if (size + line.length + 1 > maxChars && cur.length) {
            out.push(cur.join('\n'));
            cur = [];
            size = 0;
        }
        cur.push(line);
        size += line.length + 1;
    }
    if (cur.length) out.push(cur.join('\n'));
    return out;
}
