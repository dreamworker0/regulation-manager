/**
 * 규정 callable — 개정 확정·기준본 이관·단순 정정 (편집 권한).
 * 2026-11-15 callables.ts에서 나눴다(동작은 그대로). 공통 규칙은 callables.ts 머리 주석 참고.
 */
import { onCall, type CallableRequest } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { randomUUID } from "crypto";
import { wrapCallableHandler } from "../utils/helpers";
import { writeChangeEntries } from "../services/audit/changeAudit";
import type { Actor } from "./access";
import { loadState, writeDraftRevision, guardedUpdate, draftPointerUpdate, writePreparedCommit, markCommitFailed } from "./store";
import { guardOf, type RegulationDoc } from "./types";
import { previewCommit as enginePreviewCommit, createCommit as engineCreateCommit, createBaseline as engineCreateBaseline, previewCorrection as enginePreviewCorrection, applyCorrection as engineApplyCorrection, hashArticles, todayKST, type CommitInput, type BaselineInput, type CorrectionInput } from "../../../shared/regulation";
import { WRITE, OPTS, stamp, throwOpError, type RegTarget, editorContext, practiceTag } from "./callableCommon";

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
