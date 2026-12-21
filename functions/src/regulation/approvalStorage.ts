/**
 * 승인 공문 저장 위치·정리(2026-12-21) — callable(approvalDocs.ts)과 나눠, 규정 삭제·새벽 정리 배치가
 * callable 묶음을 불러오지 않고 쓸 수 있게 한다.
 */
import { FieldValue } from "firebase-admin/firestore";
import { db, storage } from "../core/firebase";

/** 기관 전체 공문 용량 — 서버만 쓰는 문서(firestore.rules에 경로가 없어 막힌다) */
export const usageRef = (orgId: string) => db.doc(`organizations/${orgId}/approvalUsage/total`);
export const stagingPath = (uid: string, uploadId: string) => `approvalUploads/${uid}/${uploadId}`;
export const approvalPath = (orgId: string, regId: string, docId: string) => `organizations/${orgId}/approvals/${regId}/${docId}`;
export const docsCol = (orgId: string, regId: string) => db.collection(`organizations/${orgId}/regulations/${regId}/approvalDocs`);

/**
 * 규정을 지울 때(deleteRegulation) — 그 규정의 공문 파일과 기관 용량을 함께 정리한다. 정보 문서는 recursiveDelete가 지운다.
 */
export async function purgeRegulationApprovals(orgId: string, regId: string): Promise<void> {
    const docs = await docsCol(orgId, regId).get();
    if (docs.empty) return;
    const bytes = docs.docs.reduce((n, d) => n + Number(d.get("size") ?? 0), 0);
    await storage.bucket().deleteFiles({ prefix: `organizations/${orgId}/approvals/${regId}/` });
    await usageRef(orgId).set({ bytes: FieldValue.increment(-bytes), count: FieldValue.increment(-docs.size), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

/** 등록하지 않고 남은 임시 업로드(화면을 닫는 등) — 새벽 정리 배치가 하루 지난 것을 지운다 */
export async function purgeStaleApprovalUploads(now = Date.now()): Promise<{ deleted: number }> {
    const [files] = await storage.bucket().getFiles({ prefix: "approvalUploads/" });
    let deleted = 0;
    for (const f of files) {
        const created = Date.parse(String(f.metadata?.timeCreated ?? ""));
        if (Number.isFinite(created) && now - created > 24 * 3600 * 1000) {
            await f.delete({ ignoreNotFound: true }).catch(() => undefined);
            deleted++;
        }
    }
    return { deleted };
}
