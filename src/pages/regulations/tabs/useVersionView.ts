/**
 * 버전 표시 데이터 훅 — 확정본·정정·특별표기·보존 연혁을 읽어 shared 엔진(buildVersionView)으로 계산한다.
 * 계산은 브라우저에서 한다. 서버(getVersionView)와 같은 엔진이라 결과가 같다.
 */
import { useEffect, useState } from 'react';
import { buildVersionView, type VersionView, type HistorySources } from '../../../../shared/regulation';
import { loadVersionSources, type CommitMeta } from '../../../lib/regulationData';
import { errorMessage } from '../../../lib/callables';

/**
 * 한 확정본의 버전 보기에 필요한 조각만 읽는다(2026-11-15) — 예전에는 모든 확정본의 본문·변경 이력을 받았다.
 * 날짜를 바꿔 다른 확정본을 보면 그 확정본에 맞춰 다시 읽는다(이미 읽은 조각은 캐시를 쓴다).
 * 결과에는 어느 확정본용인지(targetId)를 함께 담아, 날짜를 바꾼 직후 옛 결과로 계산하지 않게 한다.
 */
export function useVersionSources(orgId: string, regId: string, commits: CommitMeta[], targetId: string | null, refreshKey: unknown) {
    const [state, setState] = useState<{ targetId: string; sources: HistorySources } | null>(null);
    // 개수만 보면 확정본 구성이 바뀌어도(개수가 같으면) 다시 읽지 않는다 — ID 목록으로 본다
    const commitKey = commits.map((c) => c.id).join(',');
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (!targetId) return;
        let alive = true;
        setError(null);
        loadVersionSources(orgId, regId, commits, targetId)
            .then((s) => alive && setState({ targetId, sources: s }))
            .catch((e) => alive && setError(errorMessage(e)));
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orgId, regId, commitKey, targetId, refreshKey]);
    return { state, error };
}

/** 버전 보기 — 대상 확정본이 없으면(시행 중인 확정본 없음) 빈 보기 */
export function useVersionView(state: { targetId: string; sources: HistorySources } | null, commitId: string | null): VersionView | null {
    const [view, setView] = useState<VersionView | null>(null);
    useEffect(() => {
        if (!commitId) return setView({ commit: null, rows: [] });
        if (!state || state.targetId !== commitId) return setView(null);
        setView(buildVersionView(state.sources, commitId));
    }, [state, commitId]);
    return view;
}

/** 조회일에 유효한 확정본 (시행일 ≤ 조회일 중 확정 순번 최대) — CORE-04·05 */
export function effectiveMetaAt(commits: CommitMeta[], date: string): CommitMeta | null {
    let found: CommitMeta | null = null;
    for (const c of [...commits].sort((a, b) => a.sequence - b.sequence)) if (c.effective <= date) found = c;
    return found;
}
