import { describe, expect, it } from 'vitest';
import { mapLimit } from '../concurrency';

describe('mapLimit', () => {
    it('동시에 limit개까지만 돌리고 결과 순서는 입력과 같다', async () => {
        let running = 0;
        let peak = 0;
        const r = await mapLimit([5, 1, 4, 2, 3, 6, 7], 3, async (n) => {
            running++;
            peak = Math.max(peak, running);
            await new Promise((res) => setTimeout(res, n));
            running--;
            return n * 10;
        });
        expect(r).toEqual([50, 10, 40, 20, 30, 60, 70]);
        expect(peak).toBeLessThanOrEqual(3);
    });

    it('빈 목록·실패', async () => {
        expect(await mapLimit([], 4, async () => 1)).toEqual([]);
        await expect(mapLimit([1, 2], 2, async (n) => (n === 2 ? Promise.reject(new Error('x')) : n))).rejects.toThrow('x');
    });
});
