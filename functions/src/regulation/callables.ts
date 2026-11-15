/**
 * 규정 callable 함수 — 설계 04 §4.
 *
 * 각 함수는 같은 모양이다: 권한 확인 → 상태 적재 → shared 엔진(순수 함수)으로 계산 →
 * 큰 데이터 쓰기 → guard 트랜잭션으로 포인터·head 갱신.
 * 규칙 판단은 전부 shared/regulation에 있다. 여기에는 저장과 권한만 있다.
 *
 * 오류: 엔진의 CONFLICT → aborted(409), INVALID → invalid-argument, NOT_ALLOWED → failed-precondition.
 * details.code에 엔진의 세부 코드를, details.issues에 조문별 문제를 담아 화면이 위치를 짚을 수 있게 한다.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { randomUUID } from "crypto";
import { db } from "../core/firebase";
import { ENFORCE_APP_CHECK } from "../core/appCheck";
import { wrapCallableHandler } from "../utils/helpers";
import { auditExpiresAt } from "../services/audit/writeAuditEntry";
import { writeChangeEntries } from "../services/audit/changeAudit";
import { actorOf, canViewSync, requireActiveMember, requireEditor, requireOrgAdmin, requireOrgMember, type Actor } from "./access";
import {
    getRegulation,
    loadDraftState,
    loadState,
    loadHistoryUpTo,
    writeDraftRevision,
    guardedUpdate,
    draftPointerUpdate,
    writePreparedCommit,
    markCommitFailed,
    regRef,
} from "./store";
import { encodeChunks } from "./chunks";
import { guardOf, type ActorStamp, type RegulationDoc } from "./types";
import {
    saveDraftArticle as engineSave,
    deleteDraftArticle as engineDelete,
    previewCommit as enginePreviewCommit,
    createCommit as engineCreateCommit,
    createBaseline as engineCreateBaseline,
    restoreCommitToDraft as engineRestore,
    previewCorrection as enginePreviewCorrection,
    applyCorrection as engineApplyCorrection,
    validateRegulationName,
    buildImportPlan,
    verifyImportPlan,
    buildVersionView,
    hashArticles,
    todayKST,
    type OpError,
    type ArticleInput,
    type ImportMode,
    type Article,
    type CommitInput,
    type BaselineInput,
    type CorrectionInput,
} from "../../../shared/regulation";

const WRITE = { rateLimitKey: "regulationWrite" as const };
// App Check — 다른 callable과 같이 운영에서는 강제한다(에뮬레이터만 끔). 2026-11-14 검토에서 이 파일만 빠져 있었다.
const OPTS = { memory: "512MiB" as const, timeoutSeconds: 120, enforceAppCheck: ENFORCE_APP_CHECK };

const stamp = (a: Actor): ActorStamp => ({ uid: a.uid, name: a.name, email: a.email });
/** 연습용 규정의 작업은 접속기록에 '연습'으로 표시한다 */
const practiceTag = (reg: Pick<RegulationDoc, "practice">) => (reg.practice ? { practice: true } : {});

function throwOpError(e: OpError): never {
    const code = e.kind === "CONFLICT" ? "aborted" : e.kind === "NOT_ALLOWED" ? "failed-precondition" : "invalid-argument";
    throw new HttpsError(code, e.message, { code: e.code, issues: e.issues ?? [] });
}

/**
 * 연습용 규정은 만든 사람만 보는 '나만의 연습판'이다. 이름·편집자·공개 범위·보관을 바꾸면 다른 직원에게 보이거나
 * 30일 자동 삭제 대상인 채로 실제 규정처럼 쓰일 수 있어 막는다(2026-11-14 검토). 지우기는 deleteRegulation.
 */
function rejectPractice(reg: Pick<RegulationDoc, "practice"> & { status?: RegulationDoc["status"] }): void {
    // 지우는 중인 규정은 어떤 설정도 바꾸지 않는다(2026-11-15)
    if (reg.status === "deleting") throw new HttpsError("failed-precondition", "삭제 중인 규정입니다. 새로고침해 주세요.");
    if (reg.practice) throw new HttpsError("failed-precondition", "연습용 규정은 이름·편집자·공개 범위·보관을 바꿀 수 없습니다. 연습을 마치면 연습 안내에서 지우세요.");
}

const str = (v: unknown, name: string): string => {
    if (typeof v !== "string" || !v) throw new HttpsError("invalid-argument", `${name} 값이 필요합니다.`);
    return v;
};

interface RegTarget {
    orgId: string;
    regId: string;
}
const target = (data: unknown): RegTarget => {
    const d = (data ?? {}) as Record<string, unknown>;
    return { orgId: str(d.orgId, "orgId"), regId: str(d.regId, "regId") };
};

async function editorContext(request: CallableRequest<unknown>) {
    const actor = actorOf(request);
    const { orgId, regId } = target(request.data);
    const { ref, reg } = await getRegulation(orgId, regId);
    await requireEditor(actor, orgId, reg);
    return { actor, orgId, regId, ref, reg };
}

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
            if (reg.practice !== practice) throw new HttpsError("aborted", "다른 화면에서 규정이 변경되었습니다. 새로고침한 뒤 다시 시도하세요.");
            if (!practice) {
                if (reg.headCommitId || (reg.headSequence ?? 0) > 0 || reg.baselineDone || (reg.correctionSeq ?? 0) > 0) {
                    throw new HttpsError("failed-precondition", "확정본이 있는 규정은 삭제할 수 없습니다. 보관을 이용하세요.");
                }
                if (confirmName !== reg.name) throw new HttpsError("invalid-argument", "규정 이름이 맞지 않습니다. 이름을 그대로 입력해 주세요.");
            }
            tx.update(ref, { status: "deleting", draftRevId: `deleting-${randomUUID()}`, updatedAt: FieldValue.serverTimestamp(), updatedBy: stamp(actor) });
            return reg.name;
        });

        await db.recursiveDelete(ref);
        await writeChangeEntries([{ organizationId: orgId, action: "regulation.delete", actorUid: actor.uid, regId, regTitle: name, ...(practice ? { practice: true } : {}) }]);
        return { ok: true };
    }),
);

// ───────────────────────── 초안 (편집 권한) ─────────────────────────

async function commitDraft(
    ref: FirebaseFirestore.DocumentReference,
    reg: RegulationDoc,
    rows: Article[],
    reason: string,
    actor: Actor,
): Promise<{ draftHash: string }> {
    const rev = await writeDraftRevision(ref, rows, reason, stamp(actor));
    await guardedUpdate(ref, guardOf(reg), (tx, current) => {
        tx.update(ref, draftPointerUpdate(tx, ref, current, rev, stamp(actor)));
    });
    return { draftHash: rev.hash };
}

export const saveDraftArticle = onCall(
    OPTS,
    wrapCallableHandler("saveDraftArticle", WRITE, async (request: CallableRequest<RegTarget & { article: ArticleInput; expectedHash: string }>) => {
        const { actor, orgId, regId, ref, reg } = await editorContext(request);
        const state = await loadDraftState(orgId, regId, ref, reg);
        const r = await engineSave(state, request.data.article ?? ({} as ArticleInput), str(request.data.expectedHash, "expectedHash"));
        if (!r.ok) throwOpError(r.error);
        if (!r.changed) return { draftHash: r.draftHash, articleId: r.articleId, changed: false };
        const saved = await commitDraft(ref, reg, r.draft, "save", actor);
        return { ...saved, articleId: r.articleId, changed: true };
    }),
);

export const deleteDraftArticle = onCall(
    OPTS,
    wrapCallableHandler("deleteDraftArticle", WRITE, async (request: CallableRequest<RegTarget & { articleId: string; expectedHash: string }>) => {
        const { actor, orgId, regId, ref, reg } = await editorContext(request);
        const state = await loadDraftState(orgId, regId, ref, reg);
        const r = await engineDelete(state, str(request.data.articleId, "articleId"), str(request.data.expectedHash, "expectedHash"));
        if (!r.ok) throwOpError(r.error);
        return commitDraft(ref, reg, r.draft, "delete", actor);
    }),
);

interface ImportRequest extends RegTarget {
    incoming: Article[];
    mode: ImportMode;
    anchorId?: string;
}

export const previewImportPlan = onCall(
    OPTS,
    wrapCallableHandler("previewImportPlan", WRITE, async (request: CallableRequest<ImportRequest>) => {
        const { orgId, regId, ref, reg } = await editorContext(request);
        const state = await loadDraftState(orgId, regId, ref, reg);
        const plan = await buildImportPlan({
            regulationId: state.regulationId,
            base: state.draft,
            incoming: Array.isArray(request.data.incoming) ? request.data.incoming : [],
            mode: request.data.mode,
            anchorId: request.data.anchorId,
        });
        // 결과 초안 전체(rows)는 돌려주지 않는다 — 미리보기 항목과 기준값만
        const { rows: _rows, ...rest } = plan;
        return rest;
    }),
);

export const applyImport = onCall(
    OPTS,
    wrapCallableHandler(
        "applyImport",
        WRITE,
        async (request: CallableRequest<ImportRequest & { draftHash: string; planHash: string }>) => {
            const { actor, orgId, regId, ref, reg } = await editorContext(request);
            const state = await loadDraftState(orgId, regId, ref, reg);
            const v = await verifyImportPlan(
                {
                    regulationId: state.regulationId,
                    base: state.draft,
                    incoming: Array.isArray(request.data.incoming) ? request.data.incoming : [],
                    mode: request.data.mode,
                    anchorId: request.data.anchorId,
                },
                { draftHash: str(request.data.draftHash, "draftHash"), planHash: str(request.data.planHash, "planHash") },
            );
            if (!v.ok) {
                if (v.reason === "INVALID") {
                    throw new HttpsError("invalid-argument", v.plan.issues[0]?.message ?? "가져오기 계획이 유효하지 않습니다.", {
                        code: "INVALID",
                        issues: v.plan.issues,
                    });
                }
                throw new HttpsError("aborted", "미리보기 이후 초안이나 가져오기 내용이 바뀌었습니다. 다시 미리보기 하세요.", { code: v.reason });
            }
            return commitDraft(ref, reg, v.plan.rows, "import", actor);
        },
    ),
);

export const restoreCommitToDraft = onCall(
    OPTS,
    wrapCallableHandler(
        "restoreCommitToDraft",
        WRITE,
        async (request: CallableRequest<RegTarget & { commitId: string; expectedHash: string; confirmText: string }>) => {
            const { actor, orgId, regId, ref, reg } = await editorContext(request);
            const state = await loadState(orgId, regId, ref, reg);
            const r = await engineRestore(state, {
                commitId: str(request.data.commitId, "commitId"),
                expectedHash: str(request.data.expectedHash, "expectedHash"),
                confirmText: String(request.data.confirmText ?? ""),
            });
            if (!r.ok) throwOpError(r.error);
            const res = await commitDraft(ref, reg, r.draft, "restore", actor);
            await writeChangeEntries([
                { organizationId: orgId, action: "regulation.restore", actorUid: actor.uid, regId, regTitle: reg.name, commitId: request.data.commitId, ...practiceTag(reg) },
            ]);
            return res;
        },
    ),
);

// ───────────────────────── 개정 확정·기준본 (편집 권한) ─────────────────────────

export const previewCommit = onCall(
    OPTS,
    wrapCallableHandler("previewCommit", WRITE, async (request: CallableRequest<RegTarget & { mode?: "AMENDMENT" | "BASELINE" }>) => {
        const { orgId, regId, ref, reg } = await editorContext(request);
        const state = await loadState(orgId, regId, ref, reg);
        return enginePreviewCommit(state, request.data.mode === "BASELINE" ? "BASELINE" : "AMENDMENT");
    }),
);

async function finalizeCommit(
    ref: FirebaseFirestore.DocumentReference,
    reg: RegulationDoc,
    commit: import("../../../shared/regulation").NewCommit,
    actor: Actor,
    action: "regulation.commit" | "regulation.baseline",
) {
    const cRef = await writePreparedCommit(ref, commit, stamp(actor));
    try {
        await guardedUpdate(ref, guardOf(reg), (tx) => {
            tx.update(cRef, { status: "COMMITTED" });
            tx.update(ref, {
                headCommitId: commit.id,
                headSequence: commit.sequence,
                headEffective: commit.effective,
                headSnapshotHash: commit.dataHash,
                baselineDone: true,
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: stamp(actor),
            });
        });
    } catch (e) {
        await markCommitFailed(cRef, e instanceof Error ? e.message : String(e));
        throw e;
    }
    await writeChangeEntries([
        { organizationId: reg.orgId, action, actorUid: actor.uid, regId: ref.id, regTitle: reg.name, version: commit.version, effective: commit.effective, ...practiceTag(reg) },
    ]);
    return { commitId: commit.id, version: commit.version, sequence: commit.sequence };
}

export const createCommit = onCall(
    OPTS,
    wrapCallableHandler("createCommit", WRITE, async (request: CallableRequest<RegTarget & CommitInput>) => {
        const { actor, orgId, regId, ref, reg } = await editorContext(request);
        const state = await loadState(orgId, regId, ref, reg);
        const r = await engineCreateCommit(state, request.data, { today: todayKST(), commitId: `C-${randomUUID()}` });
        if (!r.ok) throwOpError(r.error);
        return finalizeCommit(ref, reg, r.commit, actor, "regulation.commit");
    }),
);

export const createBaseline = onCall(
    OPTS,
    wrapCallableHandler("createBaseline", WRITE, async (request: CallableRequest<RegTarget & BaselineInput>) => {
        const { actor, orgId, regId, ref, reg } = await editorContext(request);
        const state = await loadState(orgId, regId, ref, reg);
        const r = await engineCreateBaseline(state, request.data, { today: todayKST(), commitId: `C-${randomUUID()}` });
        if (!r.ok) throwOpError(r.error);
        return finalizeCommit(ref, reg, r.commit, actor, "regulation.baseline");
    }),
);

// ───────────────────────── 단순 정정 (편집 권한) ─────────────────────────

export const previewCorrection = onCall(
    OPTS,
    wrapCallableHandler("previewCorrection", WRITE, async (request: CallableRequest<RegTarget & CorrectionInput>) => {
        const { orgId, regId, ref, reg } = await editorContext(request);
        const state = await loadState(orgId, regId, ref, reg);
        const r = await enginePreviewCorrection(state, request.data);
        if (!r.ok) throwOpError(r.error);
        const { ok: _ok, ...plan } = r;
        return plan;
    }),
);

export const applyCorrection = onCall(
    OPTS,
    wrapCallableHandler("applyCorrection", WRITE, async (request: CallableRequest<RegTarget & CorrectionInput & { planHash: string }>) => {
        const { actor, orgId, regId, ref, reg } = await editorContext(request);
        const state = await loadState(orgId, regId, ref, reg);
        const correctionId = `R-${randomUUID()}`;
        const r = await engineApplyCorrection(state, request.data, { correctionId });
        if (!r.ok) throwOpError(r.error);

        const rev = r.draftChanged ? await writeDraftRevision(ref, r.draft, "correctionSync", stamp(actor)) : null;
        await guardedUpdate(ref, guardOf(reg), (tx, current) => {
            tx.create(ref.collection("corrections").doc(correctionId), {
                ...r.correction,
                status: "COMMITTED",
                createdAt: FieldValue.serverTimestamp(),
                createdBy: stamp(actor),
            });
            tx.set(ref.collection("preservedHistory").doc(r.preservedHistory.commitId), {
                ...r.preservedHistory,
                basis: "correction",
                createdAt: FieldValue.serverTimestamp(),
                createdBy: stamp(actor),
            });
            tx.update(ref, {
                ...(rev ? draftPointerUpdate(tx, ref, current, rev, stamp(actor)) : {}),
                headSnapshotHash: r.headSnapshotHash,
                correctionSeq: FieldValue.increment(1),
                historyVersion: FieldValue.increment(1),
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: stamp(actor),
            });
        });
        await writeChangeEntries([{ organizationId: orgId, action: "regulation.correction", actorUid: actor.uid, regId, regTitle: reg.name, correctionId, ...practiceTag(reg) }]);
        return { correctionId, headSnapshotHash: r.headSnapshotHash, draftHash: rev?.hash ?? (await hashArticles(state.draft)) };
    }),
);

// ───────────────────────── 표시 캐시 (조회 사용자) ─────────────────────────

/**
 * 버전 표시 데이터 — 설계 04 D-6.
 * 지금은 매 호출 계산해서 돌려준다. 캐시(views/{commitId})는 조회량이 늘면 붙인다.
 */
export const getVersionView = onCall(
    OPTS,
    wrapCallableHandler("getVersionView", WRITE, async (request: CallableRequest<RegTarget & { commitId: string }>) => {
        const actor = actorOf(request);
        const { orgId, regId } = target(request.data);
        const commitId = str(request.data.commitId, "commitId");
        requireOrgMember(actor, orgId);
        // 비활성화·강등 직후의 옛 토큰을 믿지 않는다 — 최신 역할로 공개 범위를 판단(2026-11-15)
        await requireActiveMember(actor, orgId);
        const { ref, reg } = await getRegulation(orgId, regId);
        if (reg.status === "deleting") throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
        if (!canViewSync(actor, orgId, reg)) throw new HttpsError("permission-denied", "공개 범위에 포함되지 않은 규정입니다.");
        // 그 확정본까지의 이력만 읽는다(초안·이후 확정본은 읽지 않음)
        const commitSnap = await ref.collection("commits").doc(commitId).get();
        if (!commitSnap.exists || commitSnap.get("status") !== "COMMITTED") throw new HttpsError("not-found", "확정본을 찾을 수 없습니다.");
        const sources = await loadHistoryUpTo(ref, Number(commitSnap.get("sequence")));
        return buildVersionView(sources, commitId);
    }),
);
