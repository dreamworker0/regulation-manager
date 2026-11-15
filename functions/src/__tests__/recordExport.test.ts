/**
 * recordExport.test.ts — 파일 저장 접속기록
 *   - 로그인·형식·같은 기관 확인, 규정 이름 스냅숏, 내용은 남기지 않음
 */
const mockWrite = jest.fn().mockResolvedValue(undefined);
const mockRegGet = jest.fn();
jest.mock("../services/audit/writeAuditEntry", () => ({ writeAuditEntry: mockWrite }));
jest.mock("../utils/rateLimit", () => ({ checkRateLimitByUid: jest.fn().mockResolvedValue(undefined) }));
jest.mock("firebase-admin/firestore", () => ({ getFirestore: () => ({ doc: () => ({ get: mockRegGet }) }) }));
// 활성 확인은 regulation/access 단위 테스트가 맡는다 — 여기서는 호출 여부만 본다
const mockRequireActive = jest.fn().mockResolvedValue({ role: "employee", organizationId: "org1" });
jest.mock("../regulation/access", () => ({
    actorOf: (req: { auth: { uid: string; token: Record<string, unknown> } }) => ({ uid: req.auth.uid, name: "", email: "", orgId: String(req.auth.token.orgId ?? ""), role: String(req.auth.token.role ?? "employee") }),
    requireActiveMember: (...a: unknown[]) => mockRequireActive(...a),
    canViewSync: (actor: { orgId: string; role: string; uid: string }, orgId: string, reg: { visibility?: string; viewerUids?: string[]; editorUids?: string[] }) =>
        actor.orgId === orgId && (actor.role === "admin" || reg.visibility !== "restricted" || (reg.viewerUids ?? []).includes(actor.uid) || (reg.editorUids ?? []).includes(actor.uid)),
}));
jest.mock("firebase-functions/v2/https", () => {
    class HttpsError extends Error {
        constructor(public code: string, message: string) {
            super(message);
        }
    }
    return { onCall: (_o: unknown, h: unknown) => h, HttpsError };
});

import { recordExport } from "../handlers/callable/recordExport";

const handler = recordExport as unknown as (req: Record<string, unknown>) => Promise<unknown>;
const member = { uid: "u1", token: { orgId: "org1" } };
const ok = { orgId: "org1", regId: "reg1", format: "hwpx", dataset: "view" };

describe("recordExport", () => {
    beforeEach(() => {
        mockWrite.mockClear();
        mockRegGet.mockResolvedValue({ exists: true, get: () => "복무규정", data: () => ({ name: "복무규정" }) });
        mockRequireActive.mockClear().mockResolvedValue({ role: "employee", organizationId: "org1" });
    });

    it("로그인 안 함·형식 이상·다른 기관은 거부", async () => {
        await expect(handler({ auth: null, data: ok })).rejects.toMatchObject({ code: "unauthenticated" });
        await expect(handler({ auth: member, data: { ...ok, format: "exe" } })).rejects.toMatchObject({ code: "invalid-argument" });
        await expect(handler({ auth: member, data: { ...ok, dataset: "all" } })).rejects.toMatchObject({ code: "invalid-argument" });
        await expect(handler({ auth: member, data: { ...ok, regId: "a/b" } })).rejects.toMatchObject({ code: "invalid-argument" });
        await expect(handler({ auth: { uid: "x", token: { orgId: "org2" } }, data: ok })).rejects.toMatchObject({ code: "permission-denied" });
        expect(mockWrite).not.toHaveBeenCalled();
    });

    it("없는 규정은 거부", async () => {
        mockRegGet.mockResolvedValue({ exists: false, get: () => undefined });
        await expect(handler({ auth: member, data: ok })).rejects.toMatchObject({ code: "not-found" });
    });

    it("비활성 사용자·공개 범위 밖 규정은 기록하지 않는다", async () => {
        mockRequireActive.mockRejectedValueOnce(Object.assign(new Error("비활성"), { code: "permission-denied" }));
        await expect(handler({ auth: member, data: ok })).rejects.toMatchObject({ code: "permission-denied" });
        mockRegGet.mockResolvedValueOnce({ exists: true, get: () => "비공개", data: () => ({ visibility: "restricted", viewerUids: [], editorUids: [] }) });
        await expect(handler({ auth: member, data: ok })).rejects.toMatchObject({ code: "permission-denied" });
        expect(mockWrite).not.toHaveBeenCalled();
    });

    it("형식·화면·규정 이름만 남긴다", async () => {
        await handler({ auth: member, data: { ...ok, format: "docx", dataset: "compare" } });
        expect(mockWrite).toHaveBeenCalledWith(
            expect.objectContaining({ organizationId: "org1", action: "export", actorUid: "u1", targetId: "reg1", targetName: "복무규정", exportFormat: "docx", exportDataset: "compare" }),
        );
    });
});
