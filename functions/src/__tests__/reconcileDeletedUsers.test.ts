/**
 * reconcileDeletedUsers.test.ts — Auth 계정이 사라진 사용자 매일 대조(2026-12-05, onUserDelete 대체)
 *
 * 고정하는 계약:
 *   - deletedAt이 없고 Auth 계정이 없는 users 문서만 익명화한다
 *   - 이미 익명화한 문서(deletedAt 있음)는 건너뛴다
 *   - Auth 목록에 없어도 getUser로 다시 확인해 있으면 건너뛴다(방금 가입한 사람)
 *   - 후보가 MAX_PER_RUN을 넘거나 Auth를 하나도 못 읽으면 아무것도 하지 않는다
 *   - Auth 목록은 users 문서를 읽은 **뒤에** 읽는다
 *   - 한 사람 확인 실패는 건너뛰고 나머지는 진행한다
 */
const order: string[] = [];
let mockUsers: Array<{ id: string; deletedAt?: unknown }> = [];
let mockAuthPages: string[][] = [];
const mockGetUser = jest.fn();
const mockAnonymize = jest.fn().mockResolvedValue(true);
const mockLog = jest.fn();

jest.mock("../core/firebase", () => ({
    db: {
        collection: (name: string) => ({
            select: () => ({
                get: async () => {
                    order.push(`firestore:${name}`);
                    return { docs: mockUsers.map((u) => ({ id: u.id, get: (k: string) => (k === "deletedAt" ? u.deletedAt : undefined) })) };
                },
            }),
        }),
    },
    auth: {
        listUsers: async (_max: number, token?: string) => {
            order.push("auth:list");
            const i = token ? Number(token) : 0;
            return { users: (mockAuthPages[i] ?? []).map((uid) => ({ uid })), pageToken: i + 1 < mockAuthPages.length ? String(i + 1) : undefined };
        },
        getUser: (uid: string) => mockGetUser(uid),
    },
}));
jest.mock("../utils/helpers", () => ({ log: (...a: unknown[]) => mockLog(...a) }));
jest.mock("firebase-functions/v2/scheduler", () => ({ onSchedule: (_o: unknown, h: unknown) => h }));
jest.mock("../services/user/anonymizeDeletedUser", () => ({ anonymizeDeletedUser: (...a: unknown[]) => mockAnonymize(...a) }));

import { reconcileDeletedUsers, MAX_PER_RUN } from "../handlers/scheduled/reconcileDeletedUsersScheduled";

const notFound = () => Object.assign(new Error("no user"), { code: "auth/user-not-found" });

describe("reconcileDeletedUsers — Auth 계정이 사라진 사용자 익명화", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        order.length = 0;
        mockAnonymize.mockResolvedValue(true);
        mockGetUser.mockRejectedValue(notFound());
    });

    it("Auth 계정이 없고 아직 익명화하지 않은 사용자만 익명화한다", async () => {
        mockUsers = [{ id: "a" }, { id: "gone" }, { id: "done", deletedAt: { seconds: 1 } }];
        mockAuthPages = [["a"]];
        const r = await reconcileDeletedUsers();
        expect(mockAnonymize).toHaveBeenCalledTimes(1);
        expect(mockAnonymize).toHaveBeenCalledWith("gone", "reconcileDeletedUsers");
        expect(r).toEqual({ checked: 2, suspects: 1, anonymized: ["gone"], aborted: false });
    });

    it("Auth 목록을 여러 쪽에 걸쳐 모두 읽는다", async () => {
        mockUsers = [{ id: "a" }, { id: "b" }];
        mockAuthPages = [["a"], ["b"]];
        const r = await reconcileDeletedUsers();
        expect(mockAnonymize).not.toHaveBeenCalled();
        expect(r.suspects).toBe(0);
    });

    it("users 문서를 먼저 읽고 Auth 목록은 나중에 읽는다", async () => {
        mockUsers = [{ id: "a" }];
        mockAuthPages = [["a"]];
        await reconcileDeletedUsers();
        expect(order).toEqual(["firestore:users", "auth:list"]);
    });

    it("목록에 없어도 getUser로 계정이 확인되면 건너뛴다", async () => {
        mockUsers = [{ id: "a" }, { id: "new" }];
        mockAuthPages = [["a"]];
        mockGetUser.mockResolvedValueOnce({ uid: "new" });
        const r = await reconcileDeletedUsers();
        expect(mockAnonymize).not.toHaveBeenCalled();
        expect(r.anonymized).toEqual([]);
    });

    it("한 사람 확인이 실패하면 그 사람만 건너뛰고 나머지는 진행한다", async () => {
        mockUsers = [{ id: "a" }, { id: "x" }, { id: "y" }];
        mockAuthPages = [["a"]];
        mockGetUser.mockRejectedValueOnce(new Error("unavailable")).mockRejectedValueOnce(notFound());
        const r = await reconcileDeletedUsers();
        expect(r.anonymized).toEqual(["y"]);
        expect(mockLog).toHaveBeenCalledWith("ERROR", "reconcileDeletedUsers", expect.stringContaining("확인 실패"), expect.objectContaining({ uid: "x" }));
    });

    it("익명화가 실패(false)하면 결과에 넣지 않는다", async () => {
        mockUsers = [{ id: "a" }, { id: "gone" }];
        mockAuthPages = [["a"]];
        mockAnonymize.mockResolvedValueOnce(false);
        const r = await reconcileDeletedUsers();
        expect(r.anonymized).toEqual([]);
    });

    it(`후보가 ${MAX_PER_RUN}명을 넘으면 아무것도 하지 않고 오류로 남긴다`, async () => {
        mockUsers = [{ id: "a" }, ...Array.from({ length: MAX_PER_RUN + 1 }, (_, i) => ({ id: `g${i}` }))];
        mockAuthPages = [["a"]];
        const r = await reconcileDeletedUsers();
        expect(r.aborted).toBe(true);
        expect(mockAnonymize).not.toHaveBeenCalled();
        expect(mockGetUser).not.toHaveBeenCalled();
        expect(mockLog).toHaveBeenCalledWith("ERROR", "reconcileDeletedUsers", expect.any(String), expect.objectContaining({ suspects: MAX_PER_RUN + 1 }));
    });

    it(`후보가 딱 ${MAX_PER_RUN}명이면 처리한다`, async () => {
        mockUsers = [{ id: "a" }, ...Array.from({ length: MAX_PER_RUN }, (_, i) => ({ id: `g${i}` }))];
        mockAuthPages = [["a"]];
        const r = await reconcileDeletedUsers();
        expect(r.aborted).toBe(false);
        expect(mockAnonymize).toHaveBeenCalledTimes(MAX_PER_RUN);
    });

    it("Auth 계정을 하나도 못 읽으면 후보가 적어도 멈춘다", async () => {
        mockUsers = [{ id: "a" }];
        mockAuthPages = [[]];
        const r = await reconcileDeletedUsers();
        expect(r.aborted).toBe(true);
        expect(mockAnonymize).not.toHaveBeenCalled();
    });

    it("users 문서가 없으면 아무 일도 하지 않는다", async () => {
        mockUsers = [];
        mockAuthPages = [[]];
        const r = await reconcileDeletedUsers();
        expect(r).toEqual({ checked: 0, suspects: 0, anonymized: [], aborted: false });
    });
});
