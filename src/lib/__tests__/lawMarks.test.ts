/**
 * 법령 대조 점검 결과 → 본문 조문별 표시 (2026-11-15)
 */
import { describe, expect, it } from 'vitest';
import { buildLawMarks, rollUpMarks } from '../lawMarks';

const law50 = { key: 'L50', name: '근로기준법', label: '제50조(근로시간)', url: 'u50', text: '① 1주 40시간', effective: '2021-11-19' };
const law54 = { key: 'L54', name: '근로기준법', label: '제54조(휴게)', url: 'u54', text: '① 4시간 30분', effective: '2021-11-19' };

describe('buildLawMarks', () => {
    it('비교한 조문마다 법령을 모으고(중복 없이), 짚은 곳이 있으면 가장 센 단계로', () => {
        const marks = buildLawMarks({
            checked: [
                { ...law50, items: [{ articleId: 'a3', label: '제3조' }] },
                { ...law54, items: [{ articleId: 'p2', label: '제3조 ②' }, { articleId: 'a3', label: '제3조' }] },
            ],
            findings: [
                { level: 'check', regulation: '휴게 1시간', lawRule: '8시간이면 1시간', reason: '연장근로 휴게 없음', items: [{ articleId: 'p2', label: '제3조 ②' }], law: { key: 'L54', name: '근로기준법', label: '제54조(휴게)', url: 'u54' } },
                { level: 'conflict', regulation: 'r', lawRule: 'l', reason: '어긋남', items: [{ articleId: 'p2', label: '제3조 ②' }], law: { key: 'L54', name: '근로기준법', label: '제54조(휴게)', url: 'u54' } },
            ],
        });
        expect([...marks.keys()].sort()).toEqual(['a3', 'p2']);
        const a3 = marks.get('a3')!;
        expect(a3.level).toBe('compared');
        expect(a3.laws.map((l) => l.key)).toEqual(['L50', 'L54']);
        expect(a3.findings).toHaveLength(0);
        const p2 = marks.get('p2')!;
        expect(p2.level).toBe('conflict');
        expect(p2.laws).toHaveLength(1);
        // 짚은 곳의 법령에는 원문이 없어도 비교한 법령 조문(checked)의 원문을 붙인다
        expect(p2.laws[0]!.text).toBe('① 4시간 30분');
        expect(p2.findings.map((f) => f.level)).toEqual(['check', 'conflict']);
    });

    it('결과가 없으면 빈 표시', () => {
        expect(buildLawMarks(null).size).toBe(0);
        expect(buildLawMarks({ checked: [], findings: [] }).size).toBe(0);
    });
});

describe('rollUpMarks', () => {
    it('항의 표시를 소속 조로 올리고, 한 조에 여럿이면 가장 센 단계', () => {
        const rows = [
            { id: 'c1', type: '장', parent: '' },
            { id: 'a3', type: '조', parent: 'c1' },
            { id: 'p1', type: '항', parent: 'a3' },
            { id: 'p2', type: '항', parent: 'a3' },
            { id: 'h1', type: '호', parent: 'p2' },
            { id: 'a4', type: '조', parent: 'c1' },
        ];
        const m = (level: 'compared' | 'check' | 'conflict') => ({ level, laws: [], findings: [] });
        const up = rollUpMarks(rows, new Map([['p1', m('compared')], ['h1', m('check')], ['a4', m('conflict')]]));
        expect([...up.entries()].sort()).toEqual([['a3', 'check'], ['a4', 'conflict']]);
        expect(rollUpMarks(rows, new Map()).size).toBe(0);
    });
});
