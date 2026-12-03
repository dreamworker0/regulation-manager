/**
 * 가져오기 오류 바로 고치기(2026-11-26) — 분석 오류 줄 옆의 [고치기] 단추가 원문 칸의 그 줄만 바꾼다.
 * 기관 문의: "오류가 나면 원본을 어떤 형태로 다시 넣어야 하는지 모르겠다". 원인만 알리던 오류에 고치는 방법을 단추로 붙인다.
 *
 * - 원문 칸의 글만 바꾼다(서버·초안은 그대로). 화면이 바꾸기 전 글을 기억해 [되돌리기]를 둔다.
 * - 줄 번호는 분석기와 같은 기준(원문 칸 글을 '\n'으로 나눈 1부터의 번호).
 * - 고칠 수 없는 경우(줄이 없거나 모양이 다름)는 단추를 내지 않는다 — 엉뚱한 줄을 바꾸지 않게.
 */
import type { Article, ParseIssue, ParseResult } from '../../shared/regulation';
import { CIRC, GA, planBulkFixes, readNumber, type BulkChange, type BulkFixGroup, type Style } from './bulkFixes';

export interface ImportFix {
    key: 'join-prev' | 'delete-line' | 'add-title' | 'continue-numbers';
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

/** 번호 모양은 그대로 두고 값만 바꾼 머리 — 범위를 넘으면(⑳·하 다음) null */
function formatNumber(style: Style, n: number): string | null {
    switch (style) {
        case 'circ':
            return n <= CIRC.length ? CIRC[n - 1]! : null;
        case 'pnum':
            return `(${n})`;
        case 'dot':
            return `${n}.`;
        case 'rpar':
            return `${n})`;
        case 'gadot':
            return n <= GA.length ? `${GA[n - 1]!}.` : null;
        case 'garpar':
            return n <= GA.length ? `${GA[n - 1]!})` : null;
    }
}

/** 줄 머리의 번호(앞 공백 포함) — readNumber와 같은 모양 */
const HEAD: Record<Style, RegExp> = {
    circ: /^(\s*)[①-⑳]/,
    pnum: /^(\s*)\(\d{1,2}\)/,
    dot: /^(\s*)\d{1,2}\s*[.．](?!\d)/,
    rpar: /^(\s*)\d{1,2}\s*\)/,
    gadot: /^(\s*)[가나다라마바사아자차카타파하]\s*\./,
    garpar: /^(\s*)[가나다라마바사아자차카타파하]\s*\)/,
};

export interface NumberChange {
    /** 1부터의 원문 줄 번호 */
    line: number;
    before: string;
    after: string;
    from: string;
    to: string;
}

/**
 * 같은 번호가 두 번(2026-12-03) — 실제 규정집에서 마지막까지 남은 오류는 "①②③ … ①②"처럼 한 조 안에서
 * 번호를 다시 1부터 매긴 경우였다(소제목 아래 목록, 절차도 뒤 두 번째 설명 등). 다시 시작한 줄부터
 * 다음에 또 다시 시작하기 전까지를 앞 번호에 이어 매긴다(①② → ④⑤). 번호 모양(①·(1)·1.·1)·가.·가))은 줄마다 그대로.
 *
 * - 항·호·목만 — 조 번호를 바꾸면 본문의 '제n조' 인용이 어긋나므로 사람이 고친다.
 * - 한 줄에 조문이 둘 이상이면(줄 안에서 나뉜 항 등) 엉뚱한 번호를 바꿀 수 있어 내지 않는다.
 * - 줄의 번호가 분석 결과와 다르거나, 바꿀 번호가 ⑳·하를 넘으면 내지 않는다.
 */
export function planContinueNumbering(lines: readonly string[], rows: readonly Article[], lineOf: Readonly<Record<string, number>>, dupId: string): NumberChange[] | null {
    const d = rows.find((a) => a.id === dupId);
    if (!d || (d.type !== '항' && d.type !== '호' && d.type !== '목')) return null;
    const sibs = rows.filter((a) => a.parent === d.parent && a.type === d.type);
    const i = sibs.indexOf(d);
    if (i <= 0) return null;
    const perLine = new Map<number, number>();
    for (const a of rows) {
        const l = lineOf[a.id];
        if (l) perLine.set(l, (perLine.get(l) ?? 0) + 1);
    }
    const read = (a: Article) => {
        const l = lineOf[a.id];
        const text = l ? lines[l - 1] : undefined;
        if (!l || text === undefined || perLine.get(l) !== 1) return null;
        const num = readNumber(text);
        return num ? { l, text, num } : null;
    };
    let prevMax = 0;
    for (const a of sibs.slice(0, i)) {
        const r = read(a);
        if (!r) return null;
        prevMax = Math.max(prevMax, r.num.n);
    }
    const first = read(d);
    if (!first || first.num.n > prevMax) return null;
    const offset = prevMax - first.num.n + 1;
    const out: NumberChange[] = [];
    let last = 0;
    for (const a of sibs.slice(i)) {
        const r = read(a);
        if (!r) return null;
        if (out.length && r.num.n <= last) break; // 또 다시 시작 — 그 줄은 다음 오류에서
        last = r.num.n;
        const to = formatNumber(r.num.style, r.num.n + offset);
        const head = r.text.match(HEAD[r.num.style]);
        if (!to || !head) return null;
        out.push({
            line: r.l,
            before: r.text,
            after: `${head[1]}${to}${r.text.slice(head[0].length)}`,
            from: head[0].trim(),
            to,
        });
    }
    return out.length ? out : null;
}

export function applyNumberChanges(text: string, changes: readonly NumberChange[]): string | null {
    const lines = text.split('\n');
    for (const c of changes) {
        if (lines[c.line - 1] !== c.before) return null;
        lines[c.line - 1] = c.after;
    }
    return lines.join('\n');
}

const errorCount = (r: ParseResult) => r.issues.filter((i) => i.level === 'error').length;

export interface AllFixPlan {
    text: string;
    /** 고친 원문을 다시 분석한 결과 */
    parsed: ParseResult;
    groups: BulkFixGroup[];
    before: number;
    after: number;
    /** 바뀌는 줄 수 */
    lines: number;
}

/** 번호 이어 매기기를 되풀이하는 최대 횟수 — 한 번마다 원문 전체를 다시 분석하므로 끝없이 돌지 않게 */
const MAX_CONTINUE = 20;

/**
 * 한 번에 고치기 + 번호 이어 매기기(2026-12-04) — 가져오기 화면의 [한 번에 고치기]와 규정집 나누기의 자동 고치기가 함께 쓴다.
 * 사용자 결정(12-04 "넣어줘요"): 나눌 때도 ①부터 다시 매긴 번호를 앞 번호에 이어 매겨, 처음 쓰는 사람이 규정마다
 * 단추를 다시 누르지 않게 한다. 바뀌는 줄은 '고칠 줄 보기'·'바뀌는 줄 미리 보기'에서 그대로 보인다.
 *
 * 1. planBulkFixes(번호 단계 맞추기·조 없는 지침을 조로·끝 참고 글을 별표로) — 오류가 줄 때만 받아들인다
 * 2. 남은 '같은 번호가 두 번' 오류마다 planContinueNumbering — 오류가 줄 때만, 한 번에 한 구간씩 되풀이
 * 오류가 처음보다 줄지 않으면 null.
 */
export function planAllFixes(text: string, parse: (t: string) => ParseResult, first?: ParseResult): AllFixPlan | null {
    const orig = first ?? parse(text);
    const before = errorCount(orig);
    if (!before) return null;
    let cur = text;
    let parsed = orig;
    const groups: BulkFixGroup[] = [];

    const bulk = planBulkFixes(cur, parsed.issues);
    if (bulk) {
        const p = parse(bulk.text);
        if (errorCount(p) < before) {
            cur = bulk.text;
            parsed = p;
            groups.push(...bulk.groups);
        }
    }

    const numbered: BulkChange[] = [];
    for (let n = 0; n < MAX_CONTINUE; n++) {
        const lines = cur.split('\n');
        let moved = false;
        for (const issue of parsed.issues) {
            if (issue.level !== 'error' || issue.code !== 'DUPLICATE_PATH' || !issue.articleId) continue;
            const changes = planContinueNumbering(lines, parsed.rows, parsed.lineOf, issue.articleId);
            const next = changes && applyNumberChanges(cur, changes);
            if (!changes || !next) continue;
            const p = parse(next);
            if (errorCount(p) >= errorCount(parsed)) continue;
            cur = next;
            parsed = p;
            for (const c of changes) numbered.push({ line: c.line, before: c.before.trim(), after: c.after.trim() });
            moved = true;
            break;
        }
        if (!moved) break;
    }
    if (numbered.length) {
        groups.push({ kind: 'continue-numbers', label: `중간에 ①·1.·가.부터 다시 매긴 번호 ${numbered.length}줄을 앞 번호에 이어 매깁니다(예: ①② → ④⑤)`, changes: numbered });
    }

    const after = errorCount(parsed);
    if (!groups.length || after >= before) return null;
    return { text: cur, parsed, groups, before, after, lines: groups.reduce((s, g) => s + g.changes.length, 0) };
}

/**
 * 이 오류에 붙일 단추들. row는 오류가 가리키는 조문(분석 결과에서 articleId로 찾은 것),
 * lines는 분석한 원문을 '\n'으로 나눈 것 — 오류가 수천 개여도 원문(최대 30만 자)을 한 번만 나누게 받는다.
 * parsed는 같은 번호 오류에서 형제 번호를 찾을 때 쓴다(없으면 그 단추를 내지 않는다).
 */
export function fixesFor(issue: ParseIssue, row: Article | undefined, lines: readonly string[], parsed?: { rows: readonly Article[]; lineOf: Readonly<Record<string, number>> }): ImportFix[] {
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
    if (issue.code === 'DUPLICATE_PATH' && row && parsed) {
        const changes = planContinueNumbering(lines, parsed.rows, parsed.lineOf, row.id);
        if (changes) {
            const more = changes.length > 1 ? ` 외 ${changes.length - 1}줄` : '';
            out.push({ key: 'continue-numbers', label: `번호 이어 매기기 (${changes[0]!.from}→${changes[0]!.to}${more})`, apply: (t) => applyNumberChanges(t, changes) });
        }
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
