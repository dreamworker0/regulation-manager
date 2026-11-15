/**
 * 규정 저장소 찌꺼기 정리 — 아무도 가리키지 않는 초안 리비전과 확정에 실패한 커밋 묶음을 지운다(2026-11-14 검토).
 *
 * 초안을 저장할 때마다 전체 사본을 새 리비전으로 쓰고 포인터만 바꾼다(store.ts). 그래서
 *  - 이전 리비전(state: superseded)이 저장 횟수만큼 쌓이고
 *  - 경쟁에서 진 요청이 써 둔 리비전(state: pending)은 고아로 남는다.
 * 확정도 본문을 PREPARING으로 먼저 쓰므로, 검증·트랜잭션이 실패하면 FAILED(또는 중단 시 PREPARING) 커밋과
 * 그 묶음이 남는다. 화면·서버 어디서도 이것들을 읽지 않는다(현재 초안 draftRevId, COMMITTED 커밋만 읽음).
 *
 * 안전장치: 만든 지 STALE_HOURS가 지난 것만, 그리고 규정 문서가 지금 가리키는 리비전·커밋은 상태와 관계없이 남긴다.
 * 매일 새벽 삭제 기관 파기 배치(purgeDeletedOrgsScheduled)가 이어서 부른다 — 예약 작업을 늘리지 않는다
 * (Cloud Scheduler는 작업 3개까지 무료). 기관·규정마다 조회해 컬렉션 그룹 색인이 필요 없다.
 * 한 번에 MAX_DELETES개까지만 지우고 나머지는 다음 날 이어서 지운다(밀린 것이 많아도 시간 제한에 걸리지 않게).
 */
import { mapLimit } from "../../utils/concurrency";
import type { Firestore } from "firebase-admin/firestore";

export const STALE_HOURS = 24;
export const MAX_DELETES = 400;

const millis = (v: unknown): number | null => {
    const f = (v as { toMillis?: () => number } | undefined)?.toMillis;
    return typeof f === "function" ? f.call(v) : null;
};

/** 규정 동시 처리 수 */
const STALE_CONCURRENCY = 6;

export async function purgeStaleRegulationData(
    db: Firestore,
    now = Date.now(),
): Promise<{ revisions: number; commits: number; more: boolean }> {
    const cutoff = now - STALE_HOURS * 60 * 60 * 1000;
    const old = (v: unknown) => {
        const t = millis(v);
        return t !== null && t < cutoff;
    };
    let revisions = 0;
    let commits = 0;
    const budgetLeft = () => revisions + commits < MAX_DELETES;

    // 규정은 몇 개씩 동시에 훑는다(기관·규정이 많으면 차례대로는 함수 제한 시간에 걸렸다, 2026-11-15).
    // 지우는 수 상한(MAX_DELETES)은 함께 센다 — 동시에 도는 만큼 한도를 조금 넘을 수 있지만 다음 날 이어서 지운다
    let more = false;
    const orgs = await db.collection("organizations").select().get();
    for (const org of orgs.docs) {
        if (!budgetLeft()) return { revisions, commits, more: true };
        const regs = await org.ref.collection("regulations").select("draftRevId", "headCommitId").get();
        await mapLimit(regs.docs, STALE_CONCURRENCY, async (reg) => {
            if (!budgetLeft()) {
                more = true;
                return;
            }
            const draftRevId = reg.get("draftRevId");
            const headCommitId = reg.get("headCommitId");

            const revs = await reg.ref.collection("draftRevisions").where("createdAt", "<", new Date(cutoff)).get();
            for (const r of revs.docs) {
                if (!budgetLeft()) {
                    more = true;
                    return;
                }
                if (r.id === draftRevId || r.get("state") === "active") continue;
                await db.recursiveDelete(r.ref); // 묶음(chunks)까지
                revisions++;
            }

            const failed = await reg.ref.collection("commits").where("status", "in", ["PREPARING", "FAILED"]).get();
            for (const c of failed.docs) {
                if (!budgetLeft()) {
                    more = true;
                    return;
                }
                if (c.id === headCommitId || !old(c.get("createdAt"))) continue;
                await db.recursiveDelete(c.ref); // snapshotChunks·changeChunks까지
                commits++;
            }
        });
        if (more) return { revisions, commits, more: true };
    }
    return { revisions, commits, more: false };
}
