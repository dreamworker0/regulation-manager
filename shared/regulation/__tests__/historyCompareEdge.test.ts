/**
 * 연혁·신구대비 경계 사례와 큰 규정 성능(2026-11-15)
 *  - 장·절 신설·제목개정은 그 장·절 묶음으로 따로 보인다(상위 장 묶음에 섞이지 않음)
 *  - 장·절 개편으로 상위만 바뀐 조문에는 <개정> 연혁을 붙이지 않는다
 *  - 삭제한 조 번호로 새 조문을 만들면 "제N조 삭제" 행을 나란히 두지 않는다
 *  - 조항 2,000개 × 확정 40번에서도 버전 보기·신구대비가 빠르다
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { buildVersionView } from '../history';
import { compareArticles } from '../compare';
import type { Article } from '../types';
import { art } from './fixtures';
import { makeCommit, resetSeq } from './historyFixtures';

beforeEach(resetSeq);

const base = (): Article[] => [
    art('ch1', '장', '제1장', { order: 10, title: '총칙' }),
    art('a1', '조', '제1조', { order: 20, title: '목적', body: '목적이다.', parent: 'ch1' }),
    art('a2', '조', '제2조', { order: 30, title: '정의', body: '정의한다.', parent: 'ch1' }),
    art('a3', '조', '제3조', { order: 40, title: '적용', body: '적용한다.', parent: 'ch1' }),
];

describe('신구대비 장·절 묶음', () => {
    it('절을 새로 만들면 절 묶음이 따로 생기고, 장 묶음 라벨로 섞이지 않는다', () => {
        const before = base();
        const after = [
            ...before.slice(0, 1),
            art('s1', '절', '제1절', { order: 15, title: '일반', parent: 'ch1' }),
            ...before.slice(1).map((a) => ({ ...a, parent: 's1' })),
        ];
        const { groups } = compareArticles(before, after);
        const sec = groups.find((g) => g.rootId === 's1')!;
        expect(sec.label).toBe('제1절 일반');
        expect(sec.before[0]!.text).toBe('(신설)');
        expect(groups.some((g) => g.rootId === 'ch1')).toBe(false);
    });

    it('장 제목만 바꾸면 장 묶음 하나만 바뀐다', () => {
        const before = base();
        const after = before.map((a) => (a.id === 'ch1' ? { ...a, title: '통칙' } : a));
        const { groups } = compareArticles(before, after);
        expect(groups.map((g) => g.label)).toEqual(['제1장 통칙']);
        expect(groups[0]!.before.map((l) => l.text)).toEqual(['제1장 총칙']);
    });
});

describe('연혁 — 편제 개편·삭제 후 같은 번호', () => {
    it('절 신설로 상위만 바뀐 조문에는 개정 연혁이 없다(본문이 바뀐 조문만 붙는다)', () => {
        const v0 = makeCommit(null, base(), { approved: '2025-01-01', effective: '2025-01-01' });
        const moved = [
            ...base().slice(0, 1),
            art('s1', '절', '제1절', { order: 15, title: '일반', parent: 'ch1' }),
            ...base()
                .slice(1)
                .map((a) => ({ ...a, parent: 's1', body: a.id === 'a2' ? '정의를 바꿨다.' : a.body })),
        ];
        const v1 = makeCommit(v0, moved, { approved: '2025-03-01', effective: '2025-03-01' });
        const rows = buildVersionView({ commits: [v0, v1] }, v1.id).rows;
        const by = (id: string) => rows.find((r) => r.id === id)!;
        expect(by('a1').inlineHistory).toBe('');
        expect(by('a3').inlineHistory).toBe('');
        expect(by('a2').inlineHistory).toBe('<개정 2025. 3. 1.>');
        expect(by('s1').inlineHistory).toBe('<신설 2025. 3. 1.>');
    });

    it('삭제한 번호로 새 조문을 만들면 삭제 행을 나란히 보이지 않는다(삭제 직후 버전에는 보인다)', () => {
        const v0 = makeCommit(null, base(), { approved: '2025-01-01', effective: '2025-01-01' });
        const v1 = makeCommit(v0, base().filter((a) => a.id !== 'a3'), { approved: '2025-02-01', effective: '2025-02-01' });
        const v2 = makeCommit(v1, [...base().filter((a) => a.id !== 'a3'), art('a3new', '조', '제3조', { order: 45, title: '새 적용', body: '새로 적용한다.', parent: 'ch1' })], {
            approved: '2025-03-01',
            effective: '2025-03-01',
        });
        const at1 = buildVersionView({ commits: [v0, v1, v2] }, v1.id).rows;
        expect(at1.filter((r) => r.deleted).map((r) => r.number)).toEqual(['제3조 삭제']);
        const at2 = buildVersionView({ commits: [v0, v1, v2] }, v2.id).rows;
        expect(at2.filter((r) => r.deleted)).toEqual([]);
        expect(at2.filter((r) => r.number === '제3조')).toHaveLength(1);
    });
});

describe('큰 규정 성능', () => {
    it('조항 2,000개 × 확정 40번 — 버전 보기와 신구대비가 몇 초 안에 끝난다', () => {
        const rows: Article[] = [];
        let order = 10;
        for (let c = 1; c <= 20; c++) {
            rows.push(art(`ch${c}`, '장', `제${c}장`, { order: (order += 10), title: `장${c}` }));
            for (let k = 1; k <= 99; k++) {
                const n = (c - 1) * 99 + k;
                rows.push(art(`a${n}`, '조', `제${n}조`, { order: (order += 10), title: `제목${n}`, body: `본문 ${n}`, parent: `ch${c}` }));
            }
        }
        expect(rows.length).toBe(2000);
        const commits = [makeCommit(null, rows, { approved: '2020-01-01', effective: '2020-01-01' })];
        let cur = rows;
        for (let i = 1; i < 40; i++) {
            // 확정마다 50개 조문 본문을 바꾼다
            cur = cur.map((a, k) => (a.type === '조' && k % 40 === i % 40 ? { ...a, body: `${a.body} 개정${i}` } : a));
            commits.push(makeCommit(commits[i - 1]!, cur, { approved: `2021-01-${String((i % 28) + 1).padStart(2, '0')}`, effective: '2021-01-01' }));
        }
        const t0 = performance.now();
        const view = buildVersionView({ commits }, commits.at(-1)!.id);
        const t1 = performance.now();
        const cmp = compareArticles(commits[0]!.snapshot, commits.at(-1)!.snapshot);
        const t2 = performance.now();
        expect(view.rows).toHaveLength(2000);
        expect(cmp.total).toBeGreaterThan(100);
        // 예전 선형 탐색은 수십 초가 걸릴 수 있었다 — 넉넉한 상한으로 회귀만 잡는다
        expect(t1 - t0).toBeLessThan(5000);
        expect(t2 - t1).toBeLessThan(5000);
    });
});
