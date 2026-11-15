/**
 * 동시성 제한 — 많은 요청을 한꺼번에 쏘지 않고 limit개씩 돌린다(2026-11-15).
 * 결과 순서는 입력 순서와 같다. 하나라도 실패하면 그 오류로 끝난다(Promise.all과 같음).
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
    const out = new Array<R>(items.length);
    let next = 0;
    const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await fn(items[i]!, i);
        }
    });
    await Promise.all(workers);
    return out;
}
