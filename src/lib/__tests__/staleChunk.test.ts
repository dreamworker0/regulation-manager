import { describe, expect, it } from 'vitest';
import { shouldReload } from '../staleChunk';

describe('배포 뒤 옛 조각 파일 실패 시 새로고침', () => {
    it('처음이면 새로고침, 1분 안에 또 실패하면 되풀이하지 않는다', () => {
        expect(shouldReload(0, 1_000_000)).toBe(true);
        expect(shouldReload(1_000_000, 1_030_000)).toBe(false);
        expect(shouldReload(1_000_000, 1_060_000)).toBe(true);
    });
});
