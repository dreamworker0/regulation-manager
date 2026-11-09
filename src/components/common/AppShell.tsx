/**
 * 로그인 후 공통 틀 — 왼쪽 메뉴(차량운행일지 AdminLayout과 같은 구성) + 본문.
 *
 * - 데스크톱(lg 이상): 왼쪽에 고정 메뉴
 * - 모바일: 상단 바의 ☰ 버튼으로 메뉴를 연다(바깥을 누르거나 Esc로 닫힘)
 * - 메뉴: 규정 목록과 각 규정 바로가기 / 직원 관리(기관관리자) / 기관 신청 심사(시스템관리자)
 */
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../hooks/useAuth';
import { useRegulationList } from '../../lib/regulationData';
import { ThemeSwitch } from './ThemeSwitch';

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

const ICON = {
    book: 'M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25',
    users: 'M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z',
    check: 'M9 12.75 11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 0 1-1.043 3.296 3.745 3.745 0 0 1-3.296 1.043A3.745 3.745 0 0 1 12 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 0 1-3.296-1.043 3.745 3.745 0 0 1-1.043-3.296A3.745 3.745 0 0 1 3 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 0 1 1.043-3.296 3.746 3.746 0 0 1 3.296-1.043A3.746 3.746 0 0 1 12 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 0 1 3.296 1.043 3.746 3.746 0 0 1 1.043 3.296A3.745 3.745 0 0 1 21 12Z',
    building: 'M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21',
    logout: 'M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15m3 0 3-3m0 0-3-3m3 3H9',
    menu: 'M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5',
    close: 'M6 18 18 6M6 6l12 12',
};

function Icon({ d, className = 'h-5 w-5' }: { d: string; className?: string }) {
    return (
        <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d={d} />
        </svg>
    );
}

function MenuLink({ to, end, icon, children }: { to: string; end?: boolean; icon: string; children: ReactNode }) {
    return (
        <NavLink to={to} end={end} className={({ isActive }) => `sidebar-link min-h-[44px] ${isActive ? 'sidebar-link-active' : ''}`}>
            <Icon d={icon} />
            <span className="truncate">{children}</span>
        </NavLink>
    );
}

function RegulationLinks({ orgId }: { orgId: string }) {
    const { list } = useRegulationList(orgId);
    const active = (list ?? []).filter((r) => r.status !== 'archived');
    if (!active.length) return null;
    return (
        <ul className="ml-8 mt-1 space-y-0.5 border-l border-surface-200 dark:border-surface-700 pl-2">
            {active.map((r) => (
                <li key={r.id}>
                    <NavLink
                        to={`/app/r/${r.id}`}
                        className={({ isActive }) =>
                            `block truncate rounded-lg px-2 py-1.5 text-sm ${isActive ? 'bg-primary-50 dark:bg-primary-900/30 font-medium text-primary-700 dark:text-primary-300' : 'text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800'}`
                        }
                    >
                        {r.name}
                    </NavLink>
                </li>
            ))}
        </ul>
    );
}

export function AppShell() {
    const { orgId, isAdmin, isSuperAdmin, userDoc, user, signOut } = useAuth();
    const orgName = useOrgName(orgId);
    const [open, setOpen] = useState(false);
    const location = useLocation();

    // 메뉴에서 이동하면 모바일 메뉴를 닫는다
    useEffect(() => setOpen(false), [location.pathname]);
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const displayName = userDoc?.name || user?.displayName || user?.email || '';

    return (
        <div className="flex min-h-dvh bg-surface-50 dark:bg-surface-950">
            {open && <div role="presentation" className="fixed inset-0 z-40 bg-black/30 lg:hidden print:hidden" onClick={() => setOpen(false)} />}

            <aside
                className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-64 flex-col border-r border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 transition-transform duration-200 lg:sticky lg:top-0 lg:translate-x-0 print:hidden ${open ? 'translate-x-0' : '-translate-x-full'}`}
                aria-label="메뉴"
            >
                <div className="flex items-center gap-3 border-b border-surface-100 dark:border-surface-800 p-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-100 dark:bg-primary-900/50 text-primary-600 dark:text-primary-400">
                        <Icon d={ICON.book} />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-surface-900 dark:text-surface-100">운영규정 관리</p>
                        <p className="truncate text-xs text-surface-500 dark:text-surface-400">{orgName || (isSuperAdmin ? '시스템관리자' : '')}</p>
                    </div>
                    <button type="button" className="btn-icon btn-ghost lg:hidden" onClick={() => setOpen(false)} aria-label="메뉴 닫기">
                        <Icon d={ICON.close} />
                    </button>
                </div>

                <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="주 메뉴">
                    {orgId && (
                        <div>
                            <MenuLink to="/app" end icon={ICON.book}>
                                규정
                            </MenuLink>
                            <RegulationLinks orgId={orgId} />
                        </div>
                    )}
                    {isAdmin && (
                        <MenuLink to="/app/admin/employees" icon={ICON.users}>
                            직원 관리
                        </MenuLink>
                    )}
                    {isSuperAdmin && (
                        <>
                            <MenuLink to="/super/applications" icon={ICON.check}>
                                신청 관리
                            </MenuLink>
                            <MenuLink to="/super/organizations" icon={ICON.building}>
                                기관 관리
                            </MenuLink>
                        </>
                    )}
                </nav>

                <div className="space-y-1 border-t border-surface-100 dark:border-surface-800 p-3">
                    <ThemeSwitch className="mb-2" />
                    <p className="truncate px-3 py-1 text-xs text-surface-500 dark:text-surface-400" title={user?.email ?? ''}>
                        {displayName}
                    </p>
                    <button type="button" onClick={() => void signOut()} className="sidebar-link min-h-[44px] w-full text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-400">
                        <Icon d={ICON.logout} />
                        로그아웃
                    </button>
                </div>
            </aside>

            <div className="flex min-w-0 flex-1 flex-col">
                <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-surface-200 dark:border-surface-700 bg-white/90 dark:bg-surface-900/90 px-3 py-2 backdrop-blur lg:hidden print:hidden">
                    <button type="button" className="btn-icon btn-ghost" onClick={() => setOpen(true)} aria-label="메뉴 열기" aria-expanded={open}>
                        <Icon d={ICON.menu} />
                    </button>
                    <span className="truncate font-semibold">운영규정 관리</span>
                    {orgName && <span className="badge-neutral truncate">{orgName}</span>}
                </header>
                <main className="mx-auto w-full max-w-6xl px-4 py-6">
                    <Outlet />
                </main>
            </div>
        </div>
    );
}
