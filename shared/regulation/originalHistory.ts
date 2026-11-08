/**
 * 원문 연혁 꼬리표 분리 — 명세 01 §6.2 IMPORT-02.
 *
 * 본문 **끝**의 개정/신설/제목개정/전문개정 꼬리표를 떼어내 정규화된 문자열 목록으로 돌려준다.
 *
 * 인식하는 형태
 * - 괄호로 감싼 꼬리표: `<개정 2020.1.1>`, `(신설 2019. 3. 5.)`, `[제목개정 2021-01-01]`, `【개정 2020.1.1, 2023.5.1】`
 *   괄호 쌍: [] <> () {} 〈〉 《》 【】 〔〕 — 여는 괄호와 닫는 괄호가 짝이 맞아야 한다
 * - 괄호 없이 날짜가 앞에 오는 형태: `2021년 1월 1일 개정`
 * - 날짜: 2020.1.1 / 2020-01-01 / 2020/1/1 / 2020년 1월 1일, 쉼표로 여러 개
 *
 * 실제로 없는 날짜(2025-02-30)가 하나라도 있으면 그 꼬리표는 연혁으로 보지 않고 원문에 남긴다.
 * 정규화: 신설·개정은 꺾쇠 `<개정 2020. 1. 1.>`, 제목개정·전문개정은 대괄호 `[제목개정 2021. 1. 1.]`.
 */
import { formatLawDate, isValidDate } from './dates';

export type HistoryKind = '개정' | '신설' | '제목개정' | '전문개정';

const KIND = '(제목개정|전문개정|개정|신설)';
const DATE = '\\d{4}\\s*(?:[.\\-/]|년)\\s*\\d{1,2}\\s*(?:[.\\-/]|월)\\s*\\d{1,2}\\s*(?:[.]|일)?';
const DATES = `${DATE}(?:\\s*,\\s*${DATE})*`;
const PAIRS: Record<string, string> = { '[': ']', '<': '>', '(': ')', '{': '}', '〈': '〉', '《': '》', '【': '】', '〔': '〕' };
const OPEN = '[\\[<({〈《【〔]';
const CLOSE = '[\\]>)}〉》】〕]';

const BRACKETED = new RegExp(`(${OPEN})\\s*${KIND}\\s*(${DATES})\\s*(${CLOSE})\\s*$`);
const PLAIN = new RegExp(`(?:^|\\s)(${DATES})\\s*${KIND}\\s*$`);

function toIsoDates(text: string): string[] | null {
    const out: string[] = [];
    for (const part of text.split(',')) {
        const nums = part.match(/\d+/g);
        if (!nums || nums.length < 3) return null;
        const iso = `${nums[0]}-${nums[1]!.padStart(2, '0')}-${nums[2]!.padStart(2, '0')}`;
        if (!isValidDate(iso)) return null;
        out.push(iso);
    }
    return out;
}

export function formatHistoryTag(kind: HistoryKind, isoDates: readonly string[]): string {
    const square = kind === '제목개정' || kind === '전문개정';
    const text = `${kind} ${isoDates.map(formatLawDate).join(', ')}`;
    return square ? `[${text}]` : `<${text}>`;
}

/** 본문 끝의 꼬리표를 모두 떼어낸다. 꼬리표는 원문 순서대로 돌려준다. */
export function extractTrailingHistory(body: string): { body: string; tags: string[] } {
    const tags: string[] = [];
    let rest = body;
    for (;;) {
        const b = rest.match(BRACKETED);
        if (b && PAIRS[b[1]!] === b[4]) {
            const dates = toIsoDates(b[3]!);
            if (!dates) break;
            tags.unshift(formatHistoryTag(b[2] as HistoryKind, dates));
            rest = rest.slice(0, b.index).trimEnd();
            continue;
        }
        const p = rest.match(PLAIN);
        if (p) {
            const dates = toIsoDates(p[1]!);
            if (!dates) break;
            tags.unshift(formatHistoryTag(p[2] as HistoryKind, dates));
            rest = rest.slice(0, p.index).trimEnd();
            continue;
        }
        break;
    }
    return { body: rest, tags };
}
