/**
 * 어절 단위 비교 — 신구대비·변경 비교에서 고친 줄 안의 바뀐 어절·숫자를 강조한다(2026-11-15).
 * 공백으로 낱말을 나누고(공백도 조각으로 남김) LCS로 같은 조각을 맞춘다. 숫자는 붙은 글자와 떼어 비교한다
 * ("30일" → "60일"이면 숫자만 바뀐 것으로). 너무 길면(조각 600개 초과) 줄 전체를 바뀐 것으로 본다.
 */
export interface DiffPiece {
    text: string;
    /** same: 양쪽 같음, del: 옛 글에만, ins: 새 글에만 */
    kind: 'same' | 'del' | 'ins';
}

const MAX_TOKENS = 600;

/** 공백·숫자 경계로 조각내기 — 이어 붙이면 원문과 같다 */
export function tokenize(s: string): string[] {
    return s.match(/\s+|\d+(?:[.,]\d+)*|[^\s\d]+/g) ?? [];
}

/** 옛 글·새 글 → 양쪽 조각(옛 글은 same·del, 새 글은 same·ins) */
export function wordDiff(before: string, after: string): { before: DiffPiece[]; after: DiffPiece[] } {
    const a = tokenize(before);
    const b = tokenize(after);
    if (a.length > MAX_TOKENS || b.length > MAX_TOKENS) {
        return { before: before ? [{ text: before, kind: 'del' }] : [], after: after ? [{ text: after, kind: 'ins' }] : [] };
    }
    // LCS 길이표(뒤에서부터)
    const n = a.length;
    const m = b.length;
    const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    const left: DiffPiece[] = [];
    const right: DiffPiece[] = [];
    const push = (list: DiffPiece[], text: string, kind: DiffPiece['kind']) => {
        const last = list.at(-1);
        if (last && last.kind === kind) last.text += text;
        else list.push({ text, kind });
    };
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (a[i] === b[j]) {
            push(left, a[i]!, 'same');
            push(right, b[j]!, 'same');
            i++;
            j++;
        } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) push(left, a[i++]!, 'del');
        else push(right, b[j++]!, 'ins');
    }
    while (i < n) push(left, a[i++]!, 'del');
    while (j < m) push(right, b[j++]!, 'ins');
    // 공백만 바뀐 조각은 강조하지 않는다(눈에 보이지 않아 헷갈린다)
    for (const p of [...left, ...right]) if (p.kind !== 'same' && !p.text.trim()) p.kind = 'same';
    return { before: left, after: right };
}
