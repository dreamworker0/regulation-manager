/**
 * 법제처 응답 하루 캐시 — 메모리 → Firestore(_lawCache, TTL expiresAt) → 법제처 순(2026-11-14, 11-15 lawCheck에서 옮김).
 * 같은 법령·조문을 매번 묻지 않게 한다. null(없음)도 캐시한다.
 */
import { db } from "../core/firebase";

const CACHE_MS = 24 * 3600 * 1000;
const memo = new Map<string, { at: number; value: unknown }>();

export async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const m = memo.get(key);
    if (m && now - m.at < CACHE_MS) return m.value as T;
    const ref = db.collection("_lawCache").doc(key.replace(/\//g, "_").slice(0, 400));
    const snap = await ref.get();
    const exp = snap.get("expiresAt") as { toMillis?: () => number } | undefined;
    if (snap.exists && exp?.toMillis && exp.toMillis() > now) {
        const value = JSON.parse(String(snap.get("value"))) as T;
        memo.set(key, { at: now, value });
        return value;
    }
    const value = await load();
    memo.set(key, { at: now, value });
    if (memo.size > 2000) memo.clear();
    await ref.set({ value: JSON.stringify(value), expiresAt: new Date(now + CACHE_MS) });
    return value;
}
