import { lazy, Suspense } from 'react';
import { createBrowserRouter, createRoutesFromElements, Navigate, Outlet, Route, RouterProvider } from 'react-router-dom';
import { RouteError } from './components/common/RouteError';
import { ConfirmHost } from './components/common/ConfirmDialog';
import { AuthProvider } from './hooks/useAuth';
import { AppShell } from './components/common/AppShell';
import { RequireAuth, RequireOrg, RequireOrgAdmin, RequireSuperAdmin } from './components/common/guards';
import { FullPageSpinner } from './components/common/ui';

// 공개·가입 흐름 (차량운행일지에서 이식)
const LandingPage = lazy(() => import('./pages/public/LandingPage'));
const LoginPage = lazy(() => import('./pages/public/LoginPage'));
const OrgApplicationPage = lazy(() => import('./pages/public/OrgApplicationPage'));
const InviteCodePage = lazy(() => import('./pages/public/InviteCodePage'));
const PendingApprovalPage = lazy(() => import('./pages/public/PendingApprovalPage'));
const DisabledPage = lazy(() => import('./pages/public/DisabledPage'));
const TermsPage = lazy(() => import('./pages/public/TermsPage'));
const PrivacyPage = lazy(() => import('./pages/public/PrivacyPage'));
const OpenSourcePage = lazy(() => import('./pages/public/OpenSourcePage'));
// 운영
const OrgApplicationsPage = lazy(() => import('./pages/super/OrgApplicationsPage'));
const OrgManagementPage = lazy(() => import('./pages/super/OrgManagementPage'));
const DashboardPage = lazy(() => import('./pages/super/DashboardPage'));
const FeedbackPage = lazy(() => import('./pages/super/FeedbackPage'));
const SuperAdminsPage = lazy(() => import('./pages/super/SuperAdminsPage'));
const HealthPage = lazy(() => import('./pages/super/HealthPage'));
const BroadcastPage = lazy(() => import('./pages/super/BroadcastPage'));
const AccessLogPage = lazy(() => import('./pages/super/AccessLogPage'));
const EmployeesPage = lazy(() => import('./pages/admin/EmployeesPage'));
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage'));
const AdminStatsPage = lazy(() => import('./pages/admin/AdminStatsPage'));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage'));
const AdminAccessLogPage = lazy(() => import('./pages/admin/AdminAccessLogPage'));
const BulkBaselinePage = lazy(() => import('./pages/regulations/BulkBaselinePage'));
// 규정
const RegulationListPage = lazy(() => import('./pages/regulations/RegulationListPage'));
const RegulationPage = lazy(() => import('./pages/regulations/RegulationPage'));
const HelpPage = lazy(() => import('./pages/HelpPage'));

/**
 * 데이터 라우터(createBrowserRouter) — 2026-11-15 BrowserRouter에서 바꿨다.
 * 저장하지 않은 입력이 있을 때 useBlocker로 앱 안 링크·뒤로/앞으로 가기·코드의 navigate() 이동을 모두 막으려면
 * 데이터 라우터여야 한다(BrowserRouter에서는 useBlocker를 쓸 수 없어 링크 클릭만 가로챘었다).
 * 화면 오류는 맨 바깥 경로의 errorElement(RouteError)가 받아 다시 시도 안내를 보여 준다.
 */
function RootLayout() {
    return (
        <>
            <Suspense fallback={<FullPageSpinner />}>
                <Outlet />
            </Suspense>
            <ConfirmHost />
        </>
    );
}

export const appRoutes = createRoutesFromElements(
                    <Route element={<RootLayout />} errorElement={<RouteError />}>
                        <Route path="/" element={<LandingPage />} />
                        <Route path="/login" element={<LoginPage />} />
                        <Route path="/apply" element={<OrgApplicationPage />} />
                        <Route path="/pending" element={<PendingApprovalPage />} />
                        <Route path="/terms" element={<TermsPage />} />
                        <Route path="/privacy" element={<PrivacyPage />} />
                        <Route path="/open-source" element={<OpenSourcePage />} />
                        <Route path="/disabled" element={<DisabledPage />} />
                        <Route
                            path="/join"
                            element={
                                <RequireAuth>
                                    <InviteCodePage />
                                </RequireAuth>
                            }
                        />

                        <Route
                            path="/super"
                            element={
                                <RequireSuperAdmin>
                                    <AppShell />
                                </RequireSuperAdmin>
                            }
                        >
                            <Route index element={<Navigate to="/super/dashboard" replace />} />
                            <Route path="applications" element={<OrgApplicationsPage />} />
                            <Route path="organizations" element={<OrgManagementPage />} />
                            <Route path="dashboard" element={<DashboardPage />} />
                            <Route path="feedback" element={<FeedbackPage />} />
                            <Route path="admins" element={<SuperAdminsPage />} />
                            <Route path="health" element={<HealthPage />} />
                            <Route path="notices" element={<BroadcastPage />} />
                            <Route path="access-logs" element={<AccessLogPage />} />
                        </Route>

                        <Route
                            path="/app"
                            element={
                                <RequireOrg>
                                    <AppShell />
                                </RequireOrg>
                            }
                        >
                            <Route index element={<RegulationListPage />} />
                            <Route path="r/:regId/*" element={<RegulationPage />} />
                            <Route path="help" element={<HelpPage />} />
                            <Route
                                path="admin/employees"
                                element={
                                    <RequireOrgAdmin>
                                        <EmployeesPage />
                                    </RequireOrgAdmin>
                                }
                            />
                            <Route path="admin/dashboard" element={<RequireOrgAdmin><AdminDashboardPage /></RequireOrgAdmin>} />
                            <Route path="admin/stats" element={<RequireOrgAdmin><AdminStatsPage /></RequireOrgAdmin>} />
                            <Route path="admin/settings" element={<RequireOrgAdmin><AdminSettingsPage /></RequireOrgAdmin>} />
                            <Route path="admin/access-logs" element={<RequireOrgAdmin><AdminAccessLogPage /></RequireOrgAdmin>} />
                            {/* 여러 규정 한 번에 기준본 등록(2026-12-04) */}
                            <Route path="baseline" element={<RequireOrgAdmin><BulkBaselinePage /></RequireOrgAdmin>} />
                        </Route>

                        {/* 알림톡·이메일의 기관 신청 심사 링크 */}
                        <Route path="/super-admin/applications" element={<Navigate to="/super/applications" replace />} />
                        <Route path="*" element={<Navigate to="/" replace />} />
                    </Route>,
);

const router = createBrowserRouter(appRoutes);

export default function App() {
    return (
        <AuthProvider>
            <RouterProvider router={router} />
        </AuthProvider>
    );
}
