/**
 * DOCX(워드) 읽기 — 가져오기용으로 본문 문단 글과 표를 뽑는다(브라우저 안, 외부 AI 없음, 2026-11-14).
 *
 * - word/document.xml의 본문 문단·표를 순서대로 읽는다. 표 자리에는 "[표 n] (r행×c열)" 줄을 넣고 표는 RichTable로 돌려준다
 *   (HWPX 가져오기와 같은 방식 — 가져오기 화면이 분석 뒤 attachTables로 그 줄 자리의 조문에 붙인다).
 * - 워드 자동 번호(①, 1., 가. 등)는 본문 글자가 아니라 numbering.xml에 있다. 문단의 번호 설정(numId·단계)과
 *   번호 모양(lvlText·numFmt·start)으로 번호를 되살려 문단 앞에 붙인다 — 그래야 분석기가 항·호·목을 알아본다.
 * - 변경 내용 추적의 삭제분(w:del)과 필드 코드(w:instrText)는 읽지 않는다.
 * - 표: 가로 병합은 gridSpan, 세로 병합은 vMerge(restart가 시작, 값 없는 vMerge는 이어짐 — 가려지는 칸이라 빼고 시작 칸의 rowspan을 늘린다).
 */
import { strFromU8 } from 'fflate';
import { ArchiveLimitError, unzipSelected } from './zipLimits';
import { bytesToBase64, imageMarker, imageMimeOf, isDecodableImage, MAX_RAW_IMAGE_BYTES, tableMarker, takeExportLabel, type RawImage, type RichCell, type RichTable } from '../../shared/regulation';

export class DocxReadError extends Error {}

const W = (el: Element, name: string) => [...el.children].filter((c) => c.localName === name);
const W1 = (el: Element | undefined, name: string) => (el ? [...el.children].find((c) => c.localName === name) : undefined);
const attr = (el: Element | undefined, name: string) => el?.getAttribute(`w:${name}`) ?? el?.getAttribute(name) ?? null;

// ───────── 자동 번호 ─────────

interface Level {
    fmt: string;
    text: string;
    start: number;
}
type Numbering = Map<string, Map<number, Level>>; // numId → 단계 → 모양

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚㉛㉜㉝㉞㉟';
const GANADA = '가나다라마바사아자차카타파하';
const CHOSUNG = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ';

function roman(n: number): string {
    const map: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let out = '';
    for (const [v, s] of map) while (n >= v) (out += s), (n -= v);
    return out;
}

/** 번호 모양(numFmt)으로 n번째 번호 글자 */
export function formatNumber(fmt: string, n: number): string {
    switch (fmt) {
        case 'decimalEnclosedCircle':
        case 'decimalEnclosedCircleChinese':
            return CIRCLED[n - 1] ?? String(n);
        case 'ganada':
            return GANADA[(n - 1) % GANADA.length]!;
        case 'chosung':
            return CHOSUNG[(n - 1) % CHOSUNG.length]!;
        case 'upperRoman':
            return roman(n).toUpperCase();
        case 'lowerRoman':
            return roman(n);
        case 'upperLetter':
            return String.fromCharCode(64 + (((n - 1) % 26) + 1));
        case 'lowerLetter':
            return String.fromCharCode(96 + (((n - 1) % 26) + 1));
        case 'bullet':
        case 'none':
            return '';
        default:
            return String(n);
    }
}

function readNumbering(xml: string | null): Numbering {
    const out: Numbering = new Map();
    if (!xml) return out;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const root = doc.documentElement;
    const abstract = new Map<string, Map<number, Level>>();
    for (const a of W(root, 'abstractNum')) {
        const levels = new Map<number, Level>();
        for (const l of W(a, 'lvl')) {
            levels.set(Number(attr(l, 'ilvl') ?? 0), {
                fmt: attr(W1(l, 'numFmt'), 'val') ?? 'decimal',
                text: attr(W1(l, 'lvlText'), 'val') ?? '',
                start: Number(attr(W1(l, 'start'), 'val') ?? 1) || 1,
            });
        }
        abstract.set(attr(a, 'abstractNumId') ?? '', levels);
    }
    for (const n of W(root, 'num')) {
        const levels = new Map(abstract.get(attr(W1(n, 'abstractNumId'), 'val') ?? '') ?? []);
        // 단계별 덮어쓰기(시작 번호만 다시 정하는 경우가 많다)
        for (const o of W(n, 'lvlOverride')) {
            const il = Number(attr(o, 'ilvl') ?? 0);
            const base = levels.get(il);
            const st = attr(W1(o, 'startOverride'), 'val');
            const lvl = W1(o, 'lvl');
            if (lvl) levels.set(il, { fmt: attr(W1(lvl, 'numFmt'), 'val') ?? base?.fmt ?? 'decimal', text: attr(W1(lvl, 'lvlText'), 'val') ?? base?.text ?? '', start: Number(attr(W1(lvl, 'start'), 'val') ?? st ?? base?.start ?? 1) || 1 });
            else if (base && st) levels.set(il, { ...base, start: Number(st) || 1 });
        }
        out.set(attr(n, 'numId') ?? '', levels);
    }
    return out;
}

/** 문단마다 번호를 매기는 셈판 — 같은 목록에서 윗단계가 나오면 아랫단계는 처음부터 */
function numberer(numbering: Numbering) {
    const counters = new Map<string, number[]>();
    return (numId: string, ilvl: number): string => {
        const levels = numbering.get(numId);
        const lvl = levels?.get(ilvl);
        if (!levels || !lvl || numId === '0') return '';
        const c = counters.get(numId) ?? [];
        c[ilvl] = (c[ilvl] ?? (lvl.start - 1)) + 1;
        for (let i = ilvl + 1; i < 10; i++) c[i] = undefined as unknown as number;
        counters.set(numId, c);
        return lvl.text.replace(/%(\d)/g, (_, d: string) => {
            const k = Number(d) - 1;
            const l = levels.get(k);
            return l ? formatNumber(l.fmt, c[k] ?? l.start) : '';
        });
    };
}

// ───────── 글 ─────────

/**
 * 그림 자리 표지(2026-11-26) — 문단 글 안에 한 줄로 끼워 두고, readDocx가 "[그림 n]" 줄로 바꾼다(칸 안에서는 지운다).
 * 글자로 쓰이지 않는 사용자 영역 문자라 원문 글과 겹치지 않는다.
 */
const IMAGE_TOKEN = '\uE000';
const IMAGE_ELEMENTS = new Set(['drawing', 'pict', 'object']);
/** 자리 표지 줄: 표지 문자 + 그림 관계 ID(rId, 없으면 빈칸) */
const IMAGE_LINE = new RegExp(`^${IMAGE_TOKEN}([^\\n]*)$`);
const IMAGE_LINE_IN_TEXT = new RegExp(`\\n${IMAGE_TOKEN}[^\\n]*\\n`, 'g');

/** <w:drawing>의 a:blip r:embed, <w:pict>의 v:imagedata r:id — 그림 파일을 가리키는 관계 ID */
function imageRelId(el: Element): string {
    const blip = el.getElementsByTagNameNS('*', 'blip')[0];
    const vml = el.getElementsByTagNameNS('*', 'imagedata')[0];
    const pick = (e: Element | undefined, local: string) => (e ? [...e.attributes].find((a) => a.localName === local)?.value : undefined);
    return pick(blip, 'embed') ?? pick(vml, 'id') ?? '';
}

/** 문단 안 글 — 삭제분·필드 코드는 빼고, 탭·줄바꿈은 글자로. 그림은 자리 표지 줄로 */
function runText(el: Element): string {
    let s = '';
    for (const c of el.children) {
        const n = c.localName;
        if (n === 'del' || n === 'instrText' || n === 'delText' || n === 'pPr' || n === 'rPr') continue;
        if (IMAGE_ELEMENTS.has(n)) s += `\n${IMAGE_TOKEN}${imageRelId(c)}\n`;
        else if (n === 't') s += c.textContent ?? '';
        else if (n === 'tab') s += '\t';
        else if (n === 'br' || n === 'cr') s += '\n';
        else if (n === 'noBreakHyphen') s += '-';
        else s += runText(c);
    }
    return s;
}

function paragraphText(p: Element, num: ReturnType<typeof numberer>): string {
    const numPr = W1(W1(p, 'pPr'), 'numPr');
    const label = numPr ? num(attr(W1(numPr, 'numId'), 'val') ?? '', Number(attr(W1(numPr, 'ilvl'), 'val') ?? 0)) : '';
    const text = runText(p);
    return label ? `${label} ${text.replace(/^\s+/, '')}` : text;
}

function cellText(tc: Element, num: ReturnType<typeof numberer>): string {
    return blocks(tc)
        .map((b) => (b.localName === 'p' ? paragraphText(b, num) : tableToRich(b, num).rows.map((r) => r.map((c) => c.text).join(' ')).join(' ')))
        .join('\n')
        .replace(IMAGE_LINE_IN_TEXT, '') // 표 칸 안 그림은 자리 줄을 둘 수 없어 뺀다(runText가 앞뒤에 붙인 줄바꿈째)
        .replace(/[ \t]+\n/g, '\n')
        .trim();
}

/** 본문(또는 칸) 안의 문단·표를 순서대로 — 내용 컨트롤(sdt) 안도 펼친다 */
function blocks(el: Element): Element[] {
    const out: Element[] = [];
    for (const c of el.children) {
        if (c.localName === 'p' || c.localName === 'tbl') out.push(c);
        else if (c.localName === 'sdt') out.push(...blocks(W1(c, 'sdtContent') ?? c));
    }
    return out;
}

export function tableToRich(tbl: Element, num: ReturnType<typeof numberer>): RichTable {
    const rows: RichCell[][] = [];
    // 열 위치 → 세로 병합 중인 시작 칸
    const open = new Map<number, RichCell>();
    let headerRows = 0;
    W(tbl, 'tr').forEach((tr, ri) => {
        if (W1(W1(tr, 'trPr'), 'tblHeader') && ri === headerRows) headerRows++;
        const row: RichCell[] = [];
        let col = 0;
        for (const tc of W(tr, 'tc')) {
            const pr = W1(tc, 'tcPr');
            const span = Number(attr(W1(pr, 'gridSpan'), 'val') ?? 1) || 1;
            const vm = W1(pr, 'vMerge');
            const vmVal = vm ? (attr(vm, 'val') ?? 'continue') : null;
            if (vmVal === 'continue' && open.has(col)) {
                open.get(col)!.rowspan++;
            } else {
                const cell: RichCell = { text: cellText(tc, num), rowspan: 1, colspan: span, header: false };
                row.push(cell);
                if (vmVal === 'restart') open.set(col, cell);
                else open.delete(col);
            }
            col += span;
        }
        rows.push(row);
    });
    rows.forEach((r, i) => {
        if (i < headerRows) r.forEach((c) => (c.header = true));
    });
    // 머리줄 표시가 없으면 첫 줄을 머리줄로(규정 별표는 대개 첫 줄이 항목 이름) — HWPX 가져오기와 같은 기준
    if (headerRows === 0 && rows.length > 1) rows[0]!.forEach((c) => (c.header = true));
    return { caption: '', rows: rows.filter((r) => r.length > 0) };
}

/** 관계 ID → word/ 아래 파일 경로(word/_rels/document.xml.rels) */
function relTargets(xml: Uint8Array | undefined): Map<string, string> {
    const out = new Map<string, string>();
    if (!xml) return out;
    try {
        const doc = new DOMParser().parseFromString(strFromU8(xml), 'application/xml');
        for (const r of doc.getElementsByTagNameNS('*', 'Relationship')) {
            const id = r.getAttribute('Id');
            const target = r.getAttribute('Target');
            if (id && target && r.getAttribute('TargetMode') !== 'External') out.set(id, target.startsWith('/') ? target.slice(1) : `word/${target.replace(/^\.\//, '')}`);
        }
    } catch {
        // 관계 파일을 못 읽으면 그림은 자리만
    }
    return out;
}

/** 그림 파일을 푸는 합계 한도 — 본문 XML 한도와 따로(그림당 상한은 MAX_RAW_IMAGE_BYTES) */
const MAX_IMAGE_UNZIP_BYTES = 60 * 1024 * 1024;

/** 관계 ID 목록 → 줄이기 전 그림(못 찾거나 열 수 없는 형식·너무 큰 것은 null) */
function docxImages(bytes: Uint8Array, rels: readonly string[], relXml: Uint8Array | undefined): (RawImage | null)[] {
    if (!rels.some(Boolean)) return rels.map(() => null);
    const targets = relTargets(relXml);
    const wanted = new Set(rels.map((r) => targets.get(r)).filter((t): t is string => !!t));
    let files: Record<string, Uint8Array> = {};
    try {
        files = unzipSelected(bytes, (n) => wanted.has(n), MAX_IMAGE_UNZIP_BYTES);
    } catch {
        return rels.map(() => null);
    }
    return rels.map((r) => {
        const path = targets.get(r);
        const data = path ? files[path] : undefined;
        const mime = path ? imageMimeOf(path) : '';
        if (!data || !data.length || data.length > MAX_RAW_IMAGE_BYTES || !isDecodableImage(mime)) return null;
        return { mime, data: bytesToBase64(data) };
    });
}

/** DOCX 바이트 → 가져오기 입력(본문 글 + 표 + 그림) */
export function readDocx(bytes: Uint8Array): { text: string; tables: RichTable[]; images: (RawImage | null)[] } {
    let files: Record<string, Uint8Array>;
    try {
        // 본문·번호 매기기·관계 XML만 먼저 푼다 — 그림(word/media)은 쓰인 것만 따로 푼다(docxImages)
        files = unzipSelected(bytes, (n) => n === 'word/document.xml' || n === 'word/numbering.xml' || n === 'word/_rels/document.xml.rels');
    } catch (e) {
        if (e instanceof ArchiveLimitError) throw new DocxReadError(e.message);
        throw new DocxReadError('DOCX 파일을 열 수 없습니다. 워드에서 .docx 형식으로 저장했는지 확인하세요.');
    }
    const docXml = files['word/document.xml'];
    if (!docXml) throw new DocxReadError('DOCX 안에서 본문을 찾지 못했습니다. 워드에서 다시 저장해 보세요.');
    const num = numberer(readNumbering(files['word/numbering.xml'] ? strFromU8(files['word/numbering.xml']) : null));
    const doc = new DOMParser().parseFromString(strFromU8(docXml), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new DocxReadError('DOCX 본문을 읽지 못했습니다. 파일이 손상되었을 수 있습니다.');
    const body = [...doc.documentElement.children].find((c) => c.localName === 'body');
    if (!body) throw new DocxReadError('DOCX 안에서 본문을 찾지 못했습니다.');

    const lines: string[] = [];
    const tables: RichTable[] = [];
    const rels: string[] = [];
    for (const b of blocks(body)) {
        if (b.localName === 'p') {
            // 그림만 있는 문단은 runText가 붙인 앞뒤 빈 줄을 버린다(문단 사이에 빈 줄이 생기지 않게)
            const parts = paragraphText(b, num).split('\n');
            const hasImage = parts.some((l) => IMAGE_LINE.test(l.trim()));
            for (const l of parts) {
                const m = l.trim().match(IMAGE_LINE);
                if (m) {
                    lines.push(imageMarker(rels.length));
                    rels.push(m[1]!.trim());
                } else if (!hasImage || l.trim()) lines.push(l.replaceAll(IMAGE_TOKEN, ''));
            }
        } else {
            const t = tableToRich(b, num);
            if (t.rows.length === 0) continue;
            // 우리 내보내기가 표 앞에 쓴 이름표([표 n 제목])는 빼고 제목으로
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
    return { text, tables, images: docxImages(bytes, rels, files['word/_rels/document.xml.rels']) };
}
