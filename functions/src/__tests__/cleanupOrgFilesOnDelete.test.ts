/**
 * cleanupOrgFilesOnDelete.test.ts — 기관 문서 삭제 시 그 기관 Storage 폴더만 지운다 (2026-11-14)
 */
const mockDeleteFiles = jest.fn().mockResolvedValue(undefined);
jest.mock("firebase-admin/storage", () => ({ getStorage: () => ({ bucket: () => ({ deleteFiles: mockDeleteFiles }) }) }));
jest.mock("firebase-functions/v2/firestore", () => ({ onDocumentDeleted: (_o: unknown, h: unknown) => h }));
jest.mock("../utils/helpers", () => ({ log: jest.fn() }));

import { cleanupOrgFilesOnDelete } from "../handlers/triggers/cleanupOrgFilesOnDelete";

const handler = cleanupOrgFilesOnDelete as unknown as (e: { params: { orgId: string } }) => Promise<void>;

describe("cleanupOrgFilesOnDelete", () => {
    beforeEach(() => mockDeleteFiles.mockClear());

    it("organizations/{orgId}/ 접두사로만 지운다 — 끝의 /로 비슷한 이름의 다른 기관을 건드리지 않는다", async () => {
        await handler({ params: { orgId: "org1" } });
        expect(mockDeleteFiles).toHaveBeenCalledWith({ prefix: "organizations/org1/" });
    });

    it("기관 ID가 비면 아무것도 지우지 않는다", async () => {
        await handler({ params: { orgId: "" } });
        expect(mockDeleteFiles).not.toHaveBeenCalled();
    });
});
