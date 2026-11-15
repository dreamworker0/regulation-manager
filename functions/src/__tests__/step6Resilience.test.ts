/**
 * 법제처 응답·캐시·대시보드 집계 보강(2026-11-15)
 *  - 법제처가 점검 중 HTTP 200으로 엉뚱한 XML을 주면 '찾지 못함'이 아니라 오류(캐시하지 않음)
 *  - 같은 키를 동시에 물으면 법제처에는 한 번만, 깨진 캐시 값은 다시 읽는다
 *  - 활성 규정 수에서 삭제 중 규정·삭제된 기관 규정을 뺀다
 */
const mockSnapGet = jest.fn();
const mockSet = jest.fn().mockResolvedValue(undefined);
jest.mock("../core/firebase", () => ({ db: { collection: () => ({ doc: () => ({ get: mockSnapGet, set: mockSet }) }) } }));

import { LawApiError, searchLaw } from "../law/lawApi";
import { cached } from "../law/lawCache";
import { computeDashboardStats } from "../services/superAdmin/dashboardStats";

const fetcher = (body: string) => async () => ({ status: 200, text: async () => body });

describe("searchLaw — 비정상 응답", () => {
    it("<LawSearch>가 없는 200 응답은 오류(부정 캐시 방지)", async () => {
        await expect(searchLaw("근로기준법", "oc", fetcher("<Error><msg>점검 중</msg></Error>"))).rejects.toBeInstanceOf(LawApiError);
    });
    it("정상 검색 결과에 없으면 null", async () => {
        await expect(searchLaw("없는법", "oc", fetcher("<LawSearch><totalCnt>0</totalCnt></LawSearch>"))).resolves.toBeNull();
    });
});

describe("cached — 동시 요청 공유·깨진 값", () => {
    beforeEach(() => {
        mockSnapGet.mockReset();
        mockSet.mockClear();
    });
    it("같은 키를 동시에 물으면 한 번만 불러온다", async () => {
        mockSnapGet.mockResolvedValue({ exists: false, get: () => undefined });
        const load = jest.fn(async () => ({ v: 1 }));
        const [a, b] = await Promise.all([cached("k-dup", load), cached("k-dup", load)]);
        expect(load).toHaveBeenCalledTimes(1);
        expect(a).toEqual(b);
    });
    it("저장된 값이 깨졌으면 예외 대신 다시 불러온다", async () => {
        mockSnapGet.mockResolvedValue({ exists: true, get: (k: string) => (k === "expiresAt" ? { toMillis: () => Date.now() + 60_000 } : "{깨짐") });
        const load = jest.fn(async () => "새 값");
        await expect(cached("k-broken", load)).resolves.toBe("새 값");
        expect(load).toHaveBeenCalledTimes(1);
    });
});

describe("computeDashboardStats — 활성 규정", () => {
    it("삭제 중 규정·삭제된 기관 규정은 활성 수에 넣지 않는다", () => {
        const s = computeDashboardStats({
            now: Date.now(),
            orgs: [
                { id: "o1", name: "가", status: "approved", createdAt: null, approvedAt: null },
                { id: "o2", name: "나", status: "deleted", createdAt: null, approvedAt: null },
            ],
            users: [],
            regulations: [
                { orgId: "o1", status: "active", createdAt: null },
                { orgId: "o1", status: "deleting", createdAt: null },
                { orgId: "o2", status: "active", createdAt: null },
                { orgId: "o1", status: "archived", createdAt: null },
            ],
            commits: [],
        });
        expect(s.overview.regulations).toEqual({ active: 1, archived: 1, abolished: 0 });
        expect(s.orgTable.find((o) => o.id === "o1")?.regulations).toBe(1);
    });
});
