/**
 * 연습용 규정 자동 삭제 — 만든 지 30일이 지난 연습용 규정(practice: true)을 지운다.
 *
 * 매일 새벽 삭제 기관 파기 배치(purgeDeletedOrgsScheduled)가 이어서 부른다. 기관 수가 많지 않아 기관마다
 * 규정 컬렉션을 조회한다(컬렉션 그룹 색인을 따로 두지 않는다). 지운 사실은 접속기록에 '자동 처리'로 남긴다.
 */
import type { Firestore } from "firebase-admin/firestore";
import { writeChangeEntries } from "../audit/changeAudit";

export const PRACTICE_KEEP_DAYS = 30;

export async function purgeOldPracticeRegulations(db: Firestore, now = Date.now()): Promise<{ deleted: number }> {
    const cutoff = now - PRACTICE_KEEP_DAYS * 24 * 60 * 60 * 1000;
    const orgs = await db.collection("organizations").select().get();
    let deleted = 0;
    for (const org of orgs.docs) {
        const regs = await org.ref.collection("regulations").where("practice", "==", true).get();
        for (const r of regs.docs) {
            const created = (r.get("createdAt") as { toMillis?: () => number } | undefined)?.toMillis?.();
            if (typeof created !== "number" || created > cutoff) continue;
            await db.recursiveDelete(r.ref);
            deleted++;
            await writeChangeEntries([
                { organizationId: org.id, action: "regulation.delete", actorUid: "system", regId: r.id, regTitle: String(r.get("name") ?? ""), practice: true },
            ]);
        }
    }
    return { deleted };
}
