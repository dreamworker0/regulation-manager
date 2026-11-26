/**
 * HWPX(한글 문서) 읽기 — 가져오기용으로 본문 문단 글과 표를 뽑는다(브라우저 안, 외부 AI 없음, 2026-11-14).
 *
 * - 본문(Contents/section*.xml)의 문단을 순서대로 읽어 한 줄씩 글로 만든다. 머리말·꼬리말·각주처럼 본문 밖에 있는 글은
 *   문단 속 컨트롤 안에 있어 건너뛴다(문단의 직접 글 조각만 읽는다).
 * - 표(hp:tbl)는 칸 구조(병합 포함)를 그대로 RichTable로 옮기고, 본문 글의 그 자리에는 "[표 n] (r행×c열)" 표시 줄을 넣는다.
 *   가져오기 화면이 분석 뒤 attachTables로 그 줄 자리의 조문에 표를 붙인다.
 * - HWPX는 가려지는 칸을 쓰지 않고 합친 칸에 cellSpan을 적는다 — RichTable의 행 표현과 같다.
 * - 옛 형식 .hwp(바이너리)는 읽지 못한다. 한글에서 '다른 이름으로 저장 › HWPX'로 저장해 쓴다.
 */
import { strFromU8 } from 'fflate';
import { ArchiveLimitError, unzipSelected } from './zipLimits';
import { imageMarker, tableMarker, takeExportLabel, type RichCell, type RichTable } from '../../shared/regulation';

export class HwpxReadError extends Error {}

const kids = (el: Element, name: string) => [...el.children].filter((c) => c.localName === name);
const kid = (el: Element, name: string) => [...el.children].find((c) => c.localName === name);

/** <hp:t> 안의 글 — 탭·줄바꿈·공백 기호를 글자로 */
function tText(t: Element): string {
    let s = '';
    for (const n of t.childNodes) {
        if (n.nodeType === 3) s += n.nodeValue ?? '';
        else if (n.nodeType === 1) {
            const name = (n as Element).localName;
            if (name === 'tab') s += '\t';
            else if (name === 'lineBreak') s += '\n';
            else if (name === 'nbSpace' || name === 'fwSpace' || name === 'hyphen') s += name === 'hyphen' ? '-' : ' ';
            else s += (n as Element).textContent ?? '';
        }
    }
    return s;
}

type Piece = { kind: 'text'; text: string } | { kind: 'table'; table: Element } | { kind: 'image' };

/** 그림·그리기 개체 — 옮기지 않고 자리만 "[그림 n]" 줄로 남긴다(2026-11-26) */
const IMAGE_ELEMENTS = new Set(['pic', 'ole', 'container']);

/** 문단 하나 → 글 조각과 표를 나온 순서대로(문단 속 직접 글 조각과 직접 표만) */
function paragraphPieces(p: Element): Piece[] {
    const out: Piece[] = [];
    let buf = '';
    for (const run of kids(p, 'run')) {
        for (const c of run.children) {
            if (c.localName === 't') buf += tText(c);
            else if (c.localName === 'tbl') {
                if (buf) out.push({ kind: 'text', text: buf });
                buf = '';
                out.push({ kind: 'table', table: c });
            } else if (IMAGE_ELEMENTS.has(c.localName)) {
                if (buf) out.push({ kind: 'text', text: buf });
                buf = '';
                out.push({ kind: 'image' });
            }
        }
    }
    if (buf || out.length === 0) out.push({ kind: 'text', text: buf });
    return out;
}

/** 칸·제목 안의 글 — 문단을 줄로 잇고, 칸 안에 표가 또 있으면 그 글을 이어 붙인다 */
function subListText(sub: Element | undefined): string {
    if (!sub) return '';
    return kids(sub, 'p')
        .map((p) =>
            paragraphPieces(p)
                // 칸 안 그림은 자리 줄을 둘 수 없어 뺀다(2026-11-26)
                .filter((x) => x.kind !== 'image')
                .map((x) => (x.kind === 'text' ? x.text : x.kind === 'table' ? tableToRich(x.table).rows.map((r) => r.map((c) => c.text).join(' ')).join(' ') : ''))
                .join(' '),
        )
        .join('\n')
        .replace(/[ \t]+\n/g, '\n')
        .trim();
}

export function tableToRich(tbl: Element): RichTable {
    const rows: RichCell[][] = kids(tbl, 'tr').map((tr) =>
        kids(tr, 'tc')
            .map((tc) => {
                const span = kid(tc, 'cellSpan');
                const addr = kid(tc, 'cellAddr');
                return {
                    col: Number(addr?.getAttribute('colAddr') ?? 0),
                    cell: {
                        text: subListText(kid(tc, 'subList')),
                        rowspan: Math.max(1, Number(span?.getAttribute('rowSpan') ?? 1) || 1),
                        colspan: Math.max(1, Number(span?.getAttribute('colSpan') ?? 1) || 1),
                        header: tc.getAttribute('header') === '1' || tc.getAttribute('header') === 'true',
                    },
                };
            })
            .sort((a, b) => a.col - b.col)
            .map((x) => x.cell),
    );
    // 머리 칸 표시가 하나도 없으면 첫 줄을 머리줄로 본다(규정 별표는 대개 첫 줄이 항목 이름) — 굵게·음영 표시용
    if (rows.length > 1 && !rows.some((r) => r.some((c) => c.header))) rows[0] = rows[0]!.map((c) => ({ ...c, header: true }));
    const cap = kid(tbl, 'caption');
    return { caption: cap ? subListText(kid(cap, 'subList')) : '', rows };
}

/** 본문 구역 파일 순서 — content.hpf의 spine 순서, 없으면 section 번호 순 */
function sectionOrder(files: Record<string, Uint8Array>): string[] {
    const sections = Object.keys(files).filter((n) => /^Contents\/section\d+\.xml$/i.test(n));
    const hpf = files['Contents/content.hpf'];
    if (hpf) {
        try {
            const doc = new DOMParser().parseFromString(strFromU8(hpf), 'application/xml');
            const href = new Map([...doc.getElementsByTagNameNS('*', 'item')].map((i) => [i.getAttribute('id'), i.getAttribute('href')]));
            const order = [...doc.getElementsByTagNameNS('*', 'itemref')]
                .map((r) => href.get(r.getAttribute('idref')))
                .filter((h): h is string => !!h && /section\d+\.xml$/i.test(h))
                .map((h) => (h.startsWith('Contents/') ? h : `Contents/${h}`))
                .filter((h) => files[h]);
            if (order.length) return order;
        } catch {
            // 아래 기본 순서로
        }
    }
    return sections.sort((a, b) => Number(a.match(/(\d+)\.xml$/i)![1]) - Number(b.match(/(\d+)\.xml$/i)![1]));
}

/** HWPX 바이트 → 가져오기 입력(본문 글 + 표). 표 자리에는 "[표 n] …" 줄이 들어간다 */
export function readHwpx(bytes: Uint8Array): { text: string; tables: RichTable[] } {
    let files: Record<string, Uint8Array>;
    try {
        // 본문 구역과 차례(content.hpf)만 푼다 — 그림(BinData) 등은 풀지 않는다
        files = unzipSelected(bytes, (n) => /^Contents\/(?:section\d+\.xml|content\.hpf)$/i.test(n));
    } catch (e) {
        if (e instanceof ArchiveLimitError) throw new HwpxReadError(e.message);
        throw new HwpxReadError('HWPX 파일을 열 수 없습니다. 한글에서 HWPX 형식으로 저장했는지 확인하세요.');
    }
    const order = sectionOrder(files);
    if (order.length === 0) throw new HwpxReadError('HWPX 안에서 본문을 찾지 못했습니다. 한글에서 다시 HWPX로 저장해 보세요.');

    const lines: string[] = [];
    const tables: RichTable[] = [];
    let images = 0;
    for (const name of order) {
        const doc = new DOMParser().parseFromString(strFromU8(files[name]!), 'application/xml');
        if (doc.getElementsByTagName('parsererror').length) throw new HwpxReadError('HWPX 본문을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.');
        for (const p of kids(doc.documentElement, 'p')) {
            for (const piece of paragraphPieces(p)) {
                if (piece.kind === 'text') lines.push(...piece.text.split('\n'));
                else if (piece.kind === 'image') lines.push(imageMarker(images++));
                else {
                    const t = tableToRich(piece.table);
                    // 우리 내보내기가 표 앞에 쓴 이름표([표 n 제목])는 빼고 제목으로
                    const label = takeExportLabel(lines);
                    if (label.caption && !t.caption) t.caption = label.caption;
                    lines.push(tableMarker(tables.length, t));
                    tables.push(t);
                }
            }
        }
    }
    const text = lines
        .map((l) => l.replace(/\s+$/, ''))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return { text, tables };
}
