/**
 * 가져오기 분석 결과의 오류·경고 목록 정리(2026-12-03).
 *
 * 실제 규정집을 넣었더니 "항이 없어 호를 조에 직접 연결합니다" 같은 같은 경고가 수백 줄 나와 정작 고쳐야 할
 * 오류가 묻혔다. 오류는 줄마다 [고치기] 단추가 있으니 한 줄씩 먼저 보여 주고, 경고는 같은 종류가 여럿이면
 * "경고 248곳 — …" 한 줄로 묶어 펼쳐 보게 한다. 원래 순서의 위치(index)를 같이 넘겨 단추 상태가 어긋나지 않게 한다.
 */
import type { ParseIssue } from '../../shared/regulation';

export interface IndexedIssue {
    issue: ParseIssue;
    /** 분석 결과 issues 배열의 원래 위치 */
    index: number;
}

export type WarningEntry = { kind: 'one'; item: IndexedIssue } | { kind: 'group'; code: string; label: string; items: IndexedIssue[] };

/** 이만큼 이상 같은 종류 경고가 나오면 묶는다 */
export const GROUP_MIN = 3;

/** 줄마다 글이 달라지는 경고의 묶음 이름 */
const GROUP_LABEL: Partial<Record<string, string>> = {
    DUPLICATE_ARTICLE_NUMBER: '본칙에 같은 조 번호가 두 번 이상 나옵니다. 장·절이 달라도 조 번호는 겹치지 않게 매기는 것이 관례입니다.',
    ARTICLE_TITLE_NO_PARENS: '제목에 괄호가 없어 줄 나머지를 제목으로 봤습니다. 본문이면 원문 칸에서 고치세요.',
    IMAGE_NOT_IMPORTED: '가져오지 못한 그림이 있습니다.',
};

export function groupIssues(issues: readonly ParseIssue[]): { errors: IndexedIssue[]; warnings: WarningEntry[] } {
    const errors: IndexedIssue[] = [];
    const byCode = new Map<string, IndexedIssue[]>();
    issues.forEach((issue, index) => {
        if (issue.level === 'error') errors.push({ issue, index });
        else {
            const list = byCode.get(issue.code) ?? [];
            list.push({ issue, index });
            byCode.set(issue.code, list);
        }
    });
    // 경고 묶음은 처음 나온 순서대로
    const warnings: WarningEntry[] = [];
    for (const [code, items] of byCode) {
        if (items.length < GROUP_MIN) {
            for (const item of items) warnings.push({ kind: 'one', item });
            continue;
        }
        const first = items[0]!.issue.message;
        const same = items.every((x) => x.issue.message === first);
        warnings.push({ kind: 'group', code, label: same ? first : GROUP_LABEL[code] ?? first, items });
    }
    warnings.sort((a, b) => (a.kind === 'one' ? a.item.index : a.items[0]!.index) - (b.kind === 'one' ? b.item.index : b.items[0]!.index));
    return { errors, warnings };
}

/** 묶음 요약에 보일 줄 번호 — 앞의 몇 개만 */
export function lineSummary(items: readonly IndexedIssue[], max = 3): string {
    const lines = items.map((x) => x.issue.line).filter((n): n is number => typeof n === 'number');
    if (!lines.length) return '';
    return `${lines.slice(0, max).join('·')}행${lines.length > max ? ' …' : ''}`;
}
