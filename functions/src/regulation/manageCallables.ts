/**
 * 규정 callable — 규정 만들기·설정·편집자·열람자·보관·삭제 (기관관리자, 연습 규정은 본인).
 * 2026-11-15 callables.ts에서 나눴다(동작은 그대로). 공통 규칙은 callables.ts 머리 주석 참고.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { randomUUID } from "crypto";
import { db } from "../core/firebase";
import { wrapCallableHandler } from "../utils/helpers";
import { auditExpiresAt } from "../services/audit/writeAuditEntry";
import { writeChangeEntries } from "../services/audit/changeAudit";
import { actorOf, requireActiveMember, requireOrgAdmin, requireOrgMember, type Actor } from "./access";
import { regRef } from "./store";
import { purgeRegulationApprovals } from "./approvalStorage";
import { encodeChunks } from "./chunks";
import type { RegulationDoc } from "./types";
import { validateRegulationName, hashArticles, type Article } from "../../../shared/regulation";
import { WRITE, OPTS, stamp, throwOpError, rejectPractice, str, type RegTarget, target } from "./callableCommon";

// ───────────────────────── 규정 만들기·설정·편집자 (기관관리자) ─────────────────────────

export const createRegulation = onCall(
    OPTS,
    wrapCallableHandler("createRegulation", WRITE, async (request: CallableRequest<{ orgId: string; name: string }>) => {
        const actor = actorOf(request);
        const orgId = str(request.data?.orgId, "orgId");
        await requireOrgAdmin(actor, orgId);
        const name = validateRegulationName(request.data?.name);
        if (!name.ok) throwOpError(name.error);
        const ref = await insertRegulation(orgId, name.name, actor);
        await writeChangeEntries([{ organizationId: orgId, action: "regulation.create", actorUid: actor.uid, regId: ref.id, regTitle: name.name }]);
        return { regId: ref.id };
    }),
);

/** 빈 초안을 가진 규정 문서를 만든다. extra는 연습용 규정 표시·권한처럼 기본값을 덮어쓸 필드 */
async function insertRegulation(orgId: string, regName: string, actor: Actor, extra: Partial<RegulationDoc> = {}, docId?: string) {
        const col = db.collection(`organizations/${orgId}/regulations`);
        const ref = docId ? col.doc(docId) : col.doc();
        const revRef = ref.collection("draftRevisions").doc();
        const emptyHash = await hashArticles([]);
        const count = (await db.collection(`organizations/${orgId}/regulations`).count().get()).data().count;
        const batch = db.batch();
        batch.set(revRef, {
            state: "active",
            hash: emptyHash,
            count: 0,
            chunkCount: 1,
            byteSize: 2,
            reason: "init",
            createdAt: FieldValue.serverTimestamp(),
            createdBy: stamp(actor),
        });
        batch.set(revRef.collection("chunks").doc("0000"), encodeChunks<Article>([])[0]!);
        // create — 같은 ID가 이미 있으면 통째로 실패한다(연습용 규정의 고정 ID로 중복 생성을 막는다)
        batch.create(ref, {
            orgId,
            name: regName,
            nameRevision: 0,
            status: "active",
            editorUids: [],
            editorsRevision: 0,
            sortOrder: count,
            draftRevId: revRef.id,
            draftHash: emptyHash,
            draftCount: 0,
            contentBytes: 2,
            headCommitId: null,
            headSequence: 0,
            headEffective: null,
            headSnapshotHash: null,
            baselineDone: false,
            correctionSeq: 0,
            historyVersion: 0,
            restoredFrom: null,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: stamp(actor),
            ...extra,
        });
        await batch.commit();
        return ref;
}

export const PRACTICE_NAME = "연습용 복무규정 (연습)";

/**
 * 연습용 규정 만들기 — 기관의 활성 사용자 누구나(직원 포함). 한 사람에 하나: 이미 있으면 그것을 돌려준다.
 * 만든 사람이 편집자·열람자이고 공개 범위는 'restricted'라 다른 직원에게는 보이지 않는다(기관관리자는 본다).
 * 확정해도 지울 수 있고(deleteRegulation), 30일 뒤 매일 새벽 배치가 지운다(purgeDeletedOrgsScheduled).
 */
export const createPracticeRegulation = onCall(
    OPTS,
    wrapCallableHandler("createPracticeRegulation", WRITE, async (request: CallableRequest<{ orgId: string }>) => {
        const actor = actorOf(request);
        const orgId = str(request.data?.orgId, "orgId");
        requireOrgMember(actor, orgId);
        await requireActiveMember(actor, orgId);
        // 2026-11-14 전에는 무작위 ID로 만들었으므로 먼저 찾아본다
        const mine = await db.collection(`organizations/${orgId}/regulations`).where("practiceOwnerUid", "==", actor.uid).limit(1).get();
        if (!mine.empty) {
            // 떠났다가 다시 합류해 편집자·열람자 목록에서 빠져 있으면 본인을 되돌린다 — 본인 연습판이 잠기지 않게(2026-11-15)
            const doc = mine.docs[0]!;
            const eds = (doc.get("editorUids") as string[] | undefined) ?? [];
            const vws = (doc.get("viewerUids") as string[] | undefined) ?? [];
            if (doc.get("status") !== "deleting" && (!eds.includes(actor.uid) || !vws.includes(actor.uid))) {
                await doc.ref.update({
                    editorUids: FieldValue.arrayUnion(actor.uid),
                    editorsRevision: FieldValue.increment(1),
                    viewerUids: FieldValue.arrayUnion(actor.uid),
                    viewersRevision: FieldValue.increment(1),
                });
            }
            return { regId: doc.id, existing: true };
        }
        // 고정 ID(practice_{uid}) — 버튼을 두 번 눌러 요청이 겹쳐도 하나만 생긴다
        const practiceId = `practice_${actor.uid}`;
        let ref;
        try {
            ref = await insertRegulation(orgId, PRACTICE_NAME, actor, {
                practice: true,
                practiceOwnerUid: actor.uid,
                editorUids: [actor.uid],
                visibility: "restricted",
                viewerUids: [actor.uid],
            }, practiceId);
        } catch (err) {
            const code = (err as { code?: unknown }).code;
            if (code === 6 || code === "already-exists") return { regId: practiceId, existing: true };
            throw err;
        }
        await writeChangeEntries([{ organizationId: orgId, action: "regulation.create", actorUid: actor.uid, regId: ref.id, regTitle: PRACTICE_NAME, practice: true }]);
        return { regId: ref.id, existing: false };
    }),
);

export const saveRegulationSettings = onCall(
    OPTS,
    wrapCallableHandler(
        "saveRegulationSettings",
        WRITE,
        async (request: CallableRequest<RegTarget & { name: string; nameRevision: number }>) => {
            const actor = actorOf(request);
            const { orgId, regId } = target(request.data);
            await requireOrgAdmin(actor, orgId);
            const name = validateRegulationName(request.data?.name);
            if (!name.ok) throwOpError(name.error);
            await db.runTransaction(async (tx) => {
                const snap = await tx.get(regRef(orgId, regId));
                if (!snap.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
                const reg = snap.data() as RegulationDoc;
                rejectPractice(reg);
                if ((reg.nameRevision ?? 0) !== request.data.nameRevision) {
                    throw new HttpsError("aborted", "다른 화면에서 규정명이 바뀌었습니다. 새로고침 후 다시 시도하세요.");
                }
                tx.update(snap.ref, {
                    name: name.name,
                    nameRevision: FieldValue.increment(1),
                    updatedAt: FieldValue.serverTimestamp(),
                    updatedBy: stamp(actor),
                });
            });
            return { ok: true };
        },
    ),
);

const MAX_EDITORS = 50;

export const setRegulationEditors = onCall(
    OPTS,
    wrapCallableHandler(
        "setRegulationEditors",
        WRITE,
        async (request: CallableRequest<RegTarget & { editorUids: string[]; editorsRevision: number }>) => {
            const actor = actorOf(request);
            const { orgId, regId } = target(request.data);
            await requireOrgAdmin(actor, orgId);
            const uids = [...new Set(Array.isArray(request.data?.editorUids) ? request.data.editorUids : [])].filter(
                (u): u is string => typeof u === "string" && u.length > 0,
            );
            if (uids.length > MAX_EDITORS) throw new HttpsError("invalid-argument", `편집자는 ${MAX_EDITORS}명까지 지정할 수 있습니다.`);
            // 모두 같은 기관의 활성 사용자여야 한다
            const users = await Promise.all(uids.map((u) => db.doc(`users/${u}`).get()));
            const bad = users.filter((u) => !u.exists || u.get("organizationId") !== orgId || u.get("status") === "disabled");
            if (bad.length) throw new HttpsError("invalid-argument", "같은 기관의 활성 사용자만 편집자로 지정할 수 있습니다.");

            await db.runTransaction(async (tx) => {
                const snap = await tx.get(regRef(orgId, regId));
                if (!snap.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
                rejectPractice(snap.data() as RegulationDoc);
                if ((snap.get("editorsRevision") ?? 0) !== request.data.editorsRevision) {
                    throw new HttpsError("aborted", "다른 화면에서 편집자 목록이 바뀌었습니다. 새로고침 후 다시 시도하세요.");
                }
                tx.update(snap.ref, {
                    editorUids: uids,
                    editorsRevision: FieldValue.increment(1),
                    updatedAt: FieldValue.serverTimestamp(),
                    updatedBy: stamp(actor),
                });
                tx.set(db.collection("auditLogs").doc(), {
                    action: "regulation.setEditors",
                    organizationId: orgId,
                    regId,
                    // 접속기록 화면이 제목을 바로 보여 주도록 — 규정이 나중에 지워져도 무엇이었는지 남는다
                    regTitle: snap.get("name") ?? null,
                    actorUid: actor.uid,
                    editorUids: uids,
                    createdAt: FieldValue.serverTimestamp(),
                    // 접속기록 공통 규약(writeAuditEntry)과 같은 시각·보관 필드
                    at: FieldValue.serverTimestamp(),
                    expiresAt: auditExpiresAt(),
                });
            });
            return { ok: true };
        },
    ),
);

const MAX_VIEWERS = 300;

/**
 * 공개 범위 — 전체 직원(기본) 또는 지정한 직원만. 기관관리자만 바꾼다.
 * 기관관리자와 이 규정의 편집자는 지정하지 않아도 본다(편집하려면 읽어야 하므로).
 */
export const setRegulationViewers = onCall(
    OPTS,
    wrapCallableHandler(
        "setRegulationViewers",
        WRITE,
        async (request: CallableRequest<RegTarget & { visibility: string; viewerUids: string[]; viewersRevision: number }>) => {
            const actor = actorOf(request);
            const { orgId, regId } = target(request.data);
            await requireOrgAdmin(actor, orgId);
            const visibility = request.data?.visibility;
            if (visibility !== "all" && visibility !== "restricted") throw new HttpsError("invalid-argument", "공개 범위는 전체 직원 또는 지정한 직원만이어야 합니다.");
            const uids =
                visibility === "all"
                    ? []
                    : [...new Set(Array.isArray(request.data?.viewerUids) ? request.data.viewerUids : [])].filter((u): u is string => typeof u === "string" && u.length > 0);
            if (uids.length > MAX_VIEWERS) throw new HttpsError("invalid-argument", `열람자는 ${MAX_VIEWERS}명까지 지정할 수 있습니다.`);
            const users = await Promise.all(uids.map((u) => db.doc(`users/${u}`).get()));
            const bad = users.filter((u) => !u.exists || u.get("organizationId") !== orgId || u.get("status") === "disabled");
            if (bad.length) throw new HttpsError("invalid-argument", "같은 기관의 활성 사용자만 열람자로 지정할 수 있습니다.");

            await db.runTransaction(async (tx) => {
                const snap = await tx.get(regRef(orgId, regId));
                if (!snap.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
                rejectPractice(snap.data() as RegulationDoc);
                if ((snap.get("viewersRevision") ?? 0) !== (request.data.viewersRevision ?? 0)) {
                    throw new HttpsError("aborted", "다른 화면에서 공개 범위가 바뀌었습니다. 새로고침 후 다시 시도하세요.");
                }
                tx.update(snap.ref, {
                    visibility,
                    viewerUids: uids,
                    viewersRevision: FieldValue.increment(1),
                    updatedAt: FieldValue.serverTimestamp(),
                    updatedBy: stamp(actor),
                });
                tx.set(db.collection("auditLogs").doc(), {
                    action: "regulation.setViewers",
                    organizationId: orgId,
                    regId,
                    // 접속기록 화면이 제목을 바로 보여 주도록 — 규정이 나중에 지워져도 무엇이었는지 남는다
                    regTitle: snap.get("name") ?? null,
                    actorUid: actor.uid,
                    visibility,
                    viewerUids: uids,
                    createdAt: FieldValue.serverTimestamp(),
                    // 접속기록 공통 규약(writeAuditEntry)과 같은 시각·보관 필드
                    at: FieldValue.serverTimestamp(),
                    expiresAt: auditExpiresAt(),
                });
            });
            return { ok: true };
        },
    ),
);

export const archiveRegulation = onCall(
    OPTS,
    wrapCallableHandler("archiveRegulation", WRITE, async (request: CallableRequest<RegTarget & { archived: boolean }>) => {
        const actor = actorOf(request);
        const { orgId, regId } = target(request.data);
        await requireOrgAdmin(actor, orgId);
        const archived = request.data?.archived !== false;
        // 읽고 확인하고 바꾸기를 한 트랜잭션으로 — 그 사이 삭제가 시작돼 'deleting'이 'active'로 되돌아가지 않게(2026-11-15)
        const name = await db.runTransaction(async (tx) => {
            const snap = await tx.get(regRef(orgId, regId));
            if (!snap.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
            rejectPractice(snap.data() as RegulationDoc);
            tx.update(snap.ref, {
                status: archived ? "archived" : "active",
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: stamp(actor),
            });
            return (snap.get("name") as string | undefined) ?? null;
        });
        await writeChangeEntries([
            { organizationId: orgId, action: archived ? "regulation.archive" : "regulation.unarchive", actorUid: actor.uid, regId, regTitle: name },
        ]);
        return { ok: true };
    }),
);

/**
 * 규정 삭제 — 확정본이 한 번도 없는(초안만 있는) 규정만, 기관관리자가 규정 이름을 그대로 입력했을 때.
 * 확정된 개정 이력은 보존 대상(처리방침)이라 확정본이 있는 규정은 보관만 할 수 있다.
 *
 * 트랜잭션에서 조건을 다시 확인하고 status를 'deleting', draftRevId를 바꿔 둔다 — 그 사이 다른 화면의
 * 확정·초안 저장은 guardedUpdate가 '다른 화면에서 변경됨'으로 막는다. 그다음 하위까지 통째로 지운다.
 * 중간에 실패해도 'deleting' 상태로 남아 다시 누르면 이어서 지운다.
 */
export const deleteRegulation = onCall(
    OPTS,
    wrapCallableHandler("deleteRegulation", WRITE, async (request: CallableRequest<RegTarget & { confirmName: string }>) => {
        const actor = actorOf(request);
        const { orgId, regId } = target(request.data);
        const confirmName = String(request.data?.confirmName ?? "").trim();
        const ref = regRef(orgId, regId);
        const first = await ref.get();
        const practice = first.get("practice") === true;

        if (practice) {
            // 연습용 규정: 만든 사람 또는 기관관리자, 확정본이 있어도 지운다(실제 규정이 아니다)
            requireOrgMember(actor, orgId);
            // 역할은 사용자 문서에서 다시 확인한 값으로 — 강등된 전 관리자의 옛 토큰을 믿지 않는다(2026-11-15)
            await requireActiveMember(actor, orgId);
            if (actor.role !== "admin" && first.get("practiceOwnerUid") !== actor.uid) throw new HttpsError("permission-denied", "본인이 만든 연습용 규정만 지울 수 있습니다.");
        } else {
            await requireOrgAdmin(actor, orgId);
            const committed = await ref.collection("commits").where("status", "==", "COMMITTED").limit(1).get();
            if (!committed.empty) throw new HttpsError("failed-precondition", "확정본이 있는 규정은 삭제할 수 없습니다. 보관을 이용하세요.");
        }

        const name = await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
            const reg = snap.data() as RegulationDoc;
            // 일반 규정 문서에는 practice 칸이 없다(undefined) — `reg.practice !== practice`로 비교하면 일반 규정이
            // 늘 '변경됨'으로 막혀 삭제가 안 됐다(2026-11-14~12-03 운영에서 409, 12-03 고침). 위와 같은 기준(=== true)으로 본다
            if ((reg.practice === true) !== practice) throw new HttpsError("aborted", "다른 화면에서 규정이 변경되었습니다. 새로고침한 뒤 다시 시도하세요.");
            if (!practice) {
                if (reg.headCommitId || (reg.headSequence ?? 0) > 0 || reg.baselineDone || (reg.correctionSeq ?? 0) > 0) {
                    throw new HttpsError("failed-precondition", "확정본이 있는 규정은 삭제할 수 없습니다. 보관을 이용하세요.");
                }
                if (confirmName !== reg.name) throw new HttpsError("invalid-argument", "규정 이름이 맞지 않습니다. 이름을 그대로 입력해 주세요.");
            }
            tx.update(ref, { status: "deleting", draftRevId: `deleting-${randomUUID()}`, updatedAt: FieldValue.serverTimestamp(), updatedBy: stamp(actor) });
            return reg.name;
        });

        // 승인 공문 파일·기관 용량 먼저(정보 문서는 아래 recursiveDelete가 지운다, 2026-12-21)
        await purgeRegulationApprovals(orgId, regId);
        await db.recursiveDelete(ref);
        await writeChangeEntries([{ organizationId: orgId, action: "regulation.delete", actorUid: actor.uid, regId, regTitle: name, ...(practice ? { practice: true } : {}) }]);
        return { ok: true };
    }),
);
