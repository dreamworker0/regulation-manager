import { describe, expect, it } from 'vitest';
import { listVersionParts, resolvePick, reviewDateFor, versionStatus, versionSummary } from '../versionPick';

const c = (id: string, sequence: number, effective: string) => ({ id, sequence, effective });
const TODAY = '2026-11-16';
const ALL = [c('v10', 1, '2026-01-01'), c('v11', 2, '2026-07-01'), c('v12', 3, '2027-01-01')];

describe('규정 보기 판 고르기(2026-11-16)', () => {
    it('처음에는 현행 판 — 시행 예정 판이 있어도', () => {
        expect(resolvePick(ALL, TODAY, null, { kind: 'auto' })).toEqual({ commit: ALL[1], abolished: false, fallbackLatest: false });
    });

    it('현행 판이 없으면(모두 시행 전) 가장 최근 판을 안내와 함께', () => {
        const future = [c('a', 1, '2026-12-01'), c('b', 2, '2027-01-01')];
        expect(resolvePick(future, TODAY, null, { kind: 'auto' })).toEqual({ commit: future[1], abolished: false, fallbackLatest: true });
    });

    it('오늘 폐지 상태면 처음엔 폐지 안내, 판을 고르면 그 판', () => {
        const ab = { effective: '2026-10-01' };
        expect(resolvePick(ALL, TODAY, ab, { kind: 'auto' }).abolished).toBe(true);
        expect(resolvePick(ALL, TODAY, ab, { kind: 'version', id: 'v10' }).commit?.id).toBe('v10');
    });

    it('날짜로 찾기는 그날 시행 중이던 판, 없으면 비어 있음', () => {
        expect(resolvePick(ALL, TODAY, null, { kind: 'date', date: '2026-03-01' }).commit?.id).toBe('v10');
        expect(resolvePick(ALL, TODAY, null, { kind: 'date', date: '2025-01-01' }).commit).toBeNull();
    });

    it('없는 판 id는 처음 화면 규칙으로', () => {
        expect(resolvePick(ALL, TODAY, null, { kind: 'version', id: 'zzz' }).commit?.id).toBe('v11');
    });

    it('상태: 현행·시행 예정·지난 판, 폐지 뒤엔 현행 없음', () => {
        expect([...versionStatus(ALL, TODAY).values()]).toEqual(['old', 'now', 'soon']);
        expect(versionStatus(ALL, TODAY, { effective: '2026-10-01' }).get('v11')).toBe('old');
    });

    it('법령 대조 날짜: 현행은 오늘, 그 밖은 시행일, 그날 다른 판이 이기면 null', () => {
        expect(reviewDateFor(ALL, ALL[1]!, TODAY)).toBe(TODAY);
        expect(reviewDateFor(ALL, ALL[2]!, TODAY)).toBe('2027-01-01');
        const sameDay = [c('x', 1, '2026-01-01'), c('y', 2, '2026-01-01')];
        expect(reviewDateFor(sameDay, sameDay[0]!, TODAY)).toBeNull();
    });
});

describe('제목·목록의 현행 판 표시(2026-12-22)', () => {
    const v = (version: string, sequence: number, effective: string) => ({ id: version, version, sequence, effective });
    const TWO_SOON = [v('v1.0', 1, '2026-07-01'), v('v1.1', 2, '2027-01-01'), v('v1.2', 3, '2027-01-10')];
    const reg = (headSequence: number, headEffective: string | null, status: 'active' | 'archived' = 'active') => ({ headSequence, headEffective, status });

    it('요약: 현행 판과 시행 예정 판들(가까운 순), 폐지 뒤엔 현행 없음', () => {
        const s = versionSummary(TWO_SOON, TODAY);
        expect(s.current?.version).toBe('v1.0');
        expect(s.pending.map((c) => c.version)).toEqual(['v1.1', 'v1.2']);
        expect(versionSummary([TWO_SOON[0]!], TODAY, { effective: '2026-10-01' })).toEqual({ current: null, pending: [] });
    });

    it('목록: 마지막 판이 시행 중이면 시행일만 — 확정본 목록이 필요 없다', () => {
        expect(listVersionParts(reg(1, '2026-07-01'), TODAY, null)).toEqual(['확정본 1건', '2026-07-01부터 시행 중']);
        // 시행일 당일부터 시행 중
        expect(listVersionParts(reg(1, TODAY), TODAY, null)[1]).toBe(`${TODAY}부터 시행 중`);
    });

    it('목록: 시행 예정이면 현행 판과 가장 가까운 시행일을, 목록을 받기 전에는 시행 예정일만', () => {
        expect(listVersionParts(reg(3, '2027-01-10'), TODAY, TWO_SOON)).toEqual(['확정본 3건', '현행 v1.0', '2027-01-01부터 시행 예정 2건']);
        expect(listVersionParts(reg(2, '2027-01-01'), TODAY, TWO_SOON.slice(0, 2))).toEqual(['확정본 2건', '현행 v1.0', '2027-01-01 시행 예정']);
        expect(listVersionParts(reg(3, '2027-01-10'), TODAY, null)).toEqual(['확정본 3건', '2027-01-10 시행 예정']);
    });

    it('목록: 모두 시행 전이면 그렇다고, 보관된 규정은 마지막 시행일로', () => {
        expect(listVersionParts(reg(1, '2027-01-01'), TODAY, [v('v1.0', 1, '2027-01-01')])).toEqual(['확정본 1건', '아직 시행 전', '2027-01-01 시행 예정']);
        expect(listVersionParts(reg(1, '2026-07-01', 'archived'), TODAY, null)).toEqual(['확정본 1건', '마지막 시행일 2026-07-01']);
    });
});
