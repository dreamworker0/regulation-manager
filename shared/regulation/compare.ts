/**
 * 신구조문대비표 — 명세 01 §9.1 COMPARE-01, 출력 파일명 §9.2 EXPORT-01.
 *
 * - 기준(before): 확정본 또는 빈 상태(EMPTY). 대상(after): 확정본 또는 작업 초안(DRAFT)
 * - 변경을 조·부칙·별표 단위로 묶는다. 항·호·목만 바뀌어도 그 조 전체를 문맥으로 보여준다
 * - 장·절 자체의 신설·제목개정·삭제는 그 장·절 머리 줄만 따로 묶는다 — 예전에는 절이 상위 장 묶음으로 들어가
 *   "제1장" 라벨 아래 절 변경이 보였다(2026-11-15)
 * - 열: 현행 | 개정안 | 개정 내용 및 사유. 신설이면 현행 칸에 `(신설)`, 삭제면 개정안 칸에 `(삭제)`
 * - 들여쓰기: 항 1단계, 호 2단계, 목 3단계
 * - 비고·표만 바뀌어도 전후 내용이 양쪽 칸에 모두 나와야 한다(기존 구현의 "대비표 비고 누락" 회귀)
 * - 한 번에 변경 묶음 250개까지. 넘으면 조용히 자르지 않고 거부한다
 *
 * 입력은 정정이 적용된 조문 배열이다(applyCorrections 결과 또는 초안).
 */
import type { Article, MeaningField } from './types';
import { compareOrderId } from './hash';
import { diffArticles, type ArticleChange } from './diff';
import { imageFingerprint, parseRichNote } from './richNote';

export const MAX_COMPARE_GROUPS = 250;
export const MAX_COMPARE_REASON_CHARS = 4_000;

const GROUP_ROOT_TYPES = new Set(['장', '절', '조', '부칙', '별표']);
const INDENT: Record<string, number> = { 항: 1, 호: 2, 목: 3 };

export interface CompareLine {
    text: string;
    indent: number;
    articleId: string | null;
    /** 이 줄의 조문이 바뀌었는지 (강조 표시용) */
    changed: boolean;
}

export interface CompareGroup {
    rootId: string;
    /** 예: 제2조(운영 원칙) */
    label: string;
    before: CompareLine[];
    after: CompareLine[];
    changes: ArticleChange[];
    /** 예: 수정: ①(본문) / 신설: ③ */
    summary: string;
}

export interface CompareResult {
    groups: CompareGroup[];
    total: number;
}

const FIELD_LABEL: Record<MeaningField, string> = {
    type: '구분',
    number: '번호',
    title: '제목',
    body: '본문',
    note: '비고',
    parent: '상위 항목',
};

/** 리치 비고 → 읽을 수 있는 텍스트 줄. 표는 `[표 n 캡션]` 아래 `셀 | 셀`로 펼친다 */
export function noteToLines(note: string): string[] {
    const r = parseRichNote(note);
    if (!r.ok) return [note]; // 깨진 데이터도 숨기지 않고 원문 그대로 보여준다
    const lines: string[] = [];
    if (r.value.plainNote) lines.push(...r.value.plainNote.split('\n'));
    r.value.tables.forEach((t, i) => {
        lines.push(`[표 ${i + 1}${t.caption ? ' ' + t.caption : ''}]`);
        for (const row of t.rows) lines.push(row.map((c) => c.text.replace(/\n/g, ' ')).join(' | '));
    });
    // 그림은 데이터 대신 크기와 짧은 지문으로 — 그림을 바꾸면 대비표에 바뀐 줄로 나온다(2026-11-26)
    (r.value.images ?? []).forEach((g, i) => {
        lines.push(`[그림 ${i + 1}${g.caption ? ' ' + g.caption : ''}] ${g.width}×${g.height} #${imageFingerprint(g.data)}`);
    });
    return lines;
}

/** 조문 한 개 → 줄들 */
export function articleLines(a: Article, changed = false): CompareLine[] {
    const indent = INDENT[a.type] ?? 0;
    const head =
        a.type === '조'
            ? `${a.number}${a.title ? `(${a.title})` : ''}`
            : [a.number, a.title].filter(Boolean).join(' ');
    const bodyLines = a.body ? a.body.split('\n') : [];
    const lines: CompareLine[] = [];
    const first = [head, bodyLines[0] ?? ''].filter(Boolean).join(' ');
    lines.push({ text: first, indent, articleId: a.id, changed });
    for (const l of bodyLines.slice(1)) lines.push({ text: l, indent, articleId: a.id, changed });
    const note = noteToLines(a.note);
    if (note.length) {
        lines.push({ text: '[별지/비고]', indent, articleId: a.id, changed });
        for (const l of note) lines.push({ text: l, indent, articleId: a.id, changed });
    }
    return lines;
}

/** 묶음의 뿌리: 장·절·조·부칙·별표를 만날 때까지 올라간다. 없으면 가장 위 조문 */
function rootOf(a: Article, byId: Map<string, Article>): string {
    let cur = a;
    const guard = new Set<string>();
    while (!GROUP_ROOT_TYPES.has(cur.type) && cur.parent && byId.has(cur.parent) && !guard.has(cur.id)) {
        guard.add(cur.id);
        cur = byId.get(cur.parent)!;
    }
    return cur.id;
}

/**
 * 한 번 정렬하고 뿌리별로 미리 묶는다(2026-11-15) — 예전에는 묶음마다 전체 조문을 다시 정렬하고 뿌리를 다시 찾아
 * 변경이 많은 큰 규정에서 묶음 수 × 조문 수만큼 느렸다.
 */
function groupByRoot(rows: readonly Article[], byId: Map<string, Article>): Map<string, Article[]> {
    const out = new Map<string, Article[]>();
    for (const a of [...rows].sort(compareOrderId)) {
        const r = rootOf(a, byId);
        const list = out.get(r);
        if (list) list.push(a);
        else out.set(r, [a]);
    }
    return out;
}

function subtreeLines(grouped: Map<string, Article[]>, rootId: string, changedIds: Set<string>) {
    return (grouped.get(rootId) ?? []).flatMap((a) => articleLines(a, changedIds.has(a.id)));
}

function summarize(changes: readonly ArticleChange[]): string {
    const parts: string[] = [];
    for (const kind of ['신설', '수정', '삭제', '이동'] as const) {
        const items = changes
            .filter((c) => c.kind === kind)
            .map((c) => {
                const a = (c.after ?? c.before)!;
                const name = a.number || a.title || a.type;
                return kind === '수정' ? `${name}(${c.fields.map((f) => FIELD_LABEL[f]).join('·')})` : name;
            });
        if (items.length) parts.push(`${kind}: ${items.join(', ')}`);
    }
    return parts.join(' / ');
}

export function compareArticles(before: readonly Article[], after: readonly Article[]): CompareResult {
    const bById = new Map(before.map((a) => [a.id, a]));
    const aById = new Map(after.map((a) => [a.id, a]));
    const changes = diffArticles(before, after);
    const changedIds = new Set(changes.map((c) => c.articleId));

    const groups = new Map<string, ArticleChange[]>();
    const addTo = (root: string, c: ArticleChange) => {
        const list = groups.get(root) ?? [];
        if (!list.includes(c)) list.push(c);
        groups.set(root, list);
    };
    for (const c of changes) {
        if (c.before) addTo(rootOf(c.before, bById), c);
        if (c.after) addTo(rootOf(c.after, aById), c);
    }

    const bGrouped = groupByRoot(before, bById);
    const aGrouped = groupByRoot(after, aById);
    const result: CompareGroup[] = [];
    for (const [rootId, cs] of groups) {
        const b = subtreeLines(bGrouped, rootId, changedIds);
        const a = subtreeLines(aGrouped, rootId, changedIds);
        const root = aById.get(rootId) ?? bById.get(rootId)!;
        result.push({
            rootId,
            label: root.type === '조' ? `${root.number}${root.title ? `(${root.title})` : ''}` : [root.number, root.title].filter(Boolean).join(' '),
            before: b.length ? b : [{ text: '(신설)', indent: 0, articleId: null, changed: true }],
            after: a.length ? a : [{ text: '(삭제)', indent: 0, articleId: null, changed: true }],
            changes: cs,
            summary: summarize(cs),
        });
    }

    // 대상 쪽 순서, 삭제만 있는 묶음은 기준 쪽 순서를 따른다
    const sortedBefore = [...before].sort(compareOrderId);
    const beforePos = new Map(sortedBefore.map((a, i) => [a.id, i]));
    const orderOf = (g: CompareGroup) => {
        const a = aById.get(g.rootId);
        if (a) return [a.order, 0];
        return [deletedAnchorOrder(g.rootId, sortedBefore, beforePos, aById), 1];
    };
    result.sort((x, y) => {
        const ox = orderOf(x);
        const oy = orderOf(y);
        return ox[0]! - oy[0]! || ox[1]! - oy[1]!;
    });
    return { groups: result, total: result.length };
}

/** 삭제된 묶음은 기준본에서 바로 뒤에 있던, 대상에도 남은 조문 바로 앞에 둔다 */
function deletedAnchorOrder(id: string, sorted: readonly Article[], pos: Map<string, number>, aById: Map<string, Article>): number {
    const i = pos.get(id) ?? -1;
    for (let k = i + 1; k < sorted.length; k++) {
        const a = aById.get(sorted[k]!.id);
        if (a) return a.order - 0.5;
    }
    return Number.MAX_SAFE_INTEGER;
}

export interface CompareRequest {
    /** 기준 라벨 — 확정본이면 버전(v1.0), 빈 상태면 'EMPTY' */
    baseLabel: string;
    /** 대상 라벨 — 확정본이면 버전, 초안이면 'DRAFT' */
    targetLabel: string;
    isDraft: boolean;
    /** 사용자가 입력한 사유 */
    reason?: string;
    /** 대상 확정본의 개정사유 (사유 미입력 시 기본값) */
    targetCommitReason?: string;
}

export type ComparePrepared =
    | { ok: true; result: CompareResult; reason: string; warning: string | null }
    | { ok: false; code: 'TOO_MANY_GROUPS' | 'REASON_TOO_LONG' | 'NO_CHANGES'; message: string; total: number };

/** 출력 전 검사: 묶음 수 한도, 사유 길이, 사유 기본값, 초안 경고 */
export function prepareComparison(before: readonly Article[], after: readonly Article[], req: CompareRequest): ComparePrepared {
    const result = compareArticles(before, after);
    if (result.total === 0) {
        return { ok: false, code: 'NO_CHANGES', message: '두 버전 사이에 바뀐 조문이 없습니다.', total: 0 };
    }
    if (result.total > MAX_COMPARE_GROUPS) {
        return {
            ok: false,
            code: 'TOO_MANY_GROUPS',
            message: `변경된 조문 묶음이 ${result.total.toLocaleString('en-US')}개입니다. 한 번에 ${MAX_COMPARE_GROUPS}개까지 출력할 수 있으니 범위를 나누어 출력하세요.`,
            total: result.total,
        };
    }
    const input = (req.reason ?? '').trim();
    if (input.length > MAX_COMPARE_REASON_CHARS) {
        return {
            ok: false,
            code: 'REASON_TOO_LONG',
            message: `개정 사유는 ${MAX_COMPARE_REASON_CHARS.toLocaleString('en-US')}자 이하여야 합니다.`,
            total: result.total,
        };
    }
    const reason = input || (req.isDraft ? '' : (req.targetCommitReason ?? ''));
    const warning = req.isDraft ? '이 대비표는 작업 초안 기준이며, 승인·확정된 규정이 아닙니다.' : null;
    return { ok: true, result, reason, warning };
}

/** 파일명에 쓸 수 없는 문자를 `_`로 바꾼다 */
export function safeFileName(name: string): string {
    return name
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 150);
}

/** `{규정명}_확정본_{v1-3}_{시행일}` */
export function regulationFileName(regulationName: string, version: string, effective: string): string {
    return safeFileName(`${regulationName}_확정본_${version.replace(/\./g, '-')}_${effective}`);
}

/** `{규정명}_신구조문대비표_{기준}_대_{대상}_{yyyyMMdd_HHmm}` (Asia/Seoul) */
export function comparisonFileName(regulationName: string, baseLabel: string, targetLabel: string, now: Date = new Date()): string {
    const p = Object.fromEntries(
        new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Seoul',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
        })
            .formatToParts(now)
            .map((x) => [x.type, x.value]),
    );
    const stamp = `${p.year}${p.month}${p.day}_${p.hour}${p.minute}`;
    return safeFileName(`${regulationName}_신구조문대비표_${baseLabel}_대_${targetLabel}_${stamp}`);
}
