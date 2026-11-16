import { describe, expect, it } from 'vitest';
import { dayBefore, earliestAbolitionDate, isAbolishedAt, isAbolitionPending, validateAbolition } from '../abolition';

const ctx = { today: '2026-12-20', regId: 'r1', regName: '출장여비규정', hasCommit: true, headEffective: '2025-07-01' };
const ok = { effective: '2027-01-01', approved: '2026-12-15', reason: '복무규정에 통합', basis: '제5차 이사회 의결', replacedBy: 'r2', confirmName: '출장여비규정' };

describe('규정 폐지', () => {
    it('폐지일부터 효력이 없고, 그 전은 폐지 예정', () => {
        const a = { effective: '2027-01-01' };
        expect(isAbolishedAt(a, '2026-12-31')).toBe(false);
        expect(isAbolishedAt(a, '2027-01-01')).toBe(true);
        expect(isAbolishedAt(null, '2027-01-01')).toBe(false);
        expect(isAbolitionPending(a, '2026-12-31')).toBe(true);
        expect(isAbolitionPending(a, '2027-01-01')).toBe(false);
    });

    it('하루 전 날짜 — 달·해를 넘긴다', () => {
        expect(dayBefore('2027-01-01')).toBe('2026-12-31');
        expect(dayBefore('2028-03-01')).toBe('2028-02-29');
        expect(dayBefore('2026-12-31', -1)).toBe('2027-01-01');
    });

    it('폐지일 달력의 가장 이른 날 — 의결일과 마지막 판 시행일 다음 날 중 늦은 쪽(2026-11-16)', () => {
        expect(earliestAbolitionDate('2026-11-20', '2026-03-01')).toBe('2026-11-20');
        expect(earliestAbolitionDate('2026-11-20', '2026-12-01')).toBe('2026-12-02');
        expect(earliestAbolitionDate('', null)).toBe('');
    });

    it('올바른 입력은 통과', () => {
        expect(validateAbolition(ok, ctx)).toEqual([]);
    });

    it('확정본 없음·의결일 미래·폐지일이 의결일 전·마지막 판 시행일 이전·사유/근거 없음·자기 자신·이름 틀림을 막는다', () => {
        const errs = validateAbolition({ effective: '2025-07-01', approved: '2026-12-25', reason: ' ', basis: '', replacedBy: 'r1', confirmName: '출장 여비' }, { ...ctx, hasCommit: false });
        expect(errs).toEqual([
            '확정본이 없는 규정은 폐지하지 않고 삭제합니다.',
            '의결일은 오늘 이후로 넣을 수 없습니다.',
            '폐지일은 의결일과 같거나 뒤여야 합니다.',
            '폐지일은 마지막 판의 시행일(2025-07-01)보다 뒤여야 합니다.',
            '폐지 사유를 넣어 주세요.',
            '승인 근거를 넣어 주세요(예: 제5차 이사회 의결).',
            '대신할 규정으로 자기 자신을 고를 수 없습니다.',
            '확인을 위해 규정 이름을 그대로 입력해 주세요.',
        ]);
    });

    it('날짜 꼴이 아니면 알려 준다', () => {
        expect(validateAbolition({ ...ok, effective: '2027-13-01', approved: 'x' }, ctx)).toEqual(['폐지일을 올바른 날짜로 넣어 주세요.', '의결일을 올바른 날짜로 넣어 주세요.']);
    });
});
