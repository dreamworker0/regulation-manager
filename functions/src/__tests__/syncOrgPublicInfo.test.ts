/**
 * syncOrgPublicInfo.test.ts — 직원용 기관 공개 정보 (2026-11-14 민감 항목 분리)
 *   - 이름·상태·삭제한 쪽·기능 토글만 옮기고 신청자 연락처·고유번호 등은 옮기지 않는다
 *   - 공개 항목이 그대로면 쓰지 않고, 기관 문서가 지워지면 함께 지운다
 */
const mockSet = jest.fn().mockResolvedValue(undefined);
const mockDelete = jest.fn().mockResolvedValue(undefined);
const mockDocPath: string[] = [];
jest.mock("firebase-admin/firestore", () => ({
    getFirestore: () => ({ doc: (p: string) => (mockDocPath.push(p), { set: mockSet, delete: mockDelete }) }),
}));
jest.mock("firebase-functions/v2/firestore", () => ({ onDocumentWritten: (_o: unknown, h: unknown) => h }));
jest.mock("../utils/helpers", () => ({ log: jest.fn() }));

import { syncOrgPublicInfo } from "../handlers/triggers/syncOrgPublicInfo";
import { orgPublicInfo } from "../services/organization/orgPublicInfo";

type Snap = { exists: boolean; data: () => Record<string, unknown> };
const snap = (d: Record<string, unknown> | null): Snap => ({ exists: d !== null, data: () => d ?? {} });
const handler = syncOrgPublicInfo as unknown as (e: { params: { orgId: string }; data: { before: Snap; after: Snap } }) => Promise<void>;

const FULL = {
    name: "테스트복지관",
    status: "approved",
    applicantName: "홍길동",
    applicantPhone: "010-1234-5678",
    applicantEmail: "a@test",
    uniqueNumber: "123-82-00000",
    uniqueNumberImagePath: "organizations/org1/doc.jpg",
    aiVerifyDetail: { uniqueNumber: "123-82-00000" },
    inviteCode: "ABC123",
    adminEmail: "admin@test",
    features: { googleDocsExport: true, junk: "x" },
};

describe("orgPublicInfo", () => {
    it("공개 항목만 옮긴다 — 신청자 정보·고유번호·초대 코드는 빠진다", () => {
        expect(orgPublicInfo(FULL)).toEqual({ name: "테스트복지관", status: "approved", deletedBy: null, features: { googleDocsExport: true } });
    });
});

describe("syncOrgPublicInfo", () => {
    beforeEach(() => {
        mockSet.mockClear();
        mockDelete.mockClear();
        mockDocPath.length = 0;
    });

    it("새 기관·공개 항목 변경이면 public/info에 쓴다", async () => {
        await handler({ params: { orgId: "org1" }, data: { before: snap(null), after: snap(FULL) } });
        expect(mockDocPath).toEqual(["organizations/org1/public/info"]);
        expect(mockSet).toHaveBeenCalledWith({ name: "테스트복지관", status: "approved", deletedBy: null, features: { googleDocsExport: true } });

        await handler({ params: { orgId: "org1" }, data: { before: snap(FULL), after: snap({ ...FULL, status: "deleted", deletedBy: "admin" }) } });
        expect(mockSet).toHaveBeenLastCalledWith(expect.objectContaining({ status: "deleted", deletedBy: "admin" }));
    });

    it("공개 항목이 그대로면(연락처만 바뀌면) 쓰지 않는다", async () => {
        await handler({ params: { orgId: "org1" }, data: { before: snap(FULL), after: snap({ ...FULL, adminEmail: "new@test", phone: "02-1" }) } });
        expect(mockSet).not.toHaveBeenCalled();
    });

    it("기관 문서가 지워지면 공개 정보도 지운다", async () => {
        await handler({ params: { orgId: "org1" }, data: { before: snap(FULL), after: snap(null) } });
        expect(mockDelete).toHaveBeenCalled();
        expect(mockSet).not.toHaveBeenCalled();
    });
});
