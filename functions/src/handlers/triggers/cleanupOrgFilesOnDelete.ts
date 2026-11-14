/**
 * cleanupOrgFilesOnDelete — 기관 문서가 지워지면 Storage의 그 기관 폴더(organizations/{orgId}/)도 지운다.
 *
 * 시스템관리자가 반려된 신청 기록을 [삭제]하면 화면은 Firestore 문서만 지운다(useOrgApplications.remove).
 * 그때 신청 때 올린 고유번호증 등 증빙서류가 Storage에 주인 없이 남아 있었다(2026-11-14 검토) — 개인정보
 * 처리방침의 '목적 달성 후 지체 없이 파기'에 어긋난다. 삭제 기관 30일 파기 배치(purgeOrganizationData)도
 * 같은 폴더를 지우므로 그 경우에는 한 번 더 지우는 셈이지만 deleteFiles는 없는 파일에 대해 아무것도 하지 않는다.
 */
import { onDocumentDeleted } from "firebase-functions/v2/firestore";
import { getStorage } from "firebase-admin/storage";
import { log } from "../../utils/helpers";

export const cleanupOrgFilesOnDelete = onDocumentDeleted(
    { document: "organizations/{orgId}", region: "asia-northeast3", memory: "256MiB" },
    async (event) => {
        const orgId = event.params.orgId;
        if (!orgId) return;
        try {
            await getStorage().bucket().deleteFiles({ prefix: `organizations/${orgId}/` });
            log("INFO", "cleanupOrgFilesOnDelete", "기관 파일 정리", { orgId });
        } catch (err) {
            log("ERROR", "cleanupOrgFilesOnDelete", "기관 파일 정리 실패", { orgId, error: (err as Error).message });
            throw err; // 재시도 설정이 없으면 기록만 남는다
        }
    },
);
