/**
 * purgeStaleRegulationData.test.ts — 아무도 가리키지 않는 초안 리비전·실패한 커밋 정리 (2026-11-14)
 *   - 하루 지난 superseded·pending 리비전과 PREPARING·FAILED 커밋만 지운다
 *   - 규정 문서가 가리키는 리비전·커밋, active 리비전, 하루 안 된 실패 커밋은 남긴다
 *   - 한 번에 지우는 개수 상한을 넘으면 멈추고 more: true
 */
import { purgeStaleRegulationData, MAX_DELETES, STALE_HOURS } from "../services/organization/purgeStaleRegulationData";

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 14);
const ts = (agoHours: number) => ({ toMillis: () => NOW - agoHours * HOUR });

type Doc = { id: string; ref: { path: string }; get: (k: string) => unknown };
const doc = (path: string, fields: Record<string, unknown>): Doc => ({ id: path.split("/").pop()!, ref: { path }, get: (k) => fields[k] });

function fakeDb(revs: Doc[], commits: Doc[], reg = { draftRevId: "rev-current", headCommitId: "C-head" }) {
    const deleted: string[] = [];
    const queries: string[] = [];
    const regDoc = {
        id: "reg1",
        get: (k: string) => (reg as Record<string, unknown>)[k],
        ref: {
            collection: (name: string) => ({
                where: (f: string, op: string, v: unknown) => ({
                    get: async () => {
                        queries.push(`${name}.${f} ${op}`);
                        if (name === "draftRevisions") {
                            const cut = (v as Date).getTime();
                            return { docs: revs.filter((r) => ((r.get("createdAt") as { toMillis(): number }).toMillis()) < cut) };
                        }
                        return { docs: commits.filter((c) => (v as string[]).includes(c.get("status") as string)) };
                    },
                }),
            }),
        },
    };
    const db = {
        collection: () => ({
            select: () => ({
                get: async () => ({
                    docs: [{ id: "org1", ref: { collection: () => ({ select: () => ({ get: async () => ({ docs: [regDoc] }) }) }) } }],
                }),
            }),
        }),
        recursiveDelete: async (ref: { path: string }) => void deleted.push(ref.path),
    };
    return { db: db as never, deleted, queries };
}

const R = (id: string, state: string, ageH: number) => doc(`r/draftRevisions/${id}`, { state, createdAt: ts(ageH) });
const C = (id: string, status: string, ageH: number) => doc(`r/commits/${id}`, { status, createdAt: ts(ageH) });

describe("purgeStaleRegulationData", () => {
    it("하루 지난 superseded·pending 리비전과 PREPARING·FAILED 커밋만 지운다", async () => {
        expect(STALE_HOURS).toBe(24);
        const { db, deleted, queries } = fakeDb(
            [R("old-sup", "superseded", 30), R("old-pend", "pending", 48), R("new-sup", "superseded", 2), R("old-active", "active", 100), R("rev-current", "pending", 100)],
            [C("C-fail", "FAILED", 30), C("C-prep", "PREPARING", 72), C("C-fail-new", "FAILED", 3), C("C-head", "PREPARING", 72)],
        );
        const r = await purgeStaleRegulationData(db, NOW);
        expect(r).toEqual({ revisions: 2, commits: 2, more: false });
        expect(deleted).toEqual(["r/draftRevisions/old-sup", "r/draftRevisions/old-pend", "r/commits/C-fail", "r/commits/C-prep"]);
        // 확정된 커밋은 조회 자체를 하지 않는다
        expect(queries).toContain("commits.status in");
    });

    it(`한 번에 ${MAX_DELETES}개까지만 지우고 나머지는 다음 실행으로 넘긴다`, async () => {
        const many = Array.from({ length: MAX_DELETES + 5 }, (_, i) => R(`s${i}`, "superseded", 30));
        const { db, deleted } = fakeDb(many, [C("C-fail", "FAILED", 30)]);
        const r = await purgeStaleRegulationData(db, NOW);
        expect(r).toEqual({ revisions: MAX_DELETES, commits: 0, more: true });
        expect(deleted).toHaveLength(MAX_DELETES);
    });
});
