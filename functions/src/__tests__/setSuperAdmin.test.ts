/**
 * setSuperAdmin.test.ts — 시스템관리자 지정
 *
 * 고정하는 계약 (2026-11-14 검토):
 *   - 대상은 users 문서의 email이 아니라 Firebase Auth 계정(getUserByEmail)으로 찾는다
 *     → 남의 이메일을 자기 users 문서에 적어 둔 계정이 권한을 가로채지 못한다
 *   - 로그인만 하고 users 문서가 없는 계정도 지정된다(문서를 만든다), email은 Auth 값으로
 *   - Google 로그인한 적 없는 이메일은 not-found, 기관 소속·사용 중지·이미 지정은 거부
 */
const mockGetUserByEmail = jest.fn();
jest.mock("firebase-admin/auth", () => ({ getAuth: () => ({ getUserByEmail: mockGetUserByEmail }) }));
jest.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "ts" } }));

const docs: Record<string, Record<string, unknown> | undefined> = {};
const mockSet = jest.fn(async (uid: string, data: Record<string, unknown>) => {
    docs[uid] = { ...(docs[uid] ?? {}), ...data };
});
const mockWhere = jest.fn();
jest.mock("../core/firebase", () => ({
    db: {
        collection: () => ({
            doc: (uid: string) => ({ get: async () => ({ data: () => docs[uid] }), set: (d: Record<string, unknown>) => mockSet(uid, d) }),
            where: (...a: unknown[]) => mockWhere(...a),
        }),
    },
}));
jest.mock("../core/appCheck", () => ({ ENFORCE_APP_CHECK: false }));
jest.mock("../core/discord", () => ({ sendDiscordAlert: jest.fn() }));
jest.mock("../utils/rateLimit", () => ({ checkRateLimitByUid: jest.fn() }));
jest.mock("../utils/constants", () => ({ RATE_LIMITS: { setSuperAdmin: { max: 10, windowSec: 3600 } } }));
jest.mock("../utils/mask", () => ({ maskEmail: (e: string) => e }));
jest.mock("firebase-functions/v2/https", () => {
    class HttpsError extends Error {
        constructor(public code: string, message: string) {
            super(message);
        }
    }
    return { onCall: (_o: unknown, h: unknown) => h, HttpsError };
});
jest.mock("../utils/helpers", () => {
    const { HttpsError } = jest.requireMock("firebase-functions/v2/https");
    return {
        wrapHandler: (_n: string, h: unknown) => h,
        requireSuperAdmin: (req: { auth?: { token?: { role?: string } } }) => {
            if (req.auth?.token?.role !== "superAdmin") throw new HttpsError("permission-denied", "시스템관리자만");
        },
    };
});

import { setSuperAdmin } from "../handlers/callable/setSuperAdmin";

const handler = setSuperAdmin as unknown as (req: Record<string, unknown>) => Promise<{ uid: string }>;
const sup = { uid: "sup1", token: { role: "superAdmin" } };
const grant = (email: string) => handler({ auth: sup, data: { action: "grant", email } });

describe("setSuperAdmin — 지정", () => {
    beforeEach(() => {
        for (const k of Object.keys(docs)) delete docs[k];
        mockSet.mockClear();
        mockGetUserByEmail.mockReset();
    });

    it("users 문서의 email로 찾지 않는다 — Auth 계정의 uid에 지정한다", async () => {
        // 공격자 attacker가 자기 문서에 피해자 이메일을 적어 둔 상황
        docs.attacker = { email: "victim@test.org", role: "employee", organizationId: null };
        mockGetUserByEmail.mockResolvedValue({ uid: "victim", email: "Victim@test.org", displayName: "피해자" });
        const r = await grant("victim@test.org");
        expect(r.uid).toBe("victim");
        expect(mockWhere).not.toHaveBeenCalled();
        expect(docs.victim).toMatchObject({ role: "superAdmin", organizationId: null, email: "victim@test.org", name: "피해자" });
        expect(docs.attacker).toMatchObject({ role: "employee" });
    });

    it("로그인만 한(users 문서 없는) 계정도 지정된다", async () => {
        mockGetUserByEmail.mockResolvedValue({ uid: "new1", email: "new@test.org", displayName: "새 관리자" });
        await grant("new@test.org");
        expect(docs.new1).toMatchObject({ role: "superAdmin", email: "new@test.org" });
    });

    it("로그인한 적 없는 이메일·기관 소속·사용 중지·이미 지정은 거부", async () => {
        mockGetUserByEmail.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "auth/user-not-found" }));
        await expect(grant("none@test.org")).rejects.toMatchObject({ code: "not-found" });

        mockGetUserByEmail.mockResolvedValue({ uid: "u2", email: "u2@test.org" });
        docs.u2 = { organizationId: "org1", role: "admin" };
        await expect(grant("u2@test.org")).rejects.toMatchObject({ code: "failed-precondition" });
        docs.u2 = { organizationId: null, status: "disabled" };
        await expect(grant("u2@test.org")).rejects.toMatchObject({ code: "failed-precondition" });
        docs.u2 = { organizationId: null, role: "superAdmin" };
        await expect(grant("u2@test.org")).rejects.toMatchObject({ code: "already-exists" });
        expect(mockSet).not.toHaveBeenCalled();
    });

    it("시스템관리자가 아니면 거부", async () => {
        await expect(handler({ auth: { uid: "x", token: { role: "admin" } }, data: { action: "grant", email: "a@b.c" } })).rejects.toMatchObject({ code: "permission-denied" });
    });
});
