// @vitest-environment jsdom
/**
 * 기관 신청 카드 — 같은 고유번호 신청은 자동 반려하지 않고 '직접 심사'로 보여 준다(2026-12-13 보안 점검).
 * 공개된 고유번호증으로 남이 먼저 신청할 수 있어, 어느 쪽이 진짜인지는 운영자가 가린다.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import OrgAppCard from '../OrgAppCard';
import type { Organization } from '../../../lib/orgTypes';

vi.mock('../OrgDocumentViewer', () => ({ OrgDocumentViewer: () => null }));

afterEach(cleanup);

const noop = () => {};
const handlers = {
    onApprove: noop, onReject: noop, onDelete: noop, onMoveToPending: noop, onAiReanalyze: noop,
    onResendApproval: noop, onResendRejection: noop, onRegenerateCode: noop,
};
const reason = '동일한 고유번호(123-82-00001)로 이미 승인된 기관이 있습니다. 기관 내 담당자에게 확인하시거나 운영자에게 문의해 주세요.';
const app = (detail: Organization['aiVerifyDetail']): Organization =>
    ({ id: 'org-new', name: '행복복지관', status: 'pending', aiVerified: false, aiVerifyDetail: detail } as Organization);

describe('OrgAppCard — 고유번호 겹침', () => {
    it('겹친 신청은 직접 심사 배지와 안내를 보이고, 반려를 누르면 사유가 미리 채워진다', () => {
        render(<OrgAppCard app={app({ documentType: '고유번호증', uniqueNumber: '123-82-00001', reason, duplicateOfOrgId: 'org-old' })} tab="pending" busy={null} {...handlers} />);
        expect(screen.getByText('고유번호 겹침 — 직접 심사')).toBeTruthy();
        expect(screen.getByText(/같은 고유번호로 이미 신청·승인된 기관이 있습니다\(기관 ID org-old\)/)).toBeTruthy();
        expect(screen.queryByText('AI: 반려 추천')).toBeNull();
        expect(screen.queryByText(/자동 반려 사유/)).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: '반려' }));
        expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe(reason);
    });

    it('겹침이 없으면 예전처럼 반려 추천으로 보인다', () => {
        render(<OrgAppCard app={app({ documentType: '기타' })} tab="pending" busy={null} {...handlers} />);
        expect(screen.getByText('AI: 반려 추천')).toBeTruthy();
        expect(screen.queryByText(/직접 심사/)).toBeNull();
    });
});
