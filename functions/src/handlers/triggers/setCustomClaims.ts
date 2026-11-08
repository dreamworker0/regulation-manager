/**
 * setCustomClaims — 사용자 문서 변경 시 Custom Claims 자동 설정 + 규정 편집자 정리
 *
 * users/{uid} 문서가 생성/수정/삭제될 때 Firebase Auth Custom Claims를 동기화.
 * Claims에 role과 orgId를 저장하여 Firestore 보안 규칙에서 get() 호출 없이
 * 역할/기관 검증이 가능하도록 함.
 *
 * 사용자가 기관을 떠나거나(organizationId 변경·비움) 비활성화되거나 문서가 삭제되면,
 * 떠난 기관의 규정 편집자 목록(editorUids)에서 그 uid를 뺀다 (services/organization/removeRegulationEditor).
 */
import { onDocumentWritten } from "firebase-functions/firestore";
import { getAuth } from "firebase-admin/auth";
import { removeEditorFromOrgRegulations, orgToCleanupOnUserChange } from "../../services/organization/removeRegulationEditor";

export const setCustomClaims = onDocumentWritten(
    {
        document: "users/{uid}",
        region: "asia-northeast3",
        // cloud-functions.md §3.2의 기본값(256MiB). 문서 1건만 처리한다.
        memory: "256MiB",
    },
    async (event) => {
        const uid = event.params.uid;
        const before = event.data?.before?.data();
        const after = event.data?.after?.data();

        // 1. 규정 편집자 정리 — Claims 동기화와 독립적으로 수행한다.
        //    (Auth 계정이 없어 Claims가 실패해도 편집자 목록은 정리돼야 한다)
        const cleanupOrgId = orgToCleanupOnUserChange(before, after);
        if (cleanupOrgId) {
            try {
                await removeEditorFromOrgRegulations(cleanupOrgId, uid);
            } catch (err: unknown) {
                // 트리거를 실패시키지 않는다 — 재시도 대상이 아니고(설정상 retry 없음),
                // 남은 uid는 접근 판정의 "같은 기관 + 활성 사용자" 조건이 막는다.
                console.error(`[CustomClaims] 규정 편집자 정리 실패: ${uid} (org=${cleanupOrgId})`, err);
            }
        }

        // 2. Custom Claims 동기화
        try {
            if (!after) {
                // 문서 삭제 → Claims 초기화
                await getAuth().setCustomUserClaims(uid, {});
                console.log(`[CustomClaims] Claims 초기화: ${uid}`);
                return;
            }

            // 시스템에 정의된 역할만 Claims에 반영 — 예상 밖 값이 문서에 들어와도 권한 상승으로 이어지지 않도록 employee로 강등
            const VALID_ROLES = ["superAdmin", "admin", "employee"];
            const newClaims = {
                role: VALID_ROLES.includes(after.role) ? after.role : "employee",
                orgId: after.organizationId || null,
            };

            // 변경 전 Claims와 비교하여 불필요한 업데이트 방지
            if (before) {
                const prevRole = before.role || "employee";
                const prevOrgId = before.organizationId || null;
                if (prevRole === newClaims.role && prevOrgId === newClaims.orgId) {
                    // role, orgId 변경 없으면 스킵
                    return;
                }
            }

            await getAuth().setCustomUserClaims(uid, newClaims);
            console.log(
                `[CustomClaims] Claims 설정 완료: ${uid} → role=${newClaims.role}, orgId=${newClaims.orgId}`
            );
        } catch (err: unknown) {
            // Auth에 존재하지 않는 UID인 경우 (문서만 있고 Auth 계정이 없는 경우)
            const authErr = err as { code?: string };
            if (authErr.code === "auth/user-not-found") {
                console.warn(
                    `[CustomClaims] Auth 계정 없음, Claims 설정 스킵: ${uid}`
                );
                return;
            }
            console.error(`[CustomClaims] Claims 설정 실패: ${uid}`, err);
        }
    }
);
