/**
 * 기관관리자 대시보드·통계의 데이터 — 규정 목록, 확정된 개정 이력, 소속 인원을 한 번에 모은다.
 *
 * 차량운행일지 기관 대시보드는 운행·예약을 집계했지만, 이 서비스의 활동은 "규정을 고치고 확정하는 일"이다.
 * 기관 하나의 규정은 많아야 수십 개라 화면에서 직접 읽어 계산한다(서버 집계 문서를 두지 않는다).
 * 계산은 순수 함수(summarizeOrgActivity)로 분리해 테스트한다.
 */
import { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from './firebase';
import type { CommitMeta, RegulationMeta } from './regulationData';
import type { CommitRow, MemberRow, OrgActivity } from './orgActivityCalc';

export * from './orgActivityCalc';

/** 기관 하나의 규정·확정 개정·소속 인원을 읽는다 (기관관리자 Rules 범위) */
export async function loadOrgActivity(orgId: string): Promise<OrgActivity> {
    const [regSnap, memberSnap] = await Promise.all([
        getDocs(collection(db, `organizations/${orgId}/regulations`)),
        getDocs(query(collection(db, 'users'), where('organizationId', '==', orgId))),
    ]);
    // 연습용 규정은 대시보드·통계 숫자에서 뺀다
    const regulations = regSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RegulationMeta, 'id'>) })).filter((r) => !r.practice);
    const commitLists = await Promise.all(
        regulations.map(async (r) => {
            // 직원·지정 편집자도 읽을 수 있게 status 조건을 건다 (Rules: 확정본만)
            const s = await getDocs(query(collection(db, `organizations/${orgId}/regulations/${r.id}/commits`), where('status', '==', 'COMMITTED')));
            return s.docs.map((d) => {
                const c = d.data() as CommitMeta;
                return {
                    regId: r.id,
                    regName: r.name,
                    id: d.id,
                    sequence: c.sequence,
                    version: c.version,
                    mode: c.mode,
                    approved: c.approved,
                    effective: c.effective,
                    reason: c.reason,
                    changeSummary: c.changeSummary,
                    draftHash: (c as CommitMeta & { draftHash?: string }).draftHash ?? '',
                    createdBy: c.createdBy,
                    createdAtMs: c.createdAt?.toMillis?.() ?? null,
                } satisfies CommitRow;
            });
        }),
    );
    return {
        regulations,
        commits: commitLists.flat(),
        members: memberSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MemberRow, 'id'>) })),
    };
}

export function useOrgActivity(orgId: string | null) {
    const [data, setData] = useState<OrgActivity | null>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const reload = useCallback(async () => {
        if (!orgId) return;
        setLoading(true);
        setError('');
        try {
            setData(await loadOrgActivity(orgId));
        } catch (e) {
            setError(e instanceof Error ? e.message : '불러오지 못했습니다.');
        } finally {
            setLoading(false);
        }
    }, [orgId]);
    useEffect(() => {
        void reload();
    }, [reload]);
    return { data, error, loading, reload };
}

