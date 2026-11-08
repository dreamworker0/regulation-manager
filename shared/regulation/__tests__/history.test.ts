import { beforeEach, describe, expect, it } from 'vitest';
import {
    applyCorrections,
    articleHistory,
    buildVersionView,
    buildViewAt,
    effectiveCommitAt,
    parseHistoryText,
    pendingCommitsAfter,
    snapshotDisplayedHistory,
    type CommitRecord,
    type HistorySources,
} from '../history';
import { parseRichNote, serializeRichNote } from '../richNote';
import { art, applyFB, fixtureFA } from './fixtures';
import { edit, makeCommit, resetSeq } from './historyFixtures';

beforeEach(resetSeq);

/** S2(기준본, 승인 2025-01-10, 시행 2025-02-01) → F-B(승인 2025-03-01, 시행 2025-04-01) */
function s2AndFB() {
    const v0 = makeCommit(null, fixtureFA(), { approved: '2025-01-10', effective: '2025-02-01', reason: '기존 규정 이관' });
    const v1 = makeCommit(v0, applyFB(v0.snapshot), { approved: '2025-03-01', effective: '2025-04-01', reason: 'F-B 개정' });
    return { v0, v1, sources: { commits: [v0, v1] } as HistorySources };
}
const row = (rows: { number: string }[], n: string) => rows.find((r) => r.number === n) as ReturnType<typeof buildVersionView>['rows'][number];

describe('VIEW-01 날짜별 유효 버전', () => {
    it('시행일 이전은 없음, 시행일부터 적용, 미래 시행은 대기', () => {
        const { v0, v1 } = s2AndFB();
        expect(effectiveCommitAt([v0, v1], '2025-01-31')).toBeNull();
        expect(effectiveCommitAt([v0, v1], '2025-02-01')!.id).toBe(v0.id);
        expect(effectiveCommitAt([v0, v1], '2025-03-15')!.id).toBe(v0.id); // 승인됐지만 시행 전
        expect(effectiveCommitAt([v0, v1], '2025-04-01')!.id).toBe(v1.id);
        expect(pendingCommitsAfter([v0, v1], '2025-03-15').map((c) => c.id)).toEqual([v1.id]);
    });

    it('같은 시행일이면 확정 순번이 큰 것 (CORE-05)', () => {
        const v0 = makeCommit(null, fixtureFA(), { approved: '2025-01-10', effective: '2025-02-01' });
        const v1 = makeCommit(v0, edit(v0.snapshot, 'ID-제3조', { body: '바뀜' }), { approved: '2025-01-20', effective: '2025-02-01' });
        expect(effectiveCommitAt([v1, v0], '2025-02-01')!.id).toBe(v1.id);
    });

    it('없는 날짜는 거부', () => {
        expect(() => effectiveCommitAt([], '2025-02-30')).toThrow();
    });

    it('유효 버전이 없으면 빈 화면', () => {
        const { sources } = s2AndFB();
        expect(buildViewAt(sources, '2024-12-31')).toEqual({ commit: null, rows: [] });
    });
});

describe('T48 사건별 연혁', () => {
    it('기준본(첫 확정)은 자동 연혁 없이 원문 연혁만', () => {
        const { v0, sources } = s2AndFB();
        const rows = buildVersionView(sources, v0.id).rows;
        expect(row(rows, '제1조').inlineHistory).toBe('<개정 2020. 1. 1.>');
        expect(rows.filter((r) => r.number !== '제1조').every((r) => !r.inlineHistory && !r.blockHistory)).toBe(true);
    });

    it('F-B: 개정은 원문 날짜와 묶고, 신설·비고 개정·삭제 행 표시', () => {
        const { v1, sources } = s2AndFB();
        const rows = buildVersionView(sources, v1.id).rows;
        expect(row(rows, '제1조').inlineHistory).toBe('<개정 2020. 1. 1., 2025. 3. 1.>');
        expect(row(rows, '제3조의2').inlineHistory).toBe('<신설 2025. 3. 1.>');
        expect(row(rows, '별표1').inlineHistory).toBe('<개정 2025. 3. 1.>');
        expect(row(rows, '제3조').inlineHistory).toBe('');

        const del = row(rows, '제4조 삭제');
        expect(del).toMatchObject({ deleted: true, body: '<2025. 3. 1.>', title: '' });
        // 삭제 행은 원래 자리: 제3조의2 다음, 부칙 앞
        const order = rows.map((r) => r.number);
        expect(order.slice(order.indexOf('제3조'), order.indexOf('부칙') + 1)).toEqual(['제3조', '제3조의2', '제4조 삭제', '부칙']);
    });

    it('과거 버전에는 미래 커밋의 연혁·삭제 행이 없다', () => {
        const { v0, v1 } = s2AndFB();
        const v2 = makeCommit(v1, edit(v1.snapshot, 'ID-제3조', { body: '나중 개정' }), { approved: '2025-06-01', effective: '2025-06-01' });
        const rows = buildVersionView({ commits: [v0, v1, v2] }, v1.id).rows;
        expect(row(rows, '제3조').inlineHistory).toBe('');
        const v0rows = buildVersionView({ commits: [v0, v1, v2] }, v0.id).rows;
        expect(v0rows.some((r) => r.deleted)).toBe(false);
    });

    it('제목만 바꾸면 [제목개정], 이동은 연혁 없음', () => {
        const { v1 } = s2AndFB();
        const v2 = makeCommit(v1, edit(v1.snapshot, 'ID-제3조', { title: '참여 신청' }), { approved: '2025-06-01', effective: '2025-06-01' });
        const etcBefore = makeCommit(
            v2,
            [...v2.snapshot, art('e1', '기타', '', { body: '하나', order: 900 }), art('e2', '기타', '', { body: '둘', order: 910 })],
            { approved: '2025-07-01', effective: '2025-07-01' },
        );
        const moved = makeCommit(
            etcBefore,
            etcBefore.snapshot.map((a) => (a.id === 'e1' ? { ...a, order: 99999 } : a)),
            { approved: '2025-08-01', effective: '2025-08-01' },
        );
        expect(moved.changes.map((c) => c.kind)).toEqual(['이동']);
        const rows = buildVersionView({ commits: [v1, v2, etcBefore, moved] }, moved.id).rows;
        expect(row(rows, '제3조')).toMatchObject({ inlineHistory: '', blockHistory: '[제목개정 2025. 6. 1.]' });
        const e = rows.filter((r) => r.type === '기타');
        expect(e.map((r) => r.inlineHistory)).toEqual(['<신설 2025. 7. 1.>', '<신설 2025. 7. 1.>']);
    });
});

describe('T49 상위·하위 동시 사건과 전문개정', () => {
    it('상위 조와 함께 신설된 항은 신설 표기 생략', () => {
        const { v1 } = s2AndFB();
        const added = [
            ...v1.snapshot,
            art('n5', '조', '제5조', { title: '평가', body: '', parent: 'ID-1절', order: 9000 }),
            art('n5p', '항', '①', { body: '평가한다.', parent: 'n5', order: 9010 }),
        ];
        const v2 = makeCommit(v1, added, { approved: '2025-06-01', effective: '2025-06-01' });
        const rows = buildVersionView({ commits: [v1, v2] }, v2.id).rows;
        const r5 = rows.find((r) => r.id === 'n5')!;
        const r5p = rows.find((r) => r.id === 'n5p')!;
        expect(r5.inlineHistory).toBe('<신설 2025. 6. 1.>');
        expect(r5p.inlineHistory).toBe('');
    });

    it('상위와 함께 삭제된 하위 항은 삭제 행 생략', () => {
        const { v0, v1 } = s2AndFB();
        const without2 = v1.snapshot.filter((a) => !['ID-제2조', 'ID-①', 'ID-1.', 'ID-가.', 'ID-2.', 'ID-②'].includes(a.id));
        const v2 = makeCommit(v1, without2, { approved: '2025-06-01', effective: '2025-06-01' });
        const rows = buildVersionView({ commits: [v0, v1, v2] }, v2.id).rows;
        expect(rows.filter((r) => r.deleted).map((r) => r.number)).toEqual(['제2조 삭제', '제4조 삭제']);
        // 제2조 삭제 행은 제1조 뒤, 제2장 앞
        const order = rows.map((r) => r.number);
        expect(order.indexOf('제2조 삭제')).toBe(order.indexOf('제1조') + 1);
    });

    it('항만 바뀐 조에 전문개정 표기 → 조에는 [전문개정], 항에는 <개정>', () => {
        const { v0, v1 } = s2AndFB();
        const v2 = makeCommit(v1, edit(v1.snapshot, 'ID-①', { body: '복지관은 다음 원칙을 지킨다.' }), {
            approved: '2025-06-01',
            effective: '2025-06-01',
            id: 'C-full',
        });
        const sources: HistorySources = {
            commits: [v0, v1, v2],
            specialHistory: [{ commitId: 'C-full', articleId: 'ID-제2조', type: '전문개정' }],
        };
        expect(v2.changes.map((c) => c.articleId)).toEqual(['ID-①']); // 조 자체는 diff 없음
        const rows = buildVersionView(sources, v2.id).rows;
        expect(row(rows, '제2조')).toMatchObject({ inlineHistory: '', blockHistory: '[전문개정 2025. 6. 1.]' });
        expect(rows.find((r) => r.id === 'ID-①')!.inlineHistory).toBe('<개정 2025. 6. 1.>');
    });

    it('전문개정으로 표기한 커밋의 일반 개정은 생략', () => {
        const { v0, v1 } = s2AndFB();
        const v2 = makeCommit(v1, edit(v1.snapshot, 'ID-제3조', { body: '전부 새로 씀' }), { approved: '2025-06-01', effective: '2025-06-01', id: 'C-x' });
        const rows = buildVersionView({ commits: [v0, v1, v2], specialHistory: [{ commitId: 'C-x', articleId: 'ID-제3조', type: '전문개정' }] }, v2.id).rows;
        expect(row(rows, '제3조')).toMatchObject({ inlineHistory: '', blockHistory: '[전문개정 2025. 6. 1.]' });
    });
});

describe('T50 날짜 묶음과 보존 연혁 (HISTORY-03)', () => {
    it('같은 유형 여러 날짜·중복 날짜를 하나로 묶는다', () => {
        const note = serializeRichNote({
            version: 1,
            tables: [],
            plainNote: '',
            originalHistory: ['<개정 2023. 5. 1.>', '<개정 2020. 1. 1., 2023. 5. 1.>', '[제목개정 2021. 2. 3.]'],
        });
        const v0 = makeCommit(null, edit(fixtureFA(), 'ID-제3조', { note }), { approved: '2025-01-10', effective: '2025-02-01' });
        const v1 = makeCommit(v0, edit(v0.snapshot, 'ID-제3조', { body: '바뀜' }), { approved: '2025-03-01', effective: '2025-03-01' });
        const r = row(buildVersionView({ commits: [v0, v1] }, v1.id).rows, '제3조');
        expect(r.inlineHistory).toBe('<개정 2020. 1. 1., 2023. 5. 1., 2025. 3. 1.>');
        expect(r.blockHistory).toBe('[제목개정 2021. 2. 3.]');
    });

    it('보존 연혁이 있으면 그 커밋까지는 보존 문자열을, 이후는 계산 사건을 붙인다', () => {
        const { v0, v1 } = s2AndFB();
        const v2 = makeCommit(v1, edit(v1.snapshot, 'ID-제1조', { body: '또 개정' }), { approved: '2025-06-01', effective: '2025-06-01' });
        const snapshotBefore = JSON.stringify(v1.snapshot);
        const sources: HistorySources = {
            commits: [v0, v1, v2],
            // K열에서 이관한 연혁: 원문(2020)과 다른 과거 날짜
            preservedHistory: [{ commitId: v1.id, entries: { 'ID-제1조': '<개정 2018. 3. 1., 2025. 3. 1.>' } }],
        };
        expect(row(buildVersionView(sources, v1.id).rows, '제1조').inlineHistory).toBe('<개정 2018. 3. 1., 2025. 3. 1.>');
        expect(row(buildVersionView(sources, v2.id).rows, '제1조').inlineHistory).toBe('<개정 2018. 3. 1., 2025. 3. 1., 2025. 6. 1.>');
        expect(JSON.stringify(v1.snapshot)).toBe(snapshotBefore); // 스냅샷 불변
    });

    it('snapshotDisplayedHistory → 보존 → 같은 표시가 재현된다', () => {
        const { v1, sources } = s2AndFB();
        const view = buildVersionView(sources, v1.id);
        const entries = snapshotDisplayedHistory(view);
        expect(entries['ID-제1조']).toBe('<개정 2020. 1. 1., 2025. 3. 1.>');
        const again = buildVersionView({ ...sources, preservedHistory: [{ commitId: v1.id, entries }] }, v1.id);
        expect(again.rows.map((r) => [r.number, r.inlineHistory, r.blockHistory])).toEqual(
            view.rows.map((r) => [r.number, r.inlineHistory, r.blockHistory]),
        );
    });

    it('보존 문자열이 그 커밋까지의 계산 사건을 대신한다 (K열에 v1.1 날짜가 없던 경우)', () => {
        const { v0, v1 } = s2AndFB();
        const v2 = makeCommit(v1, edit(v1.snapshot, 'ID-제1조', { body: '또 개정' }), { approved: '2025-06-01', effective: '2025-06-01' });
        const sources: HistorySources = {
            commits: [v0, v1, v2],
            preservedHistory: [{ commitId: v1.id, entries: { 'ID-제1조': '<개정 2018. 3. 1.>' } }],
        };
        // v1.1의 계산 사건(2025-03-01)과 원문 연혁(2020)은 보존 문자열로 대체된다
        expect(row(buildVersionView(sources, v1.id).rows, '제1조').inlineHistory).toBe('<개정 2018. 3. 1.>');
        expect(row(buildVersionView(sources, v2.id).rows, '제1조').inlineHistory).toBe('<개정 2018. 3. 1., 2025. 6. 1.>');
        // 보존 이전 버전에는 영향 없음
        expect(row(buildVersionView(sources, v0.id).rows, '제1조').inlineHistory).toBe('<개정 2020. 1. 1.>');
    });

    it('parseHistoryText는 없는 날짜를 버린다', () => {
        expect(parseHistoryText('<개정 2020. 1. 1., 2025. 2. 30.>')).toEqual([{ kind: '개정', date: '2020-01-01' }]);
    });
});

describe('정정 오버레이 (T52·T55)', () => {
    it('정정은 표시에 반영되지만 스냅샷·버전·연혁은 그대로', () => {
        const { v0, v1 } = s2AndFB();
        const before = JSON.stringify(v1.snapshot);
        const sources: HistorySources = {
            commits: [v0, v1],
            corrections: [
                { id: 'R-1', seq: 1, commitId: v1.id, articleId: 'ID-제3조', after: { title: '신청', body: '참여자는 신청서를 제출한다 .', note: '' } },
                { id: 'R-2', seq: 2, commitId: v1.id, articleId: 'ID-제3조', after: { title: '신청', body: '참여자는 신청서를 제출 한다.', note: '' } },
            ],
        };
        const view = buildVersionView(sources, v1.id);
        expect(row(view.rows, '제3조')).toMatchObject({ body: '참여자는 신청서를 제출 한다.', inlineHistory: '' });
        expect(view.commit!.version).toBe('v1.1');
        expect(JSON.stringify(v1.snapshot)).toBe(before);
        // 다른 커밋의 정정은 섞이지 않는다
        expect(row(buildVersionView(sources, v0.id).rows, '제3조').body).toBe('참여자는 신청서를 제출한다.');
    });

    it('리치 비고를 일반 비고로 정정해도 원문 연혁은 남고, 새 개정 연혁은 없다', () => {
        const { v0, v1 } = s2AndFB();
        const corrected = applyCorrections(v1, [
            { id: 'R-1', seq: 1, commitId: v1.id, articleId: 'ID-제1조', after: { title: '목적', body: v1.snapshot.find((a) => a.id === 'ID-제1조')!.body, note: '참고 사항' } },
        ]);
        const note = parseRichNote(corrected.find((a) => a.id === 'ID-제1조')!.note);
        expect(note.ok && note.value).toMatchObject({ plainNote: '참고 사항', originalHistory: ['<개정 2020. 1. 1.>'] });

        const view = buildVersionView(
            {
                commits: [v0, v1],
                corrections: [{ id: 'R-1', seq: 1, commitId: v1.id, articleId: 'ID-제1조', after: { title: '목적', body: '본문', note: '참고 사항' } }],
            },
            v1.id,
        );
        expect(row(view.rows, '제1조').inlineHistory).toBe('<개정 2020. 1. 1., 2025. 3. 1.>');
    });
});

describe('T46 조항별 이력', () => {
    it('제1조: 기준본 이관 → 수정, 승인일·시행일·사유·영구 ID', () => {
        const { v0, v1 } = s2AndFB();
        const h = articleHistory([v1, v0] as CommitRecord[], 'ID-제1조');
        expect(h.map((e) => [e.version, e.kind, e.approved, e.effective, e.reason])).toEqual([
            ['v1.0', '기준본 이관', '2025-01-10', '2025-02-01', '기존 규정 이관'],
            ['v1.1', '수정', '2025-03-01', '2025-04-01', 'F-B 개정'],
        ]);
        expect(h[1]!.fields).toEqual(['body']);
        expect(h.every((e) => (e.after ?? e.before)!.id === 'ID-제1조')).toBe(true);
    });
});
