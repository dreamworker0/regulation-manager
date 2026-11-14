/**
 * 헬스 체크 판정 — 순수 함수 (테스트 대상)
 *
 * 스케줄러는 실행할 때마다 _health/{name}.lastRun을 남긴다(recordHeartbeat).
 * "가장 최근에 돌았어야 할 시각" 이후에 기록이 있으면 정상, 없으면 그 회차를 놓친 것이다.
 */
export type HealthStatus = "ok" | "degraded" | "error" | "unconfigured";

export interface HealthResult {
    name: string;
    displayName: string;
    status: HealthStatus;
    latencyMs: number | null;
    error?: string;
    checkedAt: string;
}

export interface SchedulerConfig {
    name: string;
    displayName: string;
    /** 한국 시각 기준 실행 시·분 */
    hour: number;
    minute: number;
    /** 실행 요일 (0=일 … 6=토) */
    weekdays: number[];
    description: string;
}

/** 운영규정관리의 스케줄러 — 새 스케줄러를 만들면 recordHeartbeat와 함께 여기에 더한다 */
export const SCHEDULERS: SchedulerConfig[] = [
    {
        name: "discordBriefing",
        displayName: "미활성 기관 안내",
        hour: 14,
        minute: 0,
        weekdays: [1, 2, 3, 4, 5],
        description: "평일 오후 2시 — 승인 후 합류가 없는 기관에 알림톡, 운영 요약을 Discord로",
    },
    {
        name: "nightlyStats",
        displayName: "운영 대시보드 집계",
        hour: 2,
        minute: 0,
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        description: "매일 새벽 2시 — 운영 대시보드 숫자를 다시 계산",
    },
    {
        name: "orgPurge",
        displayName: "삭제 기관 파기",
        hour: 3,
        minute: 30,
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        description: "매일 새벽 3시 30분 — 삭제(해지) 후 30일이 지난 기관의 데이터를 파기",
    },
];

const KST_OFFSET_MS = 9 * 3600_000;
/** 정각 직후에는 아직 실행 중일 수 있다 */
export const SCHEDULER_GRACE_MS = 30 * 60_000;

/** now 이전(포함)의 가장 최근 예정 실행 시각 (ms) — 8일 안에 없으면 null */
export function lastScheduledTick(nowMs: number, cfg: Pick<SchedulerConfig, "hour" | "minute" | "weekdays">): number | null {
    const kstNow = new Date(nowMs + KST_OFFSET_MS);
    for (let back = 0; back <= 8; back++) {
        const d = new Date(Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate() - back, cfg.hour, cfg.minute));
        const tick = d.getTime() - KST_OFFSET_MS;
        if (tick > nowMs) continue;
        if (cfg.weekdays.includes(d.getUTCDay())) return tick;
    }
    return null;
}

export function evaluateScheduler(lastRunMs: number | null, nowMs: number, cfg: SchedulerConfig): HealthStatus {
    const tick = lastScheduledTick(nowMs, cfg);
    if (tick === null) return "ok";
    if (lastRunMs !== null && lastRunMs >= tick) return "ok";
    if (nowMs - tick < SCHEDULER_GRACE_MS) return "ok";
    // 한 번도 돈 적이 없으면(새로 배포했거나 에뮬레이터) 장애로 단정하지 않는다
    return lastRunMs === null ? "degraded" : "error";
}

/** 결과 목록 → 상단 요약 */
export function summarize(results: { status: HealthStatus }[]): HealthStatus {
    if (results.some((r) => r.status === "error")) return "error";
    if (results.some((r) => r.status === "degraded")) return "degraded";
    return "ok";
}
