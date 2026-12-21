/**
 * HWPX(한글 문서) 만들기 — 순수 함수. 브라우저 안에서 ZIP으로 묶어 내려받는다(외부 프로그램 불필요).
 *
 * 글자·문단 모양은 template/header.xml에 미리 정의해 두고 번호로 참조한다.
 * 이 틀은 python-hwpx로 한 번 만들어 한컴오피스에서 열리는 것을 확인한 파일이다(만드는 방법은 template/README.md).
 * 본문(section0.xml)만 여기서 만든다. 구역 설정 문단(template/section-head.xml)은 틀 그대로 쓰고,
 * 그 안의 <!--HEADER--> 자리에 머리말(로고·기관명)을 넣는다.
 */
import { strToU8, zipSync, type Zippable } from 'fflate';
import headerXml from './template/header.xml?raw';
import versionXml from './template/version.xml?raw';
import settingsXml from './template/settings.xml?raw';
import containerXml from './template/container.xml?raw';
import containerRdf from './template/container.rdf?raw';
import manifestXml from './template/manifest.xml?raw';
import contentHpf from './template/content.hpf?raw';
import sectionHead from './template/section-head.xml?raw';

/** template/header.xml의 문단 모양 번호 */
export const PARA = { body: 0, title: 20, meta: 21, heading: 22, jo: 23, hang: 24, ho: 25, mok: 26, header: 27, cell: 11, cellHead: 28 } as const;
/** template/header.xml의 글자 모양 번호 */
export const CHAR = { normal: 7, bold: 8, title: 9, meta: 10, heading: 11, history: 12, org: 13, warn: 14, cell: 15, cellBold: 16 } as const;
/** template/header.xml의 테두리 번호 — 표 칸(검은 실선), 머리 칸(실선 + 옅은 음영) */
export const BORDER = { tableLine: 4, tableHead: 5 } as const;

export type ParaKind = keyof typeof PARA;
export type CharKind = keyof typeof CHAR;

export interface Run {
    text: string;
    style: CharKind;
}
export interface TextBlock {
    kind: Exclude<ParaKind, 'cell' | 'cellHead'>;
    runs: Run[];
    /** 이 문단을 새 쪽에서 시작 — 규정집 내려받기에서 규정마다 새 쪽(2026-12-21) */
    pageBreak?: boolean;
}
export interface TableCell {
    text: string;
    header?: boolean;
    /** 줄마다 굵게 할지(신구조문대비표의 바뀐 줄) — text를 \n으로 나눈 줄 순서와 같다 */
    boldLines?: boolean[];
    rowspan?: number;
    colspan?: number;
}
export interface TableBlock {
    kind: 'table';
    rows: TableCell[][];
    /** 열 너비 비율 (없으면 똑같이) */
    colWeights?: number[];
    /** 첫 줄이 머리줄이면 쪽이 넘어가도 반복한다 */
    repeatHeader?: boolean;
}
/** 본문 그림(2026-11-26, 조문 비고 속 그림) — 크기는 부르는 쪽이 본문 폭 안으로 맞춘다 */
export interface ImageBlock {
    kind: 'image';
    image: HwpxLogo;
}
export type Block = TextBlock | TableBlock | ImageBlock;
export interface HwpxLogo {
    bytes: Uint8Array;
    type: 'png' | 'jpg';
    /** 출력할 크기 (px, 96dpi) */
    width: number;
    height: number;
}
export interface HwpxInput {
    blocks: Block[];
    /** 머리말 — 기관명(+로고). 없으면 머리말을 넣지 않는다 */
    header?: { orgName: string; logo: HwpxLogo | null };
    /** 가로 쪽 (신구조문대비표) */
    landscape?: boolean;
    /** 문서 정보 날짜 — 시험용(없으면 지금) */
    now?: Date;
}

/** 1px(96dpi) = 75 HWPUNIT (7200 HWPUNIT = 1인치) */
export const PX_TO_HWPUNIT = 75;
/** A4(59528×84186)에서 좌우 여백 30mm(8504×2)를 뺀 본문 너비 — 틀(section-head)의 pagePr와 같아야 한다 */
export const TEXT_WIDTH = 42520;
/** 가로 쪽 본문 너비 — 긴 변 84186에서 같은 좌우 여백을 뺀다 */
export const TEXT_WIDTH_LANDSCAPE = 84186 - 8504 * 2;

/**
 * XML 1.0에서 쓸 수 없는 문자를 지우고 특수문자를 바꾼다(2026-11-15 보강).
 * - 제어 문자, 비문자 U+FFFE·U+FFFF(이스케이프로 적어 둔다 — 소스에 글자 그대로 두면 편집기에서 사라지기 쉽다)
 * - 짝 없는 서로게이트(깨진 붙여넣기) — 그대로 두면 잘못된 UTF-8이 되어 한글이 파일을 열지 못한다
 * - 속성값에 넣어도 안전하도록 따옴표까지 바꾼다
 */
export function xmlText(s: string): string {
    return s
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
        .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
        .replace(/\t/g, ' ')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function runXml(r: Run): string {
    const t = xmlText(r.text);
    return `<hp:run charPrIDRef="${CHAR[r.style]}">${t ? `<hp:t>${t}</hp:t>` : '<hp:t/>'}</hp:run>`;
}

export interface PlacedCell extends Required<Omit<TableCell, 'text' | 'header'>> {
    text: string;
    header: boolean;
    row: number;
    col: number;
}

/**
 * 표 칸의 위치 잡기 — 칸 합치기(rowspan·colspan)로 가려지는 자리를 건너뛰며 열 번호를 매긴다.
 * HWPX는 가려지는 칸을 아예 쓰지 않고, 합친 칸에 cellSpan과 합친 크기를 적는다.
 */
export function layoutTable(rows: TableCell[][]): { cells: PlacedCell[]; colCount: number; rowCount: number } {
    const taken = new Set<string>();
    const cells: PlacedCell[] = [];
    let colCount = 0;
    rows.forEach((row, r) => {
        let c = 0;
        for (const cell of row) {
            while (taken.has(`${r}:${c}`)) c++;
            const rowspan = Math.max(1, Math.min(cell.rowspan ?? 1, rows.length - r));
            const colspan = Math.max(1, cell.colspan ?? 1);
            for (let i = 0; i < rowspan; i++) for (let j = 0; j < colspan; j++) taken.add(`${r + i}:${c + j}`);
            cells.push({ text: cell.text, header: !!cell.header, boldLines: cell.boldLines ?? [], rowspan, colspan, row: r, col: c });
            c += colspan;
            colCount = Math.max(colCount, c);
        }
    });
    for (const k of taken) colCount = Math.max(colCount, Number(k.split(':')[1]) + 1);
    return { cells, colCount, rowCount: rows.length };
}

const CELL_HEIGHT = 282;
/** 칸 안 여백 — 좌우 1.8mm, 위아래 1mm (0.5mm는 글자가 테두리에 붙어 보였다) */
const CELL_MARGIN = '<hp:cellMargin left="510" right="510" top="283" bottom="283"/>';

/** 열 너비 — 본문 너비를 비율대로 나누고 반올림 오차는 마지막 열에 몰아 합이 정확히 맞게 */
export function columnWidths(colCount: number, weights?: number[], total = TEXT_WIDTH): number[] {
    const w = Array.from({ length: colCount }, (_, i) => Math.max(0.0001, weights?.[i] ?? 1));
    const sum = w.reduce((a, b) => a + b, 0);
    const out = w.map((x) => Math.floor((total * x) / sum));
    out[colCount - 1]! += total - out.reduce((a, b) => a + b, 0);
    return out;
}

function tableXml(t: TableBlock, nextId: () => number, textWidth: number): string {
    if (!t.rows.length) return '';
    const { cells, colCount, rowCount } = layoutTable(t.rows);
    const widths = columnWidths(colCount, t.colWeights, textWidth);
    const rowsXml = Array.from({ length: rowCount }, (_, r) =>
        cells
            .filter((c) => c.row === r)
            .map((c) => {
                const width = widths.slice(c.col, c.col + c.colspan).reduce((a, b) => a + b, 0);
                const para = c.header ? 'cellHead' : 'cell';
                const ch = c.header ? 'cellBold' : 'cell';
                const lines = (c.text || '').split('\n');
                const ps = lines
                    .map((l, i) => `<hp:p id="${nextId()}" paraPrIDRef="${PARA[para]}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${runXml({ text: l, style: c.boldLines[i] ? 'cellBold' : ch })}</hp:p>`)
                    .join('');
                return (
                    `<hp:tc name="" header="${c.header ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="1" borderFillIDRef="${c.header ? BORDER.tableHead : BORDER.tableLine}">` +
                    `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${ps}</hp:subList>` +
                    `<hp:cellAddr colAddr="${c.col}" rowAddr="${c.row}"/><hp:cellSpan colSpan="${c.colspan}" rowSpan="${c.rowspan}"/>` +
                    `<hp:cellSz width="${width}" height="${CELL_HEIGHT * c.rowspan}"/>${CELL_MARGIN}</hp:tc>`
                );
            })
            .join(''),
    )
        .map((tcs) => `<hp:tr>${tcs}</hp:tr>`)
        .join('');
    const id = nextId();
    return (
        `<hp:p id="${nextId()}" paraPrIDRef="${PARA.body}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${CHAR.normal}">` +
        `<hp:tbl id="${id}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="${t.repeatHeader ? 1 : 0}" rowCnt="${rowCount}" colCnt="${colCount}" cellSpacing="0" borderFillIDRef="${BORDER.tableLine}" noAdjust="0">` +
        `<hp:sz width="${textWidth}" widthRelTo="ABSOLUTE" height="${CELL_HEIGHT * rowCount}" heightRelTo="ABSOLUTE" protect="0"/>` +
        // treatAsChar="0" — '글자처럼 취급'이면 한글이 표를 쪽에서 나누지 못해 긴 표(여러 쪽 신구조문대비표)가 다음 쪽으로 통째로
        // 밀리고 잘렸다(2026-11-15 한글 열기 확인). 본문을 따라 흐르는 표로 두고 칸 단위로 나눈다(pageBreak="CELL")
        `<hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>` +
        `<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="510" right="510" top="283" bottom="283"/>` +
        `${rowsXml}</hp:tbl></hp:run></hp:p>`
    );
}

/**
 * 문단 하나 — 글 안의 줄바꿈은 같은 모양의 문단으로 나눈다(한글에서 가장 안전한 방식).
 * 그래서 문단 하나가 여러 <hp:p>가 될 수 있다. 표 블록은 표 하나를 담은 문단이 된다.
 */
/**
 * @param binIds 그림 블록 → BinData 항목 id(buildHwpxFiles가 매긴다). 없으면 그림은 건너뛴다
 */
export function blockXml(b: Block, nextId: () => number, textWidth = TEXT_WIDTH, binIds?: Map<ImageBlock, string>): string {
    if (b.kind === 'table') return tableXml(b, nextId, textWidth);
    if (b.kind === 'image') {
        const bin = binIds?.get(b);
        if (!bin) return '';
        // 글자처럼 다루는 그림(treatAsChar) 한 문단 — 머리말 로고와 같은 모양(2026-11-15 한글 열기 확인)
        return `<hp:p id="${nextId()}" paraPrIDRef="${PARA.body}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${CHAR.normal}">${picXml(b.image, nextId(), bin)}</hp:run></hp:p>`;
    }
    const lines: Run[][] = [[]];
    for (const r of b.runs) {
        const parts = r.text.split('\n');
        parts.forEach((part, i) => {
            if (i > 0) lines.push([]);
            if (part) lines[lines.length - 1]!.push({ text: part, style: r.style });
        });
    }
    return lines
        .map((runs, i) => {
            const body = runs.length ? runs.map(runXml).join('') : runXml({ text: '', style: 'normal' });
            const pb = b.pageBreak && i === 0 ? 1 : 0;
            return `<hp:p id="${nextId()}" paraPrIDRef="${PARA[b.kind]}" styleIDRef="0" pageBreak="${pb}" columnBreak="0" merged="0">${body}</hp:p>`;
        })
        .join('');
}

function picXml(logo: HwpxLogo, id: number, bin = 'BIN0001'): string {
    const w = Math.round(logo.width * PX_TO_HWPUNIT);
    const h = Math.round(logo.height * PX_TO_HWPUNIT);
    return (
        `<hp:pic textWrap="SQUARE" textFlow="BOTH_SIDES" reverse="0" id="${id}" zOrder="0" numberingType="PICTURE" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id}">` +
        `<hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${h}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/>` +
        `<hp:rotationInfo angle="0" centerX="${Math.round(w / 2)}" centerY="${Math.round(h / 2)}" rotateimage="1"/>` +
        `<hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo>` +
        `<hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${w}" y="0"/><hc:pt2 x="${w}" y="${h}"/><hc:pt3 x="0" y="${h}"/></hp:imgRect>` +
        `<hp:imgClip left="0" right="${w}" top="0" bottom="${h}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${w}" dimheight="${h}"/>` +
        `<hc:img binaryItemIDRef="${bin}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:effects/>` +
        `<hp:sz width="${w}" height="${h}" widthRelTo="ABSOLUTE" heightRelTo="ABSOLUTE" protect="0"/>` +
        `<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>` +
        `<hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment/></hp:pic>`
    );
}

// 머리말 영역 안에서 위쪽 정렬 — 아래쪽 정렬이면 로고·기관명이 본문 첫 줄에 붙어 2쪽부터 빽빽해 보였다(2026-11-15 한글 열기 확인)
function headerCtrlXml(header: NonNullable<HwpxInput['header']>, nextId: () => number, textWidth: number): string {
    const pic = header.logo ? `<hp:run charPrIDRef="${CHAR.org}">${picXml(header.logo, nextId())}</hp:run>` : '';
    const name = runXml({ text: `${header.logo ? '  ' : ''}${header.orgName}`, style: 'org' });
    return (
        `<hp:ctrl><hp:header id="${nextId()}" applyPageType="BOTH">` +
        `<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="${textWidth}" textHeight="4252" hasTextRef="0" hasNumRef="0">` +
        `<hp:p id="${nextId()}" paraPrIDRef="${PARA.header}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${pic}${name}</hp:p>` +
        `</hp:subList></hp:header></hp:ctrl>`
    );
}

/** 미리보기 글 (Preview/PrvText.txt) — 앞부분만 */
export function previewText(blocks: Block[], max = 1000): string {
    return blocks
        .map((b) => (b.kind === 'table' ? b.rows.map((r) => r.map((c) => c.text).join('\t')).join('\r\n') : b.kind === 'image' ? '[그림]' : b.runs.map((r) => r.text).join('')))
        .join('\r\n')
        .slice(0, max);
}

/** HWPX를 이루는 파일들 — 순서가 중요하다(mimetype이 맨 앞, 압축하지 않음) */
export function buildHwpxFiles(input: HwpxInput): Zippable {
    let id = 1;
    const nextId = () => id++;
    const textWidth = input.landscape ? TEXT_WIDTH_LANDSCAPE : TEXT_WIDTH;
    const header = input.header?.orgName ? headerCtrlXml(input.header, nextId, textWidth) : '';
    // 가로 쪽: 한글은 용지 크기는 그대로 두고 landscape="NARROWLY"로 돌린다
    const head = input.landscape ? sectionHead.replace('landscape="WIDELY"', 'landscape="NARROWLY"') : sectionHead;
    const logo = input.header?.orgName ? input.header.logo : null;
    // 본문 그림 — 로고(BIN0001) 다음 번호부터(2026-11-26)
    const binIds = new Map<ImageBlock, string>();
    const bins: { id: string; image: HwpxLogo }[] = [];
    for (const b of input.blocks) {
        if (b.kind !== 'image') continue;
        const bid = `BIN${String(bins.length + 2).padStart(4, '0')}`;
        binIds.set(b, bid);
        bins.push({ id: bid, image: b.image });
    }
    const section = head.replace('<!--HEADER-->', header) + input.blocks.map((b) => blockXml(b, nextId, textWidth, binIds)).join('') + '</hs:sec>';
    // 문서 정보의 만든·고친 날짜는 내보낸 시각으로(틀에 남은 고정 날짜를 쓰지 않는다)
    const now = (input.now ?? new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const dated = contentHpf
        .replace(/(<opf:meta name="CreatedDate" content="text">)[^<]*(<\/opf:meta>)/, `$1${now}$2`)
        .replace(/(<opf:meta name="ModifiedDate" content="text">)[^<]*(<\/opf:meta>)/, `$1${now}$2`)
        .replace(/(<opf:meta name="date" content="text">)[^<]*(<\/opf:meta>)/, `$1${now.slice(0, 10)}$2`);
    const binItem = (bid: string, img: HwpxLogo) => `<opf:item id="${bid}" href="BinData/${bid}.${img.type}" media-type="image/${img.type === 'png' ? 'png' : 'jpeg'}" isEmbeded="1"/>`;
    const items = [...(logo ? [binItem('BIN0001', logo)] : []), ...bins.map((b) => binItem(b.id, b.image))];
    const hpf = items.length ? dated.replace('</opf:manifest>', `${items.join('')}</opf:manifest>`) : dated;
    const files: Zippable = {
        mimetype: [strToU8('application/hwp+zip'), { level: 0 }],
        'version.xml': strToU8(versionXml),
        'Contents/header.xml': strToU8(headerXml),
        'Contents/section0.xml': strToU8(section),
        'Contents/content.hpf': strToU8(hpf),
        'settings.xml': strToU8(settingsXml),
        'META-INF/container.xml': strToU8(containerXml),
        'META-INF/container.rdf': strToU8(containerRdf),
        'META-INF/manifest.xml': strToU8(manifestXml),
        'Preview/PrvText.txt': strToU8(previewText(input.blocks)),
    };
    if (logo) files[`BinData/BIN0001.${logo.type}`] = [logo.bytes, { level: 0 }];
    for (const b of bins) files[`BinData/${b.id}.${b.image.type}`] = [b.image.bytes, { level: 0 }];
    return files;
}

export function buildHwpx(input: HwpxInput): Uint8Array {
    return zipSync(buildHwpxFiles(input));
}
