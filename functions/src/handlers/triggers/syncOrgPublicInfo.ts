/**
 * syncOrgPublicInfo — 기관 문서가 바뀌면 직원용 공개 정보(organizations/{orgId}/public/info)를 맞춘다.
 * 공개 항목(이름·상태·삭제한 쪽·기능 토글)이 그대로면 쓰지 않는다. 기관 문서가 지워지면 함께 지운다.
 * 무엇을 왜 나누는지는 services/organization/orgPublicInfo.ts 머리말.
 */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { getFirestore } from "firebase-admin/firestore";
import { log } from "../../utils/helpers";
import { ORG_PUBLIC_DOC, orgPublicInfo, samePublicInfo } from "../../services/organization/orgPublicInfo";

export const syncOrgPublicInfo = onDocumentWritten(
    { document: "organizations/{orgId}", region: "asia-northeast3", memory: "256MiB" },
    async (event) => {
        const orgId = event.params.orgId;
        const ref = getFirestore().doc(`organizations/${orgId}/public/${ORG_PUBLIC_DOC}`);
        const after = event.data?.after;
        if (!after?.exists) {
            await ref.delete();
            return;
        }
        const next = orgPublicInfo(after.data() ?? {});
        const before = event.data?.before;
        if (before?.exists && samePublicInfo(orgPublicInfo(before.data() ?? {}), next)) return;
        try {
            await ref.set(next);
        } catch (err) {
            log("ERROR", "syncOrgPublicInfo", "기관 공개 정보 갱신 실패", { orgId, error: (err as Error).message });
            throw err;
        }
    },
);
