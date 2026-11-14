/**
 * nightlyStatsBatch — 매일 새벽 2시 운영 대시보드 집계 (차량운행일지에서 이식)
 *
 * 실행하면 헬스 체크용 heartbeat(_health/nightlyStats)를 남긴다.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { db } from "../../core/firebase";
import { recordHeartbeat, log } from "../../utils/helpers";
import { refreshDashboardStatsDoc } from "../../services/superAdmin/dashboardStats";

export const nightlyStatsBatch = onSchedule(
    { schedule: "0 2 * * *", timeZone: "Asia/Seoul", region: "asia-northeast3", retryCount: 0, memory: "512MiB", timeoutSeconds: 300 },
    async () => {
        const stats = await refreshDashboardStatsDoc(db);
        log("INFO", "nightlyStatsBatch", "운영 대시보드 집계 완료", { approvedOrgs: stats.overview.orgs.approved });
        // 집계가 끝났을 때만 남긴다 — 실패해도 남기면 상태 점검이 '정상'으로 보인다(2026-11-14)
        await recordHeartbeat("nightlyStats");
    },
);
