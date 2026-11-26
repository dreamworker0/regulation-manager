import { describe, expect, it } from 'vitest';
import { reflowPdfText } from '../pdfReflow';

describe('PDF 줄 보정 (2026-11-26)', () => {
    it('문장 끝 바로 뒤에 붙은 부칙·조·장·항·별표 머리를 줄로 나눈다', () => {
        expect(reflowPdfText('제3조(부서) 부서는 두 팀으로 둔다. 부칙')).toBe('제3조(부서) 부서는 두 팀으로 둔다.\n부칙');
        expect(reflowPdfText('…정한다. 부칙 <2023. 5. 1.>')).toBe('…정한다.\n부칙 <2023. 5. 1.>');
        expect(reflowPdfText('…따른다. 제4조(휴가) 휴가는 …')).toBe('…따른다.\n제4조(휴가) 휴가는 …');
        expect(reflowPdfText('…시행한다. 제2장 인사')).toBe('…시행한다.\n제2장 인사');
        expect(reflowPdfText('① 첫째 항이다. ② 둘째 항이다.')).toBe('① 첫째 항이다.\n② 둘째 항이다.');
        expect(reflowPdfText('…와 같다. [별표 1] 기준')).toBe('…와 같다.\n[별표 1] 기준');
    });

    it('본문 속 인용·나열은 나누지 않는다', () => {
        for (const s of [
            '이 규정은 제5조에 따라 시행한다. 제6조에 따른 절차는 별도로 정한다.',
            '부칙 제2조의 경과조치에 따른다.',
            '다음과 같다. 1. 직원 2. 기관',
            '부칙에서 정한 바에 따른다.',
            '제2조 제①항에 따라',
        ]) {
            expect(reflowPdfText(s)).toBe(s);
        }
    });
});
