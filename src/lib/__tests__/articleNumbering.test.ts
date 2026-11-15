import { describe, expect, it } from 'vitest';
import { childTypeOf, nextNumberAfter, suggestNumber } from '../articleNumbering';
import type { Article } from '../../../shared/regulation';

const a = (id: string, type: Article['type'], number: string, parent = '', order = 10): Article => ({ id, type, number, parent, order, title: '', body: '', note: '' });

describe('번호 추천', () => {
    it('다음 번호', () => {
        expect(nextNumberAfter('제3조')).toBe('제4조');
        expect(nextNumberAfter('제3조의2')).toBe('제3조의3');
        expect(nextNumberAfter('③')).toBe('④');
        expect(nextNumberAfter('2.')).toBe('3.');
        expect(nextNumberAfter('다.')).toBe('라.');
        expect(nextNumberAfter('제2장')).toBe('제3장');
        expect(nextNumberAfter('부칙')).toBe('');
    });
    it('하위 구분과 형제 다음 번호', () => {
        expect(childTypeOf('조')).toBe('항');
        expect(childTypeOf('항')).toBe('호');
        expect(childTypeOf('목')).toBeNull();
        const rows = [a('j', '조', '제1조'), a('h1', '항', '①', 'j', 20), a('h2', '항', '②', 'j', 30)];
        expect(suggestNumber(rows, 'j', '항')).toBe('③');
        expect(suggestNumber(rows, 'h1', '호')).toBe('1.');
    });
});
