/**
 * purgePracticeRegulations.test.ts — 연습용 규정 30일 자동 삭제
 *   - 만든 지 30일이 지난 연습용 규정만 지운다(29일 것·만든 시각 없는 것은 남긴다)
 *   - 지운 사실을 접속기록에 '자동 처리'·연습으로 남긴다
 */
const mockWrite = jest.fn().mockResolvedValue(undefined);
jest.mock("../services/audit/changeAudit", () => ({ writeChangeEntries: (...a: unknown[]) => mockWrite(...a) }));

import { purgeOldPracticeRegulations, PRACTICE_KEEP_DAYS } from "../services/organization/purgePracticeRegulations";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 20);
const reg = (id: string, ageDays: number | null) => ({
    id,
    ref: { path: `organizations/org1/regulations/${id}` },
    get: (k: string) => (k === "createdAt" ? (ageDays === null ? undefined : { toMillis: () => NOW - ageDays * DAY }) : k === "name" ? "연습용 복무규정 (연습)" : undefined),
});

describe("purgeOldPracticeRegulations", () => {
    it("30일 지난 연습용 규정만 지우고 기록한다", async () => {
        const deleted: string[] = [];
        const regs = [reg("old", 31), reg("young", 29), reg("noDate", null)];
        const db = {
            collection: () => ({
                select: () => ({
                    get: async () => ({
                        docs: [{ id: "org1", ref: { collection: () => ({ where: (f: string, op: string, v: unknown) => ({ get: async () => ({ docs: f === "practice" && op === "==" && v === true ? regs : [] }) }) }) } }],
                    }),
                }),
            }),
            recursiveDelete: async (ref: { path: string }) => void deleted.push(ref.path),
        };
        expect(PRACTICE_KEEP_DAYS).toBe(30);
        const r = await purgeOldPracticeRegulations(db as never, NOW);
        expect(r).toEqual({ deleted: 1 });
        expect(deleted).toEqual(["organizations/org1/regulations/old"]);
        expect(mockWrite).toHaveBeenCalledWith([expect.objectContaining({ organizationId: "org1", action: "regulation.delete", actorUid: "system", regId: "old", practice: true })]);
    });
});
