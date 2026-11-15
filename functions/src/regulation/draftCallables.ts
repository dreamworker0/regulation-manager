/**
 * 규정 callable — 초안 조문 저장·삭제·가져오기·확정본으로 복원 (편집 권한).
 * 2026-11-15 callables.ts에서 나눴다(동작은 그대로). 공통 규칙은 callables.ts 머리 주석 참고.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { wrapCallableHandler } from "../utils/helpers";
import { writeChangeEntries } from "../services/audit/changeAudit";
import type { Actor } from "./access";
import { loadDraftState, loadState, writeDraftRevision, guardedUpdate, draftPointerUpdate } from "./store";
import { guardOf, type RegulationDoc } from "./types";
import { saveDraftArticle as engineSave, deleteDraftArticle as engineDelete, restoreCommitToDraft as engineRestore, buildImportPlan, verifyImportPlan, type ArticleInput, type ImportMode, type Article } from "../../../shared/regulation";
import { WRITE, OPTS, stamp, throwOpError, str, type RegTarget, editorContext, practiceTag } from "./callableCommon";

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
