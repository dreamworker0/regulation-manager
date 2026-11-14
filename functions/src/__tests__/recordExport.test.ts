/**
 * recordExport.test.ts — 파일 저장 접속기록
 *   - 로그인·형식·같은 기관 확인, 규정 이름 스냅숏, 내용은 남기지 않음
 */
const mockWrite = jest.fn().mockResolvedValue(undefined);
const mockRegGet = jest.fn();
jest.mock("../services/audit/writeAuditEntry", () => ({ writeAuditEntry: mockWrite }));
jest.mock("../utils/rateLimit", () => ({ checkRateLimitByUid: jest.fn().mockResolvedValue(undefined) }));
jest.mock("firebase-admin/firestore", () => ({ getFirestore: () => ({ doc: () => ({ get: mockRegGet }) }) }));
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
        mockRegGet.mockResolvedValue({ exists: true, get: () => "복무규정" });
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

    it("형식·화면·규정 이름만 남긴다", async () => {
        await handler({ auth: member, data: { ...ok, format: "docx", dataset: "compare" } });
        expect(mockWrite).toHaveBeenCalledWith(
            expect.objectContaining({ organizationId: "org1", action: "export", actorUid: "u1", targetId: "reg1", targetName: "복무규정", exportFormat: "docx", exportDataset: "compare" }),
        );
    });
});
