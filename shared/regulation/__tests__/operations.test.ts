import { describe, expect, it } from 'vitest';
import {
    applyCorrection,
    createBaseline,
    createCommit,
    deleteDraftArticle,
    previewCommit,
    previewCorrection,
    restoreCommitToDraft,
    saveDraftArticle,
    stateFingerprint,
    validateRegulationName,
    RESTORE_CONFIRM_TEXT,
    type BaselineInput,
    type CommitInput,
    type CorrectionInput,
    type NewCommit,
    type RegulationState,
} from '../operations';
import { hashArticles } from '../hash';
import { normalizeArticles } from '../normalize';
import { buildVersionView, effectiveCommitAt } from '../history';
import { parseRichNote } from '../richNote';
import type { Article } from '../types';
import { applyFB, fixtureFA } from './fixtures';

const TODAY = '2025-03-10';
let n = 0;
const ctx = () => ({ today: TODAY, commitId: `C-${++n}` });

const s0 = (): RegulationState => ({ regulationId: 'reg-1', draft: [], commits: [] });
const s1 = (): RegulationState => ({ regulationId: 'reg-1', draft: normalizeArticles(fixtureFA()), commits: [] });

async function baselineInput(state: RegulationState, over: Partial<BaselineInput> = {}): Promise<BaselineInput> {
    const p = await previewCommit(state, 'BASELINE');
    return {
        reason: '기존 규정 이관',
        basis: '테스트 이사회 제1호',
        approved: '2025-01-10',
        effective: '2025-02-01',
        source: '가상 승인본 F-A',
        compared: true,
        draftHash: p.draftHash,
        baseCommitId: p.baseCommitId,
        baseSnapshotHash: p.baseSnapshotHash,
        ...over,
    };
}
async function commitInput(state: RegulationState, over: Partial<CommitInput> = {}): Promise<CommitInput> {
    const p = await previewCommit(state);
    return {
        reason: 'F-B 개정',
        basis: '운영위원회 2025-1호',
        approved: '2025-03-01',
        effective: '2025-04-01',
        draftHash: p.draftHash,
        baseCommitId: p.baseCommitId,
        baseSnapshotHash: p.baseSnapshotHash,
        ...over,
    };
}
const withCommit = (state: RegulationState, commit: NewCommit): RegulationState => ({ ...state, commits: [...state.commits, commit] });

/** S2: S1을 기준본으로 이관한 상태 */
async function s2(): Promise<RegulationState> {
    const st = s1();
    const r = await createBaseline(st, await baselineInput(st), ctx());
    if (!r.ok) throw new Error(r.error.message);
    return withCommit(st, r.commit);
}
/** S2 + F-B 초안 */
async function s2WithFB(): Promise<RegulationState> {
    const st = await s2();
    return { ...st, draft: normalizeArticles(applyFB(st.draft)) };
}
const errCode = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? 'OK' : r.error!.code);
const errKind = (r: { ok: boolean; error?: { kind: string } }) => (r.ok ? 'OK' : r.error!.kind);

describe('초안 저장·삭제 (DRAFT-01)', () => {
    it('T07 새 조문은 ID를 발급하고 줄바꿈을 유지한다', async () => {
        const st = s0();
        const r = await saveDraftArticle(st, { type: '조', number: '제1조', title: '목적', body: '첫 줄\n둘째 줄' }, await hashArticles([]));
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.articleId).toMatch(/^A-[0-9a-f]{12}$/);
        expect(r.draft[0]).toMatchObject({ body: '첫 줄\n둘째 줄', order: 10 });
        expect(r.changed).toBe(true);
    });

    it('T08 규칙 위반은 거부하고 상태를 바꾸지 않는다', async () => {
        const st = s1();
        const h = await hashArticles(st.draft);
        expect(errCode(await saveDraftArticle(st, { type: '조', number: '제9조' }, h))).toBe('VALIDATION');
        expect(errCode(await saveDraftArticle(st, { type: '항', number: '③', body: '본문' }, h))).toBe('VALIDATION');
        expect(errCode(await saveDraftArticle(st, { type: '편', number: '제1편' }, h))).toBe('INVALID_TYPE');
        expect(await hashArticles(st.draft)).toBe(h);
    });

    it('T10 같은 부모에 "제 3 조" 추가는 중복', async () => {
        const st = s1();
        const r = await saveDraftArticle(st, { type: '조', number: '제 3 조', title: '중복', parent: 'ID-1절' }, await hashArticles(st.draft));
        expect(r.ok ? 'OK' : r.error.issues?.[0]?.code).toBe('DUPLICATE_SIBLING_NUMBER');
    });

    it('기존 조문 수정 — 같은 내용이면 changed=false', async () => {
        const st = s1();
        const h = await hashArticles(st.draft);
        const a = st.draft.find((x) => x.id === 'ID-제3조')!;
        const same = await saveDraftArticle(st, { ...a }, h);
        expect(same.ok && same.changed).toBe(false);
        const edited = await saveDraftArticle(st, { ...a, body: '수정' }, h);
        expect(edited.ok && edited.changed).toBe(true);
    });

    it('T14 오래된 해시로 저장·삭제하면 충돌', async () => {
        const st = s1();
        const old = await hashArticles(st.draft);
        const b = await saveDraftArticle(st, { ...st.draft.find((x) => x.id === 'ID-제3조')!, body: 'B가 고침' }, old);
        if (!b.ok) throw new Error();
        const afterB: RegulationState = { ...st, draft: b.draft };
        const a = await saveDraftArticle(afterB, { ...st.draft.find((x) => x.id === 'ID-제4조')!, body: 'A가 고침' }, old);
        expect(errKind(a)).toBe('CONFLICT');
        expect(errKind(await deleteDraftArticle(afterB, 'ID-제4조', old))).toBe('CONFLICT');
    });

    it('T12 하위 항목이 있는 조는 삭제할 수 없다', async () => {
        const st = s1();
        expect(errCode(await deleteDraftArticle(st, 'ID-제2조', await hashArticles(st.draft)))).toBe('HAS_CHILDREN');
    });

    it('하위 없는 조문 삭제, 없는 조문은 충돌', async () => {
        const st = s1();
        const h = await hashArticles(st.draft);
        const r = await deleteDraftArticle(st, 'ID-제4조', h);
        expect(r.ok && r.draft).toHaveLength(13);
        expect(errCode(await deleteDraftArticle(st, 'nope', h))).toBe('ARTICLE_NOT_FOUND');
        expect(errCode(await saveDraftArticle(st, { id: 'nope', type: '조', number: '제9조', title: 't' }, h))).toBe('ARTICLE_NOT_FOUND');
    });
});

describe('T44·T45 기준본 이관 (BASE-01)', () => {
    it('T44 v1.0, 모든 변경이 기준본 이관, 출처·원문 연혁 보존', async () => {
        const st = s1();
        const r = await createBaseline(st, await baselineInput(st), ctx());
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.commit).toMatchObject({ version: 'v1.0', sequence: 1, mode: 'BASELINE', source: '가상 승인본 F-A', changeCount: 14 });
        expect(r.commit.changes.every((c) => c.kind === '기준본 이관')).toBe(true);
        expect(r.commit.dataHash).toBe(await hashArticles(st.draft));
        const note = parseRichNote(r.commit.snapshot.find((a) => a.id === 'ID-제1조')!.note);
        expect(note.ok && note.value.originalHistory).toEqual(['<개정 2020. 1. 1.>']);
    });

    it('T45 출처·대조 확인 누락, 미래 시행일, 두 번째 기준본은 거부', async () => {
        const st = s1();
        expect(errCode(await createBaseline(st, await baselineInput(st, { source: ' ' }), ctx()))).toBe('SOURCE_REQUIRED');
        expect(errCode(await createBaseline(st, await baselineInput(st, { source: 'x'.repeat(2001) }), ctx()))).toBe('SOURCE_TOO_LONG');
        expect((await createBaseline(st, await baselineInput(st, { source: 'x'.repeat(2000) }), ctx())).ok).toBe(true);
        expect(errCode(await createBaseline(st, await baselineInput(st, { compared: false }), ctx()))).toBe('NOT_COMPARED');
        expect(errCode(await createBaseline(st, await baselineInput(st, { approved: '2025-03-01', effective: '2025-03-11' }), ctx()))).toBe(
            'BASELINE_EFFECTIVE_IN_FUTURE',
        );
        const done = await s2();
        const second = await createBaseline(done, await baselineInput(done), ctx());
        expect(second).toMatchObject({ ok: false, error: { kind: 'NOT_ALLOWED', code: 'BASELINE_EXISTS' } });
    });
});

describe('T35·T36 개정 확정 입력 검증 (COMMIT-01)', () => {
    it('T35 빈 초안·변경 없는 초안은 거부', async () => {
        const empty = s0();
        expect(errCode(await createCommit(empty, await commitInput(empty), ctx()))).toBe('EMPTY_DRAFT');
        const st = await s2();
        expect(errCode(await createCommit(st, await commitInput(st), ctx()))).toBe('NO_CHANGES');
    });

    it('T36 사유·근거 누락, 없는 날짜, 미래 승인일, 승인일보다 이른 시행일, 직전보다 이른 시행일', async () => {
        const st = await s2WithFB();
        const cases: [Partial<CommitInput>, string][] = [
            [{ reason: ' ' }, 'REASON_REQUIRED'],
            [{ basis: '' }, 'BASIS_REQUIRED'],
            [{ approved: '2025-02-30' }, 'APPROVED_INVALID'],
            [{ effective: '2025-13-01' }, 'EFFECTIVE_INVALID'],
            [{ approved: '2025-03-11' }, 'APPROVED_IN_FUTURE'],
            [{ approved: '2025-03-01', effective: '2025-02-28' }, 'EFFECTIVE_BEFORE_APPROVED'],
            [{ approved: '2025-01-05', effective: '2025-01-20' }, 'EFFECTIVE_BEFORE_PREVIOUS'], // 직전 시행일 2025-02-01
        ];
        for (const [over, code] of cases) {
            expect(errCode(await createCommit(st, await commitInput(st, over), ctx())), code).toBe(code);
        }
    });

    it('규칙에 맞는 미래 시행일은 허용, 승인일 = 오늘도 허용', async () => {
        const st = await s2WithFB();
        expect((await createCommit(st, await commitInput(st, { approved: TODAY, effective: '2026-01-01' }), ctx())).ok).toBe(true);
    });

    it('첫 확정(제정)은 기준본 없이 개정 확정으로 — 모두 신설', async () => {
        const st = s1();
        const r = await createCommit(st, await commitInput(st, { approved: '2025-01-10', effective: '2025-02-01' }), ctx());
        expect(r.ok && r.commit.changeSummary).toMatchObject({ added: 14, total: 14 });
        expect(r.ok && r.commit.version).toBe('v1.0');
    });
});

describe('T37·T38 검토 후 변경과 중복 확정', () => {
    it('T37 초안 변경·다른 커밋 추가·최신본 정정을 각각 차단', async () => {
        const st = await s2WithFB();
        const input = await commitInput(st);

        const draftChanged: RegulationState = { ...st, draft: st.draft.map((a) => (a.id === 'ID-제3조' ? { ...a, body: '또 고침' } : a)) };
        expect(errCode(await createCommit(draftChanged, input, ctx()))).toBe('DRAFT_CHANGED');

        const other = await createCommit(st, input, ctx());
        if (!other.ok) throw new Error(other.error.message);
        expect(errCode(await createCommit(withCommit(st, other.commit), input, ctx()))).toBe('COMMIT_ADDED');

        const corrected: RegulationState = {
            ...st,
            corrections: [{ id: 'R-1', seq: 1, commitId: st.commits[0]!.id, articleId: 'ID-제3조', after: { title: '신청', body: '참여자는 신청서를 제출 한다.', note: '' } }],
        };
        expect(errCode(await createCommit(corrected, input, ctx()))).toBe('SNAPSHOT_CORRECTED');
    });

    it('T38 정상 확정 후 같은 요청을 다시 보내면 충돌 — 유효 v1.1은 하나', async () => {
        const st = await s2WithFB();
        const input = await commitInput(st);
        const first = await createCommit(st, input, ctx());
        expect(first.ok).toBe(true);
        if (!first.ok) return;
        expect(first.commit).toMatchObject({ version: 'v1.1', sequence: 2, changeCount: 4 });
        expect(first.commit.changeSummary).toMatchObject({ added: 1, modified: 2, deleted: 1, moved: 0 });
        expect(first.commit.dataHash).toBe(await hashArticles(st.draft));

        const after = withCommit(st, first.commit);
        const again = await createCommit(after, input, ctx());
        expect(errKind(again)).toBe('CONFLICT');
        expect(after.commits.filter((c) => c.version === 'v1.1')).toHaveLength(1);
    });

    it('T40·T42 시행일 경계와 같은 시행일의 순번', async () => {
        const st = await s2WithFB();
        const a = await createCommit(st, await commitInput(st, { approved: '2025-03-01', effective: '2025-03-02' }), ctx());
        if (!a.ok) throw new Error();
        let state = withCommit(st, a.commit);
        expect(effectiveCommitAt(state.commits, '2025-03-01')!.version).toBe('v1.0');
        expect(effectiveCommitAt(state.commits, '2025-03-02')!.version).toBe('v1.1');

        state = { ...state, draft: state.draft.map((x) => (x.id === 'ID-제3조' ? { ...x, body: '같은 날 두 번째' } : x)) };
        const b = await createCommit(state, await commitInput(state, { approved: '2025-03-01', effective: '2025-03-02' }), ctx());
        if (!b.ok) throw new Error(b.error.message);
        state = withCommit(state, b.commit);
        expect(effectiveCommitAt(state.commits, '2025-03-02')!.version).toBe('v1.2');
    });
});

describe('T47 초안 복원', () => {
    it('틀린 문구·오래된 해시는 거부, 정상 복원은 초안만 바꾼다', async () => {
        const st = await s2WithFB();
        const h = await hashArticles(st.draft);
        const v0 = st.commits[0]!;
        expect(errCode(await restoreCommitToDraft(st, { commitId: v0.id, expectedHash: h, confirmText: '초안덮어쓰기' }))).toBe('CONFIRM_MISMATCH');
        expect(errCode(await restoreCommitToDraft(st, { commitId: v0.id, expectedHash: 'old', confirmText: RESTORE_CONFIRM_TEXT }))).toBe('DRAFT_CHANGED');

        const commitsBefore = JSON.stringify(st.commits);
        const r = await restoreCommitToDraft(st, { commitId: v0.id, expectedHash: h, confirmText: RESTORE_CONFIRM_TEXT });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.draftHash).toBe(await hashArticles(v0.snapshot));
        expect(JSON.stringify(st.commits)).toBe(commitsBefore);
    });

    it('복원은 그 버전의 정정 적용 결과를 기본으로 한다', async () => {
        const st = await s2WithFB();
        const v0 = st.commits[0]!;
        const withCorr: RegulationState = {
            ...st,
            corrections: [{ id: 'R-1', seq: 1, commitId: v0.id, articleId: 'ID-제3조', after: { title: '신청', body: '정정된 본문', note: '' } }],
        };
        const r = await restoreCommitToDraft(withCorr, { commitId: v0.id, expectedHash: await hashArticles(st.draft), confirmText: RESTORE_CONFIRM_TEXT });
        expect(r.ok && r.draft.find((a) => a.id === 'ID-제3조')!.body).toBe('정정된 본문');
    });
});

describe('단순 정정 (CORRECT-01)', () => {
    const input = (st: RegulationState, over: Partial<CorrectionInput> = {}): CorrectionInput => ({
        commitId: st.commits[st.commits.length - 1]!.id,
        articleId: 'ID-제3조',
        changes: { body: '참여자는 신청서를 제출 한다.' },
        reason: '띄어쓰기 수정',
        confirmed: true,
        ...over,
    });

    it('T52 정정 기록 추가, 초안 같은 필드 갱신, 스냅샷·버전 불변', async () => {
        const st = await s2();
        const before = JSON.stringify(st.commits);
        const plan = await previewCorrection(st, input(st));
        if (!plan.ok) throw new Error(plan.error.message);
        expect(plan.fields).toEqual(['body']);
        expect(plan.draftSyncFields).toEqual(['body']);

        const r = await applyCorrection(st, { ...input(st), planHash: plan.planHash }, { correctionId: 'R-1' });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.correction).toMatchObject({ seq: 1, commitId: st.commits[0]!.id, articleId: 'ID-제3조', reason: '띄어쓰기 수정' });
        expect(r.draft.find((a) => a.id === 'ID-제3조')!.body).toBe('참여자는 신청서를 제출 한다.');
        expect(r.draftChanged).toBe(true);
        expect(JSON.stringify(st.commits)).toBe(before);

        const after: RegulationState = { ...st, draft: r.draft, corrections: [r.correction] };
        const view = buildVersionView(after, st.commits[0]!.id);
        expect(view.commit!.version).toBe('v1.0');
        expect(view.rows.find((x) => x.id === 'ID-제3조')!.body).toBe('참여자는 신청서를 제출 한다.');
        expect((await stateFingerprint(after)).headSnapshotHash).toBe(r.headSnapshotHash);
    });

    it('T53 과거 버전, 번호·부모·구분·순서 변경, 사유·확인 누락은 거부', async () => {
        const base = await s2WithFB();
        const c = await createCommit(base, await commitInput(base), ctx());
        if (!c.ok) throw new Error();
        const st = withCommit(base, c.commit);

        expect(errCode(await previewCorrection(st, input(st, { commitId: st.commits[0]!.id })))).toBe('NOT_LATEST');
        for (const changes of [{ number: '제9조' }, { parent: 'ID-1장' }, { type: '기타' as const }, { order: 1 }, { id: 'X' }]) {
            expect(errCode(await previewCorrection(st, input(st, { changes: { ...changes, body: '수정' } as Partial<Article> }))), JSON.stringify(changes)).toBe(
                'FIELD_NOT_CORRECTABLE',
            );
        }
        expect(errCode(await previewCorrection(st, input(st, { reason: '' })))).toBe('REASON_REQUIRED');
        expect(errCode(await previewCorrection(st, input(st, { reason: 'x'.repeat(1001) })))).toBe('REASON_TOO_LONG');
        expect((await previewCorrection(st, input(st, { reason: 'x'.repeat(1000) }))).ok).toBe(true);
        expect(errCode(await previewCorrection(st, input(st, { confirmed: false })))).toBe('NOT_CONFIRMED');
        expect(errCode(await previewCorrection(st, input(st, { changes: { body: '참여자는 신청서를 제출한다.' } })))).toBe('NO_CHANGES');
    });

    it('T54 같은 필드를 초안에서 따로 고쳤으면 충돌, 다른 필드만 고쳤으면 보존', async () => {
        const st = await s2();
        const sameField: RegulationState = { ...st, draft: st.draft.map((a) => (a.id === 'ID-제3조' ? { ...a, body: '초안에서 따로 고침' } : a)) };
        expect(errCode(await previewCorrection(sameField, input(sameField)))).toBe('DRAFT_FIELD_CONFLICT');

        const otherField: RegulationState = { ...st, draft: st.draft.map((a) => (a.id === 'ID-제3조' ? { ...a, title: '초안 제목' } : a)) };
        const plan = await previewCorrection(otherField, input(otherField));
        if (!plan.ok) throw new Error(plan.error.message);
        const r = await applyCorrection(otherField, { ...input(otherField), planHash: plan.planHash }, { correctionId: 'R-1' });
        expect(r.ok && r.draft.find((a) => a.id === 'ID-제3조')).toMatchObject({ title: '초안 제목', body: '참여자는 신청서를 제출 한다.' });
    });

    it('초안에 그 조문이 없으면 초안에 새로 만들지 않는다', async () => {
        const st = await s2();
        const noArt: RegulationState = { ...st, draft: st.draft.filter((a) => a.id !== 'ID-제4조') };
        const i = input(noArt, { articleId: 'ID-제4조', changes: { body: '담당자는 결과를 보관한다.' } });
        const plan = await previewCorrection(noArt, i);
        if (!plan.ok) throw new Error(plan.error.message);
        expect(plan.draftSyncFields).toEqual([]);
        const r = await applyCorrection(noArt, { ...i, planHash: plan.planHash }, { correctionId: 'R-1' });
        expect(r.ok && r.draft.some((a) => a.id === 'ID-제4조')).toBe(false);
        expect(r.ok && r.draftChanged).toBe(false);
    });

    it('T55 리치 비고를 일반 비고로 정정해도 원문 연혁 유지, 정정 전 연혁 보존 기록', async () => {
        const st = await s2();
        const i = input(st, { articleId: 'ID-제1조', changes: { note: '참고 사항' } });
        const plan = await previewCorrection(st, i);
        if (!plan.ok) throw new Error(plan.error.message);
        const note = parseRichNote(plan.after.note);
        expect(note.ok && note.value).toMatchObject({ plainNote: '참고 사항', originalHistory: ['<개정 2020. 1. 1.>'] });

        const r = await applyCorrection(st, { ...i, planHash: plan.planHash }, { correctionId: 'R-1' });
        if (!r.ok) throw new Error(r.error.message);
        expect(r.preservedHistory).toEqual({ commitId: st.commits[0]!.id, entries: { 'ID-제1조': '<개정 2020. 1. 1.>' } });
        const view = buildVersionView({ ...st, corrections: [r.correction], preservedHistory: [r.preservedHistory] }, st.commits[0]!.id);
        expect(view.rows.find((x) => x.id === 'ID-제1조')!.inlineHistory).toBe('<개정 2020. 1. 1.>');
    });

    it('T56 미리보기 후 다른 정정·초안 변경·계획 변조는 거부', async () => {
        const st = await s2();
        const plan = await previewCorrection(st, input(st));
        if (!plan.ok) throw new Error();

        const otherCorrection: RegulationState = {
            ...st,
            corrections: [{ id: 'R-0', seq: 1, commitId: st.commits[0]!.id, articleId: 'ID-제4조', after: { title: '기록', body: '다른 정정', note: '' } }],
        };
        expect(errCode(await applyCorrection(otherCorrection, { ...input(st), planHash: plan.planHash }, { correctionId: 'R-1' }))).toBe('PLAN_CHANGED');

        const draftChanged: RegulationState = { ...st, draft: st.draft.map((a) => (a.id === 'ID-제4조' ? { ...a, body: '초안 변경' } : a)) };
        expect(errCode(await applyCorrection(draftChanged, { ...input(st), planHash: plan.planHash }, { correctionId: 'R-1' }))).toBe('PLAN_CHANGED');

        expect(errCode(await applyCorrection(st, { ...input(st, { changes: { body: '몰래 바꿈' } }), planHash: plan.planHash }, { correctionId: 'R-1' }))).toBe(
            'PLAN_CHANGED',
        );
        expect(errCode(await applyCorrection(st, { ...input(st), planHash: 'f'.repeat(64) }, { correctionId: 'R-1' }))).toBe('PLAN_CHANGED');
    });
});

describe('규정명 (ADMIN-01)', () => {
    it('1~140자, 줄바꿈 불가', () => {
        expect(validateRegulationName('운영규정')).toEqual({ ok: true, name: '운영규정' });
        expect(errCode(validateRegulationName('  '))).toBe('NAME_REQUIRED');
        expect(errCode(validateRegulationName('운영\n규정'))).toBe('NAME_NEWLINE');
        expect(validateRegulationName('가'.repeat(140)).ok).toBe(true);
        expect(errCode(validateRegulationName('가'.repeat(141)))).toBe('NAME_TOO_LONG');
    });
});
