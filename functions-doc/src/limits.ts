/**
 * HWP 읽기 사용 한도 — 기본 함수 묶음의 _rateLimits와 같은 모양(창 버킷 + TTL expiresAt)으로 센다(2026-11-15).
 * 비용이 큰 경로라 한도를 확인할 수 없으면 거부한다(fail-closed) — 파싱을 시작하지 않는다.
 */
import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import type { LimitCheck } from "./validate";

/**
 * 기본 앱이 없을 때만 만든다(2026-11-16). 예전엔 `getApps().length`로 보았는데, firebase-functions가 요청 확인(App Check) 중에
 * 이름 붙은 앱('__FIREBASE_FUNCTIONS_SDK__')을 먼저 만들어 길이가 1이 된다 — 그러면 기본 앱을 만들지 않아
 * getFirestore()가 "The default Firebase app does not exist"로 실패했다(운영 503, 11-15 사용자 확인을 넣은 뒤부터).
 * 기본 함수 묶음은 시작할 때 initializeApp()을 불러 영향이 없었다.
 */
export function ensureDefaultApp(): void {
    if (!getApps().some((a) => a.name === "[DEFAULT]")) initializeApp();
}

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
    ensureDefaultApp();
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
    ensureDefaultApp();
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
            throw new LimitError("지금은 파일(HWP·PDF)을 읽을 수 없습니다. 잠시 후 다시 시도하거나 한글에서 HWPX로 저장해 여세요.", "unavailable");
        }
        if (exceeded) {
            console.warn("[readHwpFile] 한도 초과", l.name);
            throw new LimitError(
                l.name === "hwpUserHour"
                    ? "HWP·PDF 읽기를 너무 자주 했습니다. 1시간 뒤 다시 시도하거나 한글에서 HWPX로 저장해 여세요."
                    : "오늘은 HWP·PDF 읽기 사용량이 많아 잠시 쉬고 있습니다. 한글에서 HWPX로 저장해 여세요.",
                "exceeded",
            );
        }
    }
}
