/**
 * DOCX 출력 (EXPORT-01) — 확정본 문서와 신구조문대비표.
 *
 * docx 라이브러리는 무거워서 출력 버튼을 누를 때만 불러온다(동적 import).
 * 별지 표는 셀 병합(rowspan/colspan)까지 재구성한다. 파일명은 shared/compare의 규칙을 쓴다.
 */
import {
    imageDataUrl,
    noteToLines,
    parseRichNote,
    regulationFileName,
    comparisonFileName,
    type CompareGroup,
    type RichTable,
} from '../../shared/regulation';
import type { CommitMeta } from './regulationData';
import type { DisplayArticle } from '../components/regulation/articleView';
import { articleHead } from '../components/regulation/articleView';
import { dataUrlBytes, fitBox, printSize, type OrgLogo } from './orgLogo';

/** 출력 머리 — 설정의 출력 로고와 기관명. 기관명이 없으면 머리글을 넣지 않는다 */
export interface Branding {
    orgName: string;
    logo: OrgLogo | null;
}

type Docx = typeof import('docx');

function brandingHeaders(d: Docx, b: Branding | undefined) {
    if (!b?.orgName) return undefined;
    const runs: InstanceType<typeof d.ImageRun | typeof d.TextRun>[] = [];
    if (b.logo) {
        const { bytes, type } = dataUrlBytes(b.logo.dataUrl);
        // 머리글은 본문보다 작게 — 높이 32px 안팎
        runs.push(new d.ImageRun({ type, data: bytes, transformation: printSize(b.logo, 32, 140), altText: { name: '기관 로고', description: `${b.orgName} 로고`, title: '기관 로고' } }));
        runs.push(new d.TextRun({ text: '  ' }));
    }
    runs.push(new d.TextRun({ text: b.orgName, bold: true, size: 20, font: FONT }));
    return {
        default: new d.Header({
            children: [new d.Paragraph({ children: runs, border: { bottom: { style: d.BorderStyle.SINGLE, size: 4, color: 'BBBBBB', space: 4 } } })],
        }),
    };
}

const INDENT_TWIP: Record<string, number> = { 항: 400, 호: 800, 목: 1200 };
const FONT = '맑은 고딕';
/** A4 용지(twips) — 국내 표준. 가로 쪽은 orientation으로 돌린다 */
const A4 = { width: 11906, height: 16838 } as const;

function save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}.docx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function tableFrom(t: RichTable) {
    const d = await import('docx');
    // 맨 위에서부터 이어지는 머리줄(칸이 모두 머리 칸)은 '머리글 행 반복'으로 표시한다 — 여러 쪽에 걸친 표에서 쪽마다 머리줄이
    // 다시 나오고, 다시 가져올 때 두 줄짜리 머리줄도 머리 칸으로 돌아온다(2026-11-15 왕복 검증)
    let headerRows = 0;
    while (headerRows < t.rows.length && t.rows[headerRows]!.length > 0 && t.rows[headerRows]!.every((c) => c.header)) headerRows++;
    return new d.Table({
        width: { size: 100, type: d.WidthType.PERCENTAGE },
        rows: t.rows.map(
            (row, ri) =>
                new d.TableRow({
                    tableHeader: ri < headerRows ? true : undefined,
                    children: row.map(
                        (c) =>
                            new d.TableCell({
                                rowSpan: c.rowspan > 1 ? c.rowspan : undefined,
                                columnSpan: c.colspan > 1 ? c.colspan : undefined,
                                shading: c.header ? { fill: 'EEF2F7', type: d.ShadingType.CLEAR, color: 'auto' } : undefined,
                                children: c.text.split('\n').map((l) => new d.Paragraph({ children: [new d.TextRun({ text: l, bold: c.header, font: FONT })] })),
                            }),
                    ),
                }),
        ),
    });
}

export async function downloadRegulationDocx(regulationName: string, commit: CommitMeta, rows: DisplayArticle[], branding?: Branding) {
    const { blob, name } = await buildRegulationDocx(regulationName, commit, rows, branding);
    save(blob, name);
}

/** 확정본 DOCX 만들기 — 내려받기와 Google 문서로 열기가 같은 파일을 쓴다 */
export async function buildRegulationDocx(regulationName: string, commit: CommitMeta, rows: DisplayArticle[], branding?: Branding): Promise<{ blob: Blob; name: string }> {
    const d = await import('docx');
    const children = await regulationDocxChildren(regulationName, commit, rows);
    // 용지는 A4(11906×16838 twips)로 적어 둔다 — 라이브러리 기본값에 기대지 않는다
    const doc = new d.Document({ sections: [{ headers: brandingHeaders(d, branding), properties: { page: { size: { width: A4.width, height: A4.height } } }, children }] });
    return { blob: await d.Packer.toBlob(doc), name: regulationFileName(regulationName, commit.version, commit.effective) };
}

/** 규정 하나의 문단·표 — 규정 하나 내려받기와 규정집 내려받기(2026-12-21)가 같이 쓴다 */
export async function regulationDocxChildren(regulationName: string, commit: Pick<CommitMeta, 'version' | 'effective' | 'approved' | 'mode' | 'reason'>, rows: DisplayArticle[]) {
    const d = await import('docx');
    const children: (InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>)[] = [
        new d.Paragraph({ heading: d.HeadingLevel.TITLE, alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ text: regulationName, font: FONT })] }),
        new d.Paragraph({
            alignment: d.AlignmentType.CENTER,
            children: [new d.TextRun({ text: `${commit.version} | 시행 ${commit.effective} | 승인 ${commit.approved}`, size: 20, color: '555555', font: FONT })],
        }),
        new d.Paragraph({
            children: [new d.TextRun({ text: `${commit.mode === 'BASELINE' ? '기준본 이관 사유' : '개정 사유'}: ${commit.reason}`, size: 20, color: '555555', font: FONT })],
        }),
        new d.Paragraph({ text: '' }),
    ];
    for (const a of rows) {
        const heading = a.type === '장' || a.type === '절' || a.type === '부칙' || a.type === '별표';
        const head = articleHead(a);
        // 부칙·별표·장·절의 본문은 다음 줄에 — 같은 줄에 쓰면 다시 가져올 때 제목으로 읽힌다(2026-11-15 왕복 검증)
        const bodyBelow = heading && !!head && !!a.body;
        if (bodyBelow) {
            children.push(new d.Paragraph({ indent: { left: INDENT_TWIP[a.type] ?? 0 }, spacing: { before: 240 }, children: [new d.TextRun({ text: head, bold: true, font: FONT })] }));
        }
        const runs = [
            ...(head && !bodyBelow ? [new d.TextRun({ text: head + (a.body ? ' ' : ''), bold: heading || a.type === '조', font: FONT })] : []),
            ...a.body.split('\n').flatMap((l, i) => [new d.TextRun({ text: l, break: i > 0 ? 1 : 0, font: FONT })]),
            ...(a.inlineHistory ? [new d.TextRun({ text: ' ' + a.inlineHistory, color: '1D4ED8', font: FONT })] : []),
        ];
        children.push(
            new d.Paragraph({
                indent: { left: INDENT_TWIP[a.type] ?? 0 },
                spacing: { before: heading && !bodyBelow ? 240 : 60 },
                children: runs,
            }),
        );
        if (a.blockHistory) {
            children.push(new d.Paragraph({ indent: { left: INDENT_TWIP[a.type] ?? 0 }, children: [new d.TextRun({ text: a.blockHistory, color: '1D4ED8', font: FONT })] }));
        }
        const note = parseRichNote(a.note);
        if (note.ok) {
            if (note.value.plainNote) {
                children.push(new d.Paragraph({ children: [new d.TextRun({ text: note.value.plainNote, size: 20, color: '555555', font: FONT })] }));
            }
            for (const [i, t] of note.value.tables.entries()) {
                children.push(new d.Paragraph({ children: [new d.TextRun({ text: `[표 ${i + 1}${t.caption ? ' ' + t.caption : ''}]`, bold: true, font: FONT })] }));
                children.push(await tableFrom(t));
            }
            // 비고 속 그림(2026-11-26) — 본문 폭(약 600px) 안에 맞춘다
            for (const [i, g] of (note.value.images ?? []).entries()) {
                const { bytes, type } = dataUrlBytes(imageDataUrl(g));
                const alt = g.caption || `그림 ${i + 1}`;
                children.push(new d.Paragraph({ children: [new d.ImageRun({ type, data: bytes, transformation: fitBox(g, 600, 800), altText: { name: alt, description: alt, title: alt } })] }));
                if (g.caption) children.push(new d.Paragraph({ children: [new d.TextRun({ text: g.caption, size: 18, color: '555555', font: FONT })] }));
            }
        } else if (a.note) {
            // 깨진 리치 비고도 버리지 않고 원문 그대로 남긴다
            children.push(new d.Paragraph({ children: [new d.TextRun({ text: a.note, size: 20, color: '555555', font: FONT })] }));
        }
    }
    return children;
}

/**
 * 규정집 DOCX(2026-12-21) — 표지·목차 한 구역 뒤에 규정마다 구역 하나(구역은 새 쪽에서 시작). 머리글은 구역마다 같다.
 */
export async function buildBookDocx(cover: { title: string; lines: string[]; toc: string[]; notes: string[] }, parts: { name: string; commit: CommitMeta; rows: DisplayArticle[] }[], branding?: Branding): Promise<Blob> {
    const d = await import('docx');
    const page = { size: { width: A4.width, height: A4.height } };
    const headers = brandingHeaders(d, branding);
    const p = (text: string, opts: { size?: number; bold?: boolean; color?: string; center?: boolean; before?: number } = {}) =>
        new d.Paragraph({
            alignment: opts.center ? d.AlignmentType.CENTER : undefined,
            spacing: opts.before ? { before: opts.before } : undefined,
            children: [new d.TextRun({ text, size: opts.size, bold: opts.bold, color: opts.color, font: FONT })],
        });
    const coverChildren: (InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>)[] = [
        new d.Paragraph({ heading: d.HeadingLevel.TITLE, alignment: d.AlignmentType.CENTER, spacing: { before: 2400 }, children: [new d.TextRun({ text: cover.title, font: FONT })] }),
        ...cover.lines.map((l) => p(l, { size: 22, color: '555555', center: true })),
        p('목차', { size: 28, bold: true, before: 720 }),
        ...cover.toc.map((l) => p(l, { before: 80 })),
        ...cover.notes.map((l) => p(l, { size: 20, color: '555555', before: 240 })),
    ];
    const sections = [{ headers, properties: { page }, children: coverChildren }];
    for (const part of parts) sections.push({ headers, properties: { page }, children: await regulationDocxChildren(part.name, part.commit, part.rows) });
    return d.Packer.toBlob(new d.Document({ sections }));
}

export function saveDocx(blob: Blob, name: string) {
    save(blob, name);
}

type ComparisonDocxInput = {
    regulationName: string;
    baseLabel: string;
    targetLabel: string;
    reason: string;
    warning: string | null;
    groups: CompareGroup[];
    branding?: Branding;
};

export async function downloadComparisonDocx(opts: ComparisonDocxInput) {
    const { blob, name } = await buildComparisonDocx(opts);
    save(blob, name);
}

/** 신구조문대비표 DOCX(가로) — 내려받기와 Google 문서로 열기가 같이 쓴다 */
export async function buildComparisonDocx(opts: ComparisonDocxInput): Promise<{ blob: Blob; name: string }> {
    const d = await import('docx');
    const cellText = (lines: { text: string; indent: number; changed: boolean }[]) =>
        // 바뀐 줄은 굵게 — 화면·HTML의 색 구분을 인쇄물에서도 알아보게(2026-11-15)
        lines.map((l) => new d.Paragraph({ indent: { left: l.indent * 300 }, children: [new d.TextRun({ text: l.text, font: FONT, size: 20, bold: l.changed })] }));
    const headerCell = (t: string) =>
        new d.TableCell({ shading: { fill: 'EEF2F7', type: d.ShadingType.CLEAR, color: 'auto' }, children: [new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ text: t, bold: true, font: FONT })] })] });
    const table = new d.Table({
        width: { size: 100, type: d.WidthType.PERCENTAGE },
        rows: [
            new d.TableRow({ tableHeader: true, children: [headerCell('현행'), headerCell('개정안'), headerCell('개정 내용 및 사유')] }),
            ...opts.groups.map(
                (g) =>
                    new d.TableRow({
                        children: [
                            new d.TableCell({ width: { size: 38, type: d.WidthType.PERCENTAGE }, children: cellText(g.before) }),
                            new d.TableCell({ width: { size: 38, type: d.WidthType.PERCENTAGE }, children: cellText(g.after) }),
                            new d.TableCell({ width: { size: 24, type: d.WidthType.PERCENTAGE }, children: [new d.Paragraph({ children: [new d.TextRun({ text: g.summary, font: FONT, size: 20 })] })] }),
                        ],
                    }),
            ),
        ],
    });
    const children = [
        new d.Paragraph({ heading: d.HeadingLevel.TITLE, alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ text: `${opts.regulationName} 신구조문대비표`, font: FONT })] }),
        new d.Paragraph({ alignment: d.AlignmentType.CENTER, children: [new d.TextRun({ text: `${opts.baseLabel} → ${opts.targetLabel}`, color: '555555', font: FONT })] }),
        ...(opts.warning ? [new d.Paragraph({ children: [new d.TextRun({ text: `※ ${opts.warning}`, bold: true, color: 'B91C1C', font: FONT })] })] : []),
        ...(opts.reason ? [new d.Paragraph({ children: [new d.TextRun({ text: `개정 사유: ${opts.reason}`, font: FONT })] })] : []),
        new d.Paragraph({ text: '' }),
        table,
    ];
    const doc = new d.Document({ sections: [{ headers: brandingHeaders(d, opts.branding), properties: { page: { size: { width: A4.width, height: A4.height, orientation: d.PageOrientation.LANDSCAPE } } }, children }] });
    return { blob: await d.Packer.toBlob(doc), name: comparisonFileName(opts.regulationName, opts.baseLabel, opts.targetLabel) };
}

export { noteToLines };
