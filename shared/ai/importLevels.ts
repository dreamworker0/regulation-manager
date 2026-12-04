/**
 * AI 번호 단계 정리(2026-12-04) — 웹(src/lib/aiLevels)과 서버(functions suggestImportLevels)가 함께 쓰는 약속.
 *
 * 규칙(한 번에 고치기·나눌 때 자동 고치기)으로 고치지 못한 오류가 남았을 때 마지막 단계로 쓴다(사용자 결정 12-04 "규칙 먼저, AI는 마지막 단계").
 * AI에게는 글을 다시 쓰게 하지 않고, 번호로 시작하는 줄마다 단계 하나만 고르게 한다. 번호 표시를 바꾸는 일은
 * 웹의 규칙이 하므로 글자가 바뀔 수 없고, 다시 분석해서 오류가 줄 때만 제안한다.
 * Firebase·DOM 의존 없음.
 */

/** 조: 조 제목으로 바꿀 맨 윗단 번호 · 항·호·목: 그 단계 번호 · 글: 규정 단계가 아닌 번호(서식·예시 속 번호, 앞 문장에 이어지는 번호) */
export const AI_LEVELS = ['조', '항', '호', '목', '글'] as const;
export type AiLevel = (typeof AI_LEVELS)[number];

export interface AiLevelLine {
    /** 원문 칸의 줄 번호(1부터) */
    line: number;
    text: string;
}

export interface AiLevelBlock {
    lines: AiLevelLine[];
}

export interface AiLevelAnswer {
    line: number;
    level: AiLevel;
}

/** 한 번에 보낼 수 있는 양 — 오류가 난 조만 보내므로 보통 훨씬 적다 */
export const AI_LEVELS_MAX_CHARS = 30_000;
export const AI_LEVELS_MAX_BLOCKS = 20;
export const AI_LEVELS_MAX_BLOCK_LINES = 300;

/** 번호로 시작하는 줄(①·(1)·1.·1)·가.·가)) — 웹 lib/bulkFixes readNumber와 같은 모양 */
const NUM_HEAD = /^\s*(?:[①-⑳]|\(\d{1,2}\)|\d{1,2}\s*[.．](?!\d)|\d{1,2}\s*\)|[가나다라마바사아자차카타파하]\s*[.)])/;

export function isNumberedLine(text: string): boolean {
    return NUM_HEAD.test(text);
}

export function isAiLevel(v: unknown): v is AiLevel {
    return typeof v === 'string' && (AI_LEVELS as readonly string[]).includes(v);
}
