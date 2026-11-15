import { describe, expect, it } from 'vitest';
import {
    compareArticles,
    comparisonFileName,
    noteToLines,
    prepareComparison,
    regulationFileName,
    safeFileName,
    MAX_COMPARE_GROUPS,
} from '../compare';
import { normalizeArticles } from '../normalize';
import { RICH_NOTE_PREFIX, serializeRichNote } from '../richNote';
import { art, applyFB, fixtureFA } from './fixtures';

const s2 = () => normalizeArticles(fixtureFA());

describe('T57 하위 항만 바뀌어도 조 전체 문맥', () => {
    it('① 본문만 수정 → 제2조 한 묶음, 3단계 들여쓰기, 변경 항목 표시', () => {
        const before = s2();
        const after = before.map((a) => (a.id === 'ID-①' ? { ...a, body: '복지관은 다음 원칙을 지킨다.' } : a));
        const { groups } = compareArticles(before, after);
        expect(groups).toHaveLength(1);
        const g = groups[0]!;
        expect(g.label).toBe('제2조(운영 원칙)');
        expect(g.summary).toBe('수정: ①(본문)');
        expect(g.after.map((l) => [l.indent, l.text])).toEqual([
            [0, '제2조(운영 원칙)'],
            [1, '① 복지관은 다음 원칙을 지킨다.'],
            [2, '1. 이용자의 권리를 존중한다.'],
            [3, '가. 이용자의 의견을 듣는다.'],
            [2, '2. 개인정보를 보호한다.'],
            [1, '② 담당자는 운영 결과를 기록한다.'],
        ]);
        expect(g.before[1]!.text).toBe('① 복지관은 다음 각 호의 원칙을 준수한다.');
        expect(g.after.filter((l) => l.changed).map((l) => l.articleId)).toEqual(['ID-①']);
    });
});

describe('T58 비교 조합', () => {
    it('EMPTY → 첫 확정본: 모든 묶음의 현행 칸이 (신설)', () => {
        const { groups } = compareArticles([], s2());
        expect(groups.map((g) => g.label)).toEqual([
            '제1장 총칙',
            '제1조(목적)',
            '제2조(운영 원칙)',
            '제2장 프로그램',
            // 절도 자기 묶음이다 — 예전에는 상위 장 묶음에 섞였다(2026-11-15)
            '제1절 운영',
            '제3조(신청)',
            '제4조(기록)',
            '부칙',
            '별표1 신청서',
        ]);
        expect(groups.every((g) => g.before.length === 1 && g.before[0]!.text === '(신설)')).toBe(true);
    });

    it('F-B: 신설은 (신설), 삭제는 (삭제), 순서는 조문 순서', () => {
        const before = s2();
        const { groups } = compareArticles(before, normalizeArticles(applyFB(before)));
        expect(groups.map((g) => [g.label, g.summary])).toEqual([
            ['제1조(목적)', '수정: 제1조(본문)'],
            ['제3조의2(취소)', '신설: 제3조의2'],
            ['제4조(기록)', '삭제: 제4조'],
            ['별표1 신청서', '수정: 별표1(비고)'],
        ]);
        expect(groups[1]!.before[0]!.text).toBe('(신설)');
        expect(groups[2]!.after[0]!.text).toBe('(삭제)');
        expect(groups[2]!.before[0]!.text).toBe('제4조(기록) 담당자는 프로그램 운영 결과를 보관한다.');
    });

    it('사유 기본값: 확정본은 커밋 사유, 초안은 공란 + 미확정 경고', () => {
        const before = s2();
        const after = normalizeArticles(applyFB(before));
        const fixed = prepareComparison(before, after, { baseLabel: 'v1.0', targetLabel: 'v1.1', isDraft: false, targetCommitReason: 'F-B 개정' });
        expect(fixed).toMatchObject({ ok: true, reason: 'F-B 개정', warning: null });
        const draft = prepareComparison(before, after, { baseLabel: 'v1.0', targetLabel: 'DRAFT', isDraft: true });
        expect(draft).toMatchObject({ ok: true, reason: '' });
        expect(draft.ok && draft.warning).toContain('승인·확정된 규정이 아닙니다');
        const typed = prepareComparison(before, after, { baseLabel: 'v1.0', targetLabel: 'v1.1', isDraft: false, reason: '직접 입력', targetCommitReason: 'F-B 개정' });
        expect(typed.ok && typed.reason).toBe('직접 입력');
    });

    it('사유 4,000자 허용, 4,001자 거부. 변경 없으면 거부', () => {
        const before = s2();
        const after = normalizeArticles(applyFB(before));
        const req = { baseLabel: 'v1.0', targetLabel: 'v1.1', isDraft: false };
        expect(prepareComparison(before, after, { ...req, reason: 'x'.repeat(4000) }).ok).toBe(true);
        expect(prepareComparison(before, after, { ...req, reason: 'x'.repeat(4001) })).toMatchObject({ ok: false, code: 'REASON_TOO_LONG' });
        expect(prepareComparison(before, before, req)).toMatchObject({ ok: false, code: 'NO_CHANGES' });
    });
});

describe('T59 비고·표만 바뀐 경우', () => {
    it('일반 비고만 바뀌면 양쪽 칸에 전후 비고가 모두 나온다', () => {
        const before = s2();
        const after = before.map((a) => (a.id === 'ID-별표1' ? { ...a, note: '서명 후 제출' } : a));
        const g = compareArticles(before, after).groups[0]!;
        expect(g.before.map((l) => l.text)).not.toContain('서명 후 제출');
        expect(g.after.map((l) => l.text)).toEqual(['별표1 신청서 신청인 정보를 작성한다.', '[별지/비고]', '서명 후 제출']);
    });

    it('표 셀만 바뀌면 양쪽에 셀 값이 펼쳐진다', () => {
        const table = (cell: string) =>
            serializeRichNote({
                version: 1,
                tables: [{ caption: '수수료', rows: [[{ text: '구분', rowspan: 1, colspan: 1, header: true }, { text: cell, rowspan: 1, colspan: 1, header: false }]] }],
                plainNote: '',
                originalHistory: [],
            });
        const before = s2().map((a) => (a.id === 'ID-별표1' ? { ...a, note: table('1,000원') } : a));
        const after = before.map((a) => (a.id === 'ID-별표1' ? { ...a, note: table('2,000원') } : a));
        const g = compareArticles(before, after).groups[0]!;
        expect(g.before.map((l) => l.text)).toContain('구분 | 1,000원');
        expect(g.after.map((l) => l.text)).toContain('구분 | 2,000원');
        expect(g.after.map((l) => l.text)).toContain('[표 1 수수료]');
        expect(g.summary).toBe('수정: 별표1(비고)');
    });

    it('깨진 비고 데이터도 숨기지 않고 원문 그대로 보여준다', () => {
        expect(noteToLines(RICH_NOTE_PREFIX + '{broken')).toEqual([RICH_NOTE_PREFIX + '{broken']);
    });
});

describe('T60 출력 한도 250', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => art(`a${i}`, '조', `제${i + 1}조`, { title: 't', body: 'b', order: (i + 1) * 10 }));

    it('250개 허용, 251개는 조용히 자르지 않고 분할 안내', () => {
        expect(prepareComparison([], many(MAX_COMPARE_GROUPS), { baseLabel: 'EMPTY', targetLabel: 'v1.0', isDraft: false }).ok).toBe(true);
        const r = prepareComparison([], many(MAX_COMPARE_GROUPS + 1), { baseLabel: 'EMPTY', targetLabel: 'v1.0', isDraft: false });
        expect(r).toMatchObject({ ok: false, code: 'TOO_MANY_GROUPS', total: 251 });
        expect(!r.ok && r.message).toContain('나누어');
    });
});

describe('출력 파일명 (EXPORT-01)', () => {
    it('확정본: {규정명}_확정본_{v1-3}_{시행일}', () => {
        expect(regulationFileName('운영규정', 'v1.3', '2025-04-01')).toBe('운영규정_확정본_v1-3_2025-04-01');
    });
    it('대비표: 버전명과 한국 시간 타임스탬프', () => {
        const now = new Date('2025-03-01T15:05:00Z'); // KST 2025-03-02 00:05
        expect(comparisonFileName('운영규정', 'v1.0', 'DRAFT', now)).toBe('운영규정_신구조문대비표_v1.0_대_DRAFT_20250302_0005');
    });
    it('금지 문자는 _로 바꾼다', () => {
        expect(safeFileName('인사/회계: "규정"?')).toBe('인사_회계_ _규정__');
    });
});
