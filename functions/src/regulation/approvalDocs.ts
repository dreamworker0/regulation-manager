/**
 * 승인 공문 보관함(2026-12-21, 원본 명세에 없음) — 규정마다 법인·지자체 승인 공문 파일을 올려 두고 보고 지운다.
 * 한도·입력 검사는 shared/regulation/approvalDocs(웹과 같은 함수).
 *
 * 흐름:
 *  1. 화면이 파일을 Storage `approvalUploads/{uid}/{uploadId}`(본인 폴더, 보안 규칙이 크기·형식을 1차로 막음)에 올린다.
 *  2. registerApprovalDoc — 권한·기능 토글을 확인하고, 파일 앞부분으로 실제 형식(PDF·JPG·PNG)을 다시 본 뒤
 *     `organizations/{orgId}/approvals/{regId}/{docId}`로 옮기고 정보 문서(approvalDocs)를 쓴다. 기관 용량은 트랜잭션으로 센다.
 *  3. getApprovalDocUrl — 5분짜리 서명 URL로만 보여 준다(Storage 규칙은 이 폴더를 아무에게도 열지 않는다).
 *  4. deleteApprovalDoc — 기관관리자 또는 올린 사람.
 *
 * 권한: 기관관리자와 그 규정의 편집 담당자(사용자 문서로 최신 역할 재확인). 공문에는 서명·담당자 이름이 들어 있을 수 있어
 * 일반 직원에게는 열지 않는다. 보관·폐지된 규정에도 올릴 수 있다(폐지 승인 공문도 보관 대상). 연습용 규정은 막는다.
 * 기관 폴더(organizations/{orgId}/) 아래라 기관 파기(purgeOrganizationData·cleanupOrgFilesOnDelete) 때 함께 지워진다.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { randomUUID } from "crypto";
import { db, storage } from "../core/firebase";
import { wrapCallableHandler, log } from "../utils/helpers";
import { writeChangeEntries } from "../services/audit/changeAudit";
import { actorOf, requireActiveMember, requireOrgMember, type Actor } from "./access";
import { getRegulation } from "./store";
import { OPTS, str, target } from "./callableCommon";
import { approvalPath, docsCol, stagingPath, usageRef } from "./approvalStorage";
import type { RegulationDoc } from "./types";
import { APPROVAL_FEATURE, APPROVAL_LIMITS, formatBytes, sniffApprovalType, validateApprovalMeta } from "../../../shared/regulation";

const RL = { rateLimitKey: "approvalDoc" as const };
const SIGNED_URL_TTL_MS = 5 * 60 * 1000;
const UPLOAD_ID = /^[A-Za-z0-9_-]{8,64}$/;
const DOC_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** 기관 토글·규정 상태·권한(기관관리자 또는 이 규정 편집자) — 세 함수가 같은 문을 지난다 */
async function approvalContext(request: CallableRequest<unknown>): Promise<{ actor: Actor; orgId: string; regId: string; reg: RegulationDoc }> {
    const actor = actorOf(request);
    const { orgId, regId } = target(request.data);
    requireOrgMember(actor, orgId);
    await requireActiveMember(actor, orgId);
    const org = await db.doc(`organizations/${orgId}`).get();
    if (org.get(`features.${APPROVAL_FEATURE}`) !== true) {
        throw new HttpsError("failed-precondition", "승인 공문 보관함이 꺼져 있습니다. 기관관리자가 설정 › 기능 사용에서 켤 수 있습니다.");
    }
    const { reg } = await getRegulation(orgId, regId);
    if (reg.status === "deleting") throw new HttpsError("failed-precondition", "삭제 중인 규정입니다. 새로고침해 주세요.");
    if (reg.practice) throw new HttpsError("failed-precondition", "연습용 규정에는 승인 공문을 둘 수 없습니다.");
    if (actor.role !== "admin" && !(reg.editorUids ?? []).includes(actor.uid)) {
        throw new HttpsError("permission-denied", "승인 공문은 기관관리자와 이 규정의 편집 담당자만 볼 수 있습니다.");
    }
    return { actor, orgId, regId, reg };
}

async function deleteQuietly(path: string) {
    try {
        await storage.bucket().file(path).delete({ ignoreNotFound: true });
    } catch (err) {
        log("WARNING", "approvalDocs", "파일을 지우지 못했습니다", { path, error: (err as Error).message });
    }
}

export const registerApprovalDoc = onCall(
    OPTS,
    wrapCallableHandler("registerApprovalDoc", RL, async (request: CallableRequest<Record<string, unknown>>) => {
        const { actor, orgId, regId, reg } = await approvalContext(request);
        const uploadId = str(request.data?.uploadId, "uploadId");
        if (!UPLOAD_ID.test(uploadId)) throw new HttpsError("invalid-argument", "올린 파일을 찾을 수 없습니다.");
        const meta = validateApprovalMeta((request.data?.meta ?? {}) as Record<string, unknown>);
        if (!meta.ok) throw new HttpsError("invalid-argument", meta.error);

        const staging = storage.bucket().file(stagingPath(actor.uid, uploadId));
        const [exists] = await staging.exists();
        if (!exists) throw new HttpsError("not-found", "올린 파일을 찾을 수 없습니다. 다시 올려 주세요.");
        try {
            const [md] = await staging.getMetadata();
            const size = Number(md.size ?? 0);
            if (!size) throw new HttpsError("invalid-argument", "빈 파일입니다.");
            if (size > APPROVAL_LIMITS.fileBytes) throw new HttpsError("invalid-argument", `파일이 너무 큽니다(${formatBytes(size)}). ${formatBytes(APPROVAL_LIMITS.fileBytes)}까지 올릴 수 있습니다.`);
            const [head] = await staging.download({ start: 0, end: 7 });
            const type = sniffApprovalType(new Uint8Array(head));
            if (!type) throw new HttpsError("invalid-argument", "PDF·JPG·PNG 파일만 올릴 수 있습니다.");

            // 판을 골랐으면 실제 확정본인지 — 판 이름(v1.2)과 시행일을 함께 적어 둔다(판이 늘어도 목록에서 바로 보이게)
            let version: { version: string; effective: string } | null = null;
            if (meta.value.commitId) {
                const c = await db.doc(`organizations/${orgId}/regulations/${regId}/commits/${meta.value.commitId}`).get();
                if (!c.exists || c.get("status") !== "COMMITTED") throw new HttpsError("invalid-argument", "고른 판을 찾을 수 없습니다. 다시 골라 주세요.");
                version = { version: String(c.get("version") ?? ""), effective: String(c.get("effective") ?? "") };
            }
            const count = (await docsCol(orgId, regId).count().get()).data().count;
            if (count >= APPROVAL_LIMITS.perRegulation) throw new HttpsError("resource-exhausted", `한 규정에는 공문을 ${APPROVAL_LIMITS.perRegulation}개까지 둘 수 있습니다. 필요 없는 공문을 지운 뒤 올려 주세요.`);

            const docId = randomUUID().replace(/-/g, "");
            const finalPath = approvalPath(orgId, regId, docId);
            await staging.move(finalPath);
            const final = storage.bucket().file(finalPath);
            await final.setMetadata({ contentType: type, metadata: { orgId, regId, uploadedBy: actor.uid } });
            try {
                await db.runTransaction(async (tx) => {
                    const u = await tx.get(usageRef(orgId));
                    const used = Number(u.get("bytes") ?? 0);
                    if (used + size > APPROVAL_LIMITS.orgBytes) {
                        throw new HttpsError(
                            "resource-exhausted",
                            `기관의 공문 보관 용량(${formatBytes(APPROVAL_LIMITS.orgBytes)})을 넘습니다. 지금 ${formatBytes(used)} 사용 중입니다. 필요 없는 공문을 지운 뒤 올려 주세요.`,
                        );
                    }
                    tx.set(usageRef(orgId), { bytes: FieldValue.increment(size), count: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
                    tx.create(docsCol(orgId, regId).doc(docId), {
                        issuer: meta.value.issuer,
                        docNumber: meta.value.docNumber,
                        approvedOn: meta.value.approvedOn,
                        commitId: meta.value.commitId,
                        version,
                        memo: meta.value.memo,
                        fileName: meta.value.fileName,
                        contentType: type,
                        size,
                        storagePath: finalPath,
                        uploadedBy: { uid: actor.uid, name: actor.name },
                        createdAt: FieldValue.serverTimestamp(),
                    });
                });
            } catch (err) {
                await deleteQuietly(finalPath);
                throw err;
            }
            await writeChangeEntries([{ organizationId: orgId, action: "regulation.approvalDoc.add", actorUid: actor.uid, regId, regTitle: reg.name, targetName: meta.value.issuer }]);
            return { docId };
        } finally {
            // 옮겼으면 이미 없다 — 검사에서 걸렸으면 임시 파일을 남기지 않는다
            await deleteQuietly(stagingPath(actor.uid, uploadId));
        }
    }),
);

export const getApprovalDocUrl = onCall(
    OPTS,
    wrapCallableHandler("getApprovalDocUrl", RL, async (request: CallableRequest<Record<string, unknown>>) => {
        const { actor, orgId, regId, reg } = await approvalContext(request);
        const docId = str(request.data?.docId, "docId");
        if (!DOC_ID.test(docId)) throw new HttpsError("invalid-argument", "공문을 찾을 수 없습니다.");
        const snap = await docsCol(orgId, regId).doc(docId).get();
        if (!snap.exists) throw new HttpsError("not-found", "공문을 찾을 수 없습니다.");
        const path = approvalPath(orgId, regId, docId);
        const file = storage.bucket().file(path);
        const [exists] = await file.exists();
        if (!exists) throw new HttpsError("not-found", "공문 파일이 없습니다. 운영자에게 알려 주세요.");
        const fileName = String(snap.get("fileName") ?? "공문");
        const download = request.data?.download === true;
        let url: string;
        if (process.env.FUNCTIONS_EMULATOR === "true") {
            // 에뮬레이터는 서명 키가 없다 — 다운로드 토큰 주소로 대신한다(운영에서는 쓰지 않는다)
            const token = randomUUID();
            await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } });
            const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? "127.0.0.1:9199";
            url = `http://${host}/v0/b/${storage.bucket().name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
        } else {
            [url] = await file.getSignedUrl({
                action: "read",
                expires: Date.now() + SIGNED_URL_TTL_MS,
                responseDisposition: `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
            });
        }
        await writeChangeEntries([{ organizationId: orgId, action: "regulation.approvalDoc.view", actorUid: actor.uid, regId, regTitle: reg.name, targetName: String(snap.get("issuer") ?? "") }]);
        return { url };
    }),
);

export const deleteApprovalDoc = onCall(
    OPTS,
    wrapCallableHandler("deleteApprovalDoc", RL, async (request: CallableRequest<Record<string, unknown>>) => {
        const { actor, orgId, regId, reg } = await approvalContext(request);
        const docId = str(request.data?.docId, "docId");
        if (!DOC_ID.test(docId)) throw new HttpsError("invalid-argument", "공문을 찾을 수 없습니다.");
        const ref = docsCol(orgId, regId).doc(docId);
        const issuer = await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists) throw new HttpsError("not-found", "공문을 찾을 수 없습니다. 이미 지워졌을 수 있습니다.");
            if (actor.role !== "admin" && snap.get("uploadedBy.uid") !== actor.uid) {
                throw new HttpsError("permission-denied", "공문은 기관관리자나 올린 사람만 지울 수 있습니다.");
            }
            const size = Number(snap.get("size") ?? 0);
            tx.delete(ref);
            tx.set(usageRef(orgId), { bytes: FieldValue.increment(-size), count: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
            return String(snap.get("issuer") ?? "");
        });
        await deleteQuietly(approvalPath(orgId, regId, docId));
        await writeChangeEntries([{ organizationId: orgId, action: "regulation.approvalDoc.delete", actorUid: actor.uid, regId, regTitle: reg.name, targetName: issuer }]);
        return { ok: true };
    }),
);
