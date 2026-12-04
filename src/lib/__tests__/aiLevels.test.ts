/**
 * AI 번호 단계 정리 — 웹 쪽 규칙(2026-12-04). AI 답(줄마다 단계)은 시험용으로 정해 넣는다.
 */
import { describe, expect, it } from 'vitest';
import { parseRegulationText } from '../../../shared/regulation';
import { planAllFixes } from '../importFixes';
import { aiLevelBlocks, planAiLevels } from '../aiLevels';

const parse = (t: string) => parseRegulationText(t, { preamble: 'exclude' });

// 규칙이 못 고치는 모양: 조 없이 '1) 목적'으로 쓴 지침(규칙은 '1. 목적'만 조로 바꾼다)
const TEXT = ['1) 목적', '이 지침은 목적을 정한다.', '2) 적용 범위', '이 지침은 직원에게 적용한다.', '(1) 정규직', '(2) 계약직', '3) 시행', '공포한 날부터 시행한다.'].join('\n');

describe('보낼 묶음', () => {
    it('규칙으로 못 고치는 원문 — 조가 없으면 경계 사이 전체를 줄 번호와 함께', () => {
        const r = parse(TEXT);
        expect(r.ok).toBe(false);
        expect(planAllFixes(TEXT, parse, r)).toBeNull();
        const { blocks, cut } = aiLevelBlocks(TEXT, r);
        expect(cut).toBe(false);
        expect(blocks).toHaveLength(1);
        expect(blocks[0]!.lines.map((l) => l.line)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it('오류가 난 조만 보낸다 — 다른 조는 보내지 않는다', () => {
        const text = ['제1조(목적) 목적', '제2조(절차) 절차', '(1) 신청', '1) 서류', '(1) 사본', '제3조(시행) 시행한다.'].join('\n');
        const r = parse(text);
        const lines = aiLevelBlocks(text, r).blocks.flatMap((b) => b.lines.map((l) => l.line));
        expect(lines.length).toBeGreaterThan(0);
        expect(lines).not.toContain(1);
        expect(lines).not.toContain(6);
    });

    it('오류가 없으면 보낼 것이 없다', () => {
        expect(aiLevelBlocks('제1조(목적) 목적', parse('제1조(목적) 목적')).blocks).toEqual([]);
    });
});

describe('AI가 고른 단계 적용', () => {
    it('번호 표시만 바꾸고, 다시 분석해 오류가 줄면 제안 — 글자는 그대로', () => {
        const plan = planAiLevels(
            TEXT,
            [
                { line: 1, level: '조' },
                { line: 3, level: '조' },
                { line: 5, level: '호' },
                { line: 6, level: '호' },
                { line: 7, level: '조' },
            ],
            parse,
        )!;
        expect(plan).not.toBeNull();
        expect([plan.before, plan.after]).toEqual([4, 0]);
        expect(plan.text.split('\n')).toEqual(['제1조(목적)', '이 지침은 목적을 정한다.', '제2조(적용 범위)', '이 지침은 직원에게 적용한다.', '1. 정규직', '2. 계약직', '제3조(시행)', '공포한 날부터 시행한다.']);
        expect(plan.groups[0]!.kind).toBe('ai-levels');
        expect(plan.groups[0]!.changes).toHaveLength(5);
    });

    it('글 — 번호가 아니라 앞 문장에 이어지는 줄은 앞 줄에 붙인다', () => {
        const text = '제1조(목적) 다음과 같다.\n① 첫째\n② 둘째\n① 결재란 담당\n제2조(범위) 범위';
        const r = parse(text);
        expect(r.ok).toBe(false);
        const plan = planAiLevels(text, [{ line: 4, level: '글' }], parse, r)!;
        expect(plan.text).toBe('제1조(목적) 다음과 같다.\n① 첫째\n② 둘째 ① 결재란 담당\n제2조(범위) 범위');
        expect(plan.after).toBe(0);
    });

    it('오류가 줄지 않으면(AI가 틀리면) 제안하지 않는다 — 원문은 그대로', () => {
        expect(planAiLevels(TEXT, [{ line: 1, level: '목' }, { line: 3, level: '목' }], parse)).toBeNull();
        expect(planAiLevels(TEXT, [], parse)).toBeNull();
        // 번호가 아닌 줄·범위 밖 줄은 무시
        expect(planAiLevels(TEXT, [{ line: 2, level: '항' }, { line: 99, level: '항' }], parse)).toBeNull();
    });
});
