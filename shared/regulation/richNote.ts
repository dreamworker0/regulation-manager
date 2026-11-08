/**
 * 리치 비고(별지 표) — 명세 01 §6.3 TABLE-01.
 *
 * 저장 형식: `@@ANNEX_HTML_V1@@` + JSON. 임의 HTML은 저장하지 않으며, 셀은 텍스트로만 담는다.
 * 기존 구현의 회귀 사례 "잘못된 리치 비고 자료형"을 막기 위해 자료형을 하나하나 확인한다.
 */
import { LIMITS, fmt } from './limits';
import type { ValidationIssue } from './errors';

export const RICH_NOTE_PREFIX = '@@ANNEX_HTML_V1@@';

export interface RichCell {
    text: string;
    rowspan: number;
    colspan: number;
    header: boolean;
}

export interface RichTable {
    caption: string;
    rows: RichCell[][];
}

export interface RichNote {
    version: 1;
    tables: RichTable[];
    plainNote: string;
    originalHistory: string[];
}

export const isRichNote = (note: string): boolean => note.startsWith(RICH_NOTE_PREFIX);

export type RichNoteResult =
    | { ok: true; value: RichNote }
    | { ok: false; issues: ValidationIssue[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 일반 비고도 같은 모양으로 돌려준다(표 0개). */
export function parseRichNote(note: string, articleId?: string): RichNoteResult {
    if (!isRichNote(note)) {
        return { ok: true, value: { version: 1, tables: [], plainNote: note, originalHistory: [] } };
    }

    const invalid = (message: string): RichNoteResult => ({
        ok: false,
        issues: [{ code: 'RICH_NOTE_INVALID', message, articleId }],
    });
    const limit = (message: string): RichNoteResult => ({
        ok: false,
        issues: [{ code: 'RICH_NOTE_LIMIT', message, articleId }],
    });

    let raw: unknown;
    try {
        raw = JSON.parse(note.slice(RICH_NOTE_PREFIX.length));
    } catch {
        return invalid('별지 표 데이터(JSON) 형식이 올바르지 않습니다.');
    }
    if (!isObj(raw) || raw.version !== 1 || !Array.isArray(raw.tables)) {
        return invalid('별지 표 데이터의 버전 또는 표 목록 형식이 올바르지 않습니다.');
    }
    const plainNote = raw.plainNote ?? '';
    const originalHistory = raw.originalHistory ?? [];
    if (typeof plainNote !== 'string') return invalid('별지 일반 비고는 문자열이어야 합니다.');
    if (!Array.isArray(originalHistory) || originalHistory.some((h) => typeof h !== 'string')) {
        return invalid('별지 원문 연혁은 문자열 목록이어야 합니다.');
    }
    if (originalHistory.length > LIMITS.maxOriginalHistory) {
        return limit(`원문 연혁은 ${fmt(LIMITS.maxOriginalHistory)}개 이하여야 합니다.`);
    }
    if (raw.tables.length > LIMITS.maxTables) {
        return limit(`별지 표는 ${fmt(LIMITS.maxTables)}개 이하여야 합니다.`);
    }

    const tables: RichTable[] = [];
    let cellCount = 0;
    for (const [ti, t] of raw.tables.entries()) {
        const n = ti + 1;
        if (!isObj(t) || typeof (t.caption ?? '') !== 'string' || !Array.isArray(t.rows)) {
            return invalid(`표 ${n}의 제목·행 형식이 올바르지 않습니다.`);
        }
        if (t.rows.length > LIMITS.maxTableRows) {
            return limit(`표 ${n}은(는) ${fmt(LIMITS.maxTableRows)}행 이하여야 합니다.`);
        }
        const rows: RichCell[][] = [];
        for (const row of t.rows) {
            if (!Array.isArray(row)) return invalid(`표 ${n}의 행 형식이 올바르지 않습니다.`);
            const cells: RichCell[] = [];
            let cols = 0;
            for (const c of row) {
                if (
                    !isObj(c) ||
                    typeof c.text !== 'string' ||
                    typeof c.header !== 'boolean' ||
                    !Number.isInteger(c.rowspan) ||
                    !Number.isInteger(c.colspan)
                ) {
                    return invalid(`표 ${n}의 셀 형식이 올바르지 않습니다.`);
                }
                const rowspan = c.rowspan as number;
                const colspan = c.colspan as number;
                if (c.text.length > LIMITS.maxCellChars) {
                    return limit(`표 ${n}의 셀 내용은 ${fmt(LIMITS.maxCellChars)}자 이하여야 합니다.`);
                }
                if (rowspan < 1 || rowspan > LIMITS.maxRowspan || colspan < 1 || colspan > LIMITS.maxColspan) {
                    return limit(
                        `표 ${n}의 셀 병합은 세로 1~${LIMITS.maxRowspan}, 가로 1~${LIMITS.maxColspan} 범위여야 합니다.`,
                    );
                }
                cols += colspan;
                cellCount++;
                cells.push({ text: c.text, rowspan, colspan, header: c.header });
            }
            if (cols > LIMITS.maxTableCols) {
                return limit(`표 ${n}은(는) ${fmt(LIMITS.maxTableCols)}열 이하여야 합니다.`);
            }
            rows.push(cells);
        }
        tables.push({ caption: (t.caption as string | undefined) ?? '', rows });
    }
    if (cellCount > LIMITS.maxCellsPerNote) {
        return limit(`별지 표 셀은 모두 합쳐 ${fmt(LIMITS.maxCellsPerNote)}개 이하여야 합니다.`);
    }

    return { ok: true, value: { version: 1, tables, plainNote, originalHistory: originalHistory as string[] } };
}

/** 표가 없고 원문 연혁도 없으면 일반 문자열로 저장한다. */
export function serializeRichNote(note: RichNote): string {
    if (note.tables.length === 0 && note.originalHistory.length === 0) return note.plainNote;
    return RICH_NOTE_PREFIX + JSON.stringify(note);
}
