import { describe, expect, it } from 'vitest';
import { filterTabs, matchesFilter, regulationStatus } from '../regulationStatus';

const ab = (effective: string) => ({ effective, approved: '2026-11-01', reason: 'r', basis: 'b' });

describe('regulationStatus', () => {
    it('보관이 폐지보다 먼저, 폐지일 당일부터 폐지', () => {
        expect(regulationStatus({ status: 'active' }, '2026-11-16')).toBe('active');
        expect(regulationStatus({ status: 'archived', abolition: ab('2026-01-01') }, '2026-11-16')).toBe('archived');
        expect(regulationStatus({ status: 'active', abolition: ab('2026-11-16') }, '2026-11-16')).toBe('abolished');
        expect(regulationStatus({ status: 'active', abolition: ab('2026-11-17') }, '2026-11-16')).toBe('pending');
    });

    it('폐지 예정은 사용 중에도 보인다', () => {
        expect(matchesFilter('pending', 'use')).toBe(true);
        expect(matchesFilter('abolished', 'use')).toBe(false);
        expect(matchesFilter('archived', 'all')).toBe(true);
    });

    it('단추는 사용 중·전체는 늘, 나머지는 있을 때만', () => {
        expect(filterTabs(['active', 'active'])).toEqual([
            { key: 'use', count: 2 },
            { key: 'all', count: 2 },
        ]);
        expect(filterTabs(['active', 'pending', 'abolished', 'archived'])).toEqual([
            { key: 'use', count: 2 },
            { key: 'pending', count: 1 },
            { key: 'abolished', count: 1 },
            { key: 'archived', count: 1 },
            { key: 'all', count: 4 },
        ]);
    });
});
