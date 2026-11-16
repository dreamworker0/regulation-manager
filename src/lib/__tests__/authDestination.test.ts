import { describe, expect, it } from 'vitest';
import { pickDestination, shouldSkipLanding } from '../authDestination';

const base = { isSuperAdmin: false, orgId: null as string | null, disabled: false };

describe('로그인한 사용자가 갈 곳', () => {
    it('사용 중지 → 시스템관리자 → 기관 소속 순', () => {
        expect(pickDestination({ ...base, from: null, disabled: true, orgId: 'o1' })).toBe('/disabled');
        expect(pickDestination({ ...base, from: null, isSuperAdmin: true })).toBe('/super');
        expect(pickDestination({ ...base, from: null, orgId: 'o1' })).toBe('/app');
        expect(pickDestination({ ...base, from: '/app/r/r1', orgId: 'o1' })).toBe('/app/r/r1');
        expect(pickDestination({ ...base, from: null })).toBe('/join');
    });
});

describe('첫 화면 건너뛰기(2026-11-16)', () => {
    const skip = (over: Partial<Parameters<typeof shouldSkipLanding>[0]>) => shouldSkipLanding({ loggedIn: true, hasCode: false, intro: false, ...base, ...over });

    it('기관 소속·시스템관리자·사용 중지는 건너뛴다', () => {
        expect(skip({ orgId: 'o1' })).toBe(true);
        expect(skip({ isSuperAdmin: true })).toBe(true);
        expect(skip({ disabled: true })).toBe(true);
    });

    it('로그인 안 함·소속 기관 없음(기관 신청 필요)·초대 링크·?intro는 첫 화면을 보여 준다', () => {
        expect(skip({ loggedIn: false, orgId: 'o1' })).toBe(false);
        expect(skip({})).toBe(false);
        expect(skip({ orgId: 'o1', hasCode: true })).toBe(false);
        expect(skip({ orgId: 'o1', intro: true })).toBe(false);
    });
});
