/**
 * syncOrgPublicInfo.test.ts — 직원용 기관 공개 정보 (2026-11-14 민감 항목 분리)
 *   - 이름·상태·삭제한 쪽·기능 토글만 옮기고 신청자 연락처·고유번호 등은 옮기지 않는다
 *   - 공개 항목이 그대로면 쓰지 않고, 기관 문서가 지워지면 함께 지운다
 *   - 이벤트가 뒤바뀐 순서로 와도 지금 기관 문서와 같아진다(2026-12-22)
 */
/** 문서 경로 → 내용. 트리거는 이벤트가 아니라 여기(지금 문서)를 읽어 쓴다 */
const mockStore = new Map<string, Record<string, unknown>>();
const mockSet = jest.fn((ref: { path: string }, v: Record<string, unknown>) => void mockStore.set(ref.path, v));
const mockDelete = jest.fn((ref: { path: string }) => void mockStore.delete(ref.path));
const mockRunTransaction = jest.fn(async (fn: (tx: unknown) => Promise<void>) =>
    fn({
        get: async (ref: { path: string }) => ({ exists: mockStore.has(ref.path), data: () => mockStore.get(ref.path) }),
        set: mockSet,
        delete: mockDelete,
    }),
);
jest.mock("firebase-admin/firestore", () => ({
    getFirestore: () => ({ doc: (path: string) => ({ path }), runTransaction: (fn: (tx: unknown) => Promise<void>) => mockRunTransaction(fn) }),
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
    const ORG = "organizations/org1";
    const PUB = "organizations/org1/public/info";
    const PUBLIC = { name: "테스트복지관", status: "approved", deletedBy: null, features: { googleDocsExport: true } };
    /** 기관 문서를 바꾸고, 그때 생기는 이벤트를 돌려준다(처리는 따로) */
    const write = (next: Record<string, unknown> | null) => {
        const before = snap(mockStore.get(ORG) ?? null);
        if (next) mockStore.set(ORG, next);
        else mockStore.delete(ORG);
        return { params: { orgId: "org1" }, data: { before, after: snap(next) } };
    };

    beforeEach(() => {
        jest.clearAllMocks();
        mockStore.clear();
    });

    it("새 기관·공개 항목 변경이면 public/info에 쓴다", async () => {
        await handler(write(FULL));
        expect(mockStore.get(PUB)).toEqual(PUBLIC);

        await handler(write({ ...FULL, status: "deleted", deletedBy: "admin" }));
        expect(mockStore.get(PUB)).toEqual({ ...PUBLIC, status: "deleted", deletedBy: "admin" });
    });

    it("공개 항목이 그대로면(연락처만 바뀌면) 읽지도 쓰지도 않는다", async () => {
        await handler(write(FULL));
        jest.clearAllMocks();
        await handler(write({ ...FULL, adminEmail: "new@test", phone: "02-1" }));
        expect(mockRunTransaction).not.toHaveBeenCalled();
        expect(mockSet).not.toHaveBeenCalled();
    });

    it("기관 문서가 지워지면 공개 정보도 지운다", async () => {
        await handler(write(FULL));
        await handler(write(null));
        expect(mockStore.has(PUB)).toBe(false);
    });

    it("접수 직후 승인된 기관 — 접수 이벤트가 승인 이벤트보다 늦게 처리돼도 '승인'으로 남는다", async () => {
        const received = write({ ...FULL, status: "pending" });
        const approved = write(FULL);
        await handler(approved);
        await handler(received);
        expect(mockStore.get(PUB)).toEqual(PUBLIC);
        // 두 번째는 이미 같아 쓰지 않는다
        expect(mockSet).toHaveBeenCalledTimes(1);
    });

    it("지워진 뒤 늦게 온 변경 이벤트가 공개 정보를 되살리지 않는다", async () => {
        const created = write(FULL);
        const removed = write(null);
        await handler(removed);
        await handler(created);
        expect(mockStore.has(PUB)).toBe(false);
        expect(mockSet).not.toHaveBeenCalled();
    });
});
