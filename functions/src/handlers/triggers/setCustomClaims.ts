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
import { captureError, flushSentry } from "../../core/sentry";
import { memberChangeEntries, writeChangeEntries } from "../../services/audit/changeAudit";
import { removeEditorFromOrgRegulations, orgToCleanupOnUserChange, isDisableOnly } from "../../services/organization/removeRegulationEditor";

const VALID_ROLES = ["superAdmin", "admin", "employee"];

/**
 * 사용자 문서 → 클레임.
 * 비활성(status === "disabled") 사용자는 orgId를 비운다. Rules의 isOrgMember가 거짓이 되어
 * 기관 데이터를 읽을 수 없게 된다. role은 employee로 낮춘다(관리자 권한도 함께 끊는다).
 * 다시 활성화하면 문서 값대로 복원된다.
 */
/**
 * Auth 호출을 잠깐 쉬었다 다시 해 본다(최대 3번) — 2026-12-13 보안 점검.
 * 트리거 전체 재시도는 접속기록·편집자 정리까지 다시 돌리므로 쓰지 않는다. 계정이 없는 것은 다시 해도 같아 바로 넘긴다.
 * 끝내 실패하면 문서와 권한 표시가 어긋난 채 남는데(다음 같은 역할 쓰기는 '바뀐 것 없음'으로 넘어간다),
 * 쓰기 규칙이 문서의 역할도 보므로 권한이 넓어지지는 않는다 — 오류 알림으로 사람이 보게 한다.
 */
export async function withAuthRetry<T>(fn: () => Promise<T>, waitMs = [500, 1500]): Promise<T> {
    for (let i = 0; ; i++) {
        try {
            return await fn();
        } catch (err) {
            if ((err as { code?: string }).code === "auth/user-not-found" || i >= waitMs.length) throw err;
            await new Promise((r) => setTimeout(r, waitMs[i]));
        }
    }
}

export function claimsFor(doc: Record<string, unknown>): { role: string; orgId: string | null; disabled: boolean } {
    if (doc.status === "disabled") return { role: "employee", orgId: null, disabled: true };
    return {
        role: VALID_ROLES.includes(doc.role as string) ? (doc.role as string) : "employee",
        orgId: (doc.organizationId as string) || null,
        disabled: false,
    };
}

const ROLE_RANK: Record<string, number> = { employee: 0, admin: 1, superAdmin: 2 };

/**
 * 다른 사람이 이 사용자의 역할을 낮췄는가(시스템관리자·기관관리자 해제) — 그렇다면 로그인을 끊는다(2026-12-13).
 * 본인이 스스로 기관을 떠나며 employee가 된 경우(lastEditedByUid가 본인)는 끊지 않는다 — 곧바로 다른 기관에 가입해야 한다.
 */
export function isDowngrade(
    prev: ReturnType<typeof claimsFor>,
    next: ReturnType<typeof claimsFor>,
    after?: Record<string, unknown>,
    uid?: string,
): boolean {
    if ((ROLE_RANK[next.role] ?? 0) >= (ROLE_RANK[prev.role] ?? 0)) return false;
    return !(after && uid && after.lastEditedByUid === uid);
}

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

        // 0. 직원 관리 접속기록 — 실패해도 아래 처리를 막지 않는다(writeChangeEntries가 삼킨다)
        await writeChangeEntries(memberChangeEntries(uid, before, after));

        // 1. 규정 편집자 정리 — Claims 동기화와 독립적으로 수행한다.
        //    (Auth 계정이 없어 Claims가 실패해도 편집자 목록은 정리돼야 한다)
        const cleanupOrgId = orgToCleanupOnUserChange(before, after);
        if (cleanupOrgId) {
            try {
                await removeEditorFromOrgRegulations(cleanupOrgId, uid, { keepOwnPractice: isDisableOnly(before, after) });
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
            const newClaims = claimsFor(after);

            if (before) {
                const prev = claimsFor(before);
                if (prev.role === newClaims.role && prev.orgId === newClaims.orgId && prev.disabled === newClaims.disabled) {
                    return;
                }
            }

            // 비활성화 순간 갱신 토큰을 폐기한다 — 지금 쓰는 ID 토큰이 만료(최대 1시간)되면 다시 받을 수 없다.
            // Rules는 클레임(orgId)으로 판정하므로, 토큰이 갱신되는 순간 기관 데이터 접근이 끊긴다.
            // 권한이 내려갈 때(시스템관리자·기관관리자 해제, 기관에서 빠짐)도 같은 이유로 끊는다(2026-12-13 보안 점검).
            if ((newClaims.disabled && !(before && claimsFor(before).disabled)) || (before && isDowngrade(claimsFor(before), newClaims, after, uid))) {
                await withAuthRetry(() => getAuth().revokeRefreshTokens(uid));
            }

            // 활성 사용자의 클레임 모양은 {role, orgId} 그대로 둔다 — disabled는 비활성일 때만 싣는다
            await withAuthRetry(() => getAuth().setCustomUserClaims(
                uid,
                newClaims.disabled ? newClaims : { role: newClaims.role, orgId: newClaims.orgId },
            ));
            console.log(
                `[CustomClaims] Claims 설정 완료: ${uid} → role=${newClaims.role}, orgId=${newClaims.orgId}, disabled=${newClaims.disabled}`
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
            captureError(err, { fn: "setCustomClaims", uid });
            await flushSentry();
        }
    }
);
