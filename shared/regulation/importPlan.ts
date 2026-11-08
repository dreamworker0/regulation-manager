/**
 * 가져오기 계획·반영 검증 — 명세 01 §6.4 IMPORT-03 (원본 `_buildImportPlan_`).
 *
 * 파서가 만든 조문(임시 ID)을 현재 초안에 어떻게 합칠지 계산한다. 저장하지 않는다.
 * 웹은 미리보기에, 서버는 반영 직전 재계산·대조(verifyImportPlan)에 같은 함수를 쓴다(TX-05).
 *
 * ## 핵심 규칙
 * - 경로(`유형:번호/…`)가 같으면 같은 조문 → **기존 조항ID 재사용**. 다시 가져와도 이력이 끊기지 않는다(CORE-02)
 * - 새 조문 ID = `N-` + SHA-256(UTF-8 `"{draftHash}|{경로}"`) 앞 18자리 → 같은 입력·같은 초안이면 같은 ID
 * - MERGE: 입력에 있는 조문만 갱신, 나머지 초안 유지
 * - REPLACE_SCOPED: 입력에 들어온 조·부칙·별표 아래에서, 이번 입력에 없는 기존 하위 항목을 삭제
 * - 부분 입력(장 없이 조만 등)은 붙일 위치(anchorId)를 지정해야 한다. 서로 다른 장 아래 같은 번호를
 *   추측해서 합치지 않는다(T27)
 *
 * ## 비고 병합
 * 텍스트 가져오기는 비고를 표현하지 못한다. 그래서 입력에 표·일반 비고가 없으면 **기존 것을 유지**하고,
 * 원문 연혁은 기존 + 입력을 합친 뒤 중복을 없앤다. (원본은 입력 비고로 덮어써서, 텍스트를 다시
 * 가져오면 HTML로 붙인 별지 표와 관리자가 적은 비고가 사라졌다.)
 *
 * ## 기존 Sites 구현과의 호환
 * 원본·Sites 구현은 새 ID 해시 입력을 JSON 문자열로 감쌌다(`sha256('"' + draftHash + '|' + path + '"')`).
 * 이 구현은 명세대로 감싸지 않는다. 새 ID는 가져오기 시점에만 만들어지고 저장된 ID를 다시 계산하지 않으므로,
 * 기존 데이터를 옮겨 와도 문제가 없다. 다만 같은 원문·같은 초안으로 두 시스템이 만든 새 ID는 서로 다르다.
 */
import type { Article } from './types';
import { canonicalRows, hashArticles, sha256Hex } from './hash';
import { buildPaths, pathSegment } from './paths';
import { normalizeArticles } from './normalize';
import { validateArticles } from './validate';
import { diffArticles, type ChangeKind } from './diff';
import { parseRichNote, serializeRichNote } from './richNote';
import { RegulationValidationError } from './errors';
import type { MeaningField } from './types';

export type ImportMode = 'MERGE' | 'REPLACE_SCOPED';
export const IMPORT_MODES: readonly ImportMode[] = ['MERGE', 'REPLACE_SCOPED'];

export interface ImportPlanInput {
    /** 규정 식별자 — planHash에 넣어 다른 규정에 계획을 재사용하지 못하게 한다 */
    regulationId?: string;
    /** 현재 초안 */
    base: readonly Article[];
    /** 파서 결과(임시 ID) */
    incoming: readonly Article[];
    mode: ImportMode;
    /** 부분 입력을 붙일 기존 조문 ID. 입력의 최상위 조문들이 이 조문의 하위로 들어간다 */
    anchorId?: string;
}

export interface PlanIssue {
    level: 'error' | 'warning';
    code:
        | 'INVALID_MODE'
        | 'INVALID_INCOMING'
        | 'ANCHOR_NOT_FOUND'
        | 'CONTEXT_REQUIRED'
        | 'DUPLICATE_PATH'
        | 'REPLACE_DELETES'
        | 'VALIDATION';
    message: string;
    articleId?: string;
    path?: string;
}

export type PlanStatus = ChangeKind | '동일';

export interface PlanItem {
    articleId: string;
    status: PlanStatus;
    path: string;
    before: Article | null;
    after: Article | null;
    fields: MeaningField[];
}

export interface ImportPlan {
    ok: boolean;
    issues: PlanIssue[];
    mode: ImportMode;
    draftHash: string;
    planHash: string;
    /** 반영 후 초안 전체 (정렬 완료) */
    rows: Article[];
    items: PlanItem[];
    summary: { added: number; modified: number; deleted: number; moved: number; unchanged: number };
    scope: { anchorId: string; anchorPath: string; roots: string[] };
    /** 파서 임시 ID → 결과 ID */
    idMap: Record<string, string>;
}

const SCOPE_ROOT_TYPES = new Set(['조', '부칙', '별표']);
const NESTED_TYPES = new Set(['절', '조', '항', '호', '목']);

export function mergeNotes(oldNote: string, newNote: string): string {
    const o = parseRichNote(oldNote);
    const n = parseRichNote(newNote);
    if (!n.ok) return newNote; // 깨진 입력은 그대로 두고 검증에서 거부되게 한다
    if (!o.ok) return newNote;
    const history = [...new Set([...o.value.originalHistory, ...n.value.originalHistory])];
    return serializeRichNote({
        version: 1,
        tables: n.value.tables.length ? n.value.tables : o.value.tables,
        plainNote: n.value.plainNote || o.value.plainNote,
        originalHistory: history,
    });
}

export async function newImportedId(draftHash: string, path: string): Promise<string> {
    return 'N-' + (await sha256Hex(`${draftHash}|${path}`)).slice(0, 18);
}

export async function computePlanHash(
    regulationId: string,
    draftHash: string,
    mode: ImportMode,
    scope: ImportPlan['scope'],
    rows: readonly Article[],
): Promise<string> {
    return sha256Hex(
        JSON.stringify([regulationId, draftHash, mode, scope.anchorId, [...scope.roots].sort(), canonicalRows(rows)]),
    );
}

export async function buildImportPlan(input: ImportPlanInput): Promise<ImportPlan> {
    const { base, mode } = input;
    const regulationId = input.regulationId ?? '';
    const anchorId = input.anchorId ?? '';
    const issues: PlanIssue[] = [];
    const error = (code: PlanIssue['code'], message: string, extra: Partial<PlanIssue> = {}) =>
        issues.push({ level: 'error', code, message, ...extra });

    const draftHash = await hashArticles(base);
    const empty = (): ImportPlan => ({
        ok: false,
        issues,
        mode,
        draftHash,
        planHash: '',
        rows: [...base],
        items: [],
        summary: { added: 0, modified: 0, deleted: 0, moved: 0, unchanged: 0 },
        scope: { anchorId, anchorPath: '', roots: [] },
        idMap: {},
    });

    if (!IMPORT_MODES.includes(mode)) {
        error('INVALID_MODE', `지원하지 않는 가져오기 방식입니다: ${String(mode)}`);
        return empty();
    }
    if (input.incoming.length === 0) {
        error('INVALID_INCOMING', '가져올 조문이 없습니다.');
        return empty();
    }

    // 입력 정렬 (중복 임시 ID는 여기서 예외)
    let incoming: Article[];
    try {
        incoming = normalizeArticles(input.incoming);
    } catch (e) {
        if (e instanceof RegulationValidationError) {
            for (const v of e.issues) error('INVALID_INCOMING', v.message, { articleId: v.articleId });
            return empty();
        }
        throw e;
    }

    const basePaths = buildPaths(base);
    const pathToBaseId = new Map<string, string>();
    for (const [id, p] of basePaths) pathToBaseId.set(p, id);
    const baseById = new Map(base.map((a) => [a.id, a]));

    // 붙일 위치
    let anchorPath = '';
    if (anchorId) {
        const anchor = baseById.get(anchorId);
        if (!anchor) {
            error('ANCHOR_NOT_FOUND', '붙일 위치로 선택한 조문을 현재 초안에서 찾을 수 없습니다. 새로고침 후 다시 선택하세요.');
            return empty();
        }
        anchorPath = basePaths.get(anchorId)!;
    }

    const incomingIds = new Set(incoming.map((a) => a.id));
    const isRoot = (a: Article) => !a.parent || !incomingIds.has(a.parent);
    const inPaths = buildPaths(incoming, anchorPath);

    // 입력 안의 중복 경로
    const seenPath = new Map<string, string>();
    for (const a of incoming) {
        const p = inPaths.get(a.id)!;
        if (seenPath.has(p)) error('DUPLICATE_PATH', `입력에 같은 위치·같은 번호의 조문이 두 번 있습니다: ${p}`, { articleId: a.id, path: p });
        seenPath.set(p, a.id);
    }

    // 부분 입력의 문맥 (T27)
    if (!anchorId) {
        for (const a of incoming.filter(isRoot)) {
            if (!NESTED_TYPES.has(a.type)) continue;
            const p = inPaths.get(a.id)!;
            if (pathToBaseId.has(p)) continue;
            const seg = pathSegment(a);
            const candidates = base.filter((b) => pathSegment(b) === seg && b.parent).map((b) => basePaths.get(b.id)!);
            if (['항', '호', '목'].includes(a.type) || candidates.length) {
                error(
                    'CONTEXT_REQUIRED',
                    candidates.length
                        ? `'${a.number}'이(가) 어느 위치의 조문인지 알 수 없습니다. 붙일 위치를 선택하세요. (후보: ${candidates.join(', ')})`
                        : `'${a.type} ${a.number}'을(를) 붙일 상위 조문을 선택하세요.`,
                    { articleId: a.id, path: p },
                );
            }
        }
    }
    if (issues.length) return empty();

    // ID 매핑
    const idMap: Record<string, string> = {};
    const usedIds = new Set(base.map((a) => a.id));
    for (const a of incoming) {
        const p = inPaths.get(a.id)!;
        const existing = pathToBaseId.get(p);
        if (existing) {
            idMap[a.id] = existing;
        } else {
            const id = await newImportedId(draftHash, p);
            if (usedIds.has(id)) {
                error('VALIDATION', `새 조항ID가 기존 ID와 충돌했습니다: ${id}`, { path: p });
                return empty();
            }
            usedIds.add(id);
            idMap[a.id] = id;
        }
    }

    // 입력 → 결과 조문
    const maxOrder = base.reduce((m, a) => Math.max(m, a.order), 0);
    const incomingRows: Article[] = incoming.map((a, i) => {
        const id = idMap[a.id]!;
        const old = baseById.get(id);
        return {
            ...a,
            id,
            parent: isRoot(a) ? anchorId : idMap[a.parent]!,
            order: old ? old.order : maxOrder + (i + 1) * 10,
            note: old ? mergeNotes(old.note, a.note) : a.note,
        };
    });

    // 범위와 삭제
    const roots = incoming.filter((a) => SCOPE_ROOT_TYPES.has(a.type)).map((a) => inPaths.get(a.id)!);
    if (anchorId && SCOPE_ROOT_TYPES.has(baseById.get(anchorId)!.type)) roots.push(anchorPath);
    const incomingPathSet = new Set(incoming.map((a) => inPaths.get(a.id)!));
    const deletedIds = new Set<string>();
    if (mode === 'REPLACE_SCOPED') {
        for (const b of base) {
            const p = basePaths.get(b.id)!;
            if (incomingPathSet.has(p)) continue;
            if (roots.some((r) => p.startsWith(r + '/'))) deletedIds.add(b.id);
        }
    }

    const replacedIds = new Set(Object.values(idMap));
    const retained = base.filter((b) => !replacedIds.has(b.id) && !deletedIds.has(b.id));
    const rows = normalizeArticles([...retained, ...incomingRows]);

    for (const v of validateArticles(rows)) {
        error('VALIDATION', v.message, { articleId: v.articleId });
    }
    if (deletedIds.size) {
        issues.push({
            level: 'warning',
            code: 'REPLACE_DELETES',
            message: `범위 대체로 기존 하위 항목 ${deletedIds.size}개가 삭제됩니다. 삭제 목록을 확인하세요.`,
        });
    }

    // 미리보기 항목
    const resultPaths = buildPaths(rows);
    const changes = diffArticles(base, rows);
    const changed = new Set(changes.map((c) => c.articleId));
    const items: PlanItem[] = changes.map((c) => ({
        articleId: c.articleId,
        status: c.kind,
        path: (c.after ? resultPaths.get(c.articleId) : basePaths.get(c.articleId)) ?? '',
        before: c.before,
        after: c.after,
        fields: c.fields,
    }));
    const rowById = new Map(rows.map((a) => [a.id, a]));
    for (const a of incomingRows) {
        if (changed.has(a.id)) continue;
        const r = rowById.get(a.id)!;
        items.push({ articleId: a.id, status: '동일', path: resultPaths.get(a.id) ?? '', before: baseById.get(a.id) ?? null, after: r, fields: [] });
    }
    items.sort((x, y) => (x.after?.order ?? Number.MAX_SAFE_INTEGER) - (y.after?.order ?? Number.MAX_SAFE_INTEGER));

    const summary = { added: 0, modified: 0, deleted: 0, moved: 0, unchanged: 0 };
    for (const it of items) {
        if (it.status === '신설') summary.added++;
        else if (it.status === '수정') summary.modified++;
        else if (it.status === '삭제') summary.deleted++;
        else if (it.status === '이동') summary.moved++;
        else summary.unchanged++;
    }

    const scope = { anchorId, anchorPath, roots: [...new Set(roots)].sort() };
    const ok = !issues.some((i) => i.level === 'error');
    const planHash = ok ? await computePlanHash(regulationId, draftHash, mode, scope, rows) : '';

    return { ok, issues, mode, draftHash, planHash, rows, items, summary, scope, idMap };
}

export type VerifyResult =
    | { ok: true; plan: ImportPlan }
    | { ok: false; reason: 'DRAFT_CHANGED' | 'PLAN_CHANGED' | 'INVALID'; plan: ImportPlan };

/**
 * 반영 직전 서버 검증 (T26, TX-05).
 * 클라이언트가 보낸 계획 결과(rows)는 믿지 않는다. 같은 입력으로 계획을 다시 계산해서
 * 기준 초안 해시와 planHash가 미리보기 때와 같을 때만 통과시킨다.
 * 모드·범위·입력·규정이 하나라도 바뀌었으면 planHash가 달라져 거부된다.
 */
export async function verifyImportPlan(
    input: ImportPlanInput,
    expected: { draftHash: string; planHash: string },
): Promise<VerifyResult> {
    const plan = await buildImportPlan(input);
    if (plan.draftHash !== expected.draftHash) return { ok: false, reason: 'DRAFT_CHANGED', plan };
    if (!plan.ok) return { ok: false, reason: 'INVALID', plan };
    if (plan.planHash !== expected.planHash) return { ok: false, reason: 'PLAN_CHANGED', plan };
    return { ok: true, plan };
}
