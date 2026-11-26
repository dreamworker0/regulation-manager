/**
 * 리치 비고(별지 표) — 명세 01 §6.3 TABLE-01.
 *
 * 저장 형식: `@@ANNEX_HTML_V1@@` + JSON. 임의 HTML은 저장하지 않으며, 셀은 텍스트로만 담는다.
 * 기존 구현의 회귀 사례 "잘못된 리치 비고 자료형"을 막기 위해 자료형을 하나하나 확인한다.
 *
 * ## 그림(2026-11-26, 원본 명세에 없는 결정)
 * 가져온 규정의 조직도·서식 그림을 별도 저장소 없이 이 비고 안에 담는다(images, 줄인 PNG·JPEG를 Base64로).
 * 비고는 규정 데이터와 같은 권한·해시·확정본 불변·백업을 그대로 따르므로 Storage 규칙·CSP(data: 허용)를 늘리지 않는다.
 * - 판마다 확정본에 통째로 복사되므로 한도를 작게 둔다(그림당·비고당·규정당 — limits.ts).
 * - 그림이 없으면 images 키를 쓰지 않는다 — 기존 비고의 직렬화(=해시)가 한 바이트도 바뀌지 않게.
 * - 비고 글자 수 한도(maxNoteChars)는 그림 데이터를 빼고 센다(richNoteTextLength).
 */
import { LIMITS, fmt } from './limits';
import type { ValidationIssue } from './errors';

export const RICH_NOTE_PREFIX = '@@ANNEX_HTML_V1@@';

/** 비고에 담는 그림 — 브라우저가 줄여 넣는다(긴 변 1600px 이하) */
export interface RichImage {
    mime: 'image/png' | 'image/jpeg';
    /** Base64(접두 'data:' 없이) */
    data: string;
    width: number;
    height: number;
    caption: string;
}

export const IMAGE_MIMES: readonly RichImage['mime'][] = ['image/png', 'image/jpeg'];
export const imageDataUrl = (img: Pick<RichImage, 'mime' | 'data'>) => `data:${img.mime};base64,${img.data}`;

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
    /** 그림(2026-11-26) — 없으면 키 자체가 없다 */
    images?: RichImage[];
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

    const value: RichNote = { version: 1, tables, plainNote, originalHistory: originalHistory as string[] };
    if (raw.images !== undefined) {
        const imgs = checkImages(raw.images);
        if (typeof imgs === 'string') return imgs.startsWith('!') ? limit(imgs.slice(1)) : invalid(imgs);
        if (imgs.length) value.images = imgs;
    }
    return { ok: true, value };
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const isPosInt = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= max;

/** 그림 목록 검사 — 문제가 있으면 문구(한도 초과는 앞에 '!') */
function checkImages(raw: unknown): RichImage[] | string {
    if (!Array.isArray(raw)) return '비고의 그림 목록 형식이 올바르지 않습니다.';
    if (raw.length > LIMITS.maxImagesPerNote) return `!비고의 그림은 ${fmt(LIMITS.maxImagesPerNote)}개 이하여야 합니다.`;
    const out: RichImage[] = [];
    let total = 0;
    for (const [i, g] of raw.entries()) {
        const n = i + 1;
        if (
            !isObj(g) ||
            !IMAGE_MIMES.includes(g.mime as RichImage['mime']) ||
            typeof g.data !== 'string' ||
            !g.data ||
            g.data.length % 4 !== 0 ||
            !BASE64.test(g.data) ||
            !isPosInt(g.width, LIMITS.maxImageSide) ||
            !isPosInt(g.height, LIMITS.maxImageSide) ||
            typeof (g.caption ?? '') !== 'string'
        ) {
            return `그림 ${n}의 형식이 올바르지 않습니다(PNG·JPEG, 크기·데이터 확인).`;
        }
        const caption = (g.caption as string | undefined) ?? '';
        if (caption.length > LIMITS.maxImageCaptionChars) return `!그림 ${n}의 설명은 ${fmt(LIMITS.maxImageCaptionChars)}자 이하여야 합니다.`;
        if (g.data.length > LIMITS.maxImageChars) return `!그림 ${n}이(가) 너무 큽니다(줄인 뒤 약 ${fmt(Math.floor((LIMITS.maxImageChars * 3) / 4 / 1024))}KB까지).`;
        total += g.data.length;
        out.push({ mime: g.mime as RichImage['mime'], data: g.data, width: g.width as number, height: g.height as number, caption });
    }
    if (total > LIMITS.maxNoteImageChars) return `!한 조문의 그림은 모두 합쳐 약 ${fmt(Math.floor((LIMITS.maxNoteImageChars * 3) / 4 / 1024))}KB까지입니다.`;
    return out;
}

/** 그림 데이터의 짧은 지문(FNV-1a 32비트, 16진 8자리) — 신구대비에서 "그림이 바뀌었는지"를 보이는 용도. 보안용 아님 */
export function imageFingerprint(data: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < data.length; i++) {
        h ^= data.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}

/** 비고 속 그림 데이터 글자 수(깨진 비고는 0) */
export function richNoteImageChars(note: string): number {
    if (!isRichNote(note)) return 0;
    const r = parseRichNote(note);
    return r.ok ? (r.value.images ?? []).reduce((n, g) => n + g.data.length, 0) : 0;
}

/** 비고 글자 수 한도에 셀 길이 — 그림 데이터는 뺀다 */
export const richNoteTextLength = (note: string) => note.length - richNoteImageChars(note);

/**
 * 표·원문 연혁·그림이 모두 없으면 일반 문자열로 저장한다.
 * 그림이 없으면 images 키를 빼서, 그림 기능 전의 비고와 똑같은 문자열(=같은 해시)이 되게 한다.
 */
export function serializeRichNote(note: RichNote): string {
    const images = note.images ?? [];
    if (note.tables.length === 0 && note.originalHistory.length === 0 && images.length === 0) return note.plainNote;
    const { images: _drop, ...rest } = note;
    return RICH_NOTE_PREFIX + JSON.stringify(images.length ? { ...rest, images } : rest);
}
