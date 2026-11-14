/**
 * purgeDeletedOrgs.test.ts — 삭제 기관 자동 파기의 대상 고르기
 *
 * 고정하는 계약:
 *   - 삭제 후 30일이 **지난** 기관만 파기한다 (29일 23시간은 아직)
 *   - deletedAt이 없는 기관은 건너뛴다 (언제 지웠는지 모르면 지우지 않는다)
 *   - 한 기관이 실패해도 나머지는 진행한다
 *   - 파기 본체는 삭제 상태가 아닌 기관·이상한 기관 ID를 거부한다
 */
const mockPurge = jest.fn();
const mockOrgs: Array<{ id: string; data: Record<string, unknown> }> = [];

jest.mock("../core/firebase", () => ({
    db: {
        collection: () => ({
            where: () => ({
                get: async () => ({
                    size: mockOrgs.length,
                    docs: mockOrgs.map((o) => ({ id: o.id, get: (k: string) => o.data[k] })),
                }),
            }),
        }),
    },
}));
jest.mock("../utils/helpers", () => ({ log: jest.fn(), recordHeartbeat: jest.fn() }));
jest.mock("firebase-functions/v2/scheduler", () => ({ onSchedule: (_o: unknown, h: unknown) => h }));
jest.mock("firebase-admin/storage", () => ({ getStorage: jest.fn() }));
jest.mock("../services/organization/purgeOrganizationData", () => {
    const actual = jest.requireActual("../services/organization/purgeOrganizationData");
    return { ...actual, purgeOrganizationData: (...a: unknown[]) => mockPurge(...a) };
});
jest.mock("../services/audit/writeAuditEntry", () => ({ SYSTEM_ORG_ID: "__system__", writeAuditEntry: jest.fn() }));

import { purgeDueOrganizations } from "../handlers/scheduled/purgeDeletedOrgsScheduled";
import { isPurgeDue, PURGE_AFTER_DAYS } from "../services/organization/purgeOrganizationData";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 14, 18, 30);
const ts = (ms: number) => ({ toMillis: () => ms });
const bucket = { deleteFiles: jest.fn(), file: jest.fn() };

describe("isPurgeDue", () => {
    it("30일이 지나야 대상", () => {
        expect(PURGE_AFTER_DAYS).toBe(30);
        expect(isPurgeDue(ts(NOW - 30 * DAY), NOW)).toBe(true);
        expect(isPurgeDue(ts(NOW - 30 * DAY + 60_000), NOW)).toBe(false);
        expect(isPurgeDue(ts(NOW - 2 * DAY), NOW)).toBe(false);
    });
    it("시각이 없거나 이상하면 대상 아님", () => {
        expect(isPurgeDue(undefined, NOW)).toBe(false);
        expect(isPurgeDue(null, NOW)).toBe(false);
        expect(isPurgeDue("2026-01-01", NOW)).toBe(false);
    });
});

describe("purgeDueOrganizations", () => {
    beforeEach(() => {
        mockPurge.mockReset();
        mockOrgs.length = 0;
    });

    it("30일 지난 기관만 파기하고, 시각 없는 기관은 건너뛴다", async () => {
        mockOrgs.push(
            { id: "old", data: { status: "deleted", deletedAt: ts(NOW - 31 * DAY) } },
            { id: "recent", data: { status: "deleted", deletedAt: ts(NOW - 3 * DAY) } },
            { id: "noDate", data: { status: "deleted" } },
        );
        mockPurge.mockResolvedValue({ orgId: "old", orgName: "옛 기관", deleted: {} });
        const r = await purgeDueOrganizations(bucket, NOW);
        expect(mockPurge).toHaveBeenCalledTimes(1);
        expect(mockPurge.mock.calls[0][0]).toBe("old");
        expect(r).toEqual({ candidates: 3, purged: ["old"], failed: [] });
    });

    it("한 기관이 실패해도 나머지는 진행한다", async () => {
        mockOrgs.push(
            { id: "a", data: { deletedAt: ts(NOW - 40 * DAY) } },
            { id: "b", data: { deletedAt: ts(NOW - 40 * DAY) } },
        );
        mockPurge.mockRejectedValueOnce(new Error("타임아웃")).mockResolvedValueOnce({ orgId: "b", orgName: "", deleted: {} });
        const r = await purgeDueOrganizations(bucket, NOW);
        expect(r.failed).toEqual(["a"]);
        expect(r.purged).toEqual(["b"]);
    });
});

describe("purgeOrganizationData — 방어선", () => {
    const { purgeOrganizationData, OrgNotRetiredError } = jest.requireActual("../services/organization/purgeOrganizationData");
    const fakeDb = (status: string | null) =>
        ({
            collection: () => ({
                doc: () => ({ get: async () => ({ exists: status !== null, get: (k: string) => (k === "status" ? status : "기관") }) }),
            }),
        }) as never;

    it.each(["", "__system__", "a/b", 42])("기관 ID %p는 거부", async (id) => {
        await expect(purgeOrganizationData(id, bucket, fakeDb("deleted"))).rejects.toThrow("올바르지 않다");
    });
    it("승인 상태 기관은 파기하지 않는다", async () => {
        await expect(purgeOrganizationData("org1", bucket, fakeDb("approved"))).rejects.toBeInstanceOf(OrgNotRetiredError);
        expect(bucket.deleteFiles).not.toHaveBeenCalled();
    });
    it("이미 끝까지 지워진 기관은 할 일이 없다", async () => {
        await expect(purgeOrganizationData("org1", bucket, fakeDb(null))).resolves.toEqual({ orgId: "org1", orgName: "", deleted: {} });
    });
});
