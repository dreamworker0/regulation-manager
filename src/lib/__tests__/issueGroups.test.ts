import { describe, expect, it } from 'vitest';
import type { ParseIssue } from '../../../shared/regulation';
import { groupIssues, lineSummary } from '../issueGroups';

const w = (code: ParseIssue['code'], line: number, message = '항이 없어 호를 조에 직접 연결합니다.'): ParseIssue => ({ level: 'warning', code, message, line });
const e = (line: number): ParseIssue => ({ level: 'error', code: 'ORPHAN_ITEM', message: '호 앞에 조·항 또는 부칙이 필요합니다.', line });

describe('분석 결과 목록 정리 (2026-12-03)', () => {
    it('오류는 원래 위치와 함께 한 줄씩 먼저, 같은 종류 경고 3개 이상은 묶는다', () => {
        const issues = [w('ITEM_UNDER_ARTICLE', 5), e(7), w('ITEM_UNDER_ARTICLE', 6), w('PREAMBLE', 1, '첫 조문 앞 내용을 제외했습니다.'), w('ITEM_UNDER_ARTICLE', 9), e(12)];
        const r = groupIssues(issues);
        expect(r.errors.map((x) => x.index)).toEqual([1, 5]);
        expect(r.warnings).toHaveLength(2);
        expect(r.warnings[0]).toMatchObject({ kind: 'group', code: 'ITEM_UNDER_ARTICLE', label: '항이 없어 호를 조에 직접 연결합니다.' });
        expect(r.warnings[0]!.kind === 'group' && r.warnings[0]!.items.map((x) => x.index)).toEqual([0, 2, 4]);
        expect(r.warnings[1]).toMatchObject({ kind: 'one', item: { index: 3 } });
    });

    it('줄마다 글이 다른 경고는 묶음 이름을 따로 쓴다', () => {
        const dup = [3, 8, 11].map((n) => w('DUPLICATE_ARTICLE_NUMBER', n, `본칙에 제${n}조가 두 번 이상 나옵니다.`));
        const g = groupIssues(dup).warnings[0]!;
        expect(g.kind === 'group' && g.label).toContain('같은 조 번호');
    });

    it('묶음 요약의 줄 번호는 앞의 셋만', () => {
        const items = [5, 6, 9, 10].map((n, index) => ({ issue: w('ITEM_UNDER_ARTICLE', n), index }));
        expect(lineSummary(items)).toBe('5·6·9행 …');
        expect(lineSummary(items.slice(0, 2))).toBe('5·6행');
    });
});
