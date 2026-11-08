/**
 * 라우트 가드 — 클레임(role, orgId) 기준.
 */
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { FullPageSpinner } from './ui';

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
    const { user, orgId, isSuperAdmin, loading, userDoc } = useAuth();
    if (loading) return <FullPageSpinner />;
    if (!user) return <Navigate to="/login" replace />;
    if (userDoc?.status === 'disabled') return <Navigate to="/disabled" replace />;
    if (!orgId) return <Navigate to={isSuperAdmin ? '/super' : '/join'} replace />;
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
