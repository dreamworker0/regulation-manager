// @vitest-environment jsdom
/**
 * 대시보드 화면 정리 (2026-11-15)
 *  - 시작하기를 끝내기 전에는 시작하기가 현황보다 위
 *  - 시작하기가 남아 있으면 '최근 확정 개정' 빈 안내는 숨긴다
 *  - 현황은 한 띠 안의 칸 4개(링크), 미확정·확정 대기는 글로 알린다
 *  - 다 끝내면 시작하기는 사라지고 최근 확정 개정이 보인다
 */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ orgId: 'o1' }) }));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ doc: () => ({}), getDoc: async () => ({ data: () => ({ inviteCode: 'ABC123' }) }) }));
vi.mock('../../../lib/orgLogo', () => ({ useOrgLogo: () => null }));
vi.mock('../../../components/regulation/Practice', () => ({ PracticeStartButton: ({ label }: { label: string }) => <button type="button">{label}</button> }));

let summary: Record<string, unknown>;
vi.mock('../../../lib/orgActivity', () => ({
    kstDay: () => '2026-11-15',
    kstStartOf: () => 0,
    useOrgActivity: () => ({ data: {}, error: null, loading: false, reload: () => undefined }),
    summarizeOrgActivity: () => summary,
}));

import AdminDashboardPage from '../AdminDashboardPage';

afterEach(cleanup);

const base = (over: Record<string, unknown>) => ({
    regulations: { active: 1, noCommit: 1, withDraft: 1 },
    commits: { inPeriod: 0, total: 0 },
    members: { total: 1, admins: 1, editors: 0 },
    upcoming: [],
    recent: [],
    ...over,
});

const renderPage = () =>
    render(
        <MemoryRouter>
            <AdminDashboardPage />
        </MemoryRouter>,
    );

describe('AdminDashboardPage', () => {
    it('시작하기가 남아 있으면 현황보다 위, 빈 기록 안내는 숨김, 초대 코드는 직원 초대 단계 안에', async () => {
        summary = base({});
        renderPage();
        const start = screen.getByRole('heading', { name: '시작하기' });
        const stats = screen.getByRole('region', { name: '현황' });
        expect(start.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(screen.queryByRole('heading', { name: '최근 확정 개정' })).toBeNull();
        expect(await screen.findByText('ABC123')).toBeTruthy();
        expect(screen.getByText('ABC123').closest('li')?.textContent).toContain('직원 초대');
        expect(screen.getByText('현행 미확정 1개')).toBeTruthy();
        expect(screen.getByText('확정 대기 — 초안에만 있음')).toBeTruthy();
        expect(stats.querySelectorAll('a')).toHaveLength(4);
    });

    it('다 끝내면 시작하기는 없고 최근 확정 개정이 보인다', () => {
        summary = base({
            regulations: { active: 1, noCommit: 0, withDraft: 0 },
            members: { total: 3, admins: 1, editors: 1 },
            commits: { inPeriod: 1, total: 1 },
            recent: [{ regId: 'r1', id: 'c1', regName: '복무규정', mode: 'BASELINE', sequence: 0, effective: '2026-11-15', reason: '기준본' }],
        });
        renderPage();
        expect(screen.queryByRole('heading', { name: '시작하기' })).toBeNull();
        expect(screen.getByRole('heading', { name: '최근 확정 개정' })).toBeTruthy();
        expect(screen.getByText('복무규정')).toBeTruthy();
        expect(screen.getByText('모두 확정됨')).toBeTruthy();
    });
});
