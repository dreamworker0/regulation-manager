// @vitest-environment jsdom
/**
 * 기관 공개 정보 공유 구독 — 같은 기관을 여러 화면이 써도 리스너는 하나, 아무도 안 쓰면 끊는다(2026-11-15)
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { createElement } from 'react';

const unsub = vi.fn();
let emit: ((s: { exists: () => boolean; data: () => unknown }) => void) | null = null;
const onSnapshot = vi.fn((_ref: unknown, next: typeof emit) => {
    emit = next;
    return unsub;
});
vi.mock('firebase/firestore', () => ({ doc: (..._a: unknown[]) => ({}), onSnapshot: (...a: unknown[]) => (onSnapshot as unknown as (...x: unknown[]) => unknown)(...a) }));
vi.mock('../firebase', () => ({ db: {} }));

import { openOrgPublicSubscriptions, useOrgFeature, useOrgPublic } from '../orgPublic';

function Name({ orgId }: { orgId: string }) {
    return createElement('span', { 'data-testid': 'n' }, useOrgPublic(orgId).info?.name ?? '-');
}
function Feature({ orgId }: { orgId: string }) {
    return createElement('span', { 'data-testid': 'f' }, useOrgFeature(orgId, 'lawReview') ? 'on' : 'off');
}

afterEach(() => {
    onSnapshot.mockClear();
    unsub.mockClear();
});

describe('useOrgPublic', () => {
    it('여러 화면이 같은 기관을 써도 구독은 하나, 모두 사라지면 끊는다', () => {
        const view = render(createElement('div', null, createElement(Name, { orgId: 'o1' }), createElement(Feature, { orgId: 'o1' })));
        expect(onSnapshot).toHaveBeenCalledTimes(1);
        expect(openOrgPublicSubscriptions()).toBe(1);
        act(() => emit!({ exists: () => true, data: () => ({ name: '행복복지관', features: { lawReview: true } }) }));
        expect(view.getByTestId('n').textContent).toBe('행복복지관');
        expect(view.getByTestId('f').textContent).toBe('on');
        // 토글을 끄면 바로 반영된다
        act(() => emit!({ exists: () => true, data: () => ({ name: '행복복지관', features: {} }) }));
        expect(view.getByTestId('f').textContent).toBe('off');
        view.unmount();
        expect(unsub).toHaveBeenCalledTimes(1);
        expect(openOrgPublicSubscriptions()).toBe(0);
    });
});
