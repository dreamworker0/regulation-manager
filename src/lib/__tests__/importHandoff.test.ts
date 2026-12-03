/**
 * 가져오기 원문 넘겨주기 — 첫 조문 앞 내용 처리도 함께 넘긴다(2026-12-03).
 * 나누기에서 '기타 항목으로 보존'으로 센 오류 수와 넘겨받은 화면의 오류 수가 같아야 한다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveImportHandoff, takeImportHandoff } from '../importHandoff';

beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
    });
});
afterEach(() => vi.unstubAllGlobals());

describe('원문 넘겨주기', () => {
    it('처리 방식을 함께 넘기고, 한 번 꺼내면 지운다', () => {
        expect(saveImportHandoff('r1', { text: '제1조(목적) 본문', tables: [], images: [], preamble: 'keep' })).toBe(true);
        expect(takeImportHandoff('r1')).toEqual({ text: '제1조(목적) 본문', tables: [], images: [], preamble: 'keep' });
        expect(takeImportHandoff('r1')).toBeNull();
    });

    it('예전 형식(처리 방식 없음)이나 엉뚱한 값은 처리 방식 없이 꺼낸다', () => {
        sessionStorage.setItem('import-handoff:r2', JSON.stringify({ text: '가', tables: [], preamble: 'error' }));
        expect(takeImportHandoff('r2')).toEqual({ text: '가', tables: [], images: [] });
    });
});
