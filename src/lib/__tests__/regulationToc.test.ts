/**
 * 규정 보기 목차
 */
import { describe, expect, it } from 'vitest';
import { buildToc } from '../regulationToc';

const r = (id: string, type: string, number: string, title = '', body = '', deleted = false) => ({ id, type: type as '조', number, title, body, deleted });
const rows = [
    r('c1', '장', '제1장', '총칙'),
    r('a1', '조', '제1조', '목적', '이 규정은 …'),
    r('c2', '장', '제2장', '', '복무'),
    r('s1', '절', '제1절', '근무'),
    r('a12', '조', '제12조', '출장비', '출장비는 …'),
    r('a12-1', '호', '1.', '', '일비는 2만원'),
    r('a13', '조', '제13조', '', '휴가는 …'),
    r('a14', '조', '제14조', '삭제', '', true),
    r('b', '부칙', '부칙', ''),
];

describe('buildToc', () => {
    it('장·절·조를 차례대로, 삭제된 조와 항·호는 빼고 뽑는다', () => {
        expect(buildToc(rows).map((i) => `${i.level}:${i.label}`)).toEqual(['0:제1장 총칙', '2:제1조 목적', '0:제2장 복무', '1:제1절 근무', '2:제12조 출장비', '2:제13조', '0:부칙']);
    });

    it('검색 중에는 맞은 조만 남기고, 항·호만 맞으면 조를 남기되 그 항으로 이동한다', () => {
        const toc = buildToc(rows, new Set(['a12-1']));
        expect(toc.map((i) => i.label)).toEqual(['제2장 복무', '제1절 근무', '제12조 출장비']);
        expect(toc.at(-1)?.target).toBe('a12-1');
    });

    it('장 자체가 맞으면 아래 조가 없어도 남긴다', () => {
        expect(buildToc(rows, new Set(['c1'])).map((i) => i.label)).toEqual(['제1장 총칙']);
        expect(buildToc(rows, new Set())).toEqual([]);
    });
});
