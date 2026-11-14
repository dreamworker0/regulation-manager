/**
 * 확정본 규정을 TXT·Markdown·HTML로 — 순수 함수 (DOCX·HWPX와 같은 내용·순서)
 *
 * - TXT: 들여쓰기는 공백(항 2칸·호 4칸·목 6칸). 메모장에서 한글이 깨지지 않게 저장할 때 BOM을 붙인다.
 * - MD: 장·절은 제목(##), 조 머리는 굵게, 항·호·목은 &emsp;로 들여쓴다. <개정 …> 같은 연혁 꺾쇠는 &lt;로 바꾼다.
 * - HTML: 파일 하나로 열리는 문서(스타일·로고 포함). 별지 표는 칸 합치기까지 그대로 살린다.
 */
import { parseRichNote, type RichTable } from '../../shared/regulation';
import type { CommitMeta } from './regulationData';
import type { DisplayArticle } from '../components/regulation/articleView';
import { articleHead } from '../components/regulation/articleView';
import type { Branding } from './exportDocx';
import { printSize } from './orgLogo';

type Commit = Pick<CommitMeta, 'version' | 'effective' | 'approved' | 'mode' | 'reason'>;

const HEADING_TYPES = new Set(['장', '절', '부칙', '별표']);
const LEVEL: Record<string, number> = { 항: 1, 호: 2, 목: 3 };

const metaLine = (c: Commit) => `${c.version} | 시행 ${c.effective} | 승인 ${c.approved}`;
const reasonLine = (c: Commit) => `${c.mode === 'BASELINE' ? '기준본 이관 사유' : '개정 사유'}: ${c.reason}`;

/** 표를 글로 — 칸 합치기는 무시하고 "칸 | 칸" */
const tableLines = (t: RichTable) => t.rows.map((row) => row.map((c) => c.text.replace(/\n/g, ' ')).join(' | '));

export function regulationTxt(name: string, commit: Commit, rows: DisplayArticle[], branding?: Branding): string {
    const out: string[] = [];
    if (branding?.orgName) out.push(branding.orgName, '');
    out.push(name, metaLine(commit), reasonLine(commit), '');
    for (const a of rows) {
        const pad = '  '.repeat(LEVEL[a.type] ?? 0);
        const head = articleHead(a);
        if (HEADING_TYPES.has(a.type)) out.push('');
        const text = [head, a.body].filter(Boolean).join(' ') + (a.inlineHistory ? ` ${a.inlineHistory}` : '');
        text.split('\n').forEach((l) => out.push(pad + l));
        if (a.blockHistory) out.push(pad + a.blockHistory);
        const note = parseRichNote(a.note);
        if (note.ok) {
            if (note.value.plainNote) out.push(pad + note.value.plainNote);
            for (const [i, t] of note.value.tables.entries()) {
                out.push(`${pad}[표 ${i + 1}${t.caption ? ' ' + t.caption : ''}]`, ...tableLines(t).map((l) => pad + l));
            }
        }
    }
    return out.join('\r\n') + '\r\n';
}

/** Markdown 특수문자 처리 — 꺾쇠는 HTML 태그로 읽히지 않게, 강조·제목 기호는 글자로 */
export function mdText(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/([\\*_`[\]|])/g, '\\$1')
        // 줄 머리의 제목(#)·목록(-, +)은 앞에, 번호 목록(1.)은 점 앞에 역슬래시를 붙인다
        .replace(/^(#{1,6}\s|[-+]\s)/, (m) => `\\${m}`)
        .replace(/^(\d+)\.(\s)/, '$1\\.$2');
}

function mdTable(t: RichTable): string[] {
    const simple = t.rows.every((r) => r.every((c) => c.rowspan <= 1 && c.colspan <= 1)) && t.rows.every((r) => r.length === t.rows[0]?.length);
    if (!simple || t.rows.length === 0) return tableLines(t).map((l) => mdText(l) + '  ');
    const cells = (r: RichTable['rows'][number]) => `| ${r.map((c) => mdText(c.text.replace(/\n/g, ' '))).join(' | ')} |`;
    const [first, ...rest] = t.rows;
    return [cells(first!), `|${first!.map(() => ' --- ').join('|')}|`, ...rest.map(cells)];
}

export function regulationMd(name: string, commit: Commit, rows: DisplayArticle[], branding?: Branding): string {
    const out: string[] = [];
    if (branding?.orgName) out.push(`*${mdText(branding.orgName)}*`, '');
    out.push(`# ${mdText(name)}`, '', `> ${mdText(metaLine(commit))}  `, `> ${mdText(reasonLine(commit))}`, '');
    for (const a of rows) {
        const head = articleHead(a);
        const hist = a.inlineHistory ? ` *${mdText(a.inlineHistory)}*` : '';
        if (HEADING_TYPES.has(a.type)) {
            out.push(`${a.type === '절' ? '###' : '##'} ${mdText([head, a.body].filter(Boolean).join(' '))}${hist}`, '');
        } else {
            const pad = '&emsp;'.repeat(LEVEL[a.type] ?? 0);
            const lines = a.body ? a.body.split('\n') : [''];
            const first = a.type === '조' && head ? `**${mdText(head)}**${a.body ? ' ' : ''}${mdText(lines[0] ?? '')}` : mdText([head, lines[0]].filter(Boolean).join(' '));
            out.push(`${pad}${first}${lines.length === 1 ? hist : ''}  `);
            lines.slice(1).forEach((l, i) => out.push(`${pad}${mdText(l)}${i === lines.length - 2 ? hist : ''}  `));
            out.push('');
        }
        if (a.blockHistory) out.push(`*${mdText(a.blockHistory)}*`, '');
        const note = parseRichNote(a.note);
        if (note.ok) {
            if (note.value.plainNote) out.push(`> ${mdText(note.value.plainNote)}`, '');
            for (const [i, t] of note.value.tables.entries()) {
                out.push(`**[표 ${i + 1}${t.caption ? ' ' + mdText(t.caption) : ''}]**`, '', ...mdTable(t), '');
            }
        }
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function htmlText(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function htmlTable(t: RichTable, i: number): string {
    const rows = t.rows
        .map(
            (r) =>
                `<tr>${r
                    .map((c) => {
                        const tag = c.header ? 'th' : 'td';
                        const span = `${c.rowspan > 1 ? ` rowspan="${c.rowspan}"` : ''}${c.colspan > 1 ? ` colspan="${c.colspan}"` : ''}`;
                        return `<${tag}${span}>${htmlText(c.text).replace(/\n/g, '<br>')}</${tag}>`;
                    })
                    .join('')}</tr>`,
        )
        .join('');
    return `<p class="caption">[표 ${i + 1}${t.caption ? ' ' + htmlText(t.caption) : ''}]</p><table>${rows}</table>`;
}

export function regulationHtml(name: string, commit: Commit, rows: DisplayArticle[], branding?: Branding): string {
    const body: string[] = [];
    for (const a of rows) {
        const head = articleHead(a);
        const level = LEVEL[a.type] ?? 0;
        const hist = a.inlineHistory ? ` <span class="hist">${htmlText(a.inlineHistory)}</span>` : '';
        const text = htmlText(a.body).replace(/\n/g, '<br>');
        if (HEADING_TYPES.has(a.type)) {
            body.push(`<h2>${htmlText([head, a.body].filter(Boolean).join(' '))}${hist}</h2>`);
        } else {
            const h = head ? (a.type === '조' ? `<strong>${htmlText(head)}</strong>` : htmlText(head)) + (a.body ? ' ' : '') : '';
            body.push(`<p class="l${level}">${h}${text}${hist}</p>`);
        }
        if (a.blockHistory) body.push(`<p class="hist l${level}">${htmlText(a.blockHistory)}</p>`);
        const note = parseRichNote(a.note);
        if (note.ok) {
            if (note.value.plainNote) body.push(`<p class="note">${htmlText(note.value.plainNote).replace(/\n/g, '<br>')}</p>`);
            note.value.tables.forEach((t, i) => body.push(htmlTable(t, i)));
        }
    }
    const logo = branding?.logo ? (() => {
        const s = printSize(branding.logo, 40, 160);
        return `<img src="${branding.logo.dataUrl}" width="${s.width}" height="${s.height}" alt="${htmlText(branding.orgName)} 로고">`;
    })() : '';
    const header = branding?.orgName ? `<header>${logo}<span>${htmlText(branding.orgName)}</span></header>` : '';
    return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlText(name)} ${htmlText(commit.version)}</title>
<style>
body{font-family:'맑은 고딕','Malgun Gothic','Apple SD Gothic Neo',sans-serif;max-width:800px;margin:32px auto;padding:0 20px;color:#111;line-height:1.75}
header{display:flex;align-items:center;gap:12px;border-bottom:1px solid #bbb;padding-bottom:8px;margin-bottom:24px;font-weight:700}
h1{text-align:center;font-size:26px;margin:0 0 6px}
.meta{text-align:center;color:#555;font-size:14px;margin:0}
.reason{color:#555;font-size:14px;margin:4px 0 24px}
h2{font-size:18px;margin:24px 0 6px}
p{margin:4px 0}
.l1{padding-left:1.2em}.l2{padding-left:2.4em}.l3{padding-left:3.6em}
.hist{color:#1d4ed8;font-size:.92em}
.note{color:#555;font-size:.92em}
.caption{font-weight:700;margin-top:12px}
table{border-collapse:collapse;width:100%;margin:6px 0 12px;font-size:14px}
th,td{border:1px solid #999;padding:4px 8px;vertical-align:top}
th{background:#eef2f7}
@media print{body{margin:0;max-width:none}}
</style>
</head>
<body>
${header}<h1>${htmlText(name)}</h1>
<p class="meta">${htmlText(metaLine(commit))}</p>
<p class="reason">${htmlText(reasonLine(commit))}</p>
${body.join('\n')}
</body>
</html>
`;
}
