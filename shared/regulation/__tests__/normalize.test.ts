import { describe, expect, it } from 'vitest';
import { normalizeArticles } from '../normalize';
import { numberKey } from '../numbering';
import { validateArticles } from '../validate';
import { RegulationValidationError } from '../errors';
import { art, fixtureFA, shuffled } from './fixtures';

const ids = (rows: { id: string }[]) => rows.map((a) => a.id);

describe('번호 해석', () => {
    it.each([
        ['조', '제3조', [3, 0]],
        ['조', '제3조의2', [3, 2]],
        ['조', '제 12 조의 3', [12, 3]],
        ['장', '제2장', [2, 0]],
        ['항', '①', [1, 0]],
        ['항', '⑳', [20, 0]],
        ['항', '㉑', [21, 0]],
        ['항', '㉟', [35, 0]],
        ['항', '(10)', [10, 0]],
        ['호', '10.', [10, 0]],
        ['호', '2)', [2, 0]],
        ['호', '1의2.', [1, 2]],
        ['호', '3의 10)', [3, 10]],
        ['목', '가.', [0, 0]],
        ['목', '하)', [13, 0]],
    ] as const)('%s %s → %j', (type, number, key) => {
        expect(numberKey({ type, number })).toEqual(key);
    });
    it('해석할 수 없으면 null', () => {
        expect(numberKey({ type: '조', number: '목적' })).toBeNull();
        expect(numberKey({ type: '기타', number: '1' })).toBeNull();
        expect(numberKey({ type: '목', number: '' })).toBeNull();
    });
});

describe('T11 자동 정렬 (TREE-03)', () => {
    it('역순 입력을 숫자·한글 순서의 깊이 우선으로 정렬하고 order를 10씩 매긴다', () => {
        const input = [
            art('a4', '조', '제4조', { title: 't', order: 10 }),
            art('a32', '조', '제3조의2', { title: 't', order: 20 }),
            art('a3', '조', '제3조', { title: 't', order: 30 }),
            art('p10', '항', '(10)', { body: 'b', parent: 'a3', order: 40 }),
            art('p2', '항', '(2)', { body: 'b', parent: 'a3', order: 50 }),
            art('h10', '호', '10.', { body: 'b', parent: 'p2', order: 60 }),
            art('h2', '호', '2.', { body: 'b', parent: 'p2', order: 70 }),
            art('mn', '목', '나.', { body: 'b', parent: 'h2', order: 80 }),
            art('mg', '목', '가.', { body: 'b', parent: 'h2', order: 90 }),
        ];
        const out = normalizeArticles(input);
        expect(ids(out)).toEqual(['a3', 'p2', 'h2', 'mg', 'mn', 'h10', 'p10', 'a32', 'a4']);
        expect(out.map((a) => a.order)).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90]);
        expect(validateArticles(out)).toEqual([]);
    });

    it('입력 배열 순서와 무관하게 같은 결과', () => {
        const fa = fixtureFA();
        const expected = ids(normalizeArticles(fa));
        for (const seed of [1, 2, 3, 42]) {
            expect(ids(normalizeArticles(shuffled(fa, seed)))).toEqual(expected);
        }
    });

    it('F-A는 원문 순서 그대로 유지된다', () => {
        const fa = fixtureFA();
        expect(ids(normalizeArticles(fa))).toEqual(ids(fa));
    });

    it('서로 다른 유형의 상대 위치는 기존 order를 따른다', () => {
        // 최상위: 제2조(10), 기타(20), 제1조(30) → 조끼리만 번호순으로 자리를 바꾼다
        const out = normalizeArticles([
            art('a2', '조', '제2조', { title: 't', order: 10 }),
            art('etc', '기타', '', { body: '참고', order: 20 }),
            art('a1', '조', '제1조', { title: 't', order: 30 }),
        ]);
        expect(ids(out)).toEqual(['a1', 'etc', 'a2']);
    });

    it('번호를 해석할 수 없는 조문은 자기 자리를 지킨다', () => {
        const out = normalizeArticles([
            art('a3', '조', '제3조', { title: 't', order: 10 }),
            art('odd', '조', '특례', { title: 't', order: 20 }),
            art('a1', '조', '제1조', { title: 't', order: 30 }),
        ]);
        expect(ids(out)).toEqual(['a1', 'odd', 'a3']);
    });

    it('새 조문(order 큰 값)은 번호에 맞는 자리로 들어간다 — 제3조의2는 제3조와 제4조 사이', () => {
        const fa = normalizeArticles(fixtureFA());
        const added = art('new', '조', '제3조의2', { title: '취소', body: 'b', parent: 'ID-1절', order: 99999 });
        const out = ids(normalizeArticles([...fa, added]));
        expect(out.slice(out.indexOf('ID-제3조'), out.indexOf('ID-제4조') + 1)).toEqual(['ID-제3조', 'new', 'ID-제4조']);
    });

    it('중복 ID는 예외 — 조용히 버리지 않는다', () => {
        expect(() =>
            normalizeArticles([art('a', '조', '제1조', { title: 't' }), art('a', '조', '제2조', { title: 't' })]),
        ).toThrow(RegulationValidationError);
    });

    it('부모를 찾을 수 없는 조문은 버리지 않고 맨 뒤에 둔다(이후 검증에서 거부)', () => {
        const out = normalizeArticles([
            art('orphan', '항', '①', { body: 'b', parent: 'missing', order: 5 }),
            art('a', '조', '제1조', { title: 't', order: 10 }),
        ]);
        expect(ids(out)).toEqual(['a', 'orphan']);
        expect(validateArticles(out).map((i) => i.code)).toContain('PARENT_NOT_FOUND');
    });

    it('입력을 바꾸지 않는다', () => {
        const fa = fixtureFA();
        const snapshot = JSON.stringify(fa);
        normalizeArticles(shuffled(fa));
        expect(JSON.stringify(fa)).toBe(snapshot);
    });
});
