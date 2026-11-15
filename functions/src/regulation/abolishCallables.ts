/**
 * 규정 폐지·폐지 취소(2026-11-15, 기관관리자) — 판단 규칙은 shared/regulation/abolition.ts.
 *
 * - abolishRegulation: 폐지일·의결일·사유·근거(·대신할 규정)를 받아 규정 문서의 abolition에 적고, abolitionLog에 기록을 더한다.
 *   확정본 이력(commits)은 건드리지 않는다 — 폐지일 전 날짜의 조회·신구대비·내보내기는 그대로 된다.
 * - cancelAbolition: 폐지일 전(폐지 예정)일 때만. abolition을 지우고 취소 기록을 남긴다. 폐지일이 지나면 되돌리지 않는다.
 * - 폐지(예정)된 규정의 편집·확정·정정은 access.requireEditor가 막는다.
 * - 원본 명세(01·04)에 없는 기능이다. 설계 이유는 shared/regulation/abolition.ts 머리말.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "../core/firebase";
import { wrapCallableHandler } from "../utils/helpers";
import { writeChangeEntries } from "../services/audit/changeAudit";
import { actorOf, requireOrgAdmin } from "./access";
import { regRef } from "./store";
import type { RegulationDoc } from "./types";
import { isAbolishedAt, isAbolitionPending, todayKST, validateAbolition, type Abolition, type AbolitionLogEntry } from "../../../shared/regulation";
import { WRITE, OPTS, stamp, rejectPractice, target, type RegTarget } from "./callableCommon";

interface AbolishRequest extends RegTarget {
    effective?: unknown;
    approved?: unknown;
    reason?: unknown;
    basis?: unknown;
    replacedBy?: unknown;
    confirmName?: unknown;
}

export const abolishRegulation = onCall(
    OPTS,
    wrapCallableHandler("abolishRegulation", WRITE, async (request: CallableRequest<AbolishRequest>) => {
        const actor = actorOf(request);
        const { orgId, regId } = target(request.data);
        await requireOrgAdmin(actor, orgId);
        const d = request.data ?? ({} as AbolishRequest);
        const replacedBy = typeof d.replacedBy === "string" && d.replacedBy ? d.replacedBy : null;
        const today = todayKST();

        const name = await db.runTransaction(async (tx) => {
            const snap = await tx.get(regRef(orgId, regId));
            if (!snap.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
            const reg = snap.data() as RegulationDoc;
            rejectPractice(reg);
            if (reg.status !== "active") throw new HttpsError("failed-precondition", "보관된 규정은 보관을 해제한 뒤 폐지하세요.");
            if (reg.abolition) throw new HttpsError("failed-precondition", isAbolishedAt(reg.abolition, today) ? "이미 폐지된 규정입니다." : "이미 폐지가 정해진 규정입니다. 바꾸려면 먼저 폐지를 취소하세요.");
            const problems = validateAbolition(
                { effective: d.effective, approved: d.approved, reason: d.reason, basis: d.basis, replacedBy, confirmName: d.confirmName },
                { today, regId, regName: reg.name, hasCommit: !!reg.headCommitId, headEffective: reg.headEffective },
            );
            if (problems.length) throw new HttpsError("invalid-argument", problems.join(" "));

            let replacedByName: string | null = null;
            if (replacedBy) {
                const other = await tx.get(regRef(orgId, replacedBy));
                const o = other.data() as RegulationDoc | undefined;
                if (!other.exists || !o || o.status !== "active" || o.practice || isAbolishedAt(o.abolition, today)) {
                    throw new HttpsError("invalid-argument", "대신할 규정은 사용 중인 다른 규정이어야 합니다.");
                }
                replacedByName = o.name;
            }
            const abolition: Abolition = {
                effective: d.effective as string,
                approved: d.approved as string,
                reason: String(d.reason).trim(),
                basis: String(d.basis).trim(),
                replacedBy,
                replacedByName,
            };
            const entry: AbolitionLogEntry = { type: "abolish", ...abolition, at: new Date().toISOString(), byName: actor.name ?? "" };
            delete (entry as Partial<Abolition>).replacedBy;
            tx.update(snap.ref, {
                abolition,
                abolitionLog: FieldValue.arrayUnion(entry),
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: stamp(actor),
            });
            return reg.name;
        });
        await writeChangeEntries([{ organizationId: orgId, action: "regulation.abolish", actorUid: actor.uid, regId, regTitle: name }]);
        return { ok: true };
    }),
);

export const cancelAbolition = onCall(
    OPTS,
    wrapCallableHandler("cancelAbolition", WRITE, async (request: CallableRequest<RegTarget & { reason?: unknown }>) => {
        const actor = actorOf(request);
        const { orgId, regId } = target(request.data);
        await requireOrgAdmin(actor, orgId);
        const reason = typeof request.data?.reason === "string" ? request.data.reason.trim().slice(0, 500) : "";
        const today = todayKST();
        const name = await db.runTransaction(async (tx) => {
            const snap = await tx.get(regRef(orgId, regId));
            if (!snap.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
            const reg = snap.data() as RegulationDoc;
            if (!reg.abolition) throw new HttpsError("failed-precondition", "폐지가 정해지지 않은 규정입니다.");
            if (!isAbolitionPending(reg.abolition, today)) {
                throw new HttpsError("failed-precondition", "폐지일이 지나 취소할 수 없습니다. 다시 필요하면 새 규정으로 제정하세요.");
            }
            const entry: AbolitionLogEntry = { type: "cancel", effective: reg.abolition.effective, reason: reason || "폐지 취소", at: new Date().toISOString(), byName: actor.name ?? "" };
            tx.update(snap.ref, {
                abolition: FieldValue.delete(),
                abolitionLog: FieldValue.arrayUnion(entry),
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: stamp(actor),
            });
            return reg.name;
        });
        await writeChangeEntries([{ organizationId: orgId, action: "regulation.abolish_cancel", actorUid: actor.uid, regId, regTitle: name }]);
        return { ok: true };
    }),
);
