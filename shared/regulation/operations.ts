/**
 * 쓰기 작업 검증·계산 — 초안 저장/삭제(DRAFT-01), 개정 확정(COMMIT-01), 기준본 이관(BASE-01),
 * 초안 복원(HISTORY-01), 단순 정정(CORRECT-01), 규정명(ADMIN-01).
 *
 * 모든 함수는 **순수 함수**다. 현재 상태를 받아 "저장할 결과" 또는 "거부 사유"를 돌려줄 뿐, 저장하지 않는다.
 * Cloud Functions는 트랜잭션 안에서 상태를 읽고 → 이 함수를 호출하고 → ok면 결과를 쓴다.
 * 그래서 Firestore 없이 모든 규칙을 단위 테스트할 수 있다.
 *
 * ## 오류 분류 → callable 오류 코드
 * - CONFLICT: 검토 후 다른 사람이 바꿨다(초안·커밋·정정). `aborted`(HTTP 409). "새로고침 후 다시 검토"
 * - INVALID: 입력이 규칙에 맞지 않는다. `invalid-argument`(HTTP 400/422)
 * - NOT_ALLOWED: 지금 상태에서는 할 수 없는 작업(두 번째 기준본, 과거 버전 정정 등). `failed-precondition`
 *
 * ## 동시성
 * 같은 기준값(해시·커밋ID)으로 두 요청이 오면, 먼저 저장된 쪽이 상태를 바꾸므로 두 번째는 CONFLICT가 된다.
 * 더블클릭·재전송으로 같은 검토가 두 번 확정되지 않는 근거다(T38). 실제 직렬화는 Firestore 트랜잭션이 맡는다.
 */
import type { Article } from './types';
import { ARTICLE_TYPES } from './types';
import { hashArticles, sha256Hex, canonicalRows } from './hash';
import { normalizeArticles } from './normalize';
import { validateArticles, validateArticleShape } from './validate';
import { newArticleId } from './ids';
import { diffArticles, summarizeChanges, type DiffSummary } from './diff';
import { isValidDate } from './dates';
import type { ValidationIssue } from './errors';
import { RegulationValidationError } from './errors';
import {
    applyCorrections,
    buildVersionView,
    keepOriginalHistory,
    snapshotDisplayedHistory,
    type CommitChange,
    type CommitRecord,
    type CorrectionRecord,
    type PreservedHistoryRecord,
    type SpecialHistoryRecord,
} from './history';

// ───────────────────────── 공통 ─────────────────────────

export type OpErrorKind = 'CONFLICT' | 'INVALID' | 'NOT_ALLOWED';

export interface OpError {
    kind: OpErrorKind;
    code: string;
    message: string;
    issues?: ValidationIssue[];
}

export type OpResult<T> = ({ ok: true } & T) | { ok: false; error: OpError };

const fail = (kind: OpErrorKind, code: string, message: string, issues?: ValidationIssue[]): { ok: false; error: OpError } => ({
    ok: false,
    error: { kind, code, message, ...(issues ? { issues } : {}) },
});

const conflict = (code: string, message: string) => fail('CONFLICT', code, message);
const invalid = (code: string, message: string, issues?: ValidationIssue[]) => fail('INVALID', code, message, issues);
const notAllowed = (code: string, message: string) => fail('NOT_ALLOWED', code, message);

export const LIMITS_OPS = {
    reasonChars: 4_000,
    basisChars: 4_000,
    sourceChars: 2_000,
    correctionReasonChars: 1_000,
    regulationNameChars: 140,
} as const;

export const RESTORE_CONFIRM_TEXT = '초안 덮어쓰기';

/** 저장소에서 읽은 규정 상태. commits는 COMMITTED만. */
export interface RegulationState {
    regulationId: string;
    draft: readonly Article[];
    commits: readonly CommitRecord[];
    corrections?: readonly CorrectionRecord[];
    specialHistory?: readonly SpecialHistoryRecord[];
    preservedHistory?: readonly PreservedHistoryRecord[];
}

export function headCommit(state: RegulationState): CommitRecord | null {
    let head: CommitRecord | null = null;
    for (const c of state.commits) if (!head || c.sequence > head.sequence) head = c;
    return head;
}

/** 최신 확정본 + 정정 적용본과 그 해시 (정정이 생기면 해시가 바뀐다 → baseSnapshotHash 검사) */
export async function headSnapshot(state: RegulationState): Promise<{ rows: Article[]; hash: string | null }> {
    const head = headCommit(state);
    if (!head) return { rows: [], hash: null };
    const rows = applyCorrections(head, state.corrections);
    return { rows, hash: await hashArticles(rows) };
}

const tooLong = (s: string, max: number) => s.length > max;
const fmt = (n: number) => n.toLocaleString('en-US');

function validationFailure(issues: ValidationIssue[]) {
    return invalid('VALIDATION', issues[0]?.message ?? '조문 검증에 실패했습니다.', issues);
}

function normalizeAndValidate(rows: readonly Article[]): { ok: true; rows: Article[] } | { ok: false; error: OpError } {
    let normalized: Article[];
    try {
        normalized = normalizeArticles(rows);
    } catch (e) {
        if (e instanceof RegulationValidationError) return validationFailure(e.issues);
        throw e;
    }
    const issues = validateArticles(normalized);
    if (issues.length) return validationFailure(issues);
    return { ok: true, rows: normalized };
}

// ───────────────────────── 초안 저장·삭제 (DRAFT-01) ─────────────────────────

export interface ArticleInput {
    /** 없으면 신규 */
    id?: string;
    type: string;
    number?: string;
    title?: string;
    body?: string;
    note?: string;
    parent?: string;
    /** 신규 조문 배치 힌트. 없으면 맨 뒤(번호가 있으면 자동 정렬로 제자리) */
    order?: number;
}

export interface DraftWriteResult {
    draft: Article[];
    draftHash: string;
    articleId: string;
    /** 내용이 실제로 바뀌었는지 (같은 내용 저장이면 false — 쓰기를 생략할 수 있다) */
    changed: boolean;
}

/** 외부 입력을 조문 모양으로 강제 변환 — 문자열이 아닌 값은 문자열로, 알 수 없는 키는 버린다 */
function coerceArticle(input: ArticleInput, id: string, order: number): Article {
    const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
    return {
        id,
        order,
        type: s(input.type) as Article['type'],
        number: s(input.number).trim(),
        title: s(input.title).trim(),
        body: s(input.body),
        note: s(input.note),
        parent: s(input.parent),
    };
}

/** 초안만 쓰는 작업(조문 저장·삭제) — 확정 이력은 필요 없다(서버가 초안만 읽게 하려고 타입으로 좁힌다, 2026-11-15) */
export type DraftOnlyState = Pick<RegulationState, 'draft'>;

export async function saveDraftArticle(
    state: DraftOnlyState,
    input: ArticleInput,
    expectedHash: string,
): Promise<OpResult<DraftWriteResult>> {
    const draftHash = await hashArticles(state.draft);
    if (expectedHash !== draftHash) {
        return conflict('DRAFT_CHANGED', '다른 화면에서 초안이 바뀌었습니다. 최신 내용을 다시 불러온 뒤 수정하세요.');
    }
    if (!(ARTICLE_TYPES as readonly string[]).includes(input.type)) {
        return invalid('INVALID_TYPE', `지원하지 않는 조문 구분입니다: ${String(input.type)}`);
    }

    let article: Article;
    if (input.id) {
        const existing = state.draft.find((a) => a.id === input.id);
        if (!existing) {
            return conflict('ARTICLE_NOT_FOUND', '수정하려는 조문이 초안에 없습니다. 다른 화면에서 삭제되었을 수 있습니다.');
        }
        article = coerceArticle(input, existing.id, existing.order);
    } else {
        const used = new Set(state.draft.map((a) => a.id));
        const maxOrder = state.draft.reduce((m, a) => Math.max(m, a.order), 0);
        const order = typeof input.order === 'number' && Number.isFinite(input.order) && input.order > 0 ? input.order : maxOrder + 10;
        article = coerceArticle(input, newArticleId(used), order);
    }

    const shape = validateArticleShape(article);
    if (shape.length) return validationFailure(shape);

    const next = input.id ? state.draft.map((a) => (a.id === article.id ? article : a)) : [...state.draft, article];
    const v = normalizeAndValidate(next);
    if (!v.ok) return v;
    const nextHash = await hashArticles(v.rows);
    return { ok: true, draft: v.rows, draftHash: nextHash, articleId: article.id, changed: nextHash !== draftHash };
}

export async function deleteDraftArticle(
    state: DraftOnlyState,
    articleId: string,
    expectedHash: string,
): Promise<OpResult<DraftWriteResult>> {
    const draftHash = await hashArticles(state.draft);
    if (expectedHash !== draftHash) {
        return conflict('DRAFT_CHANGED', '다른 화면에서 초안이 바뀌었습니다. 최신 내용을 다시 불러온 뒤 삭제하세요.');
    }
    if (!state.draft.some((a) => a.id === articleId)) {
        return conflict('ARTICLE_NOT_FOUND', '삭제하려는 조문이 초안에 없습니다.');
    }
    const children = state.draft.filter((a) => a.parent === articleId);
    if (children.length) {
        return invalid(
            'HAS_CHILDREN',
            `하위 항목 ${children.length}개가 있어 삭제할 수 없습니다. 하위 항목을 먼저 삭제하거나 옮기세요.`,
        );
    }
    const v = normalizeAndValidate(state.draft.filter((a) => a.id !== articleId));
    if (!v.ok) return v;
    return { ok: true, draft: v.rows, draftHash: await hashArticles(v.rows), articleId, changed: true };
}

// ───────────────────────── 개정 확정·기준본 이관 (COMMIT-01, BASE-01) ─────────────────────────

export interface CommitPreview {
    mode: 'AMENDMENT' | 'BASELINE';
    changes: CommitChange[];
    summary: DiffSummary;
    /** 확정 요청에 그대로 돌려보낼 기준값 3종 */
    draftHash: string;
    baseCommitId: string | null;
    baseSnapshotHash: string | null;
    nextVersion: string;
}

const versionFor = (commitCount: number) => `v1.${commitCount}`;

export async function previewCommit(state: RegulationState, mode: 'AMENDMENT' | 'BASELINE' = 'AMENDMENT'): Promise<CommitPreview> {
    const head = headCommit(state);
    const base = await headSnapshot(state);
    const draft = [...state.draft];
    const changes: CommitChange[] =
        mode === 'BASELINE'
            ? normalizeArticles(draft).map((a) => ({ articleId: a.id, kind: '기준본 이관', before: null, after: a, fields: [] }))
            : diffArticles(base.rows, draft);
    const summary =
        mode === 'BASELINE'
            ? { added: 0, modified: 0, deleted: 0, moved: 0, total: changes.length }
            : summarizeChanges(changes as ReturnType<typeof diffArticles>);
    return {
        mode,
        changes,
        summary,
        draftHash: await hashArticles(draft),
        baseCommitId: head?.id ?? null,
        baseSnapshotHash: base.hash,
        nextVersion: versionFor(state.commits.length),
    };
}

export interface CommitInput {
    reason: string;
    basis: string;
    approved: string;
    effective: string;
    /** previewCommit에서 받은 기준값 */
    draftHash: string;
    baseCommitId: string | null;
    baseSnapshotHash: string | null;
}

export interface BaselineInput extends CommitInput {
    /** 원본출처 1~2,000자 */
    source: string;
    /** 기존 승인본과 대조했다는 확인 */
    compared: boolean;
}

export interface CommitContext {
    /** 오늘 날짜 (Asia/Seoul, YYYY-MM-DD) — 서버가 정한다 */
    today: string;
    /** 새 커밋 ID (`C-` + UUID) — 서버가 정한다 */
    commitId: string;
}

export interface NewCommit extends CommitRecord {
    basis: string;
    source: string;
    dataHash: string;
    changeCount: number;
    changeSummary: DiffSummary;
    baseCommitId: string | null;
    baseSnapshotHash: string | null;
    draftHash: string;
}

async function checkReviewBase(state: RegulationState, input: CommitInput) {
    const draftHash = await hashArticles(state.draft);
    if (input.draftHash !== draftHash) {
        return conflict('DRAFT_CHANGED', '검토한 뒤 초안이 바뀌었습니다. 변경 내용을 다시 검토하세요.');
    }
    const head = headCommit(state);
    if ((input.baseCommitId ?? null) !== (head?.id ?? null)) {
        return conflict('COMMIT_ADDED', '검토한 뒤 다른 확정본이 등록되었습니다. 변경 내용을 다시 검토하세요.');
    }
    const base = await headSnapshot(state);
    if ((input.baseSnapshotHash ?? null) !== base.hash) {
        return conflict('SNAPSHOT_CORRECTED', '검토한 뒤 최신 확정본이 정정되었습니다. 변경 내용을 다시 검토하세요.');
    }
    return null;
}

function checkApprovalInput(state: RegulationState, input: CommitInput, today: string) {
    const reason = (input.reason ?? '').trim();
    const basis = (input.basis ?? '').trim();
    if (!reason) return invalid('REASON_REQUIRED', '개정 사유를 입력하세요.');
    if (!basis) return invalid('BASIS_REQUIRED', '승인 근거(결재·의결 내역)를 입력하세요.');
    if (tooLong(reason, LIMITS_OPS.reasonChars)) return invalid('REASON_TOO_LONG', `개정 사유는 ${fmt(LIMITS_OPS.reasonChars)}자 이하여야 합니다.`);
    if (tooLong(basis, LIMITS_OPS.basisChars)) return invalid('BASIS_TOO_LONG', `승인 근거는 ${fmt(LIMITS_OPS.basisChars)}자 이하여야 합니다.`);
    if (!isValidDate(input.approved)) return invalid('APPROVED_INVALID', '승인일이 실제로 존재하는 날짜가 아닙니다.');
    if (!isValidDate(input.effective)) return invalid('EFFECTIVE_INVALID', '시행일이 실제로 존재하는 날짜가 아닙니다.');
    if (input.approved > today) return invalid('APPROVED_IN_FUTURE', '승인일은 오늘 이후일 수 없습니다. 실제 결재·의결을 마친 뒤 등록하세요.');
    if (input.effective < input.approved) return invalid('EFFECTIVE_BEFORE_APPROVED', '시행일은 승인일보다 빠를 수 없습니다.');
    const head = headCommit(state);
    if (head && input.effective < head.effective) {
        return invalid('EFFECTIVE_BEFORE_PREVIOUS', `시행일은 직전 확정본(${head.version})의 시행일 ${head.effective}보다 빠를 수 없습니다.`);
    }
    return null;
}

async function buildCommit(
    state: RegulationState,
    input: CommitInput,
    ctx: CommitContext,
    mode: 'AMENDMENT' | 'BASELINE',
    source: string,
): Promise<OpResult<{ commit: NewCommit }>> {
    if (state.draft.length === 0) return invalid('EMPTY_DRAFT', '초안에 조문이 없어 확정할 수 없습니다.');
    const v = normalizeAndValidate(state.draft);
    if (!v.ok) return v;

    const preview = await previewCommit(state, mode);
    if (mode === 'AMENDMENT' && preview.changes.length === 0) {
        return invalid('NO_CHANGES', '직전 확정본과 달라진 내용이 없습니다.');
    }
    const head = headCommit(state);
    const dataHash = await hashArticles(v.rows);
    const commit: NewCommit = {
        id: ctx.commitId,
        sequence: (head?.sequence ?? 0) + 1,
        version: versionFor(state.commits.length),
        approved: input.approved,
        effective: input.effective,
        reason: input.reason.trim(),
        basis: input.basis.trim(),
        source,
        mode,
        snapshot: v.rows,
        changes: preview.changes,
        dataHash,
        changeCount: preview.changes.length,
        changeSummary: preview.summary,
        baseCommitId: head?.id ?? null,
        baseSnapshotHash: preview.baseSnapshotHash,
        draftHash: preview.draftHash,
    };
    return { ok: true, commit };
}

/**
 * 개정 확정. 첫 확정(제정)도 이 함수로 한다 — 모든 조문이 신설로 기록된다.
 * 이미 시행 중인 규정을 처음 등록하는 경우는 createBaseline을 쓴다.
 */
export async function createCommit(state: RegulationState, input: CommitInput, ctx: CommitContext): Promise<OpResult<{ commit: NewCommit }>> {
    const stale = await checkReviewBase(state, input);
    if (stale) return stale;
    const bad = checkApprovalInput(state, input, ctx.today);
    if (bad) return bad;
    return buildCommit(state, input, ctx, 'AMENDMENT', '');
}

export async function createBaseline(state: RegulationState, input: BaselineInput, ctx: CommitContext): Promise<OpResult<{ commit: NewCommit }>> {
    if (state.commits.length > 0) {
        return notAllowed('BASELINE_EXISTS', '확정 이력이 이미 있어 기준본을 이관할 수 없습니다. 이후 변경은 개정 확정으로 등록하세요.');
    }
    const stale = await checkReviewBase(state, input);
    if (stale) return stale;
    const source = (input.source ?? '').trim();
    if (!source) return invalid('SOURCE_REQUIRED', '원본 출처(기존 승인본의 위치·문서번호 등)를 입력하세요.');
    if (tooLong(source, LIMITS_OPS.sourceChars)) return invalid('SOURCE_TOO_LONG', `원본 출처는 ${fmt(LIMITS_OPS.sourceChars)}자 이하여야 합니다.`);
    if (input.compared !== true) return invalid('NOT_COMPARED', '기존 승인본과 전체 본문을 대조했는지 확인하세요.');
    const bad = checkApprovalInput(state, input, ctx.today);
    if (bad) return bad;
    if (input.effective > ctx.today) {
        return invalid('BASELINE_EFFECTIVE_IN_FUTURE', '기준본은 이미 시행 중인 규정만 등록할 수 있습니다. 시행일이 오늘 이후입니다.');
    }
    return buildCommit(state, input, ctx, 'BASELINE', source);
}

// ───────────────────────── 초안 복원 (HISTORY-01) ─────────────────────────

export async function restoreCommitToDraft(
    state: RegulationState,
    input: { commitId: string; expectedHash: string; confirmText: string },
): Promise<OpResult<{ draft: Article[]; draftHash: string }>> {
    if (input.confirmText !== RESTORE_CONFIRM_TEXT) {
        return invalid('CONFIRM_MISMATCH', `확인 문구 '${RESTORE_CONFIRM_TEXT}'를 정확히 입력하세요.`);
    }
    if (input.expectedHash !== (await hashArticles(state.draft))) {
        return conflict('DRAFT_CHANGED', '다른 화면에서 초안이 바뀌었습니다. 최신 초안을 확인한 뒤 다시 시도하세요.');
    }
    const commit = state.commits.find((c) => c.id === input.commitId);
    if (!commit) return invalid('COMMIT_NOT_FOUND', '복원할 확정본을 찾을 수 없습니다.');
    const rows = normalizeArticles(applyCorrections(commit, state.corrections));
    return { ok: true, draft: rows, draftHash: await hashArticles(rows) };
}

// ───────────────────────── 단순 정정 (CORRECT-01) ─────────────────────────

export interface CorrectionInput {
    commitId: string;
    articleId: string;
    /** 바꿀 값. title/body/note 외의 키가 현재 값과 다르면 거부한다 */
    changes: Partial<Article>;
    reason: string;
    /** '의미 변경 없는 단순 정정' 확인 */
    confirmed: boolean;
}

export interface CorrectionPlan {
    planHash: string;
    before: { title: string; body: string; note: string };
    after: { title: string; body: string; note: string };
    fields: ('title' | 'body' | 'note')[];
    /** 초안에서 함께 바뀔 필드 (초안에 조문이 없으면 빈 배열) */
    draftSyncFields: ('title' | 'body' | 'note')[];
}

export interface CorrectionApplyResult extends CorrectionPlan {
    correction: CorrectionRecord & {
        reason: string;
        before: { title: string; body: string; note: string };
        beforeHash: string;
        afterHash: string;
    };
    draft: Article[];
    draftHash: string;
    draftChanged: boolean;
    /** 정정 전 표시 연혁 — 최신 커밋의 보존 연혁으로 저장한다 (HISTORY-03) */
    preservedHistory: PreservedHistoryRecord;
    headSnapshotHash: string;
}

const CORRECTABLE = ['title', 'body', 'note'] as const;
type CorrectableField = (typeof CORRECTABLE)[number];

async function planCorrection(
    state: RegulationState,
    input: CorrectionInput,
): Promise<OpResult<CorrectionPlan & { corrected: Article[]; draftNext: Article[]; baseHash: string; draftHash: string }>> {
    const head = headCommit(state);
    if (!head) return notAllowed('NO_COMMIT', '확정본이 없어 정정할 수 없습니다.');
    if (input.commitId !== head.id) {
        return notAllowed('NOT_LATEST', '단순 정정은 최신 확정본에만 할 수 있습니다. 과거 버전은 개정으로 처리하세요.');
    }
    const base = await headSnapshot(state);
    const current = base.rows.find((a) => a.id === input.articleId);
    if (!current) return invalid('ARTICLE_NOT_FOUND', '정정할 조문이 최신 확정본에 없습니다.');

    const changes = input.changes ?? {};
    for (const [k, v] of Object.entries(changes)) {
        if ((CORRECTABLE as readonly string[]).includes(k)) continue;
        if ((current as unknown as Record<string, unknown>)[k] !== v) {
            return invalid(
                'FIELD_NOT_CORRECTABLE',
                '단순 정정은 제목·본문·비고만 고칠 수 있습니다. 번호·구분·상위 항목·순서 변경은 개정으로 처리하세요.',
            );
        }
    }
    const reason = (input.reason ?? '').trim();
    if (!reason) return invalid('REASON_REQUIRED', '정정 사유를 입력하세요.');
    if (tooLong(reason, LIMITS_OPS.correctionReasonChars)) {
        return invalid('REASON_TOO_LONG', `정정 사유는 ${fmt(LIMITS_OPS.correctionReasonChars)}자 이하여야 합니다.`);
    }
    if (input.confirmed !== true) return invalid('NOT_CONFIRMED', "'의미 변경이 없는 단순 정정'임을 확인하세요.");

    const before = { title: current.title, body: current.body, note: current.note };
    const after = { ...before };
    for (const f of CORRECTABLE) {
        if (typeof changes[f] === 'string') after[f] = f === 'title' ? (changes[f] as string).trim() : (changes[f] as string);
    }
    after.note = keepOriginalHistory(before.note, after.note);
    const fields = CORRECTABLE.filter((f) => after[f] !== before[f]);
    if (!fields.length) return invalid('NO_CHANGES', '바뀐 내용이 없습니다.');

    const corrected = base.rows.map((a) => (a.id === current.id ? { ...a, ...after } : a));
    const issues = validateArticles(corrected);
    if (issues.length) return validationFailure(issues);

    // 초안 동기화: 같은 필드를 초안에서 따로 고쳐 두었으면 충돌
    const draftHash = await hashArticles(state.draft);
    const d = state.draft.find((a) => a.id === current.id);
    const draftSyncFields: CorrectableField[] = [];
    let draftNext = [...state.draft];
    if (d) {
        for (const f of fields) {
            if (d[f] === after[f]) continue; // 이미 같은 값
            if (d[f] !== before[f]) {
                return conflict(
                    'DRAFT_FIELD_CONFLICT',
                    `초안에서 이 조문의 ${f === 'title' ? '제목' : f === 'body' ? '본문' : '비고'}을(를) 따로 수정해 두었습니다. 초안 수정과 정정 중 하나를 정리한 뒤 다시 시도하세요.`,
                );
            }
            draftSyncFields.push(f);
        }
        if (draftSyncFields.length) {
            const patched = { ...d };
            for (const f of draftSyncFields) patched[f] = after[f];
            draftNext = state.draft.map((a) => (a.id === d.id ? patched : a));
            const dv = validateArticles(draftNext);
            if (dv.length) return validationFailure(dv);
        }
    }

    const planHash = await sha256Hex(
        JSON.stringify([state.regulationId, head.id, current.id, base.hash, draftHash, after.title, after.body, after.note, reason]),
    );
    return { ok: true, planHash, before, after, fields, draftSyncFields, corrected, draftNext, baseHash: base.hash!, draftHash };
}

export async function previewCorrection(state: RegulationState, input: CorrectionInput): Promise<OpResult<CorrectionPlan>> {
    const p = await planCorrection(state, input);
    if (!p.ok) return p;
    const { planHash, before, after, fields, draftSyncFields } = p;
    return { ok: true, planHash, before, after, fields, draftSyncFields };
}

export async function applyCorrection(
    state: RegulationState,
    input: CorrectionInput & { planHash: string },
    ctx: { correctionId: string },
): Promise<OpResult<CorrectionApplyResult>> {
    const p = await planCorrection(state, input);
    if (!p.ok) return p;
    if (p.planHash !== input.planHash) {
        return conflict('PLAN_CHANGED', '미리보기 이후 확정본·초안 또는 정정 내용이 바뀌었습니다. 다시 미리보기 하세요.');
    }
    const head = headCommit(state)!;

    // 정정 전 표시 연혁을 보존 (HISTORY-03)
    const view = buildVersionView(
        { commits: state.commits, corrections: state.corrections, specialHistory: state.specialHistory, preservedHistory: state.preservedHistory },
        head.id,
    );
    const preservedHistory: PreservedHistoryRecord = { commitId: head.id, entries: snapshotDisplayedHistory(view) };

    const seq = Math.max(0, ...(state.corrections ?? []).map((c) => c.seq)) + 1;
    const afterHash = await hashArticles(p.corrected);
    const draftHash = await hashArticles(p.draftNext);
    return {
        ok: true,
        planHash: p.planHash,
        before: p.before,
        after: p.after,
        fields: p.fields,
        draftSyncFields: p.draftSyncFields,
        correction: {
            id: ctx.correctionId,
            seq,
            commitId: head.id,
            articleId: input.articleId,
            after: p.after,
            before: p.before,
            reason: input.reason.trim(),
            beforeHash: p.baseHash,
            afterHash,
        },
        draft: p.draftNext,
        draftHash,
        draftChanged: draftHash !== p.draftHash,
        preservedHistory,
        headSnapshotHash: afterHash,
    };
}

// ───────────────────────── 설정 (ADMIN-01) ─────────────────────────

export function validateRegulationName(name: unknown): OpResult<{ name: string }> {
    if (typeof name !== 'string') return invalid('NAME_INVALID', '규정명을 입력하세요.');
    const n = name.trim();
    if (!n) return invalid('NAME_REQUIRED', '규정명을 입력하세요.');
    if (/[\r\n]/.test(n)) return invalid('NAME_NEWLINE', '규정명에는 줄바꿈을 넣을 수 없습니다.');
    if (n.length > LIMITS_OPS.regulationNameChars) {
        return invalid('NAME_TOO_LONG', `규정명은 ${LIMITS_OPS.regulationNameChars}자 이하여야 합니다.`);
    }
    return { ok: true, name: n };
}

/** 테스트·디버그용: 상태의 핵심 지문 (02 문서 §1 "전후 해시·건수를 읽을 수 있어야 한다") */
export async function stateFingerprint(state: RegulationState) {
    const head = headCommit(state);
    return {
        draftHash: await hashArticles(state.draft),
        draftCount: state.draft.length,
        commitCount: state.commits.length,
        headVersion: head?.version ?? null,
        headSnapshotHash: (await headSnapshot(state)).hash,
        correctionCount: state.corrections?.length ?? 0,
        canonicalDraftSize: canonicalRows(state.draft).length,
    };
}
