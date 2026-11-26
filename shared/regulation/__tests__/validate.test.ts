import { describe, expect, it } from 'vitest';
import { validateArticles, assertValidArticles, validateArticleShape } from '../validate';
import { RegulationValidationError } from '../errors';
import { RICH_NOTE_PREFIX } from '../richNote';
import { LIMITS } from '../limits';
import type { Article } from '../types';
import { art, fixtureFA } from './fixtures';

const codes = (rows: Article[]) => validateArticles(rows).map((i) => i.code);
const withOrders = (rows: Article[]) => rows.map((a, i) => ({ ...a, order: (i + 1) * 10 }));

describe('F-A 기본 데이터', () => {
    it('14개 노드가 오류 없이 통과한다', () => {
        const rows = fixtureFA();
        expect(rows).toHaveLength(14);
        expect(validateArticles(rows)).toEqual([]);
    });
});

describe('T08 구조 규칙 (TREE-01)', () => {
    it('조 제목이 없으면 거부', () => {
        expect(codes(withOrders([art('a', '조', '제1조')]))).toContain('MISSING_REQUIRED');
    });
    it('항 본문이 없으면 거부', () => {
        const rows = withOrders([art('a', '조', '제1조', { title: '목적' }), art('p', '항', '①', { parent: 'a' })]);
        expect(codes(rows)).toContain('MISSING_REQUIRED');
    });
    it('항 부모가 없으면 거부', () => {
        expect(codes(withOrders([art('p', '항', '①', { body: '본문' })]))).toContain('PARENT_REQUIRED');
    });
    it('절 부모(장)가 없으면 거부', () => {
        expect(codes(withOrders([art('s', '절', '제1절', { title: '운영' })]))).toContain('PARENT_REQUIRED');
    });
    it('장·부칙·별표·기타는 번호·제목·본문 중 하나만 있으면 된다', () => {
        const rows = withOrders([
            art('c', '장', '제1장'),
            art('b', '부칙', '', { body: '시행일' }),
            art('x', '별표', '', { title: '서식' }),
            art('e', '기타', '', { body: '참고' }),
        ]);
        expect(validateArticles(rows)).toEqual([]);
        expect(codes(withOrders([art('e', '기타', '')]))).toContain('MISSING_REQUIRED');
    });
    it('공백만 있는 값은 빈 값으로 본다', () => {
        expect(codes(withOrders([art('a', '조', '제1조', { title: '   ' })]))).toContain('MISSING_REQUIRED');
    });
});

describe('T09 전체 검증 (TREE-02)', () => {
    it('없는 부모 ID를 가리키면 거부', () => {
        expect(codes(withOrders([art('p', '항', '①', { body: '본문', parent: 'missing' })]))).toContain('PARENT_NOT_FOUND');
    });
    it('호 아래 조는 허용되지 않는 부모 유형', () => {
        const rows = withOrders([
            art('a', '조', '제1조', { title: '목적' }),
            art('h', '호', '1.', { body: '사항', parent: 'a' }),
            art('b', '조', '제2조', { title: '운영', parent: 'h' }),
        ]);
        expect(codes(rows)).toContain('PARENT_TYPE_NOT_ALLOWED');
    });
    it('부칙 바로 아래 호는 허용(2026-11-26)', () => {
        const rows = withOrders([
            art('s', '부칙', '부칙'),
            art('h', '호', '1.', { body: '(시행일) 이 규정은 공포한 날부터 시행한다.', parent: 's' }),
        ]);
        expect(codes(rows)).toEqual([]);
    });
    it('순환 부모를 거부', () => {
        const rows = withOrders([
            art('p', '항', '①', { body: '본문', parent: 'h' }),
            art('h', '호', '1.', { body: '사항', parent: 'p' }),
        ]);
        expect(codes(rows)).toContain('PARENT_CYCLE');
    });
    it('같은 ID 두 행을 거부하고, 어느 것도 지우지 않는다', () => {
        const rows = withOrders([art('a', '조', '제1조', { title: '목적' }), art('a', '조', '제2조', { title: '운영' })]);
        const before = JSON.stringify(rows);
        expect(codes(rows)).toContain('DUPLICATE_ID');
        expect(JSON.stringify(rows)).toBe(before);
    });
    it('정렬순서 중복·비양수를 거부', () => {
        const a = art('a', '조', '제1조', { title: '목적', order: 10 });
        const b = art('b', '조', '제2조', { title: '운영', order: 10 });
        expect(codes([a, b])).toContain('DUPLICATE_ORDER');
        expect(codes([{ ...a, order: 0 }])).toContain('INVALID_ORDER');
    });
    it('지원하지 않는 구분을 거부', () => {
        expect(codes([{ ...art('a', '조', '제1조', { title: 't' }), type: '편' as never }])).toContain('INVALID_TYPE');
    });
    it('문제를 모두 모아 돌려주고 조항ID를 함께 준다', () => {
        const issues = validateArticles(
            withOrders([art('a', '조', '제1조'), art('p', '항', '①', { body: '본문', parent: 'missing' })]),
        );
        expect(issues.map((i) => [i.code, i.articleId])).toEqual([
            ['MISSING_REQUIRED', 'a'],
            ['PARENT_NOT_FOUND', 'p'],
        ]);
    });
    it('assertValidArticles는 문제 목록을 담은 예외를 던진다', () => {
        try {
            assertValidArticles(withOrders([art('a', '조', '제1조')]));
            expect.unreachable();
        } catch (e) {
            expect(e).toBeInstanceOf(RegulationValidationError);
            expect((e as RegulationValidationError).issues[0]!.code).toBe('MISSING_REQUIRED');
        }
    });
});

describe('T10 형제 번호 중복', () => {
    it('같은 부모의 "제3조"와 "제 3 조"는 중복', () => {
        const rows = withOrders([
            art('c', '장', '제1장'),
            art('a', '조', '제3조', { title: '신청', parent: 'c' }),
            art('b', '조', '제 3 조', { title: '취소', parent: 'c' }),
        ]);
        expect(codes(rows)).toContain('DUPLICATE_SIBLING_NUMBER');
    });
    it('부모가 다르면 같은 번호를 허용', () => {
        const rows = withOrders([
            art('a', '조', '제1조', { title: '목적' }),
            art('ap', '항', '①', { body: '본문', parent: 'a' }),
            art('b', '조', '제2조', { title: '운영' }),
            art('bp', '항', '①', { body: '본문', parent: 'b' }),
        ]);
        expect(validateArticles(rows)).toEqual([]);
    });
    it('수식처럼 보이는 문자열도 일반 텍스트로 통과 (T76)', () => {
        expect(validateArticles(withOrders([art('a', '조', '제1조', { title: '=SUM(A1)', body: '<b>x</b>' })]))).toEqual([]);
    });
});

describe('T73 경계값 — 메시지가 실제 제한과 일치', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => art(`x${i}`, '기타', '', { body: 'b', order: (i + 1) * 10 }));

    it('조항 3,000개는 통과, 3,001개는 거부', () => {
        expect(validateArticles(many(LIMITS.maxArticles))).toEqual([]);
        const issues = validateArticles(many(LIMITS.maxArticles + 1));
        expect(issues[0]!.code).toBe('TOO_MANY_ARTICLES');
        expect(issues[0]!.message).toContain('3,000');
    });
    it('본문·비고 45,000자는 통과, 45,001자는 거부', () => {
        const ok = art('a', '기타', '', { body: 'x'.repeat(45_000), note: 'y'.repeat(45_000), order: 10 });
        expect(validateArticles([ok])).toEqual([]);
        const issues = validateArticles([{ ...ok, body: 'x'.repeat(45_001), note: 'y'.repeat(45_001) }]);
        expect(issues.map((i) => i.code)).toEqual(['BODY_TOO_LONG', 'NOTE_TOO_LONG']);
        expect(issues[0]!.message).toContain('45,000');
    });
    it('이모지는 UTF-16 코드 단위로 센다 (T74)', () => {
        const emoji = '😀'; // length 2
        const ok = art('a', '기타', '', { body: emoji.repeat(22_500), order: 10 });
        expect(validateArticleShape(ok)).toEqual([]);
        expect(validateArticleShape({ ...ok, body: ok.body + 'x' }).map((i) => i.code)).toEqual(['BODY_TOO_LONG']);
    });
    it('규정 전체 크기 20MB 초과는 거부 (설계 D-9)', () => {
        const big = '가'.repeat(45_000); // UTF-8 135,000 바이트
        const rows = Array.from({ length: 160 }, (_, i) => art(`x${i}`, '기타', '', { body: big, order: (i + 1) * 10 }));
        const issues = validateArticles(rows);
        expect(issues.map((i) => i.code)).toEqual(['CONTENT_TOO_LARGE']);
        expect(issues[0]!.message).toContain('20MB');
    });
});

describe('리치 비고 자료형 (TABLE-01)', () => {
    const withNote = (note: string) => [art('x', '별표', '별표1', { title: '서식', note, order: 10 })];
    const table = (rows: unknown) => RICH_NOTE_PREFIX + JSON.stringify({ version: 1, tables: [{ caption: '표', rows }] });
    const cell = (o: Record<string, unknown> = {}) => ({ text: '셀', rowspan: 1, colspan: 1, header: false, ...o });

    it('정상 표는 통과', () => {
        expect(validateArticles(withNote(table([[cell({ header: true }), cell()]])))).toEqual([]);
    });
    it('깨진 JSON은 거부', () => {
        expect(codes(withNote(RICH_NOTE_PREFIX + '{"version":1,'))).toEqual(['RICH_NOTE_INVALID']);
    });
    it('셀 자료형이 틀리면 거부 (header 문자열, rowspan 소수, text 숫자)', () => {
        expect(codes(withNote(table([[cell({ header: 'true' })]])))).toEqual(['RICH_NOTE_INVALID']);
        expect(codes(withNote(table([[cell({ rowspan: 1.5 })]])))).toEqual(['RICH_NOTE_INVALID']);
        expect(codes(withNote(table([[cell({ text: 3 })]])))).toEqual(['RICH_NOTE_INVALID']);
    });
    it('원문 연혁에 문자열이 아닌 값이 있으면 거부', () => {
        const note = RICH_NOTE_PREFIX + JSON.stringify({ version: 1, tables: [], originalHistory: [1] });
        expect(codes(withNote(note))).toEqual(['RICH_NOTE_INVALID']);
    });
    it('표 제한: 41열, 201행, 병합 범위', () => {
        expect(codes(withNote(table([[cell({ colspan: 40 }), cell()]])))).toEqual(['RICH_NOTE_LIMIT']);
        expect(codes(withNote(table(Array.from({ length: 201 }, () => [cell()]))))).toEqual(['RICH_NOTE_LIMIT']);
        expect(codes(withNote(table([[cell({ rowspan: 101 })]])))).toEqual(['RICH_NOTE_LIMIT']);
        expect(codes(withNote(table([[cell({ colspan: 0 })]])))).toEqual(['RICH_NOTE_LIMIT']);
    });
    it('표 31개는 거부', () => {
        const note = RICH_NOTE_PREFIX + JSON.stringify({ version: 1, tables: Array.from({ length: 31 }, () => ({ rows: [] })) });
        expect(codes(withNote(note))).toEqual(['RICH_NOTE_LIMIT']);
    });
});
