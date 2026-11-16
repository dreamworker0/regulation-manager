// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { RegBadge } from '../RegBadge';

afterEach(cleanup);

describe('규정 배지 — 상태는 색, 성질은 테두리+아이콘(2026-11-16)', () => {
    it('노란색은 폐지 예정만, 성질 배지는 테두리', () => {
        render(
            <>
                <RegBadge kind="draft" />
                <RegBadge kind="pending" />
                <RegBadge kind="abolished" />
                <RegBadge kind="archived" />
                <RegBadge kind="restricted" />
                <RegBadge kind="practice" />
            </>,
        );
        const cls = (t: string) => screen.getByText(t).className;
        expect(cls('준비 중')).toContain('badge-primary');
        expect(cls('폐지 예정')).toContain('badge-warning');
        expect(cls('폐지됨')).toContain('badge-neutral');
        expect(cls('보관됨')).toContain('badge-neutral');
        expect(cls('일부 공개')).toContain('badge-outline');
        expect(cls('연습')).toContain('badge-outline');
        expect(document.querySelectorAll('.badge-warning')).toHaveLength(1);
    });

    it('모든 배지에 아이콘이 있고(색만으로 구분하지 않음), 글을 바꿔 쓸 수 있다', () => {
        render(<RegBadge kind="archived">보관됨 (읽기 전용)</RegBadge>);
        const el = screen.getByText('보관됨 (읽기 전용)');
        expect(el.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    });
});
