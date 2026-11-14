/**
 * purgeOrganizationData — 삭제(해지)된 기관의 데이터를 실제로 파기한다 (차량운행일지에서 이식)
 *
 * 화면(기관 삭제·서비스 해지)과 처리방침 제8조는 "30일 안에는 복구할 수 있고, 그 뒤에는 파기한다"고
 * 약속한다. 상태만 'deleted'로 바꾸던 동안에는 규정·사용자 정보·신청 서류가 영구히 남았다.
 *
 * ## 지우는 것 (순서대로)
 * 1. 그 기관 사용자가 보낸 의견(feedbacks)과 첨부 사진(Storage feedbacks/{uid}/…)
 * 2. 소속 사용자 문서(users + private 하위 컬렉션) — setCustomClaims 트리거가 권한(클레임)을 비운다
 * 3. 신청 서류 사본(Storage organizations/{orgId}/)
 * 4. 마지막: 기관 문서와 하위 전부(규정·초안·개정 이력·정정·보기 캐시·로고·사전 등록 직원)
 *
 * ## 순서가 곧 안전장치다
 * - 기관 문서를 맨 마지막에 지운다. 중간에 끊겨도 기관 문서가 'deleted'로 남아 다음 실행이 이어서 지운다.
 *   전 과정이 멱등이다(이미 지운 것은 다시 조회돼도 0건).
 * - 단계마다 기관 상태를 다시 읽는다. 파기 도중 시스템관리자가 복구하면 그 자리에서 멈춘다.
 *
 * ## 지우지 않는 것
 * - 접속기록(auditLogs): 「개인정보의 안전성 확보조치 기준」상 1년 보관 — TTL로 자동 만료된다.
 *   이 파기 자체도 접속기록 1건(action: purge)으로 남긴다.
 * - Google 로그인 계정(Firebase Auth): 서비스 공용 계정이라 소속만 끊긴다(다른 기관에 다시 합류 가능).
 */
import { getFirestore, type Firestore, type Query } from "firebase-admin/firestore";
import { SYSTEM_ORG_ID, writeAuditEntry } from "../audit/writeAuditEntry";

/** 삭제 후 복구할 수 있는 기간 — 화면(OrgManagementPage RESTORE_DAYS)과 같은 값 */
export const PURGE_AFTER_DAYS = 30;

/** 한 번에 지우는 문서 수 — 배치 상한(500)보다 여유를 둔다 */
const DELETE_PAGE = 400;

export interface PurgeBucket {
    deleteFiles(options: { prefix: string }): Promise<unknown>;
    file(path: string): { delete(options: { ignoreNotFound: boolean }): Promise<unknown> };
}

export interface PurgeSummary {
    orgId: string;
    orgName: string;
    /** 종류별 지운 수 */
    deleted: Record<string, number>;
}

/** 삭제 상태가 아닌 기관은 파기하지 않는다 — 호출자 실수·파기 도중 복구에 대한 마지막 방어선 */
export class OrgNotRetiredError extends Error {
    constructor(orgId: string, status: unknown) {
        super(`기관 ${orgId}은(는) 삭제 상태가 아니라 파기하지 않는다 (status=${String(status)})`);
        this.name = "OrgNotRetiredError";
    }
}

/** 빈 값으로 where(==)를 돌리면 organizationId가 빈 문서를 통째로 지운다 */
function assertValidOrgId(orgId: unknown): asserts orgId is string {
    if (typeof orgId !== "string" || orgId.trim() === "" || orgId === SYSTEM_ORG_ID || orgId.includes("/")) {
        throw new Error(`파기할 기관 ID가 올바르지 않다: ${JSON.stringify(orgId)}`);
    }
}

async function deleteByQuery(db: Firestore, query: Query, each?: (data: FirebaseFirestore.DocumentData) => Promise<void>): Promise<number> {
    let total = 0;
    for (;;) {
        const snap = await query.limit(DELETE_PAGE).get();
        if (snap.empty) return total;
        if (each) for (const d of snap.docs) await each(d.data());
        const batch = db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        total += snap.size;
    }
}

/** 삭제 시각이 기준일(30일)을 넘겼는가 */
export function isPurgeDue(deletedAt: unknown, now = Date.now()): boolean {
    const ms = (deletedAt as { toMillis?: () => number } | null)?.toMillis?.();
    return typeof ms === "number" && now - ms >= PURGE_AFTER_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * 기관 하나의 데이터를 파기한다. 기관 문서가 'deleted'일 때만 진행한다.
 * 30일 유예 판정은 호출자(purgeDeletedOrgsScheduled)의 몫이다.
 */
export async function purgeOrganizationData(orgId: string, bucket: PurgeBucket, db: Firestore = getFirestore()): Promise<PurgeSummary> {
    assertValidOrgId(orgId);
    const orgRef = db.collection("organizations").doc(orgId);
    const first = await orgRef.get();
    if (!first.exists) return { orgId, orgName: "", deleted: {} }; // 이미 끝까지 지워졌다
    const orgName = String(first.get("name") ?? "");

    const guard = async () => {
        const status = (await orgRef.get()).get("status");
        if (status !== "deleted") throw new OrgNotRetiredError(orgId, status);
    };
    await guard();

    const deleted: Record<string, number> = {};
    const add = (key: string, n: number) => (deleted[key] = (deleted[key] ?? 0) + n);

    // 1. 의견 + 첨부 사진 — 경로는 작성자 본인 폴더의 파일만 지운다(규칙이 쓰기 때 보장하지만 한 번 더)
    await guard();
    add(
        "feedbacks",
        await deleteByQuery(db, db.collection("feedbacks").where("organizationId", "==", orgId), async (f) => {
            const prefix = `feedbacks/${String(f.authorUid ?? "")}/`;
            const paths = Array.isArray(f.imagePaths) ? f.imagePaths : [];
            for (const p of paths) {
                if (f.authorUid && typeof p === "string" && p.startsWith(prefix) && !p.slice(prefix.length).includes("/")) {
                    await bucket.file(p).delete({ ignoreNotFound: true });
                    add("feedbackImages", 1);
                }
            }
        }),
    );

    // 2. 소속 사용자 — private 하위 컬렉션까지
    await guard();
    const subjectUids: string[] = [];
    for (;;) {
        const snap = await db.collection("users").where("organizationId", "==", orgId).limit(DELETE_PAGE).get();
        if (snap.empty) break;
        for (const u of snap.docs) {
            await db.recursiveDelete(u.ref);
            subjectUids.push(u.id);
        }
        add("users", snap.size);
    }

    // 3. 신청 서류 사본
    await guard();
    await bucket.deleteFiles({ prefix: `organizations/${orgId}/` });

    // 4. 마지막: 기관 문서와 하위 컬렉션 전부(규정 본문·이력 포함). 문서 delete는 하위를 남기므로 recursiveDelete.
    await guard();
    const regulations = (await orgRef.collection("regulations").count().get()).data().count;
    add("regulations", regulations);
    await db.recursiveDelete(orgRef);
    add("organizations", 1);

    // 파기 기록 — 기관 문서가 사라져도 무엇을 언제 지웠는지 1년 남는다(내용은 남기지 않는다)
    await writeAuditEntry({
        docId: `purge_${orgId}`,
        organizationId: orgId,
        action: "purge",
        targetType: "organization",
        targetId: orgId,
        targetName: orgName,
        actorUid: "system",
        subjectUids,
        recordCount: Object.values(deleted).reduce((a, b) => a + b, 0),
    });

    return { orgId, orgName, deleted };
}
