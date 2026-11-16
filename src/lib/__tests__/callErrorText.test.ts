import { describe, expect, it } from 'vitest';
import { callErrorText } from '../callables';

describe('오류 문구(2026-11-16)', () => {
    it('서버가 보낸 우리말 안내는 unavailable이어도 그대로', () => {
        expect(callErrorText('unavailable', '지금은 HWP를 읽을 수 없습니다. 잠시 후 다시 시도해 주세요.')).toBe('지금은 HWP를 읽을 수 없습니다. 잠시 후 다시 시도해 주세요.');
    });

    it('연결 실패(영문 기본 문구)는 인터넷 안내로', () => {
        expect(callErrorText('unavailable', 'unavailable')).toContain('인터넷 연결');
        expect(callErrorText('deadline-exceeded', 'deadline-exceeded')).toContain('인터넷 연결');
    });

    it('그 밖에는 서버 문구, 없으면 기본 문구', () => {
        expect(callErrorText('permission-denied', '권한이 없습니다.')).toBe('권한이 없습니다.');
        expect(callErrorText('internal', '')).toBe('처리 중 오류가 발생했습니다.');
    });
});
