/**
 * 규정 공개 범위 — 화면(목록·검색·사이드바)에서 숨길지 판단. 서버 canViewSync·firestore.rules canView와 같은 기준.
 */
import { describe, expect, it } from 'vitest';
import { canViewRegulation } from '../regulationAccess';

describe('canViewRegulation', () => {
    const restricted = { visibility: 'restricted' as const, viewerUids: ['v1'], editorUids: ['e1'] };

    it('공개 범위가 없거나 전체 직원이면 누구나 본다', () => {
        expect(canViewRegulation({ editorUids: [] }, 'u1', false)).toBe(true);
        expect(canViewRegulation({ visibility: 'all', editorUids: [] }, 'u1', false)).toBe(true);
    });

    it('지정한 직원만이면 기관관리자·편집자·지정 열람자만 본다', () => {
        expect(canViewRegulation(restricted, 'x', true)).toBe(true);
        expect(canViewRegulation(restricted, 'e1', false)).toBe(true);
        expect(canViewRegulation(restricted, 'v1', false)).toBe(true);
        expect(canViewRegulation(restricted, 'u1', false)).toBe(false);
        expect(canViewRegulation(restricted, undefined, false)).toBe(false);
    });
});
