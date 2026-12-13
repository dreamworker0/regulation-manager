/**
 * refreshDashboardStats — 운영 대시보드 [통계 갱신] 버튼 (차량운행일지에서 이식)
 *
 * 전체를 읽는 집계라 연달아 누르면 읽기 비용만 늘어난다. 마지막 집계 후 10분 안에는 건너뛴다.
 */
import { onCall, type CallableRequest } from "firebase-functions/v2/https";
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { db } from "../../core/firebase";
import { requireSuperAdmin, requireSuperAdminDoc, wrapHandler } from "../../utils/helpers";
import { refreshDashboardStatsDoc, STATS_DOC } from "../../services/superAdmin/dashboardStats";

const COOLDOWN_MS = 10 * 60_000;

export const refreshDashboardStats = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK, memory: "512MiB", timeoutSeconds: 300 },
    wrapHandler("refreshDashboardStats", async (request: CallableRequest) => {
        requireSuperAdmin(request);
        await requireSuperAdminDoc(request.auth.uid);
        // 쿨다운을 트랜잭션으로 잡는다 — 두 사람이 동시에 눌러도 전체 집계는 한 번만 돈다(2026-11-15).
        // 마지막 집계 시각과 '집계를 맡은 시각'(claimedAt) 중 늦은 것을 기준으로 본다
        const now = Date.now();
        const claimRef = db.collection("system").doc(`${STATS_DOC}Refresh`);
        const statsRef = db.collection("system").doc(STATS_DOC);
        const retryAfter = await db.runTransaction(async (tx) => {
            const [claim, stats] = await Promise.all([tx.get(claimRef), tx.get(statsRef)]);
            const last = Math.max(Number(stats.get("generatedAt") ?? 0) || 0, Number(claim.get("claimedAt") ?? 0) || 0);
            if (last && now - last < COOLDOWN_MS) return Math.ceil((COOLDOWN_MS - (now - last)) / 1000);
            tx.set(claimRef, { claimedAt: now, claimedBy: request.auth!.uid });
            return 0;
        });
        if (retryAfter > 0) return { success: true, skipped: true, retryAfterSec: retryAfter };
        await refreshDashboardStatsDoc(db, now);
        return { success: true, skipped: false };
    }),
);
