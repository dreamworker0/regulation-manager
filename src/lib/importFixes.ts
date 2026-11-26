/**
 * 가져오기 오류 바로 고치기(2026-11-26) — 분석 오류 줄 옆의 [고치기] 단추가 원문 칸의 그 줄만 바꾼다.
 * 기관 문의: "오류가 나면 원본을 어떤 형태로 다시 넣어야 하는지 모르겠다". 원인만 알리던 오류에 고치는 방법을 단추로 붙인다.
 *
 * - 원문 칸의 글만 바꾼다(서버·초안은 그대로). 화면이 바꾸기 전 글을 기억해 [되돌리기]를 둔다.
 * - 줄 번호는 분석기와 같은 기준(원문 칸 글을 '\n'으로 나눈 1부터의 번호).
 * - 고칠 수 없는 경우(줄이 없거나 모양이 다름)는 단추를 내지 않는다 — 엉뚱한 줄을 바꾸지 않게.
 */
import type { Article, ParseIssue } from '../../shared/regulation';

export interface ImportFix {
    key: 'join-prev' | 'delete-line' | 'add-title';
    label: string;
    /** 제목처럼 사람이 적어야 하는 값 — 있으면 화면이 입력 칸을 띄운다 */
    input?: { label: string; placeholder: string };
    /** 고친 원문. 고칠 수 없으면 null */
    apply: (text: string, input?: string) => string | null;
}

const ARTICLE_HEAD = /^(\s*제\s*\d+\s*조(?:\s*의\s*\d+)?)\s*/;

function prevNonEmpty(lines: readonly string[], i: number): number {
    for (let k = i - 1; k >= 0; k--) if (lines[k]!.trim()) return k;
    return -1;
}

/** 줄 i(0부터)를 앞 줄 끝에 이어 붙인다 */
export function joinWithPrevious(text: string, line: number): string | null {
    const lines = text.split('\n');
    const i = line - 1;
    const p = prevNonEmpty(lines, i);
    if (i < 0 || i >= lines.length || p < 0) return null;
    lines[p] = `${lines[p]!.trimEnd()} ${lines[i]!.trim()}`;
    lines.splice(p + 1, i - p); // 사이 빈 줄과 이 줄을 뺀다
    return lines.join('\n');
}

export function deleteLine(text: string, line: number): string | null {
    const lines = text.split('\n');
    if (line < 1 || line > lines.length) return null;
    lines.splice(line - 1, 1);
    return lines.join('\n');
}

/** "제3조 직원은…" → "제3조(제목) 직원은…" */
export function addArticleTitle(text: string, line: number, title: string): string | null {
    const t = title.trim().replace(/^\((.*)\)$/, '$1').trim();
    if (!t || /[()\n]/.test(t)) return null;
    const lines = text.split('\n');
    const cur = lines[line - 1];
    if (cur === undefined || !ARTICLE_HEAD.test(cur)) return null;
    lines[line - 1] = cur.replace(ARTICLE_HEAD, (_m, head: string) => `${head.trim()}(${t}) `).trimEnd();
    return lines.join('\n');
}

/**
 * 이 오류에 붙일 단추들. row는 오류가 가리키는 조문(분석 결과에서 articleId로 찾은 것),
 * lines는 분석한 원문을 '\n'으로 나눈 것 — 오류가 수천 개여도 원문(최대 30만 자)을 한 번만 나누게 받는다.
 */
export function fixesFor(issue: ParseIssue, row: Article | undefined, lines: readonly string[]): ImportFix[] {
    const line = issue.line;
    if (issue.level !== 'error' || !line) return [];
    if (line > lines.length) return [];
    const out: ImportFix[] = [];
    const del: ImportFix = { key: 'delete-line', label: '이 줄 지우기', apply: (t) => deleteLine(t, line) };

    if (issue.code === 'ORPHAN_ITEM' || issue.code === 'ORPHAN_PARAGRAPH' || issue.code === 'ORPHAN_SUBITEM' || issue.code === 'ORPHAN_SECTION') {
        // 목차·결재란·서식 안 번호, 또는 앞 문장이 줄바꿈으로 끊긴 것
        if (prevNonEmpty(lines, line - 1) >= 0) out.push({ key: 'join-prev', label: '앞 줄에 이어 붙이기', apply: (t) => joinWithPrevious(t, line) });
        out.push(del);
        return out;
    }
    if (issue.code === 'VALIDATION' && row) {
        if (row.type === '조' && !row.title.trim() && ARTICLE_HEAD.test(lines[line - 1] ?? '')) {
            out.push({
                key: 'add-title',
                label: '제목 넣기',
                input: { label: `${row.number} 제목`, placeholder: '예: 목적' },
                apply: (t, v) => addArticleTitle(t, line, v ?? ''),
            });
        }
        // 번호만 있는 항·호·목 — 다음 줄 글은 분석기가 이미 이어 붙이므로, 여기 오는 것은 바로 다음 줄도 번호인 빈 번호다
        if ((row.type === '항' || row.type === '호' || row.type === '목') && !row.body.trim()) out.push(del);
    }
    return out;
}
