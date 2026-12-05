/**
 * removeRegulationEditor — 기관을 떠난 사용자를 그 기관 규정의 편집자·열람자 목록에서 뺀다
 *
 * 열람자(viewerUids, 공개 범위 '지정한 직원만')도 같은 이유로 뺀다 — 다시 합류하면 관리자 확인 없이
 * 비공개 규정을 다시 보게 되기 때문이다(2026-11-14 검토). 열람자 동시성 기준값은 viewersRevision.
 *
 * 규정 편집 권한은 `organizations/{orgId}/regulations/{regId}.editorUids`로 준다.
 * 접근 판정(regulation/access.ts)은 "같은 기관 + 활성 사용자"도 함께 보므로 남은 uid가 곧바로
 * 권한이 되지는 않는다. 그래도 지우는 이유:
 *   - 같은 사람이 나중에 **같은 기관에 다시 합류하면** 예전 편집 권한이 관리자 확인 없이 되살아난다.
 *   - 편집자 목록 화면에 이미 없는 사람이 계속 보이고, 지울 수도 없게 된다(사용자 문서가 없으면
 *     이름을 못 그린다).
 *
 * 호출 시점: 사용자의 소속 기관이 바뀌거나 비워질 때·비활성화될 때·사용자 문서가 삭제될 때
 * (setCustomClaims 트리거), Auth 계정이 삭제될 때(anonymizeDeletedUser — onUserDelete·매일 대조).
 *
 * `editorsRevision`도 1 올린다 — 편집자 목록의 동시성 기준값이라, 관리자가 이 변경 전에 연
 * 화면에서 목록을 저장하면 떠난 사람을 되살리는 대신 충돌로 걸려야 한다. `updatedAt`·`updatedBy`는
 * 건드리지 않는다(규정 내용을 고친 것이 아니다).
 */
import { getFirestore, FieldValue } from "firebase-admin/firestore";

/** Firestore 배치 쓰기 상한 */
const BATCH_LIMIT = 500;

/**
 * @returns 편집자·열람자 목록에서 뺀 규정 수(둘 다 해당하면 한 번)
 */
export async function removeEditorFromOrgRegulations(orgId: string, uid: string, opts: { keepOwnPractice?: boolean } = {}): Promise<number> {
    if (!orgId || !uid) return 0;

    const db = getFirestore();
    const regs = db.collection("organizations").doc(orgId).collection("regulations");
    const [asEditor, asViewer] = await Promise.all([
        regs.where("editorUids", "array-contains", uid).get(),
        regs.where("viewerUids", "array-contains", uid).get(),
    ]);

    // 규정별로 묶는다 — 편집자이면서 열람자인 규정은 한 번에 고친다
    const targets = new Map<string, { ref: FirebaseFirestore.DocumentReference; patch: Record<string, unknown> }>();
    // 일시 비활성화면 본인 연습용 규정은 그대로 둔다 — 빼면 다시 활성화된 뒤 본인도 못 여는 규정이 된다(2026-11-15).
    // 접근은 "활성 사용자" 조건이 막으므로 남겨 둬도 비활성 중에는 열리지 않는다.
    const ownPractice = (doc: FirebaseFirestore.QueryDocumentSnapshot) =>
        opts.keepOwnPractice === true && doc.get("practice") === true && doc.get("practiceOwnerUid") === uid;
    const add = (doc: FirebaseFirestore.QueryDocumentSnapshot, patch: Record<string, unknown>) => {
        if (ownPractice(doc)) return;
        const t = targets.get(doc.ref.id) ?? { ref: doc.ref, patch: {} };
        Object.assign(t.patch, patch);
        targets.set(doc.ref.id, t);
    };
    for (const doc of asEditor.docs) add(doc, { editorUids: FieldValue.arrayRemove(uid), editorsRevision: FieldValue.increment(1) });
    for (const doc of asViewer.docs) add(doc, { viewerUids: FieldValue.arrayRemove(uid), viewersRevision: FieldValue.increment(1) });
    if (targets.size === 0) return 0;

    const list = [...targets.values()];
    for (let i = 0; i < list.length; i += BATCH_LIMIT) {
        const batch = db.batch();
        for (const t of list.slice(i, i + BATCH_LIMIT)) batch.update(t.ref, t.patch);
        await batch.commit();
    }

    console.log(`[RegulationEditor] 편집자·열람자 제거: uid=${uid}, orgId=${orgId}, 규정 ${list.length}건(편집자 ${asEditor.size}, 열람자 ${asViewer.size})`);
    return list.length;
}

/** 사용자 문서의 변경 전/후 */
type UserDoc = Record<string, unknown> | undefined;

/** 같은 기관에 남은 채 비활성화만 된 변경인가 — 이때는 본인 연습용 규정을 남긴다 */
export function isDisableOnly(before: UserDoc, after: UserDoc): boolean {
    if (!before || !after) return false;
    const prevOrgId = (before.organizationId as string | undefined) || null;
    const nextOrgId = (after.organizationId as string | undefined) || null;
    return prevOrgId === nextOrgId && after.status === "disabled" && before.status !== "disabled";
}

/**
 * 사용자 문서 변경에서 "편집자 목록을 정리해야 하는 기관"을 고른다.
 *
 * - 문서 삭제 → 변경 전 기관
 * - 소속 기관이 바뀌거나 비워짐 → 변경 전 기관
 * - 비활성화(status가 'disabled'로 전환) → 그 사용자의 기관(변경 후 우선, 없으면 변경 전)
 *
 * 그 밖의 변경(이름·역할 수정 등)은 null.
 */
export function orgToCleanupOnUserChange(before: UserDoc, after: UserDoc): string | null {
    if (!before) return null; // 새 문서 — 떠난 기관이 없다
    const prevOrgId = (before.organizationId as string | undefined) || null;

    if (!after) return prevOrgId;

    const nextOrgId = (after.organizationId as string | undefined) || null;
    if (prevOrgId && prevOrgId !== nextOrgId) return prevOrgId;

    const becameDisabled = after.status === "disabled" && before.status !== "disabled";
    if (becameDisabled) return nextOrgId || prevOrgId;

    return null;
}
