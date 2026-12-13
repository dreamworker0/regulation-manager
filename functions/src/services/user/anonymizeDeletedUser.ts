/**
 * anonymizeDeletedUser — Auth 계정이 지워진 사용자의 문서를 익명화하고 규정 편집자·열람자 목록에서 뺀다
 *
 * 처음에는 1세대 트리거 onUserDelete 안에 있었다. 1세대는 Node 24 런타임을 지원하지 않고 2세대에는
 * 계정 삭제 트리거가 없어, 매일 대조하는 예약 함수(reconcileDeletedUsersScheduled)로 옮기려고
 * 떼어 냈다(2026-12-05). 2026-12-10 onUserDelete를 빼서 지금은 그 예약 함수만 쓴다.
 *
 * users 문서는 지우지 않고 익명화한다(감사 기록·규정 변경 이력의 작성자 uid가 가리키는 대상이
 * 사라지지 않게). 소속 기관이 있었다면 그 기관 규정의 편집자 목록(editorUids)에서 uid를 뺀다.
 *
 * 익명화 update가 status를 'disabled'로 바꾸므로 setCustomClaims 트리거도 같은 정리를 시도한다.
 * 여기서 직접 한 번 더 하는 이유: 이미 비활성인 계정을 삭제하면 상태 전환이 없어 그쪽이 돌지 않고,
 * arrayRemove는 멱등이라 두 번 실행돼도 결과가 같다.
 *
 * 오류는 던지지 않고 기록만 남긴다 — 트리거·배치 모두 한 사람 실패로 멈추면 안 된다.
 * @returns 익명화를 마쳤으면 true(문서가 없거나 실패하면 false)
 */
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { log } from "../../utils/helpers";
import { removeEditorFromOrgRegulations } from "../organization/removeRegulationEditor";

export async function anonymizeDeletedUser(uid: string, fn: string): Promise<boolean> {
    const db = getFirestore();
    const userRef = db.collection("users").doc(uid);
    let orgId: string | null = null;
    let done = false;
    try {
        const snap = await userRef.get();
        if (!snap.exists) {
            log("INFO", fn, "유저 문서가 존재하지 않아 익명화를 생략합니다.", { uid });
            return false;
        }
        orgId = (snap.data()?.organizationId as string | undefined) || null;

        await userRef.update({
            name: "*** (탈퇴된 사용자)",
            email: `deleted-user-${uid}@example.com`,
            phone: "***-****-****",
            status: "disabled",
            photoURL: "",
            deletedAt: FieldValue.serverTimestamp(),
        });
        done = true;
        log("INFO", fn, "유저 익명화 처리 완료", { uid });
    } catch (error: unknown) {
        // error가 null이거나 원시 타입일 수 있어 객체 가드 후 접근한다.
        const e = error && typeof error === "object" ? (error as { code?: number; message?: string }) : {};
        if (e.code === 5) {
            // 조회와 갱신 사이에 문서가 지워진 경우
            log("INFO", fn, "유저 문서가 존재하지 않아 익명화를 생략합니다.", { uid });
        } else {
            log("ERROR", fn, "유저 익명화 실패", { uid, error: e.message ?? String(error) });
        }
    }

    if (orgId) {
        try {
            await removeEditorFromOrgRegulations(orgId, uid);
        } catch (error: unknown) {
            log("ERROR", fn, "규정 편집자 정리 실패", { uid, orgId, error: (error as Error)?.message ?? String(error) });
        }
    }
    return done;
}
