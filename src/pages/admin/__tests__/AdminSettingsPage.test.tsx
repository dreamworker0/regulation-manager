// @vitest-environment jsdom
/**
 * 설정 화면 정리 (2026-11-15)
 *  - 구역 4개(기관 · 기능 사용 · 내 계정 · 서비스 해지), 기관 ID·상태는 기관 정보 안에
 *  - 기능은 한 줄 요약 + [자세히] — AI 기능 요약에는 '…로 전송되며 저장하지 않습니다'가 늘 보여야 한다(처리방침 안내와 같게).
 *    상의·개정 요약·법령 점검은 'Google Gemini 또는 Anthropic Claude로'(2026-12-01 시스템관리자 AI 설정)
 *  - 켬·끔 상태를 글로도 보인다
 */
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../hooks/useAuth', () => ({
    useAuth: () => ({ orgId: 'o1', user: { uid: 'u1', email: 'a@test.local', displayName: '김관리' }, userDoc: { name: '김관리' }, signOut: async () => undefined }),
}));
vi.mock('../../../hooks/useUnsavedWarning', () => ({ useUnsavedWarning: () => undefined }));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    doc: () => ({}),
    updateDoc: async () => undefined,
    getDoc: async () => ({ data: () => ({ name: '테스트복지관', status: 'approved', address: '', features: { lawReview: true } }) }),
}));
vi.mock('../../../lib/orgLogo', () => ({ useOrgLogo: () => null, prepareLogo: vi.fn(), printSize: vi.fn(), removeOrgLogo: vi.fn(), saveOrgLogo: vi.fn() }));
vi.mock('../../../lib/exportGoogleDocs', () => ({ isGoogleDocsExportEnabled: () => false }));
vi.mock('../../../components/common/FeedbackDialog', () => ({ FeedbackDialog: () => null }));

import AdminSettingsPage from '../AdminSettingsPage';

afterEach(cleanup);

describe('AdminSettingsPage', () => {
    it('구역 4개, 기관 정보 안에 상태·기관 ID, AI 기능 요약에 전송·저장 안내(보관함은 보관 안내)', async () => {
        render(
            <MemoryRouter>
                <AdminSettingsPage />
            </MemoryRouter>,
        );
        await screen.findByRole('heading', { name: '기관 정보' });
        expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['기관', '기능 사용', '내 계정', '서비스 해지']);
        expect(screen.getByText(/승인됨 · 등록/).textContent).toContain('o1');

        const toggles = screen.getAllByRole('switch');
        expect(toggles).toHaveLength(6); // 2026-11-15 AI와 상의, 2026-12-21 승인 공문 보관함 추가
        for (const t of toggles) {
            const label = t.closest('label')!;
            // AI 기능은 전송·저장 안내, 승인 공문 보관함(AI 아님)은 이 서비스에 보관된다는 안내
            if (/승인 공문 보관함/.test(label.textContent ?? '')) expect(label.textContent).toContain('이 서비스의 저장소에 보관됩니다');
            else expect(label.textContent).toMatch(/(Google Gemini|Anthropic Claude)로 전송되며 저장하지 않습니다/);
            // 접어 둔 자세한 설명이 있다
            expect(t.closest('div')!.querySelector('details summary')?.textContent).toBe('자세히');
        }
        // 켬·끔은 글로도
        expect(screen.getByRole('switch', { name: /법령 대조 점검/ }).closest('label')!.textContent).toContain('켜짐');
        expect(screen.getByRole('switch', { name: /규정 질문 답변/ }).closest('label')!.textContent).toContain('꺼짐');
    });
});
