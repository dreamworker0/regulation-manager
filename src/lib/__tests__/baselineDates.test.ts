/**
 * 기준본 날짜 추정(2026-12-04) — 마지막 부칙에서 시행일·승인일을 찾는다.
 */
import { describe, expect, it } from 'vitest';
import { parseRegulationText } from '../../../shared/regulation';
import { baselineDateProblem, guessBaselineDates } from '../baselineDates';

const guess = (lines: string[]) => guessBaselineDates(parseRegulationText(['제1조(목적) 목적을 정한다.', ...lines].join('\n'), { preamble: 'exclude' }).rows);

describe('부칙에서 날짜 찾기', () => {
    it('마지막 부칙의 "…부터 시행한다"가 시행일, 부칙 머리 날짜가 승인일', () => {
        const g = guess(['부칙 <2020. 1. 1.>', '이 규정은 2020년 1월 1일부터 시행한다.', '부   칙 (2024. 2. 28.)', '제1조(시행일) 이 규정은 2024년 3월 1일부터 시행한다.', '제2조(경과조치) 종전 규정에 따른다.']);
        expect(g).toMatchObject({ approved: '2024-02-28', effective: '2024-03-01', from: 'sentence' });
        expect(g.evidence).toContain('2024년 3월 1일부터 시행');
    });

    it('문장에 날짜가 없으면 부칙 머리 날짜를 시행일로도 쓴다', () => {
        expect(guess(['부칙(2023.7.15)', '이 규정은 이사회 승인한 날부터 시행한다.'])).toMatchObject({ approved: '2023-07-15', effective: '2023-07-15', from: 'heading' });
    });

    it('머리 날짜가 없으면 승인일도 시행일과 같게', () => {
        expect(guess(['부칙', '이 규정은 2022. 5. 1.부터 시행한다.'])).toMatchObject({ approved: '2022-05-01', effective: '2022-05-01' });
    });

    it('마지막 부칙에 날짜가 없으면 옛 부칙 날짜로 채우지 않는다', () => {
        expect(guess(['부칙 <2020. 1. 1.>', '이 규정은 2020년 1월 1일부터 시행한다.', '부칙', '이 규정은 승인일부터 시행한다.'])).toMatchObject({ approved: null, effective: null });
    });

    it('최신 부칙을 앞에 적은 규정도 가장 늦은 시행일을 고른다', () => {
        expect(guess(['부칙 <2024. 2. 28.>', '이 규정은 2024년 3월 1일부터 시행한다.', '부칙 <2020. 1. 1.>', '이 규정은 2020년 1월 1일부터 시행한다.']).effective).toBe('2024-03-01');
    });

    it('부칙이 없거나 없는 날짜(2월 30일)는 찾지 않는다', () => {
        expect(guess([]).effective).toBeNull();
        expect(guess(['부칙', '이 규정은 2024년 2월 30일부터 시행한다.']).effective).toBeNull();
    });
});

describe('날짜 검사(서버와 같은 기준)', () => {
    it('승인일·시행일 순서와 오늘 이후를 막는다', () => {
        const today = '2026-12-04';
        expect(baselineDateProblem('2024-02-28', '2024-03-01', today)).toBeNull();
        expect(baselineDateProblem('', '2024-03-01', today)).toContain('넣어');
        expect(baselineDateProblem('2024-03-02', '2024-03-01', today)).toContain('빠릅니다');
        expect(baselineDateProblem('2026-12-01', '2027-01-01', today)).toContain('오늘 이후');
        expect(baselineDateProblem('2026-12-05', '2026-12-05', today)).toContain('승인일');
    });
});

describe('부칙이 없는 규정', () => {
    it('제목에 시행이 든 마지막 조에서 찾는다(실제 규정집 모양)', () => {
        const g = guess(['제2조(규칙의 효력) 본 규칙은 시행일 이전 입사자에게도 적용한다.', '제3조(시행일)', '1. (시행일) 본 규칙은 2012년 1월 1일부터 시행한다.']);
        expect(g).toMatchObject({ approved: '2012-01-01', effective: '2012-01-01', from: 'sentence' });
        expect(g.evidence).toMatch(/^제3조\(시행일\)/);
    });
});
