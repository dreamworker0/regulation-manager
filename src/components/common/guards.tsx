/**
 * 라우트 가드 — 클레임(role, orgId) 기준.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { orgPublicRef } from '../../lib/orgPublic';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { FullPageSpinner, Notice } from './ui';

/**
 * 소속 기관 상태 — 'deleted'면 규정 화면을 막는다.
 * 시스템관리자가 삭제했거나(deletedBy 'superAdmin'), 기관관리자가 설정 › 서비스 해지를 한 경우(deletedBy 'admin').
 */
function useOrgStatus(orgId: string | null): { status: string | null; deletedBy: string | null } | undefined {
    const [state, setState] = useState<{ status: string | null; deletedBy: string | null } | undefined>(undefined);
    useEffect(() => {
        if (!orgId) return setState({ status: null, deletedBy: null });
        // 직원용 공개 정보에서 읽는다(기관 문서는 관리자만 읽음). 공개 정보가 아직 없으면(만들어지기 전) 막지 않는다 —
        // 기관이 실제로 지워지면 공개 정보도 'deleted' 상태를 거쳐 지워진다
        return onSnapshot(
            orgPublicRef(orgId),
            (s) =>
                setState(
                    s.exists()
                        ? { status: (s.data().status as string) ?? null, deletedBy: (s.data().deletedBy as string) ?? null }
                        : { status: null, deletedBy: null },
                ),
            () => setState({ status: null, deletedBy: null }),
        );
    }, [orgId]);
    return state;
}

/** 로그인 필요 */
export function RequireAuth({ children }: { children: ReactNode }) {
    const { user, loading } = useAuth();
    const loc = useLocation();
    if (loading) return <FullPageSpinner />;
    if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
    return <>{children}</>;
}

/** 기관 소속 필요 — 미소속이면 초대코드 입력, 시스템관리자는 운영 화면으로 */
export function RequireOrg({ children }: { children: ReactNode }) {
    const { user, orgId, isSuperAdmin, loading, userDoc, signOut } = useAuth();
    const org = useOrgStatus(orgId);
    if (loading || (orgId && org === undefined)) return <FullPageSpinner />;
    if (!user) return <Navigate to="/login" replace />;
    if (userDoc?.status === 'disabled') return <Navigate to="/disabled" replace />;
    if (!orgId) return <Navigate to={isSuperAdmin ? '/super' : '/join'} replace />;
    if (org?.status === 'deleted') {
        const withdrawn = org.deletedBy === 'admin';
        return (
            <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4">
                <Notice tone="warning" title={withdrawn ? '기관이 서비스를 해지했습니다' : '소속 기관이 삭제되었습니다'}>
                    {withdrawn
                        ? '기관관리자가 서비스를 해지해 규정 화면을 사용할 수 없습니다. 해지 후 30일 안에는 복구할 수 있으니, 다시 쓰려면 운영자에게 문의하세요.'
                        : '시스템관리자가 이 기관을 삭제해 규정 화면을 사용할 수 없습니다. 삭제 후 30일 안에는 복구할 수 있으니, 잘못 삭제된 경우 운영자에게 문의하세요.'}
                </Notice>
                <button type="button" className="btn-secondary" onClick={() => void signOut()}>
                    로그아웃
                </button>
            </div>
        );
    }
    return <>{children}</>;
}

export function RequireSuperAdmin({ children }: { children: ReactNode }) {
    const { isSuperAdmin, loading, user } = useAuth();
    if (loading) return <FullPageSpinner />;
    if (!user) return <Navigate to="/login" replace />;
    if (!isSuperAdmin) return <Navigate to="/app" replace />;
    return <>{children}</>;
}

export function RequireOrgAdmin({ children }: { children: ReactNode }) {
    const { isAdmin, loading } = useAuth();
    if (loading) return <FullPageSpinner />;
    if (!isAdmin) return <Navigate to="/app" replace />;
    return <>{children}</>;
}
