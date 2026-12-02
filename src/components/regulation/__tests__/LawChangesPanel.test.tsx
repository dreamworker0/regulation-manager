// @vitest-environment jsdom
/**
 * 법령 개정 확인 상자 (2026-12-02)
 *  - 살펴볼 곳은 상태를 글(배지)로 보여 주고, 인용한 곳은 그 규정 조문으로 가는 링크
 *  - 바뀐 표시 없는 인용은 접어 둔다
 *  - 오류는 알림으로
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const callFn = vi.fn();
vi.mock('../../../lib/callables', () => ({ callFn: (...a: unknown[]) => callFn(...a), errorMessage: (e: unknown) => String((e as Error).message) }));

import LawChangesPanel from '../LawChangesPanel';

afterEach(() => {
    cleanup();
    callFn.mockReset();
});

const RESULT = {
    date: '2026-12-02',
    regsChecked: 2,
    lawsChecked: 1,
    articlesChecked: 2,
    partial: false,
    counts: { deleted: 0, changed: 1, lawChanged: 0, notFound: 0, unavailable: 0, ok: 1 },
    regs: [
        {
            regId: 'r1',
            regName: '복무규정',
            version: 'v1.0',
            approved: '2025-03-01',
            effective: '2027-01-10',
            pending: true,
            links: [
                { law: '근로기준법', article: '제60조(연차 유급휴가)', url: 'https://www.law.go.kr/x', status: 'changed', changedOn: '2025-10-14', places: [{ articleId: 'a5', label: '제5조(연차)' }] },
                { law: '근로기준법', article: '제54조(휴게)', url: 'https://www.law.go.kr/y', status: 'ok', places: [{ articleId: 'a6', label: '제6조(휴게)' }] },
            ],
        },
    ],
};

const view = () =>
    render(
        <MemoryRouter>
            <LawChangesPanel orgId="o1" />
        </MemoryRouter>,
    );

describe('LawChangesPanel', () => {
    it('살펴볼 곳을 글로 구분해 보여 주고 인용한 조문으로 링크한다', async () => {
        callFn.mockResolvedValueOnce(RESULT);
        view();
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령 개정 확인' })));
        expect(callFn).toHaveBeenCalledWith('checkLawChanges', { orgId: 'o1' });
        expect(screen.getByText(/살펴볼 곳 1곳/)).toBeTruthy();
        // 가장 최근 확정본이 시행 예정이면 그 판 기준이라고 밝힌다(2026-12-02)
        expect(screen.getByText(/시행 예정 판 기준\(2027-01-10 시행\)/)).toBeTruthy();
        expect(screen.getByText('승인 뒤 개정됨')).toBeTruthy();
        expect(screen.getByText('2025-10-14 개정')).toBeTruthy();
        expect(screen.getByRole('link', { name: '제5조(연차)' }).getAttribute('href')).toBe('/app/r/r1#a-a5');
        // 바뀐 표시 없는 인용은 접힌 묶음 안에
        expect(screen.getByText('바뀐 표시 없는 인용 1곳').closest('details')?.open).toBe(false);
        expect(screen.getByRole('button', { name: '다시 확인' })).toBeTruthy();
    });

    it('오류를 알린다', async () => {
        callFn.mockRejectedValueOnce(new Error("기관관리자가 설정 › 기능 사용에서 '법령 대조 점검'을 켜야 쓸 수 있습니다."));
        view();
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '법령 개정 확인' })));
        expect(screen.getByRole('alert').textContent).toContain('법령 대조 점검');
    });
});
