/**
 * 동시성 제한 — limit개씩 돌린다(결과 순서는 입력과 같음). 하나라도 실패하면 그 오류로 끝난다.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
    const out = new Array<R>(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
            while (next < items.length) {
                const i = next++;
                out[i] = await fn(items[i]!, i);
            }
        }),
    );
    return out;
}
