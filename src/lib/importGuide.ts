/**
 * 가져오기 도우미(2026-12-03) — 가져오기 화면 오른쪽(휴대폰에서는 위)에서 "지금 상황 한 문장 + 할 일 하나 + 고를 단추"를 보여 준다.
 * 사용자 요청: "처음 하는 사람은 무엇을 하라는 것인지 모르겠다. 상황을 알려 주고 선택지를 주면 골라서 진행하고 싶다."
 *
 * - AI가 아니다. 화면이 이미 아는 상태(원문·나누기·분석 오류·비교 계획)만 보고 규칙으로 정한다 —
 *   바로 뜨고, 비용이 없고, 엉뚱한 말을 하지 않으며, 원문을 밖으로 보내지 않는다.
 * - 한 번에 하나만 묻는다. 순서: 원문 넣기 → 규정집 나누기 → 첫 조문 앞 내용 → 한 번에 고치기 → (AI 번호 정리 제안) → 남은 오류 → 비교 → 반영.
 * - AI 번호 정리(2026-12-04)는 기관이 켠 경우에만, 사용자가 단추를 눌러야 원문 일부가 전송된다. 도우미 자체는 AI가 아니다.
 * - 단추는 화면에 이미 있는 동작을 그대로 부른다(id로 넘기고 화면이 실행). 자세한 목록은 아래 원래 화면에 그대로 있다.
 */
import type { ParseIssue } from '../../shared/regulation';

export type GuideStep = 'input' | 'split' | 'fix' | 'compare' | 'apply';

export const GUIDE_STEPS: { key: GuideStep; label: string }[] = [
    { key: 'input', label: '원문 넣기' },
    { key: 'split', label: '규정 나누기' },
    { key: 'fix', label: '오류 고치기' },
    { key: 'compare', label: '초안과 비교' },
    { key: 'apply', label: '초안에 넣기' },
];

export type GuideActionId =
    | 'open-file'
    | 'focus-text'
    | 'sample'
    | 'split-create'
    | 'split-keep-first'
    | 'split-dismiss'
    | 'show-split'
    | 'preamble-keep'
    | 'preamble-exclude'
    | 'jump-preamble'
    | 'bulk-apply'
    | 'bulk-preview'
    | 'jump-error'
    | 'next-error'
    | 'show-errors'
    | 'compare'
    | 'apply'
    | 'show-plan'
    | 'go-edit'
    | 'undo-fix'
    | 'ai-levels'
    | 'ai-apply'
    | 'ai-preview'
    | 'ai-dismiss'
    | `fix:${string}`;

export interface GuideAction {
    id: GuideActionId;
    label: string;
    primary?: boolean;
}

export interface GuideState {
    step: GuideStep;
    /** 나누기가 없는 원문이면 '규정 나누기' 단계를 건너뛴 것으로 보인다 */
    skipped: GuideStep[];
    tone: 'info' | 'warning' | 'success' | 'busy';
    title: string;
    body?: string;
    actions: GuideAction[];
}

export interface GuideInput {
    hasText: boolean;
    /** 파일 읽는 중·분석 중·서버 계산 중 */
    working: string | null;
    practice: boolean;
    isAdmin: boolean;
    bookParts: number;
    bookPending: boolean;
    /** 나누기를 거쳐 왔는지(넘겨받은 원문이거나 나누기를 마침) — 단계 표시용 */
    splitDone: boolean;
    preamble: 'error' | 'exclude' | 'keep';
    preambleLines: number;
    /** 첫 조문 앞에 목차(쪽 번호가 붙은 장·절 줄)가 있는지 — 있으면 빼기를 권한다(목차는 규정에서 저절로 만들어진다) */
    preambleToc: boolean;
    errors: readonly ParseIssue[];
    /** 지금 보여 줄 오류 위치(errors 안) */
    errorIndex: number;
    /** 이 오류에 붙일 수 있는 바로 고치기 단추(lib/importFixes) — 입력이 필요 없는 것만 */
    errorFixes: { key: string; label: string }[];
    bulk: { before: number; after: number; lines: number } | null;
    /** 방금 고쳐서 되돌릴 수 있는지 */
    canUndo: boolean;
    ok: boolean;
    rows: number;
    plan: { ok: boolean; changed: number; added: number; modified: number; deleted: number; problem?: string } | null;
    /** 방금 초안에 반영했는지 */
    applied: boolean;
    /**
     * AI 번호 단계 정리(2026-12-04, 'AI 원문 정리' 토글을 켠 기관만) — 규칙으로 못 고친 오류가 남았을 때 마지막 단계.
     * available: 지금 맡길 수 있는지, plan: AI 답으로 만든 제안(오류가 줄 때만)
     */
    ai?: { available: boolean; plan: { before: number; after: number; lines: number } | null };
}

/** 오류를 처음 쓰는 사람이 알아듣게 — 원래 메시지는 아래 목록에 그대로 있다 */
export function explainIssue(i: ParseIssue): string {
    switch (i.code) {
        case 'DUPLICATE_PATH':
            // 항·호·목이면 [번호 이어 매기기] 단추가 함께 나온다(lib/importFixes, 2026-12-03)
            // 조 번호가 겹치면 '1부터 다시 매김' 설명이 맞지 않아 알아듣지 못했다(2026-12-21) — 조와 항·호·목을 나눠 말한다
            if (/조이\(가\) 두 번|조 번호를 두 번/.test(i.message)) {
                return `${i.message} 원문에서 조 번호를 잘못 쓴 곳이에요. 뒤쪽 조의 번호를 바로잡거나(뒤 조들도 하나씩 밀릴 수 있어요), 같은 조가 두 번 들어갔으면 하나를 지워 주세요.`;
            }
            return `${i.message} 한 조 안에서 번호를 1부터 다시 매긴 경우가 많아요. 앞 번호에 이어 매기거나(예: 두 번째 ①을 ②로), 그 줄로 가서 직접 고쳐 주세요.`;
        case 'ORPHAN_ITEM':
        case 'ORPHAN_PARAGRAPH':
        case 'ORPHAN_SUBITEM':
        case 'ORPHAN_SECTION':
            return '이 번호 줄 앞에 속할 조가 없어요. 목차·결재란처럼 규정 본문이 아닌 줄이면 지우고, 앞 문장이 끊긴 것이면 앞 줄에 이어 붙여 주세요.';
        case 'VALIDATION':
            return `${i.message} 그 줄로 가서 고쳐 주세요.`;
        case 'INPUT_TOO_LONG':
            return '원문이 너무 길어요. 규정 하나씩 나눠서 넣어 주세요.';
        default:
            return `${i.message} 그 줄로 가서 고쳐 주세요.`;
    }
}

export function importGuide(g: GuideInput): GuideState {
    const skipped: GuideStep[] = g.bookParts > 1 || g.splitDone ? [] : ['split'];
    const state = (step: GuideStep, s: Omit<GuideState, 'step' | 'skipped'>): GuideState => ({ step, skipped, ...s });

    if (g.applied) {
        return state('apply', {
            tone: 'success',
            title: '초안에 넣었어요',
            body: '규정 편집에서 원본과 한 번 대조한 뒤, 검토·확정에서 기존 승인일·시행일을 넣고 확정하면 끝나요.',
            actions: [{ id: 'go-edit', label: '규정 편집으로 가기', primary: true }],
        });
    }
    if (!g.hasText) {
        return state('input', {
            tone: 'info',
            title: '규정 원문을 넣어 주세요',
            body: '한글(HWP·HWPX)·워드·PDF 파일을 열거나 글을 붙여 넣으면 돼요. 규정 여러 개가 든 규정집도 그대로 넣으세요 — 나눠 드려요.',
            actions: [
                { id: 'open-file', label: '파일 열기', primary: true },
                { id: 'focus-text', label: '글 붙여 넣기' },
                ...(g.practice ? [{ id: 'sample' as const, label: '연습용 예문 넣기' }] : []),
            ],
        });
    }
    if (g.working) {
        // 오류를 고치는 중(AI 번호 정리 등)이면 단계는 '오류 고치기'에 둔다(2026-12-04)
        return state(g.plan || g.ok ? 'compare' : g.errors.length ? 'fix' : 'input', { tone: 'busy', title: g.working, actions: [] });
    }
    if (g.bookPending) {
        return state('split', {
            tone: 'info',
            title: `규정 ${g.bookParts}개가 든 규정집이에요`,
            body: g.isAdmin
                ? `규정은 하나씩 따로 관리해요. 첫 규정은 여기 남기고 나머지 ${g.bookParts - 1}개는 새 규정으로 만들어요. 오류가 없는 규정은 초안까지 넣고, 오류가 남은 규정은 그 규정에서 이어서 고쳐요. 나뉜 곳과 이름은 아래 목록에서 확인할 수 있어요.`
                : '규정은 하나씩 따로 관리해요. 새 규정은 기관관리자가 만들 수 있어요. 여기에는 첫 규정만 남길 수 있어요.',
            actions: g.isAdmin
                ? [
                      { id: 'split-create', label: `나눠서 만들기`, primary: true },
                      { id: 'show-split', label: '나뉜 목록 보기' },
                      { id: 'split-dismiss', label: '한 규정으로 넣기' },
                  ]
                : [
                      { id: 'split-keep-first', label: '첫 규정만 남기기', primary: true },
                      { id: 'split-dismiss', label: '한 규정으로 넣기' },
                  ],
        });
    }
    if (g.preamble === 'error' && g.preambleLines > 0) {
        return state('fix', {
            tone: 'warning',
            title: `맨 앞 ${g.preambleLines}줄은 조문이 아니에요`,
            body: g.preambleToc
                ? '제목·기관명과 목차가 들어 있어요. 목차는 규정을 넣으면 저절로 만들어지니 빼는 것을 권해요. 남기면 맨 앞에 ‘기타’ 항목으로 들어가요.'
                : '제목·기관명·제정일 같은 줄이에요. 규정에 남겨 둘까요, 뺄까요? 남기면 맨 앞에 ‘기타’ 항목으로 들어가요.',
            actions: g.preambleToc
                ? [
                      { id: 'preamble-exclude', label: '빼기', primary: true },
                      { id: 'preamble-keep', label: '남겨 두기' },
                      { id: 'jump-preamble', label: '그 줄 보기' },
                  ]
                : [
                      { id: 'preamble-keep', label: '남겨 두기', primary: true },
                      { id: 'preamble-exclude', label: '빼기' },
                      { id: 'jump-preamble', label: '그 줄 보기' },
                  ],
        });
    }
    if (g.bulk) {
        return state('fix', {
            tone: 'warning',
            title: `번호 모양 때문에 생긴 오류를 한 번에 고칠 수 있어요`,
            body: `오류 ${g.bulk.before}건이 ${g.bulk.after}건으로 줄어요. 원문 ${g.bulk.lines}줄의 번호만 바꾸고, 고친 뒤 되돌릴 수 있어요.`,
            actions: [
                { id: 'bulk-apply', label: '한 번에 고치기', primary: true },
                { id: 'bulk-preview', label: '바뀌는 줄 보기' },
            ],
        });
    }
    if (g.ai?.plan) {
        const p = g.ai.plan;
        return state('fix', {
            tone: 'warning',
            title: 'AI가 고른 번호 단계로 고치면 오류가 줄어요',
            body: `오류 ${p.before}건이 ${p.after}건으로 줄어요. 원문 ${p.lines}줄의 번호 표시만 바꾸고 글자는 그대로예요. AI 판단이라 틀릴 수 있으니 바뀌는 줄을 보고 고르세요. 고친 뒤 되돌릴 수 있어요.`,
            actions: [
                { id: 'ai-apply', label: '제안대로 고치기', primary: true },
                { id: 'ai-preview', label: '바뀌는 줄 보기' },
                { id: 'ai-dismiss', label: '버리기' },
            ],
        });
    }
    if (g.errors.length > 0) {
        const k = Math.min(g.errorIndex, g.errors.length - 1);
        const e = g.errors[k]!;
        return state('fix', {
            tone: 'warning',
            title: g.errors.length === 1 ? '고칠 곳이 1곳 남았어요' : `고칠 곳이 ${g.errors.length}곳 남았어요 (${k + 1}번째)`,
            body: `${e.line ? `${e.line}행: ` : ''}${explainIssue(e)}`,
            actions: [
                ...g.errorFixes.map((f, n) => ({ id: `fix:${f.key}` as const, label: f.label, primary: n === 0 })),
                ...(e.line ? [{ id: 'jump-error' as const, label: `${e.line}행으로 가기`, primary: g.errorFixes.length === 0 }] : []),
                ...(g.errors.length > 1 ? [{ id: 'next-error' as const, label: '다음 오류' }] : []),
                // 규칙 단추가 없을 때 마지막 단계로 AI에게 번호 단계를 맡긴다(사용자 결정 12-04 "규칙 먼저, AI는 마지막 단계")
                ...(g.ai?.available ? [{ id: 'ai-levels' as const, label: 'AI에게 번호 정리 맡기기' }] : []),
                ...(g.canUndo ? [{ id: 'undo-fix' as const, label: '방금 고친 것 되돌리기' }] : []),
            ],
        });
    }
    if (g.ok && !g.plan) {
        return state('compare', {
            tone: 'success',
            title: `오류가 없어요 — 항목 ${g.rows}개를 읽었어요`,
            body: '이제 지금 초안과 비교해서 무엇이 새로 들어가고 바뀌는지 볼게요. 아직 저장되지 않아요.',
            actions: [{ id: 'compare', label: '초안과 비교하기', primary: true }],
        });
    }
    if (g.plan && !g.plan.ok) {
        return state('compare', {
            tone: 'warning',
            title: '이대로는 초안에 넣을 수 없어요',
            body: g.plan.problem ?? '아래 반영 계획의 안내를 확인해 주세요.',
            actions: [{ id: 'show-plan', label: '안내 보기', primary: true }],
        });
    }
    if (g.plan && g.plan.changed === 0) {
        return state('apply', {
            tone: 'success',
            title: '지금 초안과 같아요',
            body: '넣을 변경이 없어요. 규정 편집에서 내용을 확인하세요.',
            actions: [{ id: 'go-edit', label: '규정 편집으로 가기', primary: true }],
        });
    }
    if (g.plan) {
        const parts = [g.plan.added && `새로 ${g.plan.added}개`, g.plan.modified && `바뀜 ${g.plan.modified}개`, g.plan.deleted && `지워짐 ${g.plan.deleted}개`].filter(Boolean).join(', ');
        return state('apply', {
            tone: 'info',
            title: '초안에 넣을 준비가 됐어요',
            body: `${parts || `바뀌는 항목 ${g.plan.changed}개`}. 넣어도 확정본은 그대로이고, 검토·확정을 해야 공식 규정이 돼요.`,
            actions: [
                { id: 'apply', label: '초안에 넣기', primary: true },
                { id: 'show-plan', label: '바뀌는 항목 보기' },
            ],
        });
    }
    // 분석이 아직 따라오지 못한 짧은 순간 등
    return state('input', { tone: 'busy', title: '원문을 살펴보는 중이에요', actions: [] });
}
