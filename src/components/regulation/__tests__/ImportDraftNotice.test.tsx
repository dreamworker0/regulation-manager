// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ImportDraftNotice } from '../ImportDraftNotice';

afterEach(cleanup);
const show = (count: number, hasCommit: boolean) =>
    render(
        <MemoryRouter>
            <ImportDraftNotice count={count} hasCommit={hasCommit} />
        </MemoryRouter>,
    );

describe('가져오기 전 안내(2026-11-16)', () => {
    it('초안이 비어 있으면 아무것도 보이지 않는다', () => {
        const { container } = show(0, false);
        expect(container.textContent).toBe('');
    });

    it('초안이 있으면 합쳐진다고 알리고, 확정본 없는 새 규정이면 새 규정을 권한다', () => {
        show(8, false);
        expect(screen.getByText('작업 초안에 이미 8개 항목이 있습니다')).toBeTruthy();
        expect(screen.getByText(/같은 번호의 조문끼리 합쳐져/)).toBeTruthy();
        expect(screen.getByRole('link', { name: '규정 목록으로' })).toBeTruthy();
    });

    it('개정 중인 규정(확정본 있음)에는 새 규정 권유를 하지 않는다', () => {
        show(8, true);
        expect(screen.queryByRole('link', { name: '규정 목록으로' })).toBeNull();
    });
});
