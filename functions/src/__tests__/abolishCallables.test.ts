/**
 * abolishCallables.test.ts — 규정 폐지·폐지 취소 (2026-11-15)
 *   - 올바른 입력이면 abolition을 적고 기록(abolitionLog)을 더한다, 대신할 규정 이름을 함께 적는다
 *   - 입력이 틀리거나(폐지일이 마지막 판 시행일 이전 등) 이미 폐지가 정해졌으면 거부한다
 *   - 취소는 폐지일 전에만, 지난 뒤에는 거부한다
 *   - 폐지(예정)된 규정은 편집 권한 검사(requireEditor)가 막는다
 */
const docs = new Map<string, Record<string, unknown>>();
const updates: { path: string; data: Record<string, unknown> }[] = [];
const mockChange = jest.fn();
jest.mock("firebase-functions/v2/https", () => {
    class HttpsError extends Error {
        constructor(public code: string, message: string) {
            super(message);
        }
    }
    return { HttpsError, onCall: (_o: unknown, h: unknown) => h };
});
jest.mock("firebase-admin/firestore", () => ({
    FieldValue: { arrayUnion: (x: unknown) => ({ __arrayUnion: x }), delete: () => "__delete", serverTimestamp: () => "__ts" },
}));
jest.mock("../core/firebase", () => ({
    db: {
        runTransaction: async (fn: (tx: unknown) => unknown) =>
            fn({
                get: async (ref: { path: string }) => ({ exists: docs.has(ref.path), ref, data: () => docs.get(ref.path) }),
                update: (ref: { path: string }, data: Record<string, unknown>) => updates.push({ path: ref.path, data }),
            }),
    },
}));
jest.mock("../core/appCheck", () => ({ ENFORCE_APP_CHECK: false }));
jest.mock("../utils/helpers", () => ({ wrapCallableHandler: (_n: string, _o: unknown, h: unknown) => h }));
jest.mock("../services/audit/changeAudit", () => ({ writeChangeEntries: (...a: unknown[]) => mockChange(...a) }));
jest.mock("../regulation/store", () => ({ regRef: (o: string, r: string) => ({ path: `${o}/${r}` }), getRegulation: jest.fn() }));
jest.mock("../regulation/access", () => ({
    ...jest.requireActual("../regulation/access"),
    actorOf: () => ({ uid: "u1", role: "admin", orgId: "org1", name: "김관리" }),
    requireOrgAdmin: jest.fn().mockResolvedValue(undefined),
}));

import { abolishRegulation, cancelAbolition } from "../regulation/abolishCallables";
import { todayKST } from "../../../shared/regulation";

const REG = { name: "출장여비규정", status: "active", headCommitId: "c3", headEffective: "2025-07-01" };
const call = (fn: unknown, data: Record<string, unknown>) => (fn as (r: unknown) => Promise<unknown>)({ auth: { uid: "u1" }, data: { orgId: "org1", regId: "r1", ...data } });
const today = todayKST();
const ymd = (offsetDays: number) => new Date(Date.parse(`${today}T00:00:00Z`) + offsetDays * 86400000).toISOString().slice(0, 10);
const INPUT = { effective: ymd(10), approved: today, reason: "복무규정에 통합", basis: "제5차 이사회 의결", replacedBy: "r2", confirmName: "출장여비규정" };

beforeEach(() => {
    docs.clear();
    updates.length = 0;
    mockChange.mockReset();
    docs.set("org1/r1", { ...REG });
    docs.set("org1/r2", { name: "복무규정", status: "active", headCommitId: "c9" });
});

describe("abolishRegulation", () => {
    it("올바른 입력이면 폐지를 적고 기록을 더하며, 대신할 규정 이름을 함께 적는다", async () => {
        await expect(call(abolishRegulation, INPUT)).resolves.toEqual({ ok: true });
        expect(updates).toHaveLength(1);
        const data = updates[0]!.data;
        expect(data.abolition).toEqual({ effective: INPUT.effective, approved: today, reason: "복무규정에 통합", basis: "제5차 이사회 의결", replacedBy: "r2", replacedByName: "복무규정" });
        expect((data.abolitionLog as { __arrayUnion: Record<string, unknown> }).__arrayUnion).toMatchObject({ type: "abolish", effective: INPUT.effective, replacedByName: "복무규정", byName: "김관리" });
        expect(mockChange).toHaveBeenCalledWith([expect.objectContaining({ action: "regulation.abolish", regTitle: "출장여비규정" })]);
    });

    it("입력이 틀리면(폐지일이 마지막 판 시행일 이전, 이름 틀림) 거부하고 쓰지 않는다", async () => {
        await expect(call(abolishRegulation, { ...INPUT, effective: "2025-06-01", approved: "2025-05-01", confirmName: "다른 이름" })).rejects.toMatchObject({ code: "invalid-argument" });
        expect(updates).toHaveLength(0);
    });

    it("이미 폐지가 정해졌거나 보관된 규정, 쓸 수 없는 대신할 규정은 거부한다", async () => {
        docs.set("org1/r1", { ...REG, abolition: { effective: ymd(5) } });
        await expect(call(abolishRegulation, INPUT)).rejects.toMatchObject({ code: "failed-precondition" });
        docs.set("org1/r1", { ...REG, status: "archived" });
        await expect(call(abolishRegulation, INPUT)).rejects.toMatchObject({ code: "failed-precondition" });
        docs.set("org1/r1", { ...REG });
        docs.set("org1/r2", { name: "복무규정", status: "active", practice: true });
        await expect(call(abolishRegulation, INPUT)).rejects.toMatchObject({ code: "invalid-argument" });
        expect(updates).toHaveLength(0);
    });
});

describe("cancelAbolition", () => {
    it("폐지일 전이면 취소하고 기록을 남긴다", async () => {
        docs.set("org1/r1", { ...REG, abolition: { effective: ymd(3) } });
        await call(cancelAbolition, { reason: "의결 보류" });
        expect(updates[0]!.data.abolition).toBe("__delete");
        expect((updates[0]!.data.abolitionLog as { __arrayUnion: Record<string, unknown> }).__arrayUnion).toMatchObject({ type: "cancel", reason: "의결 보류" });
        expect(mockChange).toHaveBeenCalledWith([expect.objectContaining({ action: "regulation.abolish_cancel" })]);
    });

    it("폐지일이 지났거나(오늘 포함) 폐지가 없으면 거부한다", async () => {
        docs.set("org1/r1", { ...REG, abolition: { effective: today } });
        await expect(call(cancelAbolition, {})).rejects.toMatchObject({ code: "failed-precondition" });
        docs.set("org1/r1", { ...REG });
        await expect(call(cancelAbolition, {})).rejects.toMatchObject({ code: "failed-precondition" });
        expect(updates).toHaveLength(0);
    });
});

describe("requireEditor", () => {
    it("폐지(예정)된 규정은 편집을 막는다", async () => {
        const { requireEditor } = jest.requireActual("../regulation/access");
        await expect(requireEditor({ uid: "u1", role: "admin", orgId: "org1" }, "org1", { ...REG, editorUids: [], abolition: { effective: ymd(3) } })).rejects.toMatchObject({ code: "failed-precondition" });
    });
});
