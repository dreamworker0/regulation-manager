/**
 * 규정 목록의 전체 조문 검색 — 검색을 처음 할 때 규정마다 "오늘 시행 중인 버전"을 한 번 불러 둔다.
 * 본문 계산은 규정 보기 화면(ViewTab)과 같은 엔진(buildVersionView)이라 보이는 글과 검색 대상이 같다.
 * 초안은 넣지 않는다(일반 직원은 확정본만 볼 수 있다 — 누구에게나 같은 결과).
 */
import { useCallback, useRef, useState } from 'react';
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { buildVersionView, todayKST } from '../../../shared/regulation';
import { loadHistorySources, type CommitMeta, type RegulationMeta } from '../../lib/regulationData';
import { errorMessage } from '../../lib/callables';
import type { SearchSource } from '../../lib/regulationSearch';
import { effectiveMetaAt } from './tabs/useVersionView';

async function loadCurrent(orgId: string, reg: RegulationMeta): Promise<SearchSource> {
    const snap = await getDocs(query(collection(db, `organizations/${orgId}/regulations/${reg.id}/commits`), where('status', '==', 'COMMITTED'), orderBy('sequence')));
    const commits = snap.docs.map((d) => d.data() as CommitMeta);
    const effective = effectiveMetaAt(commits, todayKST());
    if (!effective) return { regId: reg.id, regName: reg.name, rows: [] };
    const sources = await loadHistorySources(orgId, reg.id, commits);
    const view = buildVersionView(sources, effective.id);
    return { regId: reg.id, regName: reg.name, rows: view.rows };
}

export function useRegulationSearchSources(orgId: string | null, regs: RegulationMeta[]) {
    const [sources, setSources] = useState<SearchSource[] | null>(null);
    /** 본문을 불러오지 못한 규정 이름 — 나머지 규정은 그대로 검색한다 */
    const [failed, setFailed] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const started = useRef<string | null>(null);
    // 규정이 추가·확정되면 다시 불러온다
    const key = regs.map((r) => `${r.id}:${r.headCommitId ?? ''}:${r.historyVersion ?? 0}:${r.correctionSeq ?? 0}`).join('|');

    const ensure = useCallback(() => {
        if (!orgId || started.current === key) return;
        started.current = key;
        setLoading(true);
        setError('');
        // 규정 하나가 깨져도(해시 불일치 등) 나머지는 검색되게 규정마다 따로 받는다
        Promise.all(
            regs.map((r) =>
                r.headCommitId
                    ? loadCurrent(orgId, r).catch(() => ({ regId: r.id, regName: r.name, rows: [], failed: true as const }))
                    : Promise.resolve({ regId: r.id, regName: r.name, rows: [] }),
            ),
        )
            .then((s) => {
                setSources(s);
                const bad = s.filter((x) => 'failed' in x).map((x) => x.regName);
                setFailed(bad);
                // 규정마다 오류를 따로 잡아 여기로 오므로, 실패가 있으면 표시를 풀어 다음 검색 때 다시 받는다
                // (예전에는 네트워크가 잠깐 끊기면 새로고침 전까지 다시 시도하지 않았다, 2026-11-14)
                if (bad.length) started.current = null;
            })
            .catch((e) => {
                started.current = null;
                setError(errorMessage(e));
            })
            .finally(() => setLoading(false));
    }, [orgId, key, regs]);

    return { sources, failed, loading, error, ensure };
}
