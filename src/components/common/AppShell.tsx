/**
 * 로그인 후 공통 틀 — 상단 바(서비스명·기관명·메뉴·로그아웃) + 본문.
 */
import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../hooks/useAuth';

function useOrgName(orgId: string | null) {
    const [name, setName] = useState('');
    useEffect(() => {
        if (!orgId) return;
        return onSnapshot(
            doc(db, 'organizations', orgId),
            (s) => setName((s.data()?.name as string) ?? ''),
            () => setName(''),
        );
    }, [orgId]);
    return name;
}

const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-primary-50 text-primary-700' : 'text-surface-600 hover:bg-surface-100'}`;

export function AppShell() {
    const { orgId, isAdmin, isSuperAdmin, userDoc, user, signOut } = useAuth();
    const orgName = useOrgName(orgId);
    return (
        <div className="min-h-dvh bg-surface-50">
            <header className="sticky top-0 z-30 print:hidden border-b border-surface-200 bg-white/90 backdrop-blur">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                    <NavLink to="/app" className="flex items-center gap-2 font-bold text-surface-900">
                        <span aria-hidden>📘</span> 운영규정 관리
                    </NavLink>
                    {orgName && <span className="badge-neutral">{orgName}</span>}
                    <nav className="flex flex-1 flex-wrap gap-1" aria-label="주 메뉴">
                        {orgId && (
                            <NavLink to="/app" end className={link}>
                                규정
                            </NavLink>
                        )}
                        {isAdmin && (
                            <NavLink to="/app/admin/employees" className={link}>
                                직원 관리
                            </NavLink>
                        )}
                        {isSuperAdmin && (
                            <NavLink to="/super" className={link}>
                                기관 신청 심사
                            </NavLink>
                        )}
                    </nav>
                    <div className="flex items-center gap-2 text-sm text-surface-500">
                        <span className="hidden sm:inline">{userDoc?.name || user?.displayName || user?.email}</span>
                        <button type="button" className="btn-ghost btn-sm" onClick={() => void signOut()}>
                            로그아웃
                        </button>
                    </div>
                </div>
            </header>
            <main className="mx-auto max-w-6xl px-4 py-6">
                <Outlet />
            </main>
        </div>
    );
}
