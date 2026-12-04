/**
 * 가져오기 오류 한 번에 고치기(2026-12-03) — 줄마다 [고치기]를 누르기엔 너무 많은, 원문 형식에서 생기는 오류를 묶어서 고친다.
 * 실제 규정집(규정 10개)을 넣어 보니 남은 오류 58건이 거의 다음 세 모양이었다:
 *
 * 1. 번호 단계가 뒤바뀐 조 — 조 아래에 "1." 다음 "①"을 쓰거나("1. … ① … ② … 2. … ① …"),
 *    "1)·(1)·가." 같은 문서식 번호를 쓴 조. 분석기는 ①을 항으로 보므로 ①이 다시 나오면 "같은 번호가 두 번" 오류가 난다.
 *    → 그 조 안에서 번호 모양이 처음 나온 순서대로 항(①)·호(1.)·목(가.)으로 다시 붙인다(번호 값은 그대로).
 * 2. 조 없이 "1. 목적 / 2. 적용범위"처럼 쓴 지침 — 조가 하나도 없어 모든 번호가 부모 없는 호·항이 된다.
 *    → 짧은 제목인 맨 윗단 번호를 "제1조(목적)"으로 바꾼다. 그 아래에서 1부터 다시 세는 번호(하위 목록)는 그대로 둔다.
 * 3. 마지막 조 뒤에 이어 붙인 참고 글 — "1. 노인권리 / 1) … / ① …"처럼 단계가 3개를 넘어 조로 정리할 수 없는 글.
 *    → 그 글 앞에 "[별표 n] 참고 자료" 줄을 넣어 별표로 옮긴다(별표 안의 번호 줄은 본문 글이 된다).
 *
 * - 원문 칸의 글만 바꾼다(lib/importFixes와 같은 방식, 화면이 [되돌리기]를 둔다).
 * - 오류가 있는 조만 손댄다 — 경고만 있는 조는 지금 모양대로 둔다.
 * - 줄 번호는 분석기와 같은 기준(1부터). 1·2번은 줄 수를 바꾸지 않고, 3번(줄 넣기)만 맨 마지막에 한다.
 */
import { isBareTitle, undecorateHeading, type ParseIssue } from '../../shared/regulation';

export type Style = 'circ' | 'pnum' | 'dot' | 'rpar' | 'gadot' | 'garpar';

export const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
export const GA = '가나다라마바사아자차카타파하';

const STYLE_RE: [Style, RegExp][] = [
    ['circ', /^([①-⑳])\s*(.*)$/],
    ['pnum', /^\((\d{1,2})\)\s*(.*)$/],
    ['dot', /^(\d{1,2})\s*[.．](?!\d)\s*(.*)$/],
    ['rpar', /^(\d{1,2})\s*\)\s*(.*)$/],
    ['gadot', /^([가나다라마바사아자차카타파하])\s*\.\s*(.*)$/],
    ['garpar', /^([가나다라마바사아자차카타파하])\s*\)\s*(.*)$/],
];
/** 번호 모양 → 분석기가 보는 단계(0 항, 1 호, 2 목) */
const LEVEL: Record<Style, number> = { circ: 0, pnum: 0, dot: 1, rpar: 1, gadot: 2, garpar: 2 };
/** 가지 번호(1의2.) — 다시 붙이면 뜻이 바뀔 수 있어 그 조는 손대지 않는다 */
const BRANCH = /^\d+\s*의\s*\d+\s*[.)．]/;

const ARTICLE = /^제\s*(\d+)\s*조(?:\s*의\s*\d+)?(?=\s|\(|【|\[|$)/;
const CHAPTER = /^제\s*\d+\s*[장절](?![가-힣])/;
const SUPPLEMENT = /^부\s*칙(?![가-힣])/;
const ANNEX_FORM = /^[<[]?\s*(?:별표|별지)(?:\s*(?:제\s*)?\d|\s*[\]>]|\s*서식)/;
const ANNEX_NO = /^[<[]?\s*별표\s*(\d+)/;

/** 조가 끝나는 줄(다른 조·장·절·부칙·별표·별지) */
export function isBoundary(t: string): boolean {
    const u = undecorateHeading(t);
    return ARTICLE.test(u) || CHAPTER.test(u) || SUPPLEMENT.test(u) || ANNEX_FORM.test(u);
}

export interface Numbered {
    style: Style;
    n: number;
    rest: string;
}

export function readNumber(line: string): Numbered | null {
    const t = line.trim();
    for (const [style, re] of STYLE_RE) {
        const m = t.match(re);
        if (!m) continue;
        const raw = m[1]!;
        const n = style === 'circ' ? CIRC.indexOf(raw) + 1 : style === 'gadot' || style === 'garpar' ? GA.indexOf(raw) + 1 : Number(raw);
        return n > 0 ? { style, n, rest: m[2]!.trim() } : null;
    }
    return null;
}

function marker(level: number, n: number): string | null {
    if (level === 0) return n <= CIRC.length ? CIRC[n - 1]! : null;
    if (level === 1) return `${n}.`;
    return n <= GA.length ? `${GA[n - 1]!}.` : null;
}

export interface BulkChange {
    /** 원문 줄 번호(1부터). 넣는 줄이면 그 앞에 들어간다 */
    line: number;
    /** 넣는 줄이면 null */
    before: string | null;
    after: string;
}

export interface BulkFixGroup {
    kind: 'renumber' | 'list-to-articles' | 'tail-to-annex' | 'continue-numbers' | 'ai-levels';
    label: string;
    changes: BulkChange[];
}

export interface BulkFixPlan {
    text: string;
    groups: BulkFixGroup[];
}

/** 한 번에 고치기로 다루는 오류 — 번호 단계 때문에 생기는 것만 */
const RELEVANT = new Set<ParseIssue['code']>(['DUPLICATE_PATH', 'ORPHAN_PARAGRAPH', 'ORPHAN_ITEM', 'ORPHAN_SUBITEM']);

export interface Segment {
    /** 조 줄(0부터) */
    head: number;
    /** 조 안 마지막 줄(0부터, 포함) */
    end: number;
    label: string;
}

export function articleSegments(lines: readonly string[]): Segment[] {
    const out: Segment[] = [];
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i]!.trim();
        const m = undecorateHeading(t).match(ARTICLE);
        if (!m) continue;
        let end = i;
        for (let k = i + 1; k < lines.length && !isBoundary(lines[k]!.trim()); k++) end = k;
        out.push({ head: i, end, label: `제${m[1]}조` });
    }
    return out;
}

/** 2번: 조 없이 쓴 지침의 맨 윗단 "N. 제목"을 조로. 바꾼 줄(0부터) → 새 줄 */
function listToArticles(lines: readonly string[]): Map<number, string> | null {
    if (lines.some((l) => ARTICLE.test(undecorateHeading(l.trim())))) return null;
    const out = new Map<number, string>();
    let top = 1;
    let child: number | null = null;
    for (let i = 0; i < lines.length; i++) {
        const num = readNumber(lines[i]!);
        if (!num || num.style !== 'dot') continue;
        if (child !== null && num.n === child) {
            child++;
            continue;
        }
        if (num.n === top && isBareTitle(num.rest)) {
            // 조 제목에는 괄호를 넣을 수 없다(검증 규칙) — 괄호 안 덧말은 뺀다
            const title = num.rest.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
            if (!title) return null;
            out.set(i, `제${num.n}조(${title})`);
            top++;
            child = null;
            continue;
        }
        if (num.n === 1) child = 2;
    }
    return out.size >= 2 ? out : null;
}

/** 1번: 한 조 안의 번호를 처음 나온 모양 순서대로 항·호·목으로. 바꿀 줄(0부터) → 새 줄, 못 하면 null */
function renumberSegment(lines: readonly string[], seg: Segment): Map<number, string> | null {
    const order: Style[] = [];
    const found: [number, Numbered][] = [];
    for (let i = seg.head + 1; i <= seg.end; i++) {
        const t = lines[i]!.trim();
        if (BRANCH.test(t)) return null;
        const num = readNumber(t);
        if (!num) continue;
        if (!order.includes(num.style)) order.push(num.style);
        found.push([i, num]);
    }
    if (order.length < 2 || order.length > 3) return null;
    if (order.every((s, k) => LEVEL[s] === k)) return null; // 이미 항·호·목 순서
    const out = new Map<number, string>();
    for (const [i, num] of found) {
        const level = order.indexOf(num.style);
        const mk = marker(level, num.n);
        if (!mk) return null;
        const next = num.rest ? `${mk} ${num.rest}` : mk;
        if (next !== lines[i]!.trim()) out.set(i, next);
    }
    return out.size ? out : null;
}

/**
 * 고칠 수 있는 곳을 찾아 고친 원문과 바뀌는 줄을 돌려준다. 없으면 null.
 * issues는 text를 분석한 결과 — 오류가 있는 조만 고친다.
 */
export function planBulkFixes(text: string, issues: readonly ParseIssue[]): BulkFixPlan | null {
    const errorLines = issues.filter((i) => i.level === 'error' && i.line && RELEVANT.has(i.code)).map((i) => i.line! - 1);
    if (!errorLines.length) return null;
    const original = text.split('\n');
    const lines = [...original];
    const groups: BulkFixGroup[] = [];

    // 2번 먼저 — 조가 생겨야 1번이 조 단위로 볼 수 있다(줄 수는 그대로라 오류 줄 번호가 맞는다)
    const listFix = listToArticles(lines);
    if (listFix) {
        const changes: BulkChange[] = [];
        for (const [i, next] of listFix) {
            changes.push({ line: i + 1, before: lines[i]!.trim(), after: next });
            lines[i] = next;
        }
        groups.push({ kind: 'list-to-articles', label: `조 없이 "1. 제목"으로 쓴 머리 번호 ${changes.length}개를 조로 바꿉니다`, changes });
    }

    const segments = articleSegments(lines);
    const hasError = (s: Segment) => errorLines.some((l) => l > s.head && l <= s.end);
    const renumbered = new Set<number>();
    const renumberChanges: BulkChange[] = [];
    const renumberLabels: string[] = [];
    for (const seg of segments) {
        if (!hasError(seg)) continue;
        const fix = renumberSegment(lines, seg);
        if (!fix) continue;
        renumbered.add(seg.head);
        renumberLabels.push(seg.label);
        for (const [i, next] of fix) {
            renumberChanges.push({ line: i + 1, before: original[i]!.trim(), after: next });
            lines[i] = next;
        }
    }
    if (renumberChanges.length) {
        const names = renumberLabels.length > 4 ? `${renumberLabels.slice(0, 4).join('·')} 외 ${renumberLabels.length - 4}개` : renumberLabels.join('·');
        groups.push({ kind: 'renumber', label: `${names}의 번호 단계를 항(①)·호(1.)·목(가.) 순서로 맞춥니다`, changes: renumberChanges });
    }

    // 3번 — 마지막 조 뒤에 이어 붙은 참고 글을 별표로(줄을 넣으므로 맨 마지막).
    // 그 글의 번호 모양이 4가지 이상(항·호·목 세 단계로 못 맞춤)일 때만 — 조 안 하위 목록을 별표로 빼지 않게
    const tailStyles = (from: number, to: number) => new Set(lines.slice(from, to + 1).map((l) => readNumber(l)?.style).filter(Boolean)).size;
    const last = segments[segments.length - 1];
    if (last && !renumbered.has(last.head) && hasError(last) && last.end === lines.length - 1) {
        const firstError = Math.min(...errorLines.filter((l) => l > last.head && l <= last.end));
        let sawNumber = false;
        for (let i = last.head + 1; i <= firstError; i++) {
            const num = readNumber(lines[i]!);
            if (!num) continue;
            if (sawNumber && num.style === 'dot' && num.n === 1 && isBareTitle(num.rest) && tailStyles(i, last.end) > 3) {
                const annexNo = 1 + Math.max(0, ...lines.map((l) => Number(l.trim().match(ANNEX_NO)?.[1] ?? 0)));
                const head = `[별표 ${annexNo}] 참고 자료`;
                lines.splice(i, 0, head);
                groups.push({
                    kind: 'tail-to-annex',
                    label: `${last.label} 뒤 ${i + 1}행부터 이어 붙은 참고 글을 별표 ${annexNo}로 옮깁니다(별표 이름은 나중에 바꿀 수 있습니다)`,
                    changes: [{ line: i + 1, before: null, after: head }],
                });
                break;
            }
            sawNumber = true;
        }
    }

    return groups.length ? { text: lines.join('\n'), groups } : null;
}
