/**
 * AI 번호 단계 정리 — 웹 쪽 규칙(2026-12-04, 사용자 결정 "규칙 먼저, AI는 마지막 단계").
 *
 * 1. aiLevelBlocks: 규칙으로 고치고도 남은 오류가 있는 조(조가 없으면 그 근처)만 골라 서버에 보낼 줄 묶음을 만든다.
 *    원문 전체가 아니라 오류가 난 곳만 보낸다 — 외부로 나가는 글을 줄인다.
 * 2. 서버(suggestImportLevels)가 번호 줄마다 AI가 고른 단계(조·항·호·목·글)만 돌려준다.
 * 3. planAiLevels: 고른 단계대로 번호 표시만 바꾸고(글자는 그대로), 규칙(planAllFixes — 번호 이어 매기기 등)을 한 번 더 돌린다.
 *    다시 분석해서 오류가 줄 때만 제안한다. 줄지 않으면 null — AI가 틀려도 원문은 그대로다.
 */
import type { ParseResult } from '../../shared/regulation';
import { isBareTitle } from '../../shared/regulation';
import { AI_LEVELS_MAX_BLOCK_LINES, AI_LEVELS_MAX_BLOCKS, AI_LEVELS_MAX_CHARS, type AiLevelAnswer, type AiLevelBlock } from '../../shared/ai/importLevels';
import { articleSegments, CIRC, GA, isBoundary, readNumber, type BulkChange, type BulkFixGroup } from './bulkFixes';
import { joinWithPrevious, planAllFixes } from './importFixes';

const errorCount = (r: ParseResult) => r.issues.filter((i) => i.level === 'error').length;

/** 보낼 묶음과 그 글자 수 — 너무 많으면 앞에서부터 한도까지만(cut=true) */
export function aiLevelBlocks(text: string, parsed: ParseResult): { blocks: AiLevelBlock[]; chars: number; cut: boolean } {
    const lines = text.split('\n');
    const segs = articleSegments(lines);
    const ranges: [number, number][] = [];
    for (const issue of parsed.issues) {
        if (issue.level !== 'error' || !issue.line) continue;
        const i = issue.line - 1;
        const seg = segs.find((s) => s.head <= i && i <= s.end);
        let from: number;
        let to: number;
        if (seg) {
            from = seg.head;
            to = seg.end;
        } else {
            // 조 밖(조가 없는 지침 등) — 앞뒤 경계 줄(장·조·부칙·별표) 사이
            from = i;
            while (from > 0 && !isBoundary(lines[from - 1]!.trim())) from--;
            to = i;
            while (to < lines.length - 1 && !isBoundary(lines[to + 1]!.trim())) to++;
        }
        if (to - from + 1 > AI_LEVELS_MAX_BLOCK_LINES) {
            const half = Math.floor(AI_LEVELS_MAX_BLOCK_LINES / 2);
            from = Math.max(from, i - half);
            to = Math.min(to, from + AI_LEVELS_MAX_BLOCK_LINES - 1);
        }
        ranges.push([from, to]);
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const r of ranges) {
        const last = merged.at(-1);
        if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
        else merged.push([...r]);
    }
    const blocks: AiLevelBlock[] = [];
    let chars = 0;
    let cut = false;
    for (const [from, to] of merged) {
        const block = { lines: lines.slice(from, to + 1).map((t, k) => ({ line: from + k + 1, text: t })).filter((l) => l.text.trim()) };
        const size = block.lines.reduce((n, l) => n + l.text.length + 1, 0);
        if (blocks.length >= AI_LEVELS_MAX_BLOCKS || chars + size > AI_LEVELS_MAX_CHARS) {
            cut = true;
            break;
        }
        blocks.push(block);
        chars += size;
    }
    return { blocks, chars, cut };
}

/** 고른 단계대로 바꾼 줄(번호 표시만). 바꿀 수 없으면 null */
function relabel(line: string, level: AiLevelAnswer['level']): string | null {
    const num = readNumber(line);
    if (!num) return null;
    const { n, rest } = num;
    switch (level) {
        case '항':
            return n <= CIRC.length ? `${CIRC[n - 1]} ${rest}`.trimEnd() : null;
        case '호':
            return `${n}. ${rest}`.trimEnd();
        case '목':
            return n <= GA.length ? `${GA[n - 1]}. ${rest}`.trimEnd() : null;
        case '조': {
            // 조 제목에는 괄호를 넣을 수 없다 — 괄호 안 덧말은 뺀다(lib/bulkFixes 조 없는 지침과 같은 방식)
            if (!isBareTitle(rest)) return null;
            const title = rest.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
            return title ? `제${n}조(${title})` : null;
        }
        case '글':
            return null; // 앞 줄에 이어 붙인다(아래)
    }
}

export interface AiLevelPlan {
    text: string;
    parsed: ParseResult;
    groups: BulkFixGroup[];
    before: number;
    after: number;
    lines: number;
}

/**
 * AI가 고른 단계를 원문에 적용한 제안. 오류가 줄지 않으면 null.
 * 지금 단계와 같은 줄은 건드리지 않는다. '글'은 앞 줄에 이어 붙인다(줄이 줄어드니 맨 끝에, 아래 줄부터).
 */
export function planAiLevels(text: string, answers: readonly AiLevelAnswer[], parse: (t: string) => ParseResult, current?: ParseResult): AiLevelPlan | null {
    const orig = current ?? parse(text);
    const before = errorCount(orig);
    if (!before || !answers.length) return null;
    const lines = text.split('\n');
    const changes: BulkChange[] = [];
    const joins: number[] = [];
    const seen = new Set<number>();
    for (const a of answers) {
        const i = a.line - 1;
        if (seen.has(i) || i < 0 || i >= lines.length) continue;
        seen.add(i);
        const cur = lines[i]!;
        if (a.level === '글') {
            if (readNumber(cur)) joins.push(a.line);
            continue;
        }
        const next = relabel(cur, a.level);
        if (next === null || next === cur.trim()) continue;
        changes.push({ line: a.line, before: cur.trim(), after: next });
        lines[i] = next;
    }
    let out = lines.join('\n');
    for (const line of joins.sort((x, y) => y - x)) {
        const joined = joinWithPrevious(out, line);
        if (joined === null) continue;
        changes.push({ line, before: text.split('\n')[line - 1]!.trim(), after: '(앞 줄에 이어 붙임 — 번호가 아니라 글로 둡니다)' });
        out = joined;
    }
    if (!changes.length) return null;
    changes.sort((x, y) => x.line - y.line);

    let parsed = parse(out);
    const groups: BulkFixGroup[] = [{ kind: 'ai-levels', label: `AI가 고른 번호 단계(조·항·호·목)로 ${changes.length}줄의 번호 표시를 바꿉니다 — 글자는 그대로입니다`, changes }];
    // 단계를 바로잡은 뒤 규칙이 할 일(①부터 다시 매긴 번호 이어 매기기 등)이 생기면 함께
    const more = planAllFixes(out, parse, parsed);
    if (more) {
        out = more.text;
        parsed = more.parsed;
        groups.push(...more.groups);
    }
    const after = errorCount(parsed);
    if (after >= before) return null;
    return { text: out, parsed, groups, before, after, lines: groups.reduce((n, g) => n + g.changes.length, 0) };
}
