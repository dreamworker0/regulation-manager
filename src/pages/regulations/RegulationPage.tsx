/**
 * 규정 한 건 — 메뉴 두 줄: 규정 보기 / 개정이력 / 신구대비 / [관리·설정] + [개정 작업: ① 규정 편집·가져오기 → ② 검토·확정 / 단순 정정]
 * 대괄호 안은 편집 권한자(기관관리자 + 이 규정의 편집자), 관리·설정은 기관관리자만.
 * 화면 숨김과 별개로 서버가 매 요청 권한을 다시 확인한다(AUTH-02).
 */
import { lazy, Suspense } from 'react';
import { Link, NavLink, Outlet, Route, Routes, useOutletContext, useParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { canViewRegulation, useCommits, useRegulation, type CommitMeta, type RegulationMeta } from '../../lib/regulationData';
import { Notice, Spinner } from '../../components/common/ui';
import { PracticeGuide } from '../../components/regulation/Practice';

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

/** 개정 작업 줄의 단계 이름 — 작업 순서를 글자로 보여 준다 */
const step = 'whitespace-nowrap rounded-md bg-white px-1.5 py-0.5 text-xs font-semibold text-surface-600 ring-1 ring-surface-200 dark:bg-surface-800 dark:text-surface-300 dark:ring-surface-700';

const tab = ({ isActive }: { isActive: boolean }) =>
    `whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-primary-600 text-white' : 'text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800'}`;

/**
 * 규정마다 새로 그린다(key=regId). 사이드바로 다른 규정으로 옮기면 같은 컴포넌트가 재사용되어 이전 규정의
 * 규정 문서·확정본 목록이 잠깐 남는데, 둘이 따로 도착하는 사이 '새 규정 ID + 이전 규정 확정본'으로 연혁을 읽어
 * 거짓 '데이터 손상' 오류에 갇힐 수 있었다(2026-11-14 검토). 탭 안의 선택·입력 상태도 함께 비워진다.
 */
export default function RegulationPage() {
    const { regId } = useParams();
    return <RegulationScreen key={regId} regId={regId} />;
}

function RegulationScreen({ regId }: { regId: string | undefined }) {
    const { orgId, isAdmin, user } = useAuth();
    const reg = useRegulation(orgId, regId);
    const { commits, error: commitsError } = useCommits(orgId, regId);

    if (reg === undefined) return <Spinner />;
    if (reg === null) return <Notice tone="error" title="규정을 찾을 수 없습니다">삭제되었거나 접근 권한이 없습니다.</Notice>;
    if (!canViewRegulation(reg, user?.uid, isAdmin)) {
        return (
            <Notice tone="warning" title="공개 범위에 포함되지 않은 규정입니다">
                이 규정은 지정한 직원만 볼 수 있습니다. 필요하면 기관관리자에게 열람을 요청하세요.
            </Notice>
        );
    }
    // 목록을 못 읽었을 때 빈 목록으로 보면 '확정본 없음'·'기준본 이관'으로 잘못 안내한다
    if (commitsError) return <Notice tone="error" title="확정본 목록을 불러오지 못했습니다">새로고침해 보세요. 계속되면 기관관리자에게 알려 주세요. ({commitsError})</Notice>;
    if (commits === null) return <Spinner />;

    const archived = reg.status === 'archived';
    const canEdit = !archived && (isAdmin || (!!user && reg.editorUids.includes(user.uid)));
    const head = commits[commits.length - 1];
    const ctx: RegContext = { orgId: orgId!, reg, commits, canEdit, isAdmin };
    const base = `/app/r/${reg.id}`;
    // 확정하지 않은 초안 변경 — 초안 해시가 최신 확정본(정정 반영) 해시와 다르다. 확정본이 없으면 초안에 조문이 있을 때
    const pending = canEdit && (head ? reg.draftHash !== reg.headSnapshotHash : (reg.draftCount ?? 0) > 0);

    return (
        <div>
            <div className="mb-4 flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold">{reg.name}</h1>
                {reg.practice && <span className="badge-warning">연습</span>}
                {head ? <span className="badge-primary">최신 {head.version}</span> : <span className="badge-warning">확정본 없음</span>}
                {archived && <span className="badge-neutral">보관됨 (읽기 전용)</span>}
                {canEdit && <span className="badge-success">편집 권한</span>}
            </div>
            {reg.practice && canEdit && <PracticeGuide orgId={orgId!} reg={reg} commits={commits} />}
            {/* 메뉴를 보는 줄과 '개정 작업' 상자로 나눈다 — 한 줄에 8개를 늘어놓으면 작업 순서(초안 → 확정)가 읽히지 않는다.
                윗줄에는 이름표를 달지 않는다('보기 규정 보기'로 겹쳐 읽혔다). 아랫줄은 상자와 '개정 작업' 이름표로 구분된다. */}
            <nav className="mb-5 space-y-2 print:hidden" aria-label="규정 메뉴">
                <div className="flex flex-wrap items-center gap-1">
                    <NavLink to={base} end className={tab}>
                        규정 보기
                    </NavLink>
                    <NavLink to={`${base}/history`} className={tab}>
                        개정이력
                    </NavLink>
                    <NavLink to={`${base}/compare`} className={tab}>
                        신구대비
                    </NavLink>
                    {isAdmin && (
                        <NavLink to={`${base}/settings`} className={(p) => `${tab(p)} sm:ml-auto`}>
                            관리·설정
                        </NavLink>
                    )}
                </div>
                {canEdit && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border border-surface-200 bg-surface-50 px-2 py-1.5 dark:border-surface-700 dark:bg-surface-900/60">
                        <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">개정 작업</span>
                        {/* 단계 이름과 버튼을 한 덩어리로 — 좁은 화면에서 줄이 바뀌어도 같이 움직인다 */}
                        <span className="inline-flex items-center gap-1">
                            <span className={step}>① 초안 작성</span>
                            <NavLink to={`${base}/edit`} className={tab}>
                                규정 편집
                            </NavLink>
                            <NavLink to={`${base}/import`} className={tab}>
                                가져오기
                            </NavLink>
                        </span>
                        <span className="hidden text-surface-400 dark:text-surface-500 sm:inline" aria-hidden>
                            →
                        </span>
                        <span className="inline-flex items-center gap-1">
                            <span className={step}>② 확정</span>
                            <NavLink to={`${base}/commit`} className={tab}>
                                검토·확정
                            </NavLink>
                            {pending && <span className="badge-warning whitespace-nowrap">확정 대기</span>}
                        </span>
                        {head && (
                            <span className="inline-flex items-center gap-1 sm:ml-auto">
                                <span className={step}>확정 후 오탈자</span>
                                <NavLink to={`${base}/correct`} className={tab} title="확정본의 오탈자·띄어쓰기를 새 버전 없이 고칩니다">
                                    단순 정정
                                </NavLink>
                            </span>
                        )}
                        <Link to="/app/help#editor" className={`text-xs font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300 ${head ? '' : 'sm:ml-auto'}`}>
                            사용법
                        </Link>
                    </div>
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
