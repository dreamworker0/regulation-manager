// @vitest-environment jsdom
/**
 * 규정 폐지 카드(관리·설정, 2026-11-15)
 *  - 입력이 틀리면 서버를 부르지 않고 문제를 보여 준다(확인란 포함)
 *  - 올바르면 확인 창 뒤 abolishRegulation을 부른다
 *  - 폐지 예정이면 [폐지 취소], 폐지일이 지났으면 취소 없이 안내만
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { todayKST } from '../../../../shared/regulation';

const callFn = vi.fn();
vi.mock('../../../lib/callables', () => ({ callFn: (...a: unknown[]) => callFn(...a), errorMessage: (e: unknown) => String((e as Error).message) }));
vi.mock('../../common/ConfirmDialog', () => ({ confirmDialog: async () => true }));
vi.mock('../../../lib/regulationData', () => ({
    useRegulationList: () => ({ list: [{ id: 'r2', name: '복무규정', status: 'active' }, { id: 'r1', name: '출장여비규정', status: 'active' }], error: null }),
}));

import { AbolishCard } from '../AbolishCard';

afterEach(() => {
    cleanup();
    callFn.mockReset();
});

const today = todayKST();
const later = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const REG = { id: 'r1', name: '출장여비규정', status: 'active', headCommitId: 'c3', headEffective: '2025-07-01', draftHash: 'h', headSnapshotHash: 'h' } as never;
const fill = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('AbolishCard', () => {
    it('빠진 입력·확인란을 알려 주고 서버를 부르지 않는다, 대신할 규정 목록에 자기 자신은 없다', async () => {
        render(<AbolishCard orgId="o1" reg={REG} />);
        expect([...(screen.getByLabelText('대신할 규정(선택)') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['없음', '복무규정']);
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '폐지 확정' })));
        const alert = screen.getByRole('alert').textContent!;
        expect(alert).toContain('폐지일을 올바른 날짜로 넣어 주세요.');
        expect(alert).toContain('폐지 사유를 넣어 주세요.');
        expect(alert).toContain('실제로 의결을 마쳤는지 확인란에 표시해 주세요.');
        expect(callFn).not.toHaveBeenCalled();
    });

    it('올바르게 넣으면 abolishRegulation을 부른다', async () => {
        callFn.mockResolvedValue({ ok: true });
        render(<AbolishCard orgId="o1" reg={REG} />);
        fill(/폐지일/, later(10));
        fill('폐지 사유', '복무규정에 통합');
        fill('승인 근거', '제5차 이사회 의결');
        fill('대신할 규정(선택)', 'r2');
        fireEvent.click(screen.getByRole('checkbox'));
        fill(/규정 이름/, '출장여비규정');
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '폐지 확정' })));
        expect(callFn).toHaveBeenCalledWith('abolishRegulation', { orgId: 'o1', regId: 'r1', effective: later(10), approved: today, reason: '복무규정에 통합', basis: '제5차 이사회 의결', replacedBy: 'r2', confirmName: '출장여비규정' });
        expect(screen.getByText(`${later(10)} 폐지로 정했습니다.`)).toBeTruthy();
    });

    it('폐지 예정이면 [폐지 취소], 폐지일이 지났으면 안내만', async () => {
        callFn.mockResolvedValue({ ok: true });
        const pending = { ...(REG as object), abolition: { effective: later(5), approved: today, reason: '통합', basis: '이사회' } } as never;
        const { rerender } = render(<AbolishCard orgId="o1" reg={pending} />);
        expect(screen.getByText(`${later(5)} 폐지 예정입니다.`)).toBeTruthy();
        await act(async () => fireEvent.click(screen.getByRole('button', { name: '폐지 취소' })));
        expect(callFn).toHaveBeenCalledWith('cancelAbolition', { orgId: 'o1', regId: 'r1', reason: '' });
        const done = { ...(REG as object), abolition: { effective: today, approved: today, reason: '통합', basis: '이사회' } } as never;
        rerender(<AbolishCard orgId="o1" reg={done} />);
        expect(screen.getByText(`${today}에 폐지되었습니다.`)).toBeTruthy();
        expect(screen.queryByRole('button', { name: '폐지 취소' })).toBeNull();
    });
});
