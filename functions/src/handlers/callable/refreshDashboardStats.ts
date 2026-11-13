/**
 * refreshDashboardStats — 운영 대시보드 [통계 갱신] 버튼 (차량운행일지에서 이식)
 *
 * 전체를 읽는 집계라 연달아 누르면 읽기 비용만 늘어난다. 마지막 집계 후 10분 안에는 건너뛴다.
 */
import { onCall, type CallableRequest } from "firebase-functions/v2/https";
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { db } from "../../core/firebase";
import { requireSuperAdmin, wrapHandler } from "../../utils/helpers";
import { refreshDashboardStatsDoc, STATS_DOC } from "../../services/superAdmin/dashboardStats";

const COOLDOWN_MS = 10 * 60_000;

export const refreshDashboardStats = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK, memory: "512MiB", timeoutSeconds: 300 },
    wrapHandler("refreshDashboardStats", async (request: CallableRequest) => {
        requireSuperAdmin(request);
        const current = await db.collection("system").doc(STATS_DOC).get();
        const last = current.data()?.generatedAt as number | undefined;
        const now = Date.now();
        if (typeof last === "number" && now - last < COOLDOWN_MS) {
            return { success: true, skipped: true, retryAfterSec: Math.ceil((COOLDOWN_MS - (now - last)) / 1000) };
        }
        await refreshDashboardStatsDoc(db, now);
        return { success: true, skipped: false };
    }),
);
