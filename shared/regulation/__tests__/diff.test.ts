import { describe, expect, it } from 'vitest';
import { diffArticles, summarizeChanges } from '../diff';
import { normalizeArticles } from '../normalize';
import { art, applyFB, fixtureFA } from './fixtures';

const kinds = (cs: ReturnType<typeof diffArticles>) => cs.map((c) => [c.articleId, c.kind]);

describe('T33 F-B 변경 비교 (DIFF-01)', () => {
    it('수정2 · 신설1 · 삭제1 · 이동0, ID와 변경 필드가 정확하다', () => {
        const s2 = normalizeArticles(fixtureFA());
        const draft = normalizeArticles(applyFB(s2));
        const changes = diffArticles(s2, draft);

        expect(summarizeChanges(changes)).toEqual({ added: 1, modified: 2, deleted: 1, moved: 0, total: 4 });
        expect(kinds(changes)).toEqual([
            ['ID-제1조', '수정'],
            ['ID-제3조의2', '신설'],
            ['ID-제4조', '삭제'],
            ['ID-별표1', '수정'],
        ]);
        expect(changes.find((c) => c.articleId === 'ID-제1조')!.fields).toEqual(['body']);
        expect(changes.find((c) => c.articleId === 'ID-별표1')!.fields).toEqual(['note']);
    });

    it('삭제 조문은 이전 위치(바로 앞 조문 뒤)에 끼워 넣어 보여준다', () => {
        const s2 = normalizeArticles(fixtureFA());
        const changes = diffArticles(s2, normalizeArticles(applyFB(s2)));
        const del = changes.find((c) => c.kind === '삭제')!;
        expect(del.before!.number).toBe('제4조');
        expect(del.after).toBeNull();
    });
});

describe('T34 이동 판정', () => {
    it('의미값은 그대로, order만 재부여하면 변경 없음', () => {
        const s = normalizeArticles(fixtureFA());
        expect(diffArticles(s, s.map((a) => ({ ...a, order: a.order * 7 + 3 })))).toEqual([]);
    });

    it('신설·삭제로 order 숫자가 밀린 것은 이동이 아님', () => {
        const s = normalizeArticles(fixtureFA());
        const changes = diffArticles(s, normalizeArticles(applyFB(s)));
        expect(changes.some((c) => c.kind === '이동')).toBe(false);
    });

    it('기타 형제의 상대 순서를 바꾸면 이동', () => {
        const before = [
            art('e1', '기타', '', { body: '하나', order: 10 }),
            art('e2', '기타', '', { body: '둘', order: 20 }),
        ];
        const after = [
            { ...before[0]!, order: 20 },
            { ...before[1]!, order: 10 },
        ];
        const changes = diffArticles(before, after);
        expect(changes).toHaveLength(1);
        expect(changes[0]!.kind).toBe('이동');
    });

    it('하나를 맨 뒤로 옮기면 그 하나만 이동 (사이 조문은 이동 아님)', () => {
        const before = ['a', 'b', 'c', 'd'].map((id, i) => art(id, '기타', '', { body: id, order: (i + 1) * 10 }));
        const after = before.map((a) => (a.id === 'a' ? { ...a, order: 50 } : a));
        expect(kinds(diffArticles(before, after))).toEqual([['a', '이동']]);
    });

    it('상위 조가 이동해도 하위 항은 이동이 아님', () => {
        const before = [
            art('e', '기타', '', { body: '참고', order: 10 }),
            art('x', '별표', '별표1', { title: '서식', order: 20 }),
            art('y', '별표', '별표2', { title: '서식', order: 30 }),
        ];
        // 기타를 별표 사이로 옮김 — 별표들의 서로 간 순서는 그대로
        const after = [
            { ...before[1]!, order: 10 },
            { ...before[0]!, order: 20 },
            { ...before[2]!, order: 30 },
        ];
        const changes = diffArticles(before, after);
        expect(changes).toHaveLength(1);
        expect(summarizeChanges(changes).moved).toBe(1);

        const s = normalizeArticles(fixtureFA());
        // 제2조(하위 항·호·목 포함)를 제1조 앞으로: 제2조와 제1조의 상대 순서만 바뀜
        const swapped = s.map((a) => (a.id === 'ID-제1조' ? { ...a, order: 85 } : a));
        const c2 = diffArticles(s, swapped);
        expect(c2.map((c) => c.kind)).toEqual(['이동']);
        expect(['ID-제1조', 'ID-제2조']).toContain(c2[0]!.articleId);
    });

    it('부모가 바뀌면 이동이 아니라 수정(parent)', () => {
        const s = normalizeArticles(fixtureFA());
        const moved = s.map((a) => (a.id === 'ID-제3조' ? { ...a, parent: 'ID-1장' } : a));
        const changes = diffArticles(s, moved);
        expect(kinds(changes)).toEqual([['ID-제3조', '수정']]);
        expect(changes[0]!.fields).toEqual(['parent']);
    });

    it('수정과 이동이 겹치면 수정으로 본다', () => {
        const before = ['a', 'b'].map((id, i) => art(id, '기타', '', { body: id, order: (i + 1) * 10 }));
        const after = [
            { ...before[0]!, order: 20, body: 'A' },
            { ...before[1]!, order: 10 },
        ];
        const k = kinds(diffArticles(before, after));
        expect(k).toContainEqual(['a', '수정']);
        expect(k.filter(([, kind]) => kind === '이동').length).toBeLessThanOrEqual(1);
    });

    it('빈 이전 상태(제정)는 전부 신설', () => {
        const s = normalizeArticles(fixtureFA());
        const changes = diffArticles([], s);
        expect(summarizeChanges(changes)).toMatchObject({ added: 14, total: 14 });
        expect(changes.map((c) => c.articleId)).toEqual(s.map((a) => a.id));
    });
});
