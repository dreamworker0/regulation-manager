/**
 * 법령 대조 '나란히 비교'용 규정 조문 뽑기 (2026-11-15)
 */
import { describe, expect, it } from 'vitest';
import { articleExcerpt } from '../lawCompare';

const row = (id: string, type: string, number: string, title: string, body: string, parent = '', extra: { deleted?: boolean } = {}) =>
    ({ id, type, number, title, body, parent, ...extra }) as Parameters<typeof articleExcerpt>[0][number];

const ROWS = [
    row('c1', '장', '제1장', '총칙', ''),
    row('a3', '조', '제3조', '근무시간', '', 'c1'),
    row('p1', '항', '①', '', '근무시간은 1일 8시간으로 한다.', 'a3'),
    row('p2', '항', '②', '', '휴게시간은 낮 12시부터 1시까지로 한다.', 'a3'),
    row('h1', '호', '1.', '', '점심 휴게', 'p2'),
    row('px', '항', '③', '', '옛 항', 'a3', { deleted: true }),
    row('a4', '조', '제4조', '출장', '출장은 승인을 받는다.', 'c1'),
];

describe('articleExcerpt', () => {
    it('조를 짚으면 그 조와 아래 항·호를 문서 순서대로, 소속 조 제목 없이', () => {
        const e = articleExcerpt(ROWS, 'a3')!;
        expect(e.context).toBeUndefined();
        expect(e.lines.map((l) => [l.id, l.depth])).toEqual([
            ['a3', 0],
            ['p1', 1],
            ['p2', 1],
            ['h1', 2],
        ]);
        expect(e.lines[0]!.head).toBe('제3조(근무시간)');
    });

    it('항을 짚으면 그 항과 아래 호만, 소속 조 제목을 함께', () => {
        const e = articleExcerpt(ROWS, 'p2')!;
        expect(e.context).toBe('제3조(근무시간)');
        expect(e.lines.map((l) => l.id)).toEqual(['p2', 'h1']);
    });

    it('삭제 표시 줄은 빼고, 없는 조문이면 null', () => {
        expect(articleExcerpt(ROWS, 'a3')!.lines.some((l) => l.id === 'px')).toBe(false);
        expect(articleExcerpt(ROWS, 'px')).toBeNull();
        expect(articleExcerpt(ROWS, 'nope')).toBeNull();
    });

    it('줄 수 한도', () => {
        expect(articleExcerpt(ROWS, 'a3', 2)!.lines).toHaveLength(2);
    });
});
