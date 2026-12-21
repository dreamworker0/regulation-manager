/**
 * purgeDeletedOrgsScheduled — 매일 새벽 3시 30분(KST), 삭제 후 30일이 지난 기관을 파기한다.
 * 이어서 만든 지 30일이 지난 연습용 규정(purgeOldPracticeRegulations)과, 아무도 가리키지 않는 초안 리비전·
 * 실패한 확정 묶음(purgeStaleRegulationData), 하루 넘게 남은 승인 공문 임시 업로드(purgeStaleApprovalUploads)도 지운다.
 *
 * 대상: organizations.status == 'deleted' 이고 deletedAt이 30일 이상 지난 기관.
 * (시스템관리자의 기관 삭제와 기관관리자의 서비스 해지가 같은 모양이다.)
 * deletedAt이 없는 기관은 언제 지웠는지 알 수 없어 건너뛰고 경고만 남긴다 — 화면에서 복구 후 다시 삭제하면 기준일이 생긴다.
 *
 * 기관마다 따로 처리한다 — 한 곳이 실패해도 나머지는 진행하고, 실패한 곳은 다음 날 이어서 지운다(멱등).
 * retryCount 0: 삭제를 포함하므로 자동 재실행보다 다음 날 실행이 안전하다.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { getStorage } from "firebase-admin/storage";
import { db } from "../../core/firebase";
import { log, recordHeartbeat } from "../../utils/helpers";
import { isPurgeDue, purgeOrganizationData, type PurgeBucket } from "../../services/organization/purgeOrganizationData";
import { purgeOldPracticeRegulations } from "../../services/organization/purgePracticeRegulations";
import { purgeStaleRegulationData } from "../../services/organization/purgeStaleRegulationData";
import { purgeStaleApprovalUploads } from "../../regulation/approvalStorage";

export async function purgeDueOrganizations(bucket: PurgeBucket, now = Date.now()) {
    const snap = await db.collection("organizations").where("status", "==", "deleted").get();
    const purged: string[] = [];
    const failed: string[] = [];
    for (const org of snap.docs) {
        const deletedAt = org.get("deletedAt");
        if (!deletedAt) {
            log("WARNING", "purgeDeletedOrgs", "삭제 시각이 없어 건너뜀", { orgId: org.id });
            continue;
        }
        if (!isPurgeDue(deletedAt, now)) continue;
        try {
            const r = await purgeOrganizationData(org.id, bucket, db);
            purged.push(org.id);
            log("INFO", "purgeDeletedOrgs", "기관 데이터 파기 완료", { orgId: org.id, orgName: r.orgName, deleted: r.deleted });
        } catch (err) {
            failed.push(org.id);
            log("ERROR", "purgeDeletedOrgs", "기관 데이터 파기 실패 — 다음 실행에서 이어서 지운다", { orgId: org.id, error: (err as Error).message });
        }
    }
    return { candidates: snap.size, purged, failed };
}

export const purgeDeletedOrgsScheduled = onSchedule(
    { schedule: "30 3 * * *", timeZone: "Asia/Seoul", region: "asia-northeast3", retryCount: 0, memory: "512MiB", timeoutSeconds: 540 },
    async () => {
        const r = await purgeDueOrganizations(getStorage().bucket() as unknown as PurgeBucket);
        log("INFO", "purgeDeletedOrgs", "삭제 기관 파기 배치 끝", { candidates: r.candidates, purged: r.purged.length, failed: r.failed.length });
        // heartbeat는 본 작업(기관 파기)이 모두 성공했을 때만 남긴다 — 예전에는 finally에서 남겨 실패해도
        // 상태 점검에 '정상'으로 보였다(2026-11-14). 일부 기관 파기가 실패하면(failed) 남기지 않고 오류로 알린다 —
        // 그래야 헬스체크가 '오래 안 돈 작업'으로 잡는다(2026-11-15). 아래 부가 정리의 실패는 따로 기록한다.
        if (r.failed.length > 0) {
            log("ERROR", "purgeDeletedOrgs", "일부 기관 파기 실패 — heartbeat를 남기지 않음", { failed: r.failed });
        } else {
            await recordHeartbeat("orgPurge");
        }
        // 이어서: 만든 지 30일이 지난 연습용 규정 삭제
        try {
            const p = await purgeOldPracticeRegulations(db);
            log("INFO", "purgeDeletedOrgs", "연습용 규정 정리 끝", p);
        } catch (err) {
            log("ERROR", "purgeDeletedOrgs", "연습용 규정 정리 실패", { error: (err as Error).message });
        }
        // 이어서: 아무도 가리키지 않는 초안 리비전·실패한 확정 묶음 정리
        try {
            const s = await purgeStaleRegulationData(db);
            log("INFO", "purgeDeletedOrgs", "규정 저장소 찌꺼기 정리 끝", s);
        } catch (err) {
            log("ERROR", "purgeDeletedOrgs", "규정 저장소 찌꺼기 정리 실패", { error: (err as Error).message });
        }
        // 이어서: 등록하지 않고 하루 넘게 남은 승인 공문 임시 업로드(2026-12-21)
        try {
            const a = await purgeStaleApprovalUploads();
            log("INFO", "purgeDeletedOrgs", "승인 공문 임시 업로드 정리 끝", a);
        } catch (err) {
            log("ERROR", "purgeDeletedOrgs", "승인 공문 임시 업로드 정리 실패", { error: (err as Error).message });
        }
    },
);
