/**
 * 조문 구조 규칙(TREE-01)과 전체 검증(TREE-02) — 명세 01 §4.1·§4.2.
 *
 * 첫 오류에서 멈추지 않고 문제를 모두 모아 돌려준다. 화면이 조문별로 보완 위치를 짚을 수 있게 하기 위해서다.
 * 단, 3,000개 규정에서 같은 오류가 수천 건 쌓이지 않도록 MAX_ISSUES에서 자른다.
 *
 * 이 함수는 데이터를 고치지 않는다. 특히 중복 ID를 조용히 지우지 않는다(TREE-02).
 */
import { ARTICLE_TYPES, type Article, type ArticleType } from './types';
import { LIMITS, fmt } from './limits';
import { RegulationValidationError, type ValidationIssue } from './errors';
import { compactNumber } from './numbering';
import { isRichNote, parseRichNote, richNoteImageChars, richNoteTextLength } from './richNote';
import { contentBytes } from './hash';

const MAX_ISSUES = 100;

/** 유형별 허용 부모 유형. 빈 배열이면 최상위만 허용. */
export const ALLOWED_PARENTS: Record<ArticleType, readonly ArticleType[]> = {
    장: [],
    절: ['장'],
    조: ['장', '절', '부칙'],
    항: ['조', '부칙'],
    // 부칙 바로 아래 "1. (시행일) …" 번호 목록도 호다 — 사회복지기관 부칙에 흔한 형식(2026-11-26)
    호: ['항', '조', '부칙'],
    // 호 없이 조·항 바로 아래 "가. 나. 다."로 늘어놓은 목록도 목이다 — 사회복지기관 규정에 흔한 형식(2026-12-03, 실제 규정집)
    목: ['호', '항', '조'],
    부칙: [],
    별표: [],
    기타: [],
};

/** 부모가 반드시 있어야 하는 유형 */
const PARENT_REQUIRED: ReadonlySet<ArticleType> = new Set(['절', '항', '호', '목']);
/** 같은 부모 아래 번호 중복을 막는 유형 */
const UNIQUE_NUMBER_TYPES: ReadonlySet<ArticleType> = new Set(['조', '항', '호', '목']);

const isType = (t: unknown): t is ArticleType => (ARTICLE_TYPES as readonly unknown[]).includes(t);
const blank = (s: string) => s.trim() === '';

/** 한 조문만 보는 규칙 — 부모 존재 여부처럼 전체가 필요한 규칙은 제외. 단건 저장 전 빠른 확인용. */
export function validateArticleShape(a: Article): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const at = a.id || undefined;
    const push = (code: ValidationIssue['code'], message: string) => issues.push({ code, message, articleId: at });

    if (!isType(a.type)) {
        push('INVALID_TYPE', `지원하지 않는 조문 구분입니다: ${String(a.type)}`);
        return issues;
    }
    if (a.body.length > LIMITS.maxBodyChars) {
        push('BODY_TOO_LONG', `본문은 ${fmt(LIMITS.maxBodyChars)}자 이하여야 합니다. (현재 ${fmt(a.body.length)}자)`);
    }
    // 그림 데이터는 글자 수에서 뺀다 — 그림 한도는 따로 본다(richNote, 2026-11-26)
    const noteChars = richNoteTextLength(a.note);
    if (noteChars > LIMITS.maxNoteChars) {
        push('NOTE_TOO_LONG', `비고는 ${fmt(LIMITS.maxNoteChars)}자 이하여야 합니다. (현재 ${fmt(noteChars)}자)`);
    }

    switch (a.type) {
        case '조':
            if (blank(a.number) || blank(a.title)) push('MISSING_REQUIRED', '조는 번호와 제목이 필요합니다.');
            break;
        case '항':
        case '호':
        case '목':
            if (blank(a.number) || blank(a.body)) push('MISSING_REQUIRED', `${a.type}은(는) 번호와 본문이 필요합니다.`);
            break;
        default:
            if (blank(a.number) && blank(a.title) && blank(a.body)) {
                push('MISSING_REQUIRED', `${a.type}은(는) 번호·제목·본문 중 하나가 필요합니다.`);
            }
    }
    if (PARENT_REQUIRED.has(a.type) && !a.parent) {
        push('PARENT_REQUIRED', `${a.type}은(는) 상위 항목(${ALLOWED_PARENTS[a.type].join('/')})이 필요합니다.`);
    }
    if (isRichNote(a.note)) {
        const r = parseRichNote(a.note, at);
        if (!r.ok) issues.push(...r.issues);
    }
    return issues;
}

/** 전체 검증. 문제가 없으면 빈 배열. */
export function validateArticles(rows: readonly Article[]): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const add = (i: ValidationIssue) => {
        if (issues.length < MAX_ISSUES) issues.push(i);
    };

    if (rows.length > LIMITS.maxArticles) {
        add({
            code: 'TOO_MANY_ARTICLES',
            message: `조항은 ${fmt(LIMITS.maxArticles)}개를 초과할 수 없습니다. (현재 ${fmt(rows.length)}개)`,
        });
        return issues; // 이 이상 검사는 의미가 없고 비용만 든다
    }

    const byId = new Map<string, Article>();
    const orders = new Set<number>();
    const siblingNumbers = new Set<string>();

    for (const a of rows) {
        if (!a.id) {
            add({ code: 'EMPTY_ID', message: `조항ID가 비어 있습니다. (${a.type} ${a.number})` });
        } else if (byId.has(a.id)) {
            add({ code: 'DUPLICATE_ID', message: `조항ID가 중복되었습니다: ${a.id}`, articleId: a.id });
        } else {
            byId.set(a.id, a);
        }
        if (!Number.isFinite(a.order) || a.order <= 0) {
            add({ code: 'INVALID_ORDER', message: '정렬순서는 양수여야 합니다.', articleId: a.id });
        } else if (orders.has(a.order)) {
            add({ code: 'DUPLICATE_ORDER', message: `정렬순서가 중복되었습니다: ${a.order}`, articleId: a.id });
        } else {
            orders.add(a.order);
        }
        for (const i of validateArticleShape(a)) add(i);
    }

    for (const a of rows) {
        if (!isType(a.type)) continue;

        if (a.parent) {
            const p = byId.get(a.parent);
            if (!p) {
                add({ code: 'PARENT_NOT_FOUND', message: `상위 항목을 찾을 수 없습니다. (${a.type} ${a.number})`, articleId: a.id });
            } else if (!ALLOWED_PARENTS[a.type].includes(p.type)) {
                const allowed = ALLOWED_PARENTS[a.type];
                add({
                    code: 'PARENT_TYPE_NOT_ALLOWED',
                    message: allowed.length
                        ? `${a.type}의 상위 항목은 ${allowed.join('/')}이어야 합니다. (현재 ${p.type})`
                        : `${a.type}은(는) 최상위 항목이어야 합니다.`,
                    articleId: a.id,
                });
            }
        }

        if (UNIQUE_NUMBER_TYPES.has(a.type) && !blank(a.number)) {
            const key = `${a.parent}\u0000${a.type}\u0000${compactNumber(a.number)}`;
            if (siblingNumbers.has(key)) {
                add({
                    code: 'DUPLICATE_SIBLING_NUMBER',
                    message: `같은 상위 항목 아래 ${a.type} 번호가 중복되었습니다: ${a.number}`,
                    articleId: a.id,
                });
            } else {
                siblingNumbers.add(key);
            }
        }
    }

    // 순환 참조 — 각 순환을 한 번만 보고한다
    const state = new Map<string, 'visiting' | 'done'>();
    for (const start of byId.keys()) {
        const path: string[] = [];
        let cur: string | undefined = start;
        while (cur && byId.has(cur) && state.get(cur) !== 'done') {
            if (state.get(cur) === 'visiting') {
                add({ code: 'PARENT_CYCLE', message: '상위 항목 관계에 순환이 있습니다.', articleId: cur });
                break;
            }
            state.set(cur, 'visiting');
            path.push(cur);
            cur = byId.get(cur)!.parent || undefined;
        }
        for (const id of path) state.set(id, 'done');
    }

    if (issues.length === 0) {
        const imageChars = rows.reduce((n, a) => n + richNoteImageChars(a.note), 0);
        if (imageChars > LIMITS.maxRegulationImageChars) {
            add({
                code: 'IMAGES_TOO_LARGE',
                message: `한 규정의 그림은 모두 합쳐 약 ${fmt(Math.floor((LIMITS.maxRegulationImageChars * 3) / 4 / 1024 / 1024))}MB까지입니다. 그림을 줄이거나 규정을 나누어 주세요.`,
            });
        }
        const bytes = contentBytes(rows);
        if (bytes > LIMITS.maxContentBytes) {
            add({
                code: 'CONTENT_TOO_LARGE',
                message: `규정 전체 크기는 ${fmt(LIMITS.maxContentBytes / 1024 / 1024)}MB 이하여야 합니다. 규정을 나누어 관리해 주세요.`,
            });
        }
    }
    return issues;
}

/**
 * 본칙(부칙·별표 밖)에서 서로 다른 장·절 아래 같은 조 번호 — 예) 제1장 제3조와 제2장 제3조(2026-11-15).
 * 같은 부모 아래 중복은 DUPLICATE_SIBLING_NUMBER가 잡으므로 여기서는 부모가 다른 경우만 돌려준다.
 * 장마다 번호를 새로 매긴 기존 규정도 있을 수 있어 validateArticles 오류에 넣지 않고 호출한 쪽이 경고로 쓴다.
 */
export function duplicateMainArticleNumbers(rows: readonly Article[]): { id: string; number: string }[] {
    const byId = new Map(rows.map((a) => [a.id, a]));
    const inSupplementOrAnnex = (a: Article): boolean => {
        const guard = new Set<string>();
        let cur: Article | undefined = a;
        while (cur && !guard.has(cur.id)) {
            if (cur.type === '부칙' || cur.type === '별표') return true;
            guard.add(cur.id);
            cur = cur.parent ? byId.get(cur.parent) : undefined;
        }
        return false;
    };
    const firstParent = new Map<string, string>();
    const out: { id: string; number: string }[] = [];
    for (const a of [...rows].sort((x, y) => x.order - y.order)) {
        if (a.type !== '조' || blank(a.number) || inSupplementOrAnnex(a)) continue;
        const key = compactNumber(a.number);
        const prev = firstParent.get(key);
        if (prev === undefined) firstParent.set(key, a.parent);
        else if (prev !== a.parent) out.push({ id: a.id, number: a.number });
    }
    return out;
}

export function assertValidArticles(rows: readonly Article[]): void {
    const issues = validateArticles(rows);
    if (issues.length) throw new RegulationValidationError(issues);
}
