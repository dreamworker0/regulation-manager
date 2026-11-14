/**
 * 전화번호 표기 — 기관 신청서·기관 설정이 함께 쓰는 함수 (2026-11-14 하나로 합침)
 */
import { describe, expect, it } from 'vitest';
import { formatPhoneNumber } from '../imageFile';

describe('formatPhoneNumber', () => {
    it('서울 02는 2자리 지역번호로 나눈다', () => {
        expect(formatPhoneNumber('021234567')).toBe('02-123-4567');
        expect(formatPhoneNumber('0212345678')).toBe('02-1234-5678');
    });

    it('10자리 지역번호는 3-3-4, 휴대폰 11자리는 3-4-4', () => {
        expect(formatPhoneNumber('0311234567')).toBe('031-123-4567');
        expect(formatPhoneNumber('01012345678')).toBe('010-1234-5678');
    });

    it('입력 중인 짧은 번호와 이미 하이픈이 있는 값도 같은 결과', () => {
        expect(formatPhoneNumber('010')).toBe('010');
        expect(formatPhoneNumber('0101234')).toBe('010-1234');
        expect(formatPhoneNumber('02-1234-5678')).toBe('02-1234-5678');
        expect(formatPhoneNumber('010-1234-56789')).toBe('010-1234-5678');
    });
});
