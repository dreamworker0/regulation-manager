import { describe, expect, it } from 'vitest';
import { lettersOf, sameLetters, splitByLines } from '../textCompare';

describe('sameLetters — AI가 줄바꿈·띄어쓰기만 고쳤는가', () => {
    it('줄바꿈·띄어쓰기만 달라지면 같다', () => {
        const raw = '제1조(목적) 이 규정은\n테스트복지관의 복무를\n정한다. 제2조(정의)\n① 직원이란 … 말한다.';
        const clean = '제1조(목적) 이 규정은 테스트복지관의 복무를 정한다.\n제2조(정의)\n① 직원이란 … 말한다.';
        expect(sameLetters(raw, clean)).toBe(true);
    });

    it('쪽 번호 줄은 빼고 보며, ①과 (1)·전각 문자는 같은 글자로 본다', () => {
        expect(sameLetters('제1조(목적) 목적\n- 3 -\n제2조(정의) ① 뜻', '제1조(목적) 목적\n제2조(정의)\n(1) 뜻')).toBe(true);
        expect(sameLetters('3 / 10\n제１조', '제1조')).toBe(true);
        expect(lettersOf('㉑ 끝')).toBe('(21)끝');
    });

    it('글자·숫자를 하나라도 바꾸거나 빼면 다르다', () => {
        expect(sameLetters('출장비는 1만원으로 한다.', '출장비는 2만원으로 한다.')).toBe(false);
        expect(sameLetters('직원은 근무중 단정해야 한다.', '직원은 근무 중 단정해야 한다.')).toBe(true); // 띄어쓰기만
        expect(sameLetters('직원은 근무 중 단정해야 한다.', '직원은 근무 중 단정하여야 한다.')).toBe(false);
        expect(sameLetters('제1조(목적) 목적\n제2조(정의) 뜻', '제1조(목적) 목적')).toBe(false);
    });
});

describe('splitByLines', () => {
    it('줄 단위로 상한 이하 묶음, 긴 줄은 그 줄만', () => {
        expect(splitByLines('가가\n나나\n다다', 6)).toEqual(['가가\n나나', '다다']);
        expect(splitByLines('짧음\n' + '길'.repeat(10) + '\n끝', 5)).toEqual(['짧음', '길'.repeat(10), '끝']);
    });
});
