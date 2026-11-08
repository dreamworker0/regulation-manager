import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalRows, contentBytes, hashArticles } from '../hash';
import type { Article } from '../types';
import { fixtureFA, shuffled } from './fixtures';

/** 키 순서를 뒤집은 같은 객체 */
const reverseKeys = (a: Article): Article => Object.fromEntries(Object.entries(a).reverse()) as unknown as Article;

describe('T13 콘텐츠 해시 (HASH-01)', () => {
    it('명세 절차(정렬 → 8필드 배열 → JSON → UTF-8 → SHA-256 소문자 hex)와 일치', async () => {
        const rows = fixtureFA();
        const expected = createHash('sha256').update(JSON.stringify(canonicalRows(rows)), 'utf8').digest('hex');
        expect(await hashArticles(rows)).toBe(expected);
        expect(expected).toMatch(/^[0-9a-f]{64}$/);
    });

    it('빈 규정 해시 = sha256("[]")', async () => {
        expect(await hashArticles([])).toBe(createHash('sha256').update('[]').digest('hex'));
    });

    it('8필드 배열의 순서와 값 형식', () => {
        const [row] = canonicalRows([fixtureFA()[0]!]);
        expect(row).toEqual(['ID-1장', 10, '장', '제1장', '총칙', '', '', '']);
    });

    it('배열 저장 순서와 객체 키 순서가 달라도 같은 해시', async () => {
        const rows = fixtureFA();
        const h = await hashArticles(rows);
        expect(await hashArticles(shuffled(rows))).toBe(h);
        expect(await hashArticles(rows.map(reverseKeys))).toBe(h);
    });

    it('본문 한 글자, 줄바꿈, 앞뒤 공백을 바꾸면 다른 해시', async () => {
        const rows = fixtureFA();
        const h = await hashArticles(rows);
        const edit = (f: (a: Article) => Article) => hashArticles(rows.map((a) => (a.id === 'ID-제3조' ? f(a) : a)));
        expect(await edit((a) => ({ ...a, body: a.body.replace('신청서', '신청서류') }))).not.toBe(h);
        expect(await edit((a) => ({ ...a, body: a.body + '\n' }))).not.toBe(h);
        expect(await edit((a) => ({ ...a, body: ' ' + a.body }))).not.toBe(h);
    });

    it('order가 같으면 id 코드 단위 순서로 정렬 — 로캘 영향 없음', async () => {
        const a = { ...fixtureFA()[0]!, id: 'b', order: 10 };
        const b = { ...fixtureFA()[0]!, id: 'B', order: 10 };
        expect(canonicalRows([a, b]).map((r) => r[0])).toEqual(['B', 'b']);
    });

    it('contentBytes는 UTF-8 바이트 수', () => {
        const rows = fixtureFA();
        expect(contentBytes(rows)).toBe(Buffer.byteLength(JSON.stringify(canonicalRows(rows)), 'utf8'));
    });
});
