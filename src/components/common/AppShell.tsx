/**
 * 로그인 후 공통 틀 — 왼쪽 메뉴(차량운행일지 AdminLayout과 같은 구성) + 본문.
 *
 * - 데스크톱(lg 이상): 왼쪽에 고정 메뉴
 * - 모바일: 상단 바의 ☰ 버튼으로 메뉴를 연다(바깥을 누르거나 Esc로 닫힘)
 * - 메뉴: 규정 목록과 각 규정 바로가기 / 직원 관리(기관관리자) /
 *   시스템관리자 메뉴 7개(차량운행일지 SuperAdminLayout과 같은 순서·배지)
 * - 직원: 아래쪽 '의견 보내기'(기관관리자는 설정에서), 기관 사용자: 본문 위 전체 공지 배너
 */
import { pageTitleFor } from '../../lib/pageTitle';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { collection, getCountFromServer, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useOrgFeature, useOrgPublic } from '../../lib/orgPublic';
import { useAuth } from '../../hooks/useAuth';
import { useSessionRecord } from '../../hooks/useSessionRecord';
import { canViewRegulation, isOthersPractice, useRegulationList } from '../../lib/regulationData';
import { isAbolishedAt, todayKST } from '../../../shared/regulation';
import { ThemeSwitch } from './ThemeSwitch';
import { FeedbackDialog } from './FeedbackDialog';
import { HelpChat, useHelpChatOpener, type ChatTurn } from '../help/HelpChat';
import { BroadcastBanner } from './BroadcastBanner';
import { printSize, useOrgLogo } from '../../lib/orgLogo';

/** 출력할 때만 보이는 머리 — 설정의 출력 로고와 기관명 (규정 보기·신구대비·통계 인쇄에 공통) */
function PrintHeader({ orgId, orgName }: { orgId: string; orgName: string }) {
    const logo = useOrgLogo(orgId);
    const size = logo ? printSize(logo) : null;
    return (
        <div className="mb-4 hidden items-center gap-3 border-b border-surface-300 pb-2 print:flex" aria-hidden>
            {logo && size && <img src={logo.dataUrl} alt="" width={size.width} height={size.height} />}
            <span className="text-base font-semibold text-black">{orgName}</span>
        </div>
    );
}

/**
 * 기관관리자 메뉴의 직원 수 배지 (차량운행일지 useAdminBadges의 직원 수).
 * status 부등호 조건은 status 필드가 없는 문서(joinOrganization으로 합류한 계정)를 빼 버리므로 쓰지 않는다.
 */
function useMemberCount(orgId: string | null, path: string): number | undefined {
    const [n, setN] = useState<number>();
    useEffect(() => {
        if (!orgId) return;
        let alive = true;
        getCountFromServer(query(collection(db, 'users'), where('organizationId', '==', orgId)))
            .then((s) => alive && setN(s.data().count))
            .catch(() => undefined);
        return () => {
            alive = false;
        };
    }, [orgId, path]);
    return n;
}

type Badges = { pending: number; approved: number; feedback: number; admins: number };

/**
 * 시스템관리자 메뉴 배지 — 화면을 열 때 한 번 센다(차량운행일지와 같이 실시간 구독은 하지 않는다).
 * 숫자 하나를 못 세도 나머지는 보이게 각각 따로 센다.
 */
function useSuperBadges(enabled: boolean, path: string): Partial<Badges> {
    const [badges, setBadges] = useState<Partial<Badges>>({});
    useEffect(() => {
        if (!enabled) return;
        let alive = true;
        const count = async (k: keyof Badges, q: Parameters<typeof getCountFromServer>[0]) => {
            try {
                const n = (await getCountFromServer(q)).data().count;
                if (alive) setBadges((b) => ({ ...b, [k]: n }));
            } catch {
                // 배지는 보조 정보 — 못 세면 숨긴다
            }
        };
        void count('pending', query(collection(db, 'organizations'), where('status', '==', 'pending')));
        void count('approved', query(collection(db, 'organizations'), where('status', '==', 'approved')));
        void count('feedback', query(collection(db, 'feedbacks'), where('status', '==', 'unread')));
        void count('admins', query(collection(db, 'users'), where('role', '==', 'superAdmin')));
        return () => {
            alive = false;
        };
        // 메뉴를 옮길 때마다 다시 센다 — 처리한 결과가 배지에 바로 보이도록
    }, [enabled, path]);
    return badges;
}

/** 기관 이름 — 직원용 공개 정보(공유 구독)에서 읽는다(기관 문서는 관리자만 읽음) */
function useOrgName(orgId: string | null) {
    return useOrgPublic(orgId).info?.name ?? '';
}

const ICON = {
    help: 'M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 5.25h.008v.008H12v-.008Z',
    log: 'M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z',
    book: 'M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25',
    users: 'M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z',
    check: 'M9 12.75 11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 0 1-1.043 3.296 3.745 3.745 0 0 1-3.296 1.043A3.745 3.745 0 0 1 12 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 0 1-3.296-1.043 3.745 3.745 0 0 1-1.043-3.296A3.745 3.745 0 0 1 3 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 0 1 1.043-3.296 3.746 3.746 0 0 1 3.296-1.043A3.746 3.746 0 0 1 12 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 0 1 3.296 1.043 3.746 3.746 0 0 1 1.043 3.296A3.745 3.745 0 0 1 21 12Z',
    building: 'M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21',
    logout: 'M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15m3 0 3-3m0 0-3-3m3 3H9',
    menu: 'M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5',
    grid: 'M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z',
    cog: 'M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    chart: 'M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z',
    chat: 'M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z',
    shield: 'M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z',
    pulse: 'M3.75 12h3l2.25-6 4.5 12 2.25-6h4.5',
    megaphone: 'M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 1 1 0-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 0 1-1.44-4.282m3.102.069a18.03 18.03 0 0 1-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 0 1 8.835 2.535M10.34 6.66a23.847 23.847 0 0 0 8.835-2.535m0 0A23.74 23.74 0 0 0 18.795 3m.38 1.125a23.91 23.91 0 0 1 1.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 0 0 1.014-5.395m0-3.46c.495.413.811 1.035.811 1.73 0 .695-.316 1.317-.811 1.73m0-3.46a24.347 24.347 0 0 1 0 3.46',
    close: 'M6 18 18 6M6 6l12 12',
};

function Icon({ d, className = 'h-5 w-5' }: { d: string; className?: string }) {
    return (
        <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d={d} />
        </svg>
    );
}

function MenuLink({ to, end, icon, badge, children }: { to: string; end?: boolean; icon: string; badge?: number; children: ReactNode }) {
    return (
        <NavLink to={to} end={end} className={({ isActive }) => `sidebar-link min-h-[44px] ${isActive ? 'sidebar-link-active' : ''}`}>
            <Icon d={icon} />
            <span className="flex-1 truncate">{children}</span>
            {badge !== undefined && (
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge > 0 ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-300' : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400'}`}>
                    {badge.toLocaleString()}
                </span>
            )}
        </NavLink>
    );
}

function RegulationLinks({ orgId }: { orgId: string }) {
    const { list } = useRegulationList(orgId);
    const { user, isAdmin } = useAuth();
    // 폐지된 규정(오늘 기준)은 사이드바에서 뺀다 — 규정 목록의 [폐지] 단추로 연다(2026-11-15, 단추는 11-16)
    const today = todayKST();
    const active = (list ?? []).filter((r) => r.status !== 'archived' && !isAbolishedAt(r.abolition, today) && canViewRegulation(r, user?.uid, isAdmin) && !isOthersPractice(r, user?.uid));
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
    const [feedbackOpen, setFeedbackOpen] = useState(false);
    // 물어보기(사용법 도우미·우리 규정) — 대화는 여기서 들고 있어 창을 닫았다 열어도 이어진다(이 탭에만)
    const [chatOpen, setChatOpen] = useState(false);
    const [chatTurns, setChatTurns] = useState<ChatTurn[]>([]);
    const [regTurns, setRegTurns] = useState<ChatTurn[]>([]);
    // 기관이 '규정 질문 답변'을 켰으면 버튼 이름을 '물어보기'로 하고 '우리 규정' 탭부터 연다
    const qaEnabled = useOrgFeature(orgId, 'aiRegulationQa');
    const askLabel = qaEnabled ? '물어보기' : '사용법 묻기';
    useHelpChatOpener(useCallback(() => setChatOpen(true), []));
    const location = useLocation();
    const badges = useSuperBadges(isSuperAdmin, location.pathname);
    // 로그인 세션을 접속기록에 남긴다(IP·브라우저) — 실패해도 화면을 막지 않는다
    useSessionRecord();
    const memberCount = useMemberCount(isAdmin ? orgId : null, location.pathname);

    // 메뉴에서 이동하면 모바일 메뉴를 닫는다
    useEffect(() => setOpen(false), [location.pathname]);
    // 화면마다 문서 제목을 바꾼다 — 탭·화면 읽기 프로그램이 지금 화면을 알 수 있게(2026-11-15)
    useEffect(() => {
        document.title = pageTitleFor(location.pathname);
    }, [location.pathname]);
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const displayName = userDoc?.name || user?.displayName || user?.email || '';

    return (
        <div className="flex min-h-dvh bg-surface-50 dark:bg-surface-950">
            {/* 키보드 사용자가 메뉴를 건너뛰고 본문으로 바로 가는 링크 — 포커스를 받을 때만 보인다 */}
            <a
                href="#main-content"
                className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-primary-600 focus:px-4 focus:py-2 focus:text-white focus:shadow-lg print:hidden"
            >
                본문으로 건너뛰기
            </a>
            {open && <div role="presentation" className="fixed inset-0 z-40 bg-black/30 lg:hidden print:hidden" onClick={() => setOpen(false)} />}

            <aside
                // 좁은 화면에서 닫혀 있으면 invisible — 화면 밖으로 밀어 두기만 하면 Tab 키가 보이지 않는 메뉴로 들어갔다.
                // visibility도 전환에 넣어 닫힐 때는 미끄러진 뒤에 숨는다(2026-11-14). 넓은 화면(lg)은 항상 보인다.
                className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-64 flex-col border-r border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 transition-[transform,visibility] duration-200 lg:visible lg:sticky lg:top-0 lg:translate-x-0 print:hidden ${open ? 'visible translate-x-0' : 'invisible -translate-x-full'}`}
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
                    {isAdmin && (
                        <MenuLink to="/app/admin/dashboard" icon={ICON.grid}>
                            대시보드
                        </MenuLink>
                    )}
                    {orgId && (
                        <div>
                            <MenuLink to="/app" end icon={ICON.book}>
                                규정
                            </MenuLink>
                            <RegulationLinks orgId={orgId} />
                        </div>
                    )}
                    {isAdmin && (
                        <>
                            <MenuLink to="/app/admin/employees" icon={ICON.users} badge={memberCount}>
                                직원 관리
                            </MenuLink>
                            <MenuLink to="/app/admin/stats" icon={ICON.chart}>
                                통계
                            </MenuLink>
                            <MenuLink to="/app/admin/access-logs" icon={ICON.log}>
                                접속기록
                            </MenuLink>
                            <MenuLink to="/app/admin/settings" icon={ICON.cog}>
                                설정
                            </MenuLink>
                        </>
                    )}
                    {orgId && (
                        <MenuLink to="/app/help" icon={ICON.help}>
                            사용 안내
                        </MenuLink>
                    )}
                    {isSuperAdmin && (
                        <>
                            <MenuLink to="/super/applications" icon={ICON.check} badge={badges.pending}>
                                신청 관리
                            </MenuLink>
                            <MenuLink to="/super/organizations" icon={ICON.building} badge={badges.approved}>
                                기관 관리
                            </MenuLink>
                            <MenuLink to="/super/dashboard" icon={ICON.chart}>
                                운영 대시보드
                            </MenuLink>
                            <MenuLink to="/super/feedback" icon={ICON.chat} badge={badges.feedback}>
                                의견 관리
                            </MenuLink>
                            <MenuLink to="/super/admins" icon={ICON.shield} badge={badges.admins}>
                                관리자 관리
                            </MenuLink>
                            <MenuLink to="/super/access-logs" icon={ICON.log}>
                                접속기록
                            </MenuLink>
                            <MenuLink to="/super/health" icon={ICON.pulse}>
                                헬스 체크
                            </MenuLink>
                            <MenuLink to="/super/notices" icon={ICON.megaphone}>
                                전체 공지
                            </MenuLink>
                        </>
                    )}
                </nav>

                <div className="space-y-1 border-t border-surface-100 dark:border-surface-800 p-3">
                    <ThemeSwitch className="mb-2" />
                    {/* 직원 전용 입구 — 기관관리자는 설정 › 앱 정보에서 보낸다(같은 메뉴가 두 군데 있지 않게) */}
                    {orgId && !isSuperAdmin && !isAdmin && user && (
                        <button type="button" onClick={() => setFeedbackOpen(true)} className="sidebar-link min-h-[44px] w-full">
                            <Icon d={ICON.chat} />
                            의견 보내기
                        </button>
                    )}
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
                {/* 아래쪽 여백 — 오른쪽 아래 도우미 버튼이 페이지 끝 내용을 가리지 않게 */}
                {/* 본문 폭 기준(2026-11-14): 화면은 모두 왼쪽 정렬로 이 폭 안에서 시작한다 — 메뉴를 옮겨도 제목 위치가 같게.
                    표·차트·목록 화면은 이 폭을 다 쓰고, 입력 양식(설정)·읽는 글(사용 안내)만 max-w-3xl로 좁힌다.
                    화면 안에서 mx-auto로 가운데 정렬하지 않는다(예전 직원 관리·신청 관리·기관 관리는 제목이 오른쪽으로 밀렸다). */}
                <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 outline-none print:pb-6">
                    {orgId && <PrintHeader orgId={orgId} orgName={orgName} />}
                    {orgId && <BroadcastBanner />}
                    <Outlet />
                </main>
            </div>
            {orgId && !chatOpen && (
                // 물어보기 — 어느 화면에서나 오른쪽 아래. 좁은 화면은 아이콘만
                <button
                    type="button"
                    onClick={() => setChatOpen(true)}
                    aria-label={askLabel}
                    title={askLabel}
                    className="fixed bottom-4 right-4 z-40 flex h-14 items-center gap-2 rounded-full bg-primary-600 px-4 text-white shadow-lg ring-1 ring-black/5 hover:bg-primary-700 sm:bottom-6 sm:right-6 sm:px-5 print:hidden"
                >
                    <Icon d={ICON.chat} className="h-6 w-6" />
                    <span className="hidden font-semibold sm:inline">{askLabel}</span>
                    {chatTurns.length + regTurns.length > 0 && <span className="h-2 w-2 rounded-full bg-amber-300" aria-hidden title="이어서 물어볼 대화가 있습니다" />}
                </button>
            )}
            {chatOpen && orgId && (
                <HelpChat turns={chatTurns} setTurns={setChatTurns} regTurns={regTurns} setRegTurns={setRegTurns} qaEnabled={qaEnabled} onClose={() => setChatOpen(false)} />
            )}
            {feedbackOpen && user && orgId && (
                <FeedbackDialog
                    onClose={() => setFeedbackOpen(false)}
                    who={{ uid: user.uid, email: user.email ?? '', name: displayName, orgId, orgName }}
                />
            )}
        </div>
    );
}
