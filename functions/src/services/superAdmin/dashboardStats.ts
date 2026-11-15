/**
 * 운영 대시보드 집계 (차량운행일지 computeDashboardStats를 규정 도메인에 맞게 다시 씀)
 *
 * 원본 컬렉션(organizations·users·regulations·commits)을 읽어 system/dashboardStats 한 문서로 만든다.
 * 화면은 이 문서만 읽는다(시스템관리자 전용 Rules). 계산은 순수 함수 computeDashboardStats에 모아 테스트한다.
 *
 * 차량운행일지의 DAU·운행·하이패스 같은 지표는 대응하는 데이터가 없어 넣지 않았다.
 * 이 서비스의 "사용"은 규정을 등록하고 개정을 확정하는 일이라 그것을 활동 지표로 쓴다.
 */
import type { Firestore } from "firebase-admin/firestore";
import { isAbolishedAt, todayKST } from "../../../../shared/regulation";

const DAY_MS = 86400_000;
const KST_OFFSET_MS = 9 * 3600_000;
export const TREND_DAYS = 30;
export const GROWTH_MONTHS = 12;
export const STATS_DOC = "dashboardStats";

export interface OrgRow { id: string; name: string; status: string; createdAt: number | null; approvedAt: number | null }
export interface UserRow { organizationId: string | null; role: string | null; status: string | null; createdAt: number | null }
export interface RegulationRow { orgId: string; status: string; createdAt: number | null; /** 폐지일(있으면) — 2026-11-15 */ abolishedOn?: string | null }
export interface CommitRow { orgId: string; status: string; mode: string; createdAt: number | null }

export interface DashboardStats {
    overview: {
        orgs: { pending: number; approved: number; rejected: number; deleted: number; active: number; inactive: number };
        users: { total: number; admins: number; employees: number; superAdmins: number; disabled: number };
        regulations: { active: number; archived: number; abolished: number };
        commits: { total: number; amendments: number; baselines: number; last30d: number };
    };
    monthly: { thisMonth: PeriodCounts; lastMonth: PeriodCounts };
    trend: ({ date: string } & PeriodCounts & { applications: number })[];
    growth: ({ month: string } & PeriodCounts)[];
    funnel: { key: string; label: string; count: number }[];
    orgTable: {
        id: string;
        name: string;
        members: number;
        regulations: number;
        commits: number;
        lastCommitAt: number | null;
        approvedAt: number | null;
    }[];
    generatedAt: number;
}

export interface PeriodCounts { approvals: number; newUsers: number; commits: number }

/** 한국 날짜 키 (YYYY-MM-DD) */
export function kstDay(ms: number): string {
    return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}
/** 한국 월 키 (YYYY-MM) */
export function kstMonth(ms: number): string {
    return kstDay(ms).slice(0, 7);
}
/** 기준 월에서 n개월 전의 월 키 */
export function shiftMonth(month: string, n: number): string {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 - n, 1));
    return d.toISOString().slice(0, 7);
}

function countBy<T>(rows: T[], key: (r: T) => string | null): Map<string, number> {
    const m = new Map<string, number>();
    for (const r of rows) {
        const k = key(r);
        if (k !== null) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
}

export function computeDashboardStats(input: { orgs: OrgRow[]; users: UserRow[]; regulations: RegulationRow[]; commits: CommitRow[]; now: number }): DashboardStats {
    const { orgs, users, regulations, now } = input;
    const committed = input.commits.filter((c) => c.status === "COMMITTED");
    const approvedOrgs = orgs.filter((o) => o.status === "approved");
    const approvedIds = new Set(approvedOrgs.map((o) => o.id));

    const membersByOrg = countBy(users.filter((u) => u.status !== "disabled"), (u) => u.organizationId);
    // 활성 규정 — 보관·삭제 중 규정, 삭제된 기관의 규정은 빼고 센다(2026-11-15)
    const deletedOrgIds = new Set(orgs.filter((o) => o.status === "deleted").map((o) => o.id));
    // 오늘(한국 날짜) 기준 폐지된 규정도 뺀다(2026-11-15) — 따로 abolished로 센다
    const today = todayKST(new Date(now));
    const abolishedNow = (r: RegulationRow) => isAbolishedAt(r.abolishedOn ? { effective: r.abolishedOn } : null, today);
    const liveRegs = regulations.filter((r) => r.status !== "archived" && r.status !== "deleting" && !deletedOrgIds.has(r.orgId) && !abolishedNow(r));
    const regsByOrg = countBy(liveRegs, (r) => r.orgId);
    const commitsByOrg = countBy(committed, (c) => c.orgId);
    const lastCommitByOrg = new Map<string, number>();
    for (const c of committed) {
        if (c.createdAt !== null && c.createdAt > (lastCommitByOrg.get(c.orgId) ?? 0)) lastCommitByOrg.set(c.orgId, c.createdAt);
    }

    const activeOrgs = approvedOrgs.filter((o) => (membersByOrg.get(o.id) ?? 0) > 0).length;

    // 기간 집계 — 승인 일시·가입 일시·개정 확정 일시
    const approvalsAt = approvedOrgs.map((o) => o.approvedAt).filter((t): t is number => t !== null);
    const usersAt = users.map((u) => u.createdAt).filter((t): t is number => t !== null);
    const commitsAt = committed.map((c) => c.createdAt).filter((t): t is number => t !== null);
    const appsAt = orgs.map((o) => o.createdAt).filter((t): t is number => t !== null);

    const byDay = (ts: number[]) => countBy(ts, (t) => kstDay(t));
    const byMonth = (ts: number[]) => countBy(ts, (t) => kstMonth(t));
    const [apD, usD, cmD, apsD] = [byDay(approvalsAt), byDay(usersAt), byDay(commitsAt), byDay(appsAt)];
    const [apM, usM, cmM] = [byMonth(approvalsAt), byMonth(usersAt), byMonth(commitsAt)];

    const trend: DashboardStats["trend"] = [];
    for (let i = TREND_DAYS - 1; i >= 0; i--) {
        const date = kstDay(now - i * DAY_MS);
        trend.push({ date, applications: apsD.get(date) ?? 0, approvals: apD.get(date) ?? 0, newUsers: usD.get(date) ?? 0, commits: cmD.get(date) ?? 0 });
    }
    const thisMonth = kstMonth(now);
    const growth: DashboardStats["growth"] = [];
    for (let i = GROWTH_MONTHS - 1; i >= 0; i--) {
        const month = shiftMonth(thisMonth, i);
        growth.push({ month, approvals: apM.get(month) ?? 0, newUsers: usM.get(month) ?? 0, commits: cmM.get(month) ?? 0 });
    }
    const period = (month: string): PeriodCounts => ({ approvals: apM.get(month) ?? 0, newUsers: usM.get(month) ?? 0, commits: cmM.get(month) ?? 0 });

    // 활용 흐름 — 승인 기관이 어디까지 왔는가
    const nonDeleted = orgs.filter((o) => o.status !== "deleted");
    const reached = (pred: (id: string) => boolean) => approvedOrgs.filter((o) => pred(o.id)).length;
    const funnel = [
        { key: "applied", label: "기관 신청", count: nonDeleted.length },
        { key: "approved", label: "승인", count: approvedOrgs.length },
        { key: "joined", label: "직원 합류 (2명 이상)", count: reached((id) => (membersByOrg.get(id) ?? 0) >= 2) },
        { key: "regulation", label: "규정 등록", count: reached((id) => (regsByOrg.get(id) ?? 0) > 0) },
        { key: "commit", label: "개정 확정", count: reached((id) => (commitsByOrg.get(id) ?? 0) > 0) },
    ];

    const orgTable = approvedOrgs
        .map((o) => ({
            id: o.id,
            name: o.name,
            members: membersByOrg.get(o.id) ?? 0,
            regulations: regsByOrg.get(o.id) ?? 0,
            commits: commitsByOrg.get(o.id) ?? 0,
            lastCommitAt: lastCommitByOrg.get(o.id) ?? null,
            approvedAt: o.approvedAt,
        }))
        .sort((a, b) => (b.lastCommitAt ?? 0) - (a.lastCommitAt ?? 0) || b.members - a.members || a.name.localeCompare(b.name, "ko"));

    const status = countBy(orgs, (o) => o.status);
    return {
        overview: {
            orgs: {
                pending: status.get("pending") ?? 0,
                approved: approvedOrgs.length,
                rejected: status.get("rejected") ?? 0,
                deleted: status.get("deleted") ?? 0,
                active: activeOrgs,
                inactive: approvedOrgs.length - activeOrgs,
            },
            users: {
                total: users.length,
                admins: users.filter((u) => u.role === "admin" && u.organizationId && approvedIds.has(u.organizationId)).length,
                employees: users.filter((u) => u.role === "employee" && u.organizationId && approvedIds.has(u.organizationId)).length,
                superAdmins: users.filter((u) => u.role === "superAdmin").length,
                disabled: users.filter((u) => u.status === "disabled").length,
            },
            regulations: {
                active: liveRegs.length,
                archived: regulations.filter((r) => r.status === "archived" && !deletedOrgIds.has(r.orgId)).length,
                abolished: regulations.filter((r) => r.status !== "archived" && r.status !== "deleting" && !deletedOrgIds.has(r.orgId) && abolishedNow(r)).length,
            },
            commits: {
                total: committed.length,
                amendments: committed.filter((c) => c.mode === "AMENDMENT").length,
                baselines: committed.filter((c) => c.mode === "BASELINE").length,
                last30d: commitsAt.filter((t) => t > now - TREND_DAYS * DAY_MS).length,
            },
        },
        monthly: { thisMonth: period(thisMonth), lastMonth: period(shiftMonth(thisMonth, 1)) },
        trend,
        growth,
        funnel,
        orgTable,
        generatedAt: now,
    };
}

const ms = (v: unknown): number | null => (v && typeof (v as { toMillis?: unknown }).toMillis === "function" ? (v as { toMillis(): number }).toMillis() : null);

/** 원본을 읽어 집계하고 system/dashboardStats에 쓴다 */
export async function refreshDashboardStatsDoc(db: Firestore, now = Date.now()): Promise<DashboardStats> {
    const [orgSnap, userSnap, regSnap, commitSnap] = await Promise.all([
        db.collection("organizations").select("name", "status", "createdAt", "approvedAt").get(),
        db.collection("users").select("organizationId", "role", "status", "createdAt").get(),
        db.collectionGroup("regulations").select("orgId", "status", "createdAt", "practice").get(),
        db.collectionGroup("commits").select("status", "mode", "createdAt").get(),
    ]);
    // 연습용 규정과 그 확정본은 운영 숫자에서 뺀다
    const practicePaths = new Set(regSnap.docs.filter((d) => d.get("practice") === true).map((d) => d.ref.path));
    const stats = computeDashboardStats({
        now,
        orgs: orgSnap.docs.map((d) => {
            const x = d.data();
            return { id: d.id, name: String(x.name ?? ""), status: String(x.status ?? ""), createdAt: ms(x.createdAt), approvedAt: ms(x.approvedAt) };
        }),
        users: userSnap.docs.map((d) => {
            const x = d.data();
            return { organizationId: (x.organizationId as string) || null, role: (x.role as string) ?? null, status: (x.status as string) ?? null, createdAt: ms(x.createdAt) };
        }),
        regulations: regSnap.docs.filter((d) => !practicePaths.has(d.ref.path)).map((d) => {
            const x = d.data();
            // organizations/{orgId}/regulations/{regId}
            const ab = x.abolition as { effective?: unknown } | null | undefined;
            return { orgId: String(x.orgId ?? d.ref.parent.parent?.id ?? ""), status: String(x.status ?? "active"), createdAt: ms(x.createdAt), abolishedOn: typeof ab?.effective === "string" ? ab.effective : null };
        }),
        commits: commitSnap.docs
            // organizations/{orgId}/regulations/{regId}/commits/{commitId} 만 센다
            .filter((d) => d.ref.parent.parent?.parent.id === "regulations" && !practicePaths.has(d.ref.parent.parent.path))
            .map((d) => {
                const x = d.data();
                return { orgId: d.ref.parent.parent?.parent.parent?.id ?? "", status: String(x.status ?? ""), mode: String(x.mode ?? ""), createdAt: ms(x.createdAt) };
            }),
    });
    await db.collection("system").doc(STATS_DOC).set(stats);
    return stats;
}
