import { describe, expect, it } from 'vitest';
import { tokenize, wordDiff } from '../wordDiff';

describe('wordDiff', () => {
    it('바뀐 어절·숫자만 강조한다', () => {
        const d = wordDiff('연차휴가는 15일로 한다.', '연차휴가는 20일로 한다.');
        expect(d.before.filter((p) => p.kind === 'del').map((p) => p.text)).toEqual(['15']);
        expect(d.after.filter((p) => p.kind === 'ins').map((p) => p.text)).toEqual(['20']);
        expect(d.before.map((p) => p.text).join('')).toBe('연차휴가는 15일로 한다.');
        expect(d.after.map((p) => p.text).join('')).toBe('연차휴가는 20일로 한다.');
    });
    it('조각을 이으면 원문, 공백만 바뀐 것은 강조하지 않는다', () => {
        expect(tokenize('제3조 30일 이내').join('')).toBe('제3조 30일 이내');
        const d = wordDiff('가 나', '가  나');
        expect([...d.before, ...d.after].every((p) => p.kind === 'same')).toBe(true);
    });
    it('너무 긴 줄은 통째로', () => {
        const long = Array.from({ length: 400 }, (_, i) => `w${i}`).join(' ');
        const d = wordDiff(long, long + ' 끝');
        expect(d.after).toEqual([{ text: long + ' 끝', kind: 'ins' }]);
    });
});
