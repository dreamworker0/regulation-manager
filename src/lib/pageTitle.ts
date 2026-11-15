/**
 * 화면별 문서 제목(브라우저 탭·화면 읽기 프로그램이 읽는다, 2026-11-15) — 경로 → "화면 이름 · 운영규정 관리".
 * 규정 화면(/app/r/…)은 탭 이름까지 붙인다. 규정 이름은 그 화면이 따로 덮어쓰지 않는다(경로 기준으로 충분).
 */
const APP = '운영규정 관리';

const EXACT: Record<string, string> = {
    '/app': '규정 목록',
    '/app/help': '사용 안내',
    '/app/admin/employees': '직원 관리',
    '/app/admin/dashboard': '기관 현황',
    '/app/admin/stats': '규정 개정 통계',
    '/app/admin/settings': '기관 설정',
    '/app/admin/access-logs': '접속기록',
    '/super/applications': '기관 신청 심사',
    '/super/organizations': '기관 관리',
    '/super/dashboard': '운영 대시보드',
    '/super/feedback': '의견 관리',
    '/super/admins': '시스템관리자',
    '/super/health': '서비스 상태',
    '/super/notices': '전체 공지',
    '/super/access-logs': '접속기록',
};

const REG_TABS: Record<string, string> = {
    view: '규정 보기',
    edit: '규정 편집',
    import: '가져오기',
    commit: '검토·확정',
    history: '개정 이력',
    compare: '신구조문대비표',
    correct: '정정',
    settings: '규정 설정',
};

export function pageTitleFor(pathname: string): string {
    const path = pathname.replace(/\/+$/, '') || '/';
    if (EXACT[path]) return `${EXACT[path]} · ${APP}`;
    const reg = path.match(/^\/app\/r\/[^/]+(?:\/([^/]+))?/);
    if (reg) return `${REG_TABS[reg[1] ?? 'view'] ?? '규정'} · ${APP}`;
    return APP;
}
