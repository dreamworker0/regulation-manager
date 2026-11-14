/**
 * 규정 전체 조문 검색
 */
import { describe, expect, it } from 'vitest';
import { makeSnippet, matchesTerms, searchRegulations, searchTerms, termsPattern, type SearchSource } from '../regulationSearch';

const row = (id: string, type: string, number: string, title: string, body: string, parent = '', deleted = false) => ({ id, type: type as '조', number, title, body, parent, deleted });

const sources: SearchSource[] = [
    {
        regId: 'ops',
        regName: '운영규정',
        rows: [
            row('c1', '장', '제1장', '총칙', ''),
            row('a12', '조', '제12조', '출장비', '출장비는 다음 각 호에 따라 지급한다.', 'c1'),
            row('a12-1', '항', '①', '', '일비는 1일 2만원으로 한다.', 'a12'),
            row('a12-1-1', '호', '1.', '', '숙박비는 실비로 한다.', 'a12-1'),
            row('a13', '조', '제13조', '육아휴직', '직원은 육아 휴직을 신청할 수 있다.'),
            row('a14', '조', '제14조', '삭제된 조문', '출장비 옛 규정', '', true),
        ],
    },
    { regId: 'hr', regName: '인사규정', rows: [row('h1', '조', '제1조', '목적', '이 규정은 인사에 관한 사항을 정한다.')] },
];

describe('검색어 처리', () => {
    it('단어로 나누고, 띄어쓰기를 무시해 모든 단어가 있어야 맞는다', () => {
        expect(searchTerms('  육아  휴직 ')).toEqual(['육아', '휴직']);
        expect(matchesTerms('육아휴직을 신청', ['육아', '휴직'])).toBe(true);
        expect(matchesTerms('육아 휴직', ['육아휴직'])).toBe(true);
        expect(matchesTerms('육아 수당', ['육아', '휴직'])).toBe(false);
    });

    it('강조 정규식은 특수문자를 그대로 찾는다', () => {
        expect('제3조(목적)'.replace(termsPattern('(목적)')!, '[$1]')).toBe('제3조[(목적)]');
        expect(termsPattern('  ')).toBeNull();
    });

    it('강조도 검색처럼 띄어쓰기를 무시한다 — "출장비"로 "출장 비"를 칠한다', () => {
        expect('출장 비는 실비'.replace(termsPattern('출장비')!, '[$1]')).toBe('[출장 비]는 실비');
        expect('출장비는 실비'.split(termsPattern('출장비')!)).toEqual(['', '출장비', '는 실비']);
    });
});

describe('searchRegulations', () => {
    it('항·호에서 찾으면 속한 조를 함께 보여 주고, 삭제된 조문은 뺀다', () => {
        const [ops] = searchRegulations(sources, '출장비');
        expect(ops?.hits.map((h) => h.id)).toEqual(['a12']);
        const [sub] = searchRegulations(sources, '숙박비');
        expect(sub?.hits[0]).toMatchObject({ id: 'a12-1-1', article: '제12조(출장비)', sub: '1.' });
    });

    it('조 번호로도 찾고, 띄어 쓴 본문도 붙여 쓴 검색어로 찾는다', () => {
        expect(searchRegulations(sources, '제13조')[0]?.hits[0]?.article).toBe('제13조(육아휴직)');
        expect(searchRegulations(sources, '육아휴직')[0]?.hits.map((h) => h.id)).toEqual(['a13']);
        const titleOnly = searchRegulations([{ regId: 'y', regName: 'y', rows: [row('t', '조', '제5조', '휴가', '')] }], '휴가');
        expect(titleOnly[0]?.hits[0]?.snippet).toBe('');
    });

    it('규정 이름만 맞아도 결과에 넣고, 아무것도 없으면 빈 목록', () => {
        expect(searchRegulations(sources, '인사규정')).toEqual([{ regId: 'hr', regName: '인사규정', nameMatched: true, hits: [], total: 0 }]);
        expect(searchRegulations(sources, '없는말')).toEqual([]);
        expect(searchRegulations(sources, '  ')).toEqual([]);
    });

    it('규정마다 보여 줄 건수를 자르되 전체 건수는 남긴다', () => {
        const many: SearchSource = { regId: 'x', regName: 'x', rows: Array.from({ length: 5 }, (_, i) => row(`r${i}`, '조', `제${i}조`, '', '공통 문구')) };
        const [g] = searchRegulations([many], '공통', 2);
        expect(g?.hits).toHaveLength(2);
        expect(g?.total).toBe(5);
    });
});

describe('makeSnippet', () => {
    it('짧은 본문은 그대로, 긴 본문은 찾은 곳 앞뒤만', () => {
        expect(makeSnippet('짧은 본문', ['본문'])).toBe('짧은 본문');
        const long = `${'가'.repeat(100)}목표${'나'.repeat(100)}`;
        const s = makeSnippet(long, ['목표'], 10);
        expect(s).toBe(`…${'가'.repeat(10)}목표${'나'.repeat(8)}…`);
    });

    it('본문에 띄어 쓴 단어도 찾은 곳 앞뒤를 보여 준다 (검색과 같은 기준)', () => {
        const long = `${'가'.repeat(150)}출장 비${'나'.repeat(100)}`;
        expect(makeSnippet(long, ['출장비'], 10)).toBe(`…${'가'.repeat(10)}출장 비${'나'.repeat(6)}…`);
    });
});
