/**
 * 변경 비교 — 명세 01 §7.1 DIFF-01 (원본 6.6 `_diff_`).
 *
 * 조항ID 기준으로 직전 확정본(before)과 초안(after)을 비교한다.
 * - before에 없던 ID → 신설
 * - after에서 사라진 ID → 삭제
 * - 의미값(구분·번호·제목·본문·비고·부모) 중 하나라도 다르면 → 수정
 * - 의미값은 같은데 상대 순서가 바뀌었으면 → 이동
 * - order 숫자만 바뀐 것(재정렬, 앞뒤 신설·삭제로 밀림)은 변경이 아니다
 *
 * ## 이동 판정
 * 부모가 같은 공통 형제들만 놓고, 이전 순서 대비 새 순서에서 **최장 증가 부분열(LIS)에 들지 않는** 조문을
 * 이동으로 본다. 즉 "순서를 되돌리려면 최소 몇 개를 옮겨야 하나"의 그 최소 집합이다.
 * 원본처럼 공통 목록에서의 index를 비교하면, 조문 하나를 맨 뒤로 옮겼을 때 사이의 모든 조문이 한 칸씩
 * 당겨져 전부 "이동"으로 찍힌다. 부모가 바뀐 경우는 parent가 의미값이라 이미 수정이다.
 * 상위 조가 이동해도 하위 항·호·목은 자기 형제 사이의 순서가 그대로이므로 이동이 아니다.
 */
import { MEANING_FIELDS, type Article, type MeaningField } from './types';
import { compareOrderId } from './hash';

export type ChangeKind = '신설' | '수정' | '삭제' | '이동';

export interface ArticleChange {
    articleId: string;
    kind: ChangeKind;
    before: Article | null;
    after: Article | null;
    /** 수정일 때 바뀐 의미값 */
    fields: MeaningField[];
}

export interface DiffSummary {
    added: number;
    modified: number;
    deleted: number;
    moved: number;
    total: number;
}

/** 오름차순 최장 증가 부분열에 속한 원소의 index 집합 (O(n log n)) */
function lisIndexSet(seq: readonly number[]): Set<number> {
    const tails: number[] = []; // tails[k] = 길이 k+1 증가열의 마지막 원소 index
    const prev: number[] = new Array(seq.length).fill(-1);
    for (let i = 0; i < seq.length; i++) {
        let lo = 0;
        let hi = tails.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (seq[tails[mid]!]! < seq[i]!) lo = mid + 1;
            else hi = mid;
        }
        if (lo > 0) prev[i] = tails[lo - 1]!;
        tails[lo] = i;
    }
    const keep = new Set<number>();
    let k = tails.length ? tails[tails.length - 1]! : -1;
    while (k >= 0) {
        keep.add(k);
        k = prev[k]!;
    }
    return keep;
}

function movedIds(before: readonly Article[], after: readonly Article[], afterById: Map<string, Article>): Set<string> {
    const afterSorted = [...after].sort(compareOrderId);
    const afterPos = new Map(afterSorted.map((a, i) => [a.id, i]));

    // 부모별 공통 형제 (이전 순서대로)
    const groups = new Map<string, string[]>();
    for (const b of [...before].sort(compareOrderId)) {
        const a = afterById.get(b.id);
        if (!a || a.parent !== b.parent) continue;
        const list = groups.get(b.parent) ?? [];
        list.push(b.id);
        groups.set(b.parent, list);
    }

    const moved = new Set<string>();
    for (const ids of groups.values()) {
        if (ids.length < 2) continue;
        const keep = lisIndexSet(ids.map((id) => afterPos.get(id)!));
        ids.forEach((id, i) => {
            if (!keep.has(i)) moved.add(id);
        });
    }
    return moved;
}

export function diffArticles(before: readonly Article[], after: readonly Article[]): ArticleChange[] {
    const beforeById = new Map(before.map((a) => [a.id, a]));
    const afterById = new Map(after.map((a) => [a.id, a]));
    const moved = movedIds(before, after, afterById);

    // 정렬 키: 현재 조문은 [after.order, 0]. 삭제 조문은 아래에서 따로 정한다.
    const sortKey = new Map<string, [number, number]>();
    const changes: ArticleChange[] = [];

    for (const a of after) {
        const b = beforeById.get(a.id);
        sortKey.set(a.id, [a.order, 0]);
        if (!b) {
            changes.push({ articleId: a.id, kind: '신설', before: null, after: a, fields: [] });
            continue;
        }
        const fields = MEANING_FIELDS.filter((f) => b[f] !== a[f]);
        if (fields.length) changes.push({ articleId: a.id, kind: '수정', before: b, after: a, fields });
        else if (moved.has(a.id)) changes.push({ articleId: a.id, kind: '이동', before: b, after: a, fields: [] });
    }

    // 뒤에서부터 훑어 "바로 다음에 살아남은 조문"을 기준으로 삼는다. 연속 삭제 d1, d2 다음에 S가 있으면
    // d1=[S,-2], d2=[S,-1], S=[S,0]. 그래서 같은 자리에 새로 생긴 조문(예: 제3조의2)이 삭제 조문(제4조)보다
    // 앞에 보인다. 끝부분 삭제는 다음 조문이 없으므로 맨 뒤.
    const deleted: ArticleChange[] = [];
    let anchor = Number.POSITIVE_INFINITY;
    let dist = 0;
    const beforeSorted = [...before].sort(compareOrderId);
    for (let i = beforeSorted.length - 1; i >= 0; i--) {
        const b = beforeSorted[i]!;
        const a = afterById.get(b.id);
        if (a) {
            anchor = a.order;
            dist = 0;
            continue;
        }
        sortKey.set(b.id, [anchor, -++dist]);
        deleted.push({ articleId: b.id, kind: '삭제', before: b, after: null, fields: [] });
    }
    changes.push(...deleted);

    return changes.sort((x, y) => {
        const kx = sortKey.get(x.articleId)!;
        const ky = sortKey.get(y.articleId)!;
        return kx[0] - ky[0] || kx[1] - ky[1];
    });
}

export function summarizeChanges(changes: readonly ArticleChange[]): DiffSummary {
    const s: DiffSummary = { added: 0, modified: 0, deleted: 0, moved: 0, total: changes.length };
    for (const c of changes) {
        if (c.kind === '신설') s.added++;
        else if (c.kind === '수정') s.modified++;
        else if (c.kind === '삭제') s.deleted++;
        else s.moved++;
    }
    return s;
}
