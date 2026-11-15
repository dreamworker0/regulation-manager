/**
 * 버전 보기에 필요한 조각만 읽어도(versionViewNeeds) 전부 읽었을 때와 결과가 똑같아야 한다(2026-11-15).
 * 신설·수정·삭제·같은 번호 재생성·편제 이동·정정·전문개정·보존 연혁을 섞은 여러 확정본에서 모든 대상 버전을 비교한다.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { buildVersionView, versionViewNeeds, type CommitRecord, type HistorySources } from '../history';
import { fixtureFA, art, applyFB } from './fixtures';
import { edit, makeCommit, resetSeq } from './historyFixtures';
import type { Article } from '../types';

beforeEach(resetSeq);

function chain(): CommitRecord[] {
    const v0 = makeCommit(null, fixtureFA(), { approved: '2025-01-10', effective: '2025-02-01' });
    const v1 = makeCommit(v0, applyFB(v0.snapshot), { approved: '2025-03-01', effective: '2025-04-01' });
    const ids = v1.snapshot.map((a) => a.id);
    // 조문 하나 삭제
    const v2 = makeCommit(v1, v1.snapshot.filter((a) => a.id !== ids[3]), { approved: '2025-05-01', effective: '2025-05-01' });
    // 본문 수정 + 새 조 신설
    const extra: Article = art('N-new', '조', '제9조', { order: 9990, title: '새 조', body: '새로 넣었다.' });
    const v3 = makeCommit(v2, [...edit(v2.snapshot, ids[1]!, { body: '고친 본문' }), extra], { approved: '2025-06-01', effective: '2025-06-01' });
    // 다시 삭제(신설한 조)
    const v4 = makeCommit(v3, v3.snapshot.filter((a) => a.id !== 'N-new'), { approved: '2025-07-01', effective: '2025-07-01' });
    return [v0, v1, v2, v3, v4];
}

const deletedOf = (c: CommitRecord) => c.changes.filter((x) => x.kind === '삭제').length;

function pruned(full: HistorySources, targetId: string): HistorySources {
    const need = versionViewNeeds(full.commits.map((c) => ({ id: c.id, sequence: c.sequence, deleted: deletedOf(c) })), targetId);
    return {
        ...full,
        commits: full.commits
            .filter((c) => need.upto.includes(c.id))
            .map((c) => ({ ...c, snapshot: need.snapshots.has(c.id) ? c.snapshot : [], changes: need.changes.has(c.id) ? c.changes : [] })),
    };
}

describe('versionViewNeeds', () => {
    it('필요한 조각만으로 계산해도 모든 버전에서 결과가 같다', () => {
        const commits = chain();
        const target = commits[1]!.snapshot[2]!.id;
        const full: HistorySources = {
            commits,
            corrections: [{ id: 'R1', seq: 1, commitId: commits[3]!.id, articleId: commits[3]!.snapshot[1]!.id, after: { title: '정정 제목', body: '정정 본문', note: '' } }],
            specialHistory: [{ commitId: commits[3]!.id, articleId: target, type: '전문개정' }],
            preservedHistory: [{ commitId: commits[2]!.id, entries: { [commits[2]!.snapshot[0]!.id]: '<개정 2024. 1. 1.>' } }],
        };
        for (const c of commits) {
            // 화면이 쓰는 것은 행과 대상 확정본의 정보(번호·날짜) — 대상 기록의 변경 목록 배열은 비교하지 않는다
            const a = buildVersionView(pruned(full, c.id), c.id);
            const b = buildVersionView(full, c.id);
            expect(a.rows).toEqual(b.rows);
            expect(a.commit?.id).toBe(b.commit?.id);
            expect(a.commit?.version).toBe(b.commit?.version);
        }
    });

    it('첫 확정본의 변경 이력은 받지 않고, 삭제가 없는 확정본 앞 본문도 받지 않는다', () => {
        const commits = chain();
        const meta = commits.map((c) => ({ id: c.id, sequence: c.sequence, deleted: deletedOf(c) }));
        const need = versionViewNeeds(meta, commits[3]!.id);
        expect(need.upto).toEqual(commits.slice(0, 4).map((c) => c.id));
        expect(need.changes.has(commits[0]!.id)).toBe(false);
        // v2(삭제 있음) → v1 본문 필요, v3(삭제 없음) → v2 본문 불필요, 대상 v3 본문 필요
        expect(need.snapshots.has(commits[1]!.id)).toBe(true);
        expect(need.snapshots.has(commits[2]!.id)).toBe(false);
        expect(need.snapshots.has(commits[3]!.id)).toBe(true);
        expect(deletedOf(commits[3]!)).toBe(0);
        // 삭제 건수를 모르면 앞 본문을 받는다
        expect(versionViewNeeds([{ id: 'a', sequence: 1 }, { id: 'b', sequence: 2 }], 'b').snapshots.has('a')).toBe(true);
        expect(versionViewNeeds(meta, 'nope').upto).toEqual([]);
    });
});
