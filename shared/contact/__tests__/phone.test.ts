/**
 * 휴대폰 번호 판별 — 기관 신청서는 알림톡을 받을 휴대폰만 받는다(2026-12-08)
 */
import { describe, expect, it } from 'vitest';
import { isMobilePhone } from '../phone';

describe('isMobilePhone', () => {
    it('010 11자리는 하이픈·공백이 있어도 휴대폰', () => {
        expect(isMobilePhone('010-1234-5678')).toBe(true);
        expect(isMobilePhone('01012345678')).toBe(true);
        expect(isMobilePhone(' 010 1234 5678 ')).toBe(true);
        expect(isMobilePhone('(010) 1234-5678')).toBe(true);
    });

    it('옛 011·016~019 번호(10~11자리)도 휴대폰', () => {
        expect(isMobilePhone('011-123-4567')).toBe(true);
        expect(isMobilePhone('016-1234-5678')).toBe(true);
        expect(isMobilePhone('019-123-4567')).toBe(true);
    });

    it('유선·대표번호·자릿수가 틀린 번호는 아니다', () => {
        expect(isMobilePhone('02-1234-5678')).toBe(false);
        expect(isMobilePhone('031-123-4567')).toBe(false);
        expect(isMobilePhone('070-1234-5678')).toBe(false);
        expect(isMobilePhone('1588-1234')).toBe(false);
        expect(isMobilePhone('010-123-4567')).toBe(false);
        expect(isMobilePhone('010-1234-56789')).toBe(false);
        expect(isMobilePhone('012-1234-5678')).toBe(false);
        expect(isMobilePhone('')).toBe(false);
    });
});
