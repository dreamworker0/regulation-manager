/**
 * syncOrgPublicInfo — 기관 문서가 바뀌면 직원용 공개 정보(organizations/{orgId}/public/info)를 맞춘다.
 * 공개 항목(이름·상태·삭제한 쪽·기능 토글)이 그대로면 쓰지 않는다. 기관 문서가 지워지면 함께 지운다.
 * 무엇을 왜 나누는지는 services/organization/orgPublicInfo.ts 머리말.
 *
 * 이벤트에 담겨 온 내용은 '바뀌었는지' 볼 때만 쓰고, 쓸 내용은 그 순간의 기관 문서를 트랜잭션으로 다시 읽는다(2026-12-22).
 * 이벤트는 순서대로 온다는 보장이 없다 — 신청 직후 바로 승인된 기관 한 곳이, 늦게 처리된 '접수(pending)' 이벤트에 덮여
 * 승인 뒤에도 공개 정보가 'pending'으로 남아 있었다. 다시 읽으면 어느 이벤트가 마지막에 돌든 지금 상태가 된다.
 */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { getFirestore } from "firebase-admin/firestore";
import { log } from "../../utils/helpers";
import { ORG_PUBLIC_DOC, orgPublicInfo, samePublicInfo } from "../../services/organization/orgPublicInfo";

export const syncOrgPublicInfo = onDocumentWritten(
    { document: "organizations/{orgId}", region: "asia-northeast3", memory: "256MiB" },
    async (event) => {
        const orgId = event.params.orgId;
        const before = event.data?.before;
        const after = event.data?.after;
        // 공개 항목을 바꾸지 않은 이벤트는 읽지도 않는다 — 바꾼 이벤트가 따로 와서 맞춘다
        if (before?.exists && after?.exists && samePublicInfo(orgPublicInfo(before.data() ?? {}), orgPublicInfo(after.data() ?? {}))) return;

        const db = getFirestore();
        const orgRef = db.doc(`organizations/${orgId}`);
        const pubRef = db.doc(`organizations/${orgId}/public/${ORG_PUBLIC_DOC}`);
        try {
            await db.runTransaction(async (tx) => {
                const [org, pub] = await Promise.all([tx.get(orgRef), tx.get(pubRef)]);
                if (!org.exists) {
                    if (pub.exists) tx.delete(pubRef);
                    return;
                }
                const next = orgPublicInfo(org.data() ?? {});
                if (pub.exists && samePublicInfo(orgPublicInfo(pub.data() ?? {}), next)) return;
                tx.set(pubRef, next);
            });
        } catch (err) {
            log("ERROR", "syncOrgPublicInfo", "기관 공개 정보 갱신 실패", { orgId, error: (err as Error).message });
            throw err;
        }
    },
);
