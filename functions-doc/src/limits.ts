/**
 * HWP 읽기 사용 한도 — 기본 함수 묶음의 _rateLimits와 같은 모양(창 버킷 + TTL expiresAt)으로 센다(2026-11-15).
 * 비용이 큰 경로라 한도를 확인할 수 없으면 거부한다(fail-closed) — 파싱을 시작하지 않는다.
 */
import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import type { LimitCheck } from "./validate";

export class LimitError extends Error {
    constructor(
        message: string,
        readonly kind: "exceeded" | "unavailable",
    ) {
        super(message);
    }
}

/**
 * 지금도 그 기관에서 쓸 수 있는 사용자인가 — 비활성화·탈퇴 직후에도 토큰(최대 1시간)에는 옛 클레임이 남으므로
 * 사용자 문서와 기관 상태를 다시 본다(기본 묶음 requireActiveMember와 같은 기준, 2026-11-15).
 */
export async function checkActiveMember(uid: string, orgId: string): Promise<"ok" | "inactive" | "orgDeleted"> {
    if (!getApps().length) initializeApp();
    const db = getFirestore();
    const [user, org] = await Promise.all([db.doc(`users/${uid}`).get(), db.doc(`organizations/${orgId}`).get()]);
    const u = user.data() ?? {};
    if (u.organizationId !== orgId || u.status === "disabled") return "inactive";
    if (!org.exists || org.get("status") === "deleted") return "orgDeleted";
    return "ok";
}

const windowKey = (sec: number) => String(Math.floor(Date.now() / (sec * 1000)) * sec * 1000);

/** 한도를 차례로 확인하고 센다 — 하나라도 넘거나 확인할 수 없으면 LimitError */
export async function checkLimits(plan: readonly LimitCheck[]): Promise<void> {
    if (!getApps().length) initializeApp();
    const db = getFirestore();
    for (const l of plan) {
        const ref = db.collection("_rateLimits").doc(`${l.name}:${l.subject.replace(/[.:/]/g, "_")}:${windowKey(l.windowSec)}`);
        let exceeded: boolean;
        try {
            exceeded = await db.runTransaction(async (tx) => {
                const doc = await tx.get(ref);
                const count = doc.exists ? Number(doc.get("count") ?? 0) : 0;
                if (count >= l.max) return true;
                tx.set(
                    ref,
                    { count: FieldValue.increment(1), functionName: l.name, expiresAt: new Date(Date.now() + l.windowSec * 1000), updatedAt: FieldValue.serverTimestamp() },
                    { merge: true },
                );
                return false;
            });
        } catch (err) {
            console.error("[readHwpFile] 한도 확인 실패", l.name, (err as Error).message);
            throw new LimitError("지금은 HWP를 읽을 수 없습니다. 잠시 후 다시 시도하거나 한글에서 HWPX로 저장해 여세요.", "unavailable");
        }
        if (exceeded) {
            console.warn("[readHwpFile] 한도 초과", l.name);
            throw new LimitError(
                l.name === "hwpUserHour"
                    ? "HWP 읽기를 너무 자주 했습니다. 1시간 뒤 다시 시도하거나 한글에서 HWPX로 저장해 여세요."
                    : "오늘은 HWP 읽기 사용량이 많아 잠시 쉬고 있습니다. 한글에서 HWPX로 저장해 여세요.",
                "exceeded",
            );
        }
    }
}
