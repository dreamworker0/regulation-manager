import type { Article } from '../types';
import type { CommitChange, CommitRecord } from '../history';
import { diffArticles } from '../diff';
import { normalizeArticles } from '../normalize';

let seq = 0;
export const resetSeq = () => {
    seq = 0;
};

/** 직전 스냅샷과 비교해 커밋 기록을 만든다. prev가 null이면 기준본 이관 */
export function makeCommit(
    prev: CommitRecord | null,
    rows: readonly Article[],
    opts: { approved: string; effective: string; reason?: string; id?: string },
): CommitRecord {
    seq++;
    const snapshot = normalizeArticles(rows);
    const changes: CommitChange[] = prev
        ? diffArticles(prev.snapshot, snapshot)
        : snapshot.map((a) => ({ articleId: a.id, kind: '기준본 이관', before: null, after: a, fields: [] }));
    return {
        id: opts.id ?? `C-${seq}`,
        sequence: seq,
        version: `v1.${seq - 1}`,
        approved: opts.approved,
        effective: opts.effective,
        reason: opts.reason ?? `개정 ${seq}`,
        mode: prev ? 'AMENDMENT' : 'BASELINE',
        snapshot,
        changes,
    };
}

export const edit = (rows: readonly Article[], id: string, patch: Partial<Article>) =>
    rows.map((a) => (a.id === id ? { ...a, ...patch } : a));
