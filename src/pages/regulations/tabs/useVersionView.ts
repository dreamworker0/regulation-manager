/**
 * 버전 표시 데이터 훅 — 확정본·정정·특별표기·보존 연혁을 읽어 shared 엔진(buildVersionView)으로 계산한다.
 * 계산은 브라우저에서 한다. 서버(getVersionView)와 같은 엔진이라 결과가 같다.
 */
import { useEffect, useState } from 'react';
import { buildVersionView, type VersionView, type HistorySources } from '../../../../shared/regulation';
import { loadHistorySources, type CommitMeta } from '../../../lib/regulationData';
import { errorMessage } from '../../../lib/callables';

export function useHistorySources(orgId: string, regId: string, commits: CommitMeta[], refreshKey: unknown) {
    const [sources, setSources] = useState<HistorySources | null>(null);
    // 개수만 보면 확정본 구성이 바뀌어도(개수가 같으면) 다시 읽지 않는다 — ID 목록으로 본다
    const commitKey = commits.map((c) => c.id).join(',');
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let alive = true;
        setError(null);
        loadHistorySources(orgId, regId, commits)
            .then((s) => alive && setSources(s))
            .catch((e) => alive && setError(errorMessage(e)));
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orgId, regId, commitKey, refreshKey]);
    return { sources, error };
}

export function useVersionView(sources: HistorySources | null, commitId: string | null): VersionView | null {
    const [view, setView] = useState<VersionView | null>(null);
    useEffect(() => {
        if (!sources) return setView(null);
        setView(buildVersionView(sources, commitId));
    }, [sources, commitId]);
    return view;
}

/** 조회일에 유효한 확정본 (시행일 ≤ 조회일 중 확정 순번 최대) — CORE-04·05 */
export function effectiveMetaAt(commits: CommitMeta[], date: string): CommitMeta | null {
    let found: CommitMeta | null = null;
    for (const c of [...commits].sort((a, b) => a.sequence - b.sequence)) if (c.effective <= date) found = c;
    return found;
}
