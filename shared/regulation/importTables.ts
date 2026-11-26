/**
 * 가져오기 표 붙이기 — HWPX에서 읽은 표를 원문 속 "[표 n]" 표시 줄 자리의 조문에 붙인다(2026-11-14, TABLE-01).
 *
 * HWPX를 읽으면 본문 글과 표가 따로 나온다. 본문 글에는 표가 있던 자리에 "[표 1] (3행×4열)" 같은 줄을 넣어 두고,
 * 기존 텍스트 분석기(parseRegulationText)가 조·항·호를 나눈 뒤 이 함수가 그 줄을 본문에서 빼고 해당 조문의
 * 리치 비고(note)에 표를 붙인다. 사용자가 입력 칸에서 표시 줄을 지우면 그 표는 붙지 않는다.
 */
import type { Article } from './types';
import { parseRichNote, serializeRichNote, type RichTable } from './richNote';

/** 표시 줄 — "[표 3]" 뒤에 설명이 붙어도 된다 */
export const TABLE_MARK = /^\s*\[표\s*(\d+)\](?:\s.*)?$/;

/**
 * 그림 자리 줄(2026-11-26) — 가져오기는 그림을 옮기지 않지만, 어디에 그림이 있었는지는 알린다.
 * 파일 읽기(HWPX·DOCX·kordoc)가 그림 자리에 이 줄을 넣고, 분석기는 이 줄을 본문에서 빼고 줄 번호와 함께 경고한다.
 */
export const IMAGE_MARK = /^\s*\[그림\s*(\d+)\]\s*$/;
export const imageMarker = (index: number) => `[그림 ${index + 1}]`;

/**
 * 파일에서 꺼낸 그림(줄이기 전) — Base64. 서버(kordoc)·브라우저(HWPX·DOCX)가 같은 모양으로 넘기고,
 * 화면이 줄여(imageShrink) 비고용 RichImage로 바꾼다(2026-11-26). 못 꺼낸 그림 자리는 null.
 */
export interface RawImage {
    mime: string;
    data: string;
}

/** 브라우저가 줄일 수 있는(그림으로 열 수 있는) 형식 — EMF·WMF·TIFF 등은 열지 못해 자리만 남긴다 */
export const DECODABLE_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/bmp', 'image/webp'] as const;
export const isDecodableImage = (mime: string) => (DECODABLE_IMAGE_MIMES as readonly string[]).includes(mime.toLowerCase());

/** 줄이기 전 그림 하나의 상한 — 이보다 크면 꺼내지 않는다(서버 응답·브라우저 메모리 보호) */
export const MAX_RAW_IMAGE_BYTES = 5 * 1024 * 1024;

/** 파일 이름 확장자 → 그림 형식(HWPX·DOCX 안의 그림 파일) */
export function imageMimeOf(name: string): string {
    const ext = name.toLowerCase().split('.').pop() ?? '';
    return ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', emf: 'image/emf', wmf: 'image/wmf', tif: 'image/tiff', tiff: 'image/tiff' } as Record<string, string>)[ext] ?? 'application/octet-stream';
}

/** 바이트 → Base64(브라우저·Node 22 모두 btoa가 있다). 큰 배열도 스택이 넘치지 않게 나눠 바꾼다 */
export function bytesToBase64(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}

export function tableMarker(index: number, t: RichTable): string {
    const cols = Math.max(0, ...t.rows.map((r) => r.reduce((n, c) => n + c.colspan, 0)));
    return `[표 ${index + 1}] (${t.rows.length}행×${cols}열${t.caption ? ` · ${t.caption}` : ''})`;
}

/**
 * 표 바로 앞 줄이 우리 내보내기(HWPX·DOCX)가 쓰는 표 이름표 "[표 n 제목]"이면 빼고 그 제목을 돌려준다.
 * 내보낸 파일을 고쳐 다시 가져올 때 이름표가 표시 줄로 오인되지 않게 한다(빈 줄은 건너뛰고 본다).
 */
export function takeExportLabel(lines: string[]): { taken: boolean; caption: string } {
    let i = lines.length - 1;
    while (i >= 0 && !lines[i]!.trim()) i--;
    const m = i >= 0 ? lines[i]!.trim().match(/^\[표\s*\d+(?:\s+([^\]]*))?\]$/) : null;
    if (!m) return { taken: false, caption: '' };
    lines.splice(i, 1);
    return { taken: true, caption: (m[1] ?? '').trim() };
}

/**
 * 줄·표 목록 → 가져오기 입력(본문 글 + 표). 표 자리에는 "[표 n] …" 줄을 넣고, 표 바로 앞의 내보내기 이름표는 뺀다.
 * 서버에서 읽어 온 HWP(kordoc) 결과를 화면이 이 함수로 맞춘다.
 */
export function assembleImport(items: readonly ({ text: string } | { table: RichTable } | { image: RawImage | null })[]): { text: string; tables: RichTable[]; images: (RawImage | null)[] } {
    const lines: string[] = [];
    const tables: RichTable[] = [];
    const images: (RawImage | null)[] = [];
    for (const it of items) {
        if ('text' in it) lines.push(...it.text.split('\n'));
        else if ('image' in it) {
            // 그림 자리 줄 + 그 번호의 그림(못 꺼낸 그림은 null — 자리만 알린다)
            lines.push(imageMarker(images.length));
            images.push(it.image);
        } else if (it.table.rows.length) {
            const t = { ...it.table };
            const label = takeExportLabel(lines);
            if (label.caption && !t.caption) t.caption = label.caption;
            lines.push(tableMarker(tables.length, t));
            tables.push(t);
        }
    }
    const text = lines
        .map((l) => l.replace(/\s+$/, ''))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return { text, tables, images };
}

export interface AttachIssue {
    level: 'error' | 'warning';
    code: 'TABLE_UNKNOWN' | 'TABLE_DUPLICATE' | 'TABLE_UNUSED' | 'TABLE_ORPHAN';
    message: string;
    articleId?: string;
}

/**
 * rows의 본문에서 표시 줄을 찾아 표를 붙인 새 목록을 돌려준다(입력은 바꾸지 않는다).
 * 표가 없으면 그대로. 없는 번호·같은 번호 두 번·쓰이지 않은 표는 알린다.
 */
export function attachTables(rows: readonly Article[], tables: readonly RichTable[]): { rows: Article[]; issues: AttachIssue[] } {
    const issues: AttachIssue[] = [];
    if (tables.length === 0) return { rows: [...rows], issues };
    const used = new Set<number>();
    const out = rows.map((a) => {
        const lines = a.body.split('\n');
        const found: number[] = [];
        const kept = lines.filter((line) => {
            const m = line.match(TABLE_MARK);
            if (!m) return true;
            const n = Number(m[1]) - 1;
            if (!tables[n]) {
                issues.push({ level: 'warning', code: 'TABLE_UNKNOWN', message: `"[표 ${n + 1}]"에 해당하는 표가 없어 그 줄을 본문에 그대로 둡니다.`, articleId: a.id });
                return true;
            }
            if (used.has(n)) {
                issues.push({ level: 'warning', code: 'TABLE_DUPLICATE', message: `[표 ${n + 1}]이(가) 두 번 나옵니다. 처음 자리에만 붙입니다.`, articleId: a.id });
                return false;
            }
            used.add(n);
            found.push(n);
            return false;
        });
        if (found.length === 0) return a;
        const r = parseRichNote(a.note, a.id);
        const base = r.ok ? r.value : { version: 1 as const, tables: [], plainNote: a.note, originalHistory: [] };
        const note = serializeRichNote({ ...base, tables: [...base.tables, ...found.map((n) => tables[n]!)] });
        return { ...a, body: kept.join('\n').trim(), note };
    });
    tables.forEach((_, n) => {
        if (!used.has(n)) issues.push({ level: 'warning', code: 'TABLE_UNUSED', message: `[표 ${n + 1}] 표시 줄이 원문에 없어 그 표는 넣지 않습니다.` });
    });
    return { rows: out, issues };
}
