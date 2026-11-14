/**
 * 규정 한 건 — 탭: 규정 보기 / 개정이력 / 신구대비 / [규정 편집 / 가져오기 / 검토·확정 / 단순 정정] / [관리·설정]
 * 대괄호 안은 편집 권한자(기관관리자 + 이 규정의 편집자), 관리·설정은 기관관리자만.
 * 화면 숨김과 별개로 서버가 매 요청 권한을 다시 확인한다(AUTH-02).
 */
import { lazy, Suspense } from 'react';
import { NavLink, Outlet, Route, Routes, useOutletContext, useParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { canViewRegulation, useCommits, useRegulation, type CommitMeta, type RegulationMeta } from '../../lib/regulationData';
import { Notice, Spinner } from '../../components/common/ui';

const ViewTab = lazy(() => import('./tabs/ViewTab'));
const HistoryTab = lazy(() => import('./tabs/HistoryTab'));
const CompareTab = lazy(() => import('./tabs/CompareTab'));
const EditTab = lazy(() => import('./tabs/EditTab'));
const ImportTab = lazy(() => import('./tabs/ImportTab'));
const CommitTab = lazy(() => import('./tabs/CommitTab'));
const CorrectionTab = lazy(() => import('./tabs/CorrectionTab'));
const SettingsTab = lazy(() => import('./tabs/SettingsTab'));

export interface RegContext {
    orgId: string;
    reg: RegulationMeta;
    commits: CommitMeta[];
    canEdit: boolean;
    isAdmin: boolean;
}

export function useReg(): RegContext {
    return useOutletContext<RegContext>();
}

const tab = ({ isActive }: { isActive: boolean }) =>
    `whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-primary-600 text-white' : 'text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800'}`;

export default function RegulationPage() {
    const { regId } = useParams();
    const { orgId, isAdmin, user } = useAuth();
    const reg = useRegulation(orgId, regId);
    const commits = useCommits(orgId, regId);

    if (reg === undefined) return <Spinner />;
    if (reg === null) return <Notice tone="error" title="규정을 찾을 수 없습니다">삭제되었거나 접근 권한이 없습니다.</Notice>;
    if (!canViewRegulation(reg, user?.uid, isAdmin)) {
        return (
            <Notice tone="warning" title="공개 범위에 포함되지 않은 규정입니다">
                이 규정은 지정한 직원만 볼 수 있습니다. 필요하면 기관관리자에게 열람을 요청하세요.
            </Notice>
        );
    }
    if (commits === null) return <Spinner />;

    const archived = reg.status === 'archived';
    const canEdit = !archived && (isAdmin || (!!user && reg.editorUids.includes(user.uid)));
    const head = commits[commits.length - 1];
    const ctx: RegContext = { orgId: orgId!, reg, commits, canEdit, isAdmin };
    const base = `/app/r/${reg.id}`;

    return (
        <div>
            <div className="mb-4 flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold">{reg.name}</h1>
                {head ? <span className="badge-primary">최신 {head.version}</span> : <span className="badge-warning">확정본 없음</span>}
                {archived && <span className="badge-neutral">보관됨 (읽기 전용)</span>}
                {canEdit && <span className="badge-success">편집 권한</span>}
            </div>
            <nav className="mb-5 flex gap-1 overflow-x-auto pb-1 print:hidden" aria-label="규정 메뉴">
                <NavLink to={base} end className={tab}>
                    규정 보기
                </NavLink>
                <NavLink to={`${base}/history`} className={tab}>
                    개정이력
                </NavLink>
                <NavLink to={`${base}/compare`} className={tab}>
                    신구대비
                </NavLink>
                {canEdit && (
                    <>
                        <NavLink to={`${base}/edit`} className={tab}>
                            규정 편집
                        </NavLink>
                        <NavLink to={`${base}/import`} className={tab}>
                            가져오기
                        </NavLink>
                        <NavLink to={`${base}/commit`} className={tab}>
                            검토·확정
                        </NavLink>
                        {head && (
                            <NavLink to={`${base}/correct`} className={tab}>
                                단순 정정
                            </NavLink>
                        )}
                    </>
                )}
                {isAdmin && (
                    <NavLink to={`${base}/settings`} className={tab}>
                        관리·설정
                    </NavLink>
                )}
            </nav>
            <Suspense fallback={<Spinner />}>
                <Routes>
                    <Route element={<OutletProvider ctx={ctx} />}>
                        <Route index element={<ViewTab />} />
                        <Route path="history" element={<HistoryTab />} />
                        <Route path="compare" element={<CompareTab />} />
                        {canEdit && <Route path="edit" element={<EditTab />} />}
                        {canEdit && <Route path="import" element={<ImportTab />} />}
                        {canEdit && <Route path="commit" element={<CommitTab />} />}
                        {canEdit && head && <Route path="correct" element={<CorrectionTab />} />}
                        {isAdmin && <Route path="settings" element={<SettingsTab />} />}
                        <Route path="*" element={<Notice tone="warning">이 메뉴를 사용할 권한이 없습니다.</Notice>} />
                    </Route>
                </Routes>
            </Suspense>
        </div>
    );
}

function OutletProvider({ ctx }: { ctx: RegContext }) {
    return <Outlet context={ctx} />;
}
