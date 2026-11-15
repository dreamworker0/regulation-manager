// @vitest-environment jsdom
/**
 * 규정 화면 — '읽기'와 '고치기' 메뉴 나누기 (2026-11-15 화면 정리)
 *  - 읽기: [개정하기]·보기 탭(규정 보기·개정이력·신구대비), 작업 탭은 없다
 *  - 고치기(편집 화면): [← 규정 보기]·작업 탭(규정 편집·가져오기 → 신구대비 → 검토·확정), 보기 탭은 없다
 *  - 신구대비는 작업 탭에서 열었을 때만 편집 화면으로 본다
 *  - 편집 권한이 없으면 [개정하기]가 없다
 */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const auth = { orgId: 'o1', isAdmin: false, user: { uid: 'u1' } };
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }));
const reg = { id: 'r1', name: '복무규정', status: 'active', editorUids: ['u1'], practice: false, draftHash: 'h1', headSnapshotHash: 'h1', draftCount: 1 };
vi.mock('../../../lib/regulationData', () => ({
    useRegulation: () => reg,
    useCommits: () => ({ commits: [{ id: 'c1', version: 'v1.0', effective: '2026-01-01' }], error: null }),
    canViewRegulation: () => true,
}));
vi.mock('../../../components/regulation/Practice', () => ({ PracticeGuide: () => null }));
for (const t of ['ViewTab', 'HistoryTab', 'CompareTab', 'EditTab', 'ImportTab', 'CommitTab', 'CorrectionTab', 'SettingsTab']) {
    vi.doMock(`../tabs/${t}`, () => ({ default: () => <p>{t} 내용</p> }));
}

import RegulationPage from '../RegulationPage';

afterEach(cleanup);

function renderAt(entry: string | { pathname: string; state?: unknown }) {
    return render(
        <MemoryRouter initialEntries={[entry]}>
            <Routes>
                <Route path="/app/r/:regId/*" element={<RegulationPage />} />
            </Routes>
        </MemoryRouter>,
    );
}

describe('RegulationPage 메뉴', () => {
    it('읽기 화면: 개정하기와 보기 탭, 작업 탭은 없음', async () => {
        renderAt('/app/r/r1');
        expect(await screen.findByText('ViewTab 내용')).toBeTruthy();
        expect(screen.getByRole('link', { name: /개정하기/ })).toBeTruthy();
        expect(screen.getByRole('navigation', { name: '규정 메뉴' })).toBeTruthy();
        expect(screen.queryByRole('navigation', { name: '개정 작업' })).toBeNull();
    });

    it('편집 화면: 규정 보기로 돌아가기와 작업 탭(신구대비 포함), 보기 탭은 없음', async () => {
        renderAt('/app/r/r1/edit');
        expect(await screen.findByText('EditTab 내용')).toBeTruthy();
        expect(screen.getByRole('link', { name: /규정 보기/ }).getAttribute('href')).toBe('/app/r/r1');
        expect(screen.queryByRole('link', { name: /개정하기/ })).toBeNull();
        const work = screen.getByRole('navigation', { name: '개정 작업' });
        const names = [...work.querySelectorAll('a')].map((a) => a.textContent?.trim());
        expect(names).toEqual(['규정 편집', '가져오기', '신구대비', '검토·확정', '단순 정정', '사용법']);
        expect(screen.queryByRole('navigation', { name: '규정 메뉴' })).toBeNull();
    });

    it('신구대비는 작업 탭에서 열었을 때만 편집 화면', async () => {
        renderAt({ pathname: '/app/r/r1/compare', state: { work: true } });
        expect(await screen.findByText('CompareTab 내용')).toBeTruthy();
        expect(screen.getByRole('navigation', { name: '개정 작업' })).toBeTruthy();
        cleanup();
        renderAt('/app/r/r1/compare');
        expect(await screen.findByText('CompareTab 내용')).toBeTruthy();
        expect(screen.getByRole('navigation', { name: '규정 메뉴' })).toBeTruthy();
    });

    it('편집 권한이 없으면 개정하기가 없다', async () => {
        reg.editorUids = [];
        renderAt('/app/r/r1');
        expect(await screen.findByText('ViewTab 내용')).toBeTruthy();
        expect(screen.queryByRole('link', { name: /개정하기/ })).toBeNull();
        reg.editorUids = ['u1'];
    });
});
