/**
 * 규정 한 건 — '읽기'와 '고치기'를 나눈다(2026-11-15 화면 정리).
 *  - 읽기: 머리 [개정하기] [관리·설정] + 탭(규정 보기 / 개정이력 / 신구대비)
 *  - 고치기: 머리 [← 규정 보기] + 작업 탭 한 줄(① 초안 작성: 규정 편집·가져오기 → ② 결재용 대비표: 신구대비 → ③ 확정: 검토·확정,
 *    오른쪽에 확정 후 오탈자: 단순 정정). 사용 안내의 개정 순서(초안 → 대비표로 결재 → 확정)와 같다.
 * 예전에는 보기 탭과 개정 작업 상자가 늘 두 줄로 겹쳐 보여 처음 쓰는 사람이 헷갈렸고, 개정 작업 줄에 신구대비(결재용 대비표)가 빠져 있었다.
 * [개정하기]와 개정 작업은 편집 권한자(기관관리자 + 이 규정의 편집자), 관리·설정은 기관관리자만.
 * 화면 숨김과 별개로 서버가 매 요청 권한을 다시 확인한다(AUTH-02).
 */
import { isAbolishedAt, todayKST } from '../../../shared/regulation';
import { RegBadge } from '../../components/regulation/RegBadge';
import { VersionStatusBadge } from '../../components/regulation/VersionList';
import { versionSummary } from '../../lib/versionPick';
import { lazy, Suspense } from 'react';
import { Link, NavLink, Outlet, Route, Routes, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { canViewRegulation, useCommits, useRegulation, type CommitMeta, type RegulationMeta } from '../../lib/regulationData';
import { Notice, Spinner } from '../../components/common/ui';
import { PracticeGuide } from '../../components/regulation/Practice';
import { ICON, Icon } from '../../components/common/icons';
import { useOrgFeature } from '../../lib/orgPublic';
import { APPROVAL_FEATURE } from '../../../shared/regulation';

const ViewTab = lazy(() => import('./tabs/ViewTab'));
const HistoryTab = lazy(() => import('./tabs/HistoryTab'));
const CompareTab = lazy(() => import('./tabs/CompareTab'));
const EditTab = lazy(() => import('./tabs/EditTab'));
const ImportTab = lazy(() => import('./tabs/ImportTab'));
const CommitTab = lazy(() => import('./tabs/CommitTab'));
const CorrectionTab = lazy(() => import('./tabs/CorrectionTab'));
const SettingsTab = lazy(() => import('./tabs/SettingsTab'));
const ApprovalsTab = lazy(() => import('./tabs/ApprovalsTab'));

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

/** 작업 탭 줄의 단계 이름 — 누르는 것이 아니라서 버튼처럼 보이지 않게 흐린 글자로(예전 테두리 이름표는 버튼으로 오해했다) */
const stepLabel = 'whitespace-nowrap pl-1 text-xs font-medium text-surface-500 dark:text-surface-400';

/** 보기 탭 — 밑줄 탭. 고른 탭은 색과 함께 굵은 밑줄로도 구분한다(색만으로 구분하지 않음) */
const tab = ({ isActive }: { isActive: boolean }) =>
    `-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
        isActive
            ? 'border-primary-600 text-primary-700 dark:border-primary-400 dark:text-primary-300'
            : 'border-transparent text-surface-600 hover:border-surface-300 hover:text-surface-900 dark:text-surface-400 dark:hover:border-surface-600 dark:hover:text-surface-100'
    }`;

/** 편집 화면들 — 여기서는 보기 탭 대신 작업 탭을 보여 준다. 신구대비는 작업 탭에서 열었을 때(state.work)만 편집 화면으로 본다 */
const EDIT_TABS = new Set(['edit', 'import', 'commit', 'correct']);
const WORK_STATE = { work: true };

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
    // 승인 공문 보관함(2026-12-21) — 기관이 켰을 때만. 훅이라 아래 이른 return보다 먼저 부른다
    const approvalOn = useOrgFeature(orgId, APPROVAL_FEATURE);
    const location = useLocation();
    const navigate = useNavigate();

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
    // 폐지(예정)된 규정은 고치지 않는다(2026-11-15) — 서버 requireEditor와 같은 기준
    const abolished = isAbolishedAt(reg.abolition, todayKST());
    const canEdit = !archived && !reg.abolition && (isAdmin || (!!user && reg.editorUids.includes(user.uid)));
    // 승인 공문은 보관·폐지된 규정에도 둔다(폐지 승인 공문도 보관 대상) — 서버 approvalContext와 같은 기준. 연습용은 뺀다
    const canApprovals = approvalOn && !reg.practice && (isAdmin || (!!user && reg.editorUids.includes(user.uid)));
    const head = commits[commits.length - 1];
    // 제목 옆에는 지금 효력 있는 판을 먼저 적는다(2026-12-22) — 마지막 확정본만 적으면 시행 전인 판을 현행으로 읽는다
    const { current, pending: upcoming } = versionSummary(commits, todayKST(), reg.abolition);
    const ctx: RegContext = { orgId: orgId!, reg, commits, canEdit, isAdmin };
    const base = `/app/r/${reg.id}`;
    // 확정하지 않은 초안 변경 — 초안 해시가 최신 확정본(정정 반영) 해시와 다르다. 확정본이 없으면 초안에 조문이 있을 때
    const pending = canEdit && (head ? reg.draftHash !== reg.headSnapshotHash : (reg.draftCount ?? 0) > 0);
    const sub = location.pathname.slice(base.length).replace(/^\//, '').split('/')[0] ?? '';
    const editMode = canEdit && (EDIT_TABS.has(sub) || (sub === 'compare' && (location.state as { work?: boolean } | null)?.work === true));

    return (
        <div>
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex min-w-0 flex-[1_1_16rem] flex-wrap items-center gap-2">
                    <h1 className="text-xl font-bold">{reg.name}</h1>
                    {/* 상태는 색, 성질은 테두리+아이콘 — 규정 목록과 같은 배지(2026-11-16, RegBadge) */}
                    {reg.practice && <RegBadge kind="practice" />}
                    {!head && <RegBadge kind="draft">확정본 없음</RegBadge>}
                    {current && <VersionStatusBadge status="now" version={current.version} />}
                    {upcoming.length > 0 && <VersionStatusBadge status="soon" version={upcoming.map((c) => c.version).join('·')} />}
                    {head && !current && upcoming.length === 0 && <VersionStatusBadge status="old" version={head.version} />}
                    {archived && <RegBadge kind="archived">보관됨 (읽기 전용)</RegBadge>}
                    {reg.abolition && (abolished ? <RegBadge kind="abolished">폐지됨 ({reg.abolition.effective})</RegBadge> : <RegBadge kind="pending">{reg.abolition.effective} 폐지 예정</RegBadge>)}
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                    {editMode && (
                        <Link to={base} className="btn-secondary btn-sm">
                            <span aria-hidden="true">←</span>
                            규정 보기
                        </Link>
                    )}
                    {canEdit && !editMode && (
                        <Link to={`${base}/edit`} className="btn-primary btn-sm">
                            <Icon d={ICON.pencil} />
                            {head ? '개정하기' : '초안 작성하기'}
                            {pending && <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-[11px] leading-none">확정 대기</span>}
                        </Link>
                    )}
                    {isAdmin && (
                        <NavLink
                            to={`${base}/settings`}
                            className={({ isActive }) => `btn-ghost btn-sm ${isActive ? 'bg-surface-100 text-surface-900 dark:bg-surface-800 dark:text-surface-100' : ''}`}
                        >
                            <Icon d={ICON.cog} />
                            관리·설정
                        </NavLink>
                    )}
                </div>
            </div>
            {reg.practice && canEdit && <PracticeGuide orgId={orgId!} reg={reg} commits={commits} />}
            {!editMode ? (
                <nav className="mb-4 flex flex-wrap gap-1 border-b border-surface-200 dark:border-surface-700 print:hidden" aria-label="규정 메뉴">
                    <NavLink to={base} end className={tab}>
                        규정 보기
                    </NavLink>
                    <NavLink to={`${base}/history`} className={tab}>
                        개정이력
                    </NavLink>
                    <NavLink to={`${base}/compare`} className={tab}>
                        신구대비
                    </NavLink>
                    {canApprovals && (
                        <NavLink to={`${base}/approvals`} className={tab}>
                            승인 공문
                        </NavLink>
                    )}
                </nav>
            ) : (
                <>
                {/* 휴대폰·태블릿 — 탭이 두세 줄로 나뉘어(2026-11-15) 단계 고르기 한 줄로. 넓은 화면(lg)은 아래 탭 그대로 */}
                <div className="mb-4 flex items-center gap-2 lg:hidden print:hidden">
                    <label htmlFor="work-step" className="shrink-0 text-xs font-medium text-surface-500 dark:text-surface-400">
                        개정 작업
                    </label>
                    <select
                        id="work-step"
                        className="input py-2 sm:max-w-sm"
                        value={sub}
                        onChange={(e) => navigate(`${base}/${e.target.value}`, e.target.value === 'compare' ? { state: WORK_STATE } : undefined)}
                    >
                        <optgroup label="① 초안 작성">
                            <option value="edit">규정 편집</option>
                            <option value="import">가져오기</option>
                        </optgroup>
                        <optgroup label="② 결재용 대비표">
                            <option value="compare">신구대비</option>
                        </optgroup>
                        <optgroup label="③ 확정">
                            <option value="commit">{pending ? '검토·확정 — 확정 대기' : '검토·확정'}</option>
                        </optgroup>
                        {head && (
                            <optgroup label="확정 후 오탈자">
                                <option value="correct">단순 정정</option>
                            </optgroup>
                        )}
                    </select>
                    <Link to="/app/help#editor" className="shrink-0 text-xs font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300">
                        사용법
                    </Link>
                </div>
                <nav className="mb-4 hidden flex-wrap items-end border-b border-surface-200 dark:border-surface-700 lg:flex print:hidden" aria-label="개정 작업">
                    {/* 단계 이름과 탭을 한 덩어리로 — 좁은 화면에서 줄이 바뀌어도 같이 움직인다 */}
                    <span className="inline-flex items-end">
                        <span className={`${stepLabel} pb-3`}>① 초안 작성</span>
                        <NavLink to={`${base}/edit`} className={tab}>
                            규정 편집
                        </NavLink>
                        <NavLink to={`${base}/import`} className={tab}>
                            가져오기
                        </NavLink>
                    </span>
                    <span className="inline-flex items-end">
                        <span className={`${stepLabel} pb-3`}>② 결재용 대비표</span>
                        <NavLink to={`${base}/compare`} state={WORK_STATE} className={tab}>
                            신구대비
                        </NavLink>
                    </span>
                    <span className="inline-flex items-end">
                        <span className={`${stepLabel} pb-3`}>③ 확정</span>
                        <NavLink to={`${base}/commit`} className={tab}>
                            검토·확정
                            {pending && <span className="badge-warning ml-1.5 whitespace-nowrap">확정 대기</span>}
                        </NavLink>
                    </span>
                    <span className="ml-auto inline-flex items-end">
                        {/* 단계 이름표('확정 후 오탈자')는 줄이 넘쳐 두 줄이 되어 뺐다 — 설명은 마우스를 올리면·사용 안내에 */}
                        {head && (
                            <NavLink to={`${base}/correct`} className={tab} title="확정 후 오탈자 — 확정본의 오탈자·띄어쓰기를 새 버전 없이 고칩니다">
                                단순 정정
                            </NavLink>
                        )}
                        <Link to="/app/help#editor" className="px-2 pb-3 text-xs font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300">
                            사용법
                        </Link>
                    </span>
                </nav>
                </>
            )}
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
                        {canApprovals && <Route path="approvals" element={<ApprovalsTab />} />}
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
