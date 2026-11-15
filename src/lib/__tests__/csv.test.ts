import { describe, expect, it } from 'vitest';
import { escapeCsvCell, toCsv } from '../csv';

describe('escapeCsvCell', () => {
    it('수식으로 시작하는 글 앞에 따옴표 하나', () => {
        expect(escapeCsvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
        expect(escapeCsvCell('+1')).toBe("'+1");
        expect(escapeCsvCell('-2+3')).toBe("'-2+3");
        expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
        expect(escapeCsvCell('\tcmd')).toBe("'\tcmd");
    });
    it('일반 글·숫자·빈 값', () => {
        expect(escapeCsvCell('홍길동')).toBe('홍길동');
        expect(escapeCsvCell(-3)).toBe('-3');
        expect(escapeCsvCell(null)).toBe('');
        expect(escapeCsvCell('가,나')).toBe('"가,나"');
        expect(escapeCsvCell('a\nb')).toBe('"a\nb"');
    });
    it('BOM과 줄바꿈', () => {
        expect(toCsv([['a', 1], ['=b', 2]])).toBe("\uFEFFa,1\r\n'=b,2");
    });
});
