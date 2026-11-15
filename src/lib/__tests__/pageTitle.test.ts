import { describe, expect, it } from 'vitest';
import { pageTitleFor } from '../pageTitle';

describe('pageTitleFor', () => {
    it('경로별 화면 이름', () => {
        expect(pageTitleFor('/app')).toBe('규정 목록 · 운영규정 관리');
        expect(pageTitleFor('/app/admin/settings/')).toBe('기관 설정 · 운영규정 관리');
        expect(pageTitleFor('/app/r/abc/compare')).toBe('신구조문대비표 · 운영규정 관리');
        expect(pageTitleFor('/app/r/abc')).toBe('규정 보기 · 운영규정 관리');
        expect(pageTitleFor('/모름')).toBe('운영규정 관리');
    });
});
