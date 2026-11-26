/**
 * kordoc 결과 블록 → 가져오기 입력(본문 줄 + 표) — HWP(옛 한글 형식) 가져오기(2026-11-14).
 *
 * 서버(functions-doc의 readHwpFile)가 kordoc(github.com/chrisryugj/kordoc, MIT)으로 HWP를 읽고 이 함수로 줄인 뒤
 * 화면에 돌려준다. 화면은 assembleImport로 HWPX·DOCX 가져오기와 같은 "[표 n]" 표시 줄 + 표 목록을 만든다.
 *
 * kordoc 표는 rows×cols 격자이고 병합으로 가려지는 칸도 빈 칸으로 들어 있다 — 앞 칸의 병합 범위로 가려진 자리는 빼서
 * RichTable(가려지는 칸을 쓰지 않음)과 같은 모양으로 만든다. 글의 `\$`는 kordoc이 수식과 구분하려 붙인 것이라 `$`로 되돌린다.
 */
import type { RichCell, RichTable } from './richNote';
import { imageMarker } from './importTables';

/** kordoc IRBlock 중 쓰는 부분만 */
export interface KordocBlock {
    type: string;
    text?: string;
    children?: KordocBlock[];
    table?: {
        rows: number;
        cols: number;
        cells: { text: string; colSpan: number; rowSpan: number; isHeader?: boolean }[][];
        hasHeader?: boolean;
        caption?: string;
    };
}

export type ImportItem = { text: string } | { table: RichTable };

const unescape = (s: string) => s.replace(/\\\$/g, '$');

export function kordocTable(t: NonNullable<KordocBlock['table']>): RichTable {
    const covered = new Set<string>();
    const rows: RichCell[][] = [];
    t.cells.forEach((row, r) => {
        const out: RichCell[] = [];
        row.forEach((c, col) => {
            if (covered.has(`${r},${col}`)) return;
            const rowspan = Math.max(1, c.rowSpan || 1);
            const colspan = Math.max(1, c.colSpan || 1);
            for (let i = 0; i < rowspan; i++) for (let j = 0; j < colspan; j++) if (i || j) covered.add(`${r + i},${col + j}`);
            out.push({ text: unescape(c.text ?? '').trim(), rowspan, colspan, header: !!c.isHeader });
        });
        if (out.length) rows.push(out);
    });
    // 머리 칸 표시가 없으면 첫 줄을 머리줄로(HWPX·DOCX 가져오기와 같은 기준)
    if (rows.length > 1 && !rows.some((r) => r.some((c) => c.header))) rows[0] = rows[0]!.map((c) => ({ ...c, header: true }));
    return { caption: unescape(t.caption ?? '').trim(), rows };
}

/**
 * 블록 → 줄·표 목록(원문 순서). 구분선은 뺀다. 목록은 항목 글을 한 줄씩.
 * 그림은 옮기지 않고 자리만 "[그림 n]" 줄로 남긴다(2026-11-26) — 분석기가 줄 번호와 함께 알린다.
 */
export function kordocItems(blocks: readonly KordocBlock[]): ImportItem[] {
    const out: ImportItem[] = [];
    let images = 0;
    const walk = (list: readonly KordocBlock[]) => {
        for (const b of list) {
            if (b.type === 'table' && b.table) out.push({ table: kordocTable(b.table) });
            else if (b.type === 'image') out.push({ text: imageMarker(images++) });
            else if (b.type === 'list') {
                if (b.text) out.push({ text: unescape(b.text) });
                walk(b.children ?? []);
            } else if ((b.type === 'paragraph' || b.type === 'heading') && b.text !== undefined) out.push({ text: unescape(b.text) });
        }
    };
    walk(blocks);
    return out;
}
