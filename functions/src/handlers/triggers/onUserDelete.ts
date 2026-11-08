/**
 * onUserDelete — Auth 계정 삭제 시 사용자 문서 익명화 + 규정 편집자 정리
 *
 * users 문서는 지우지 않고 익명화한다(감사 기록·규정 변경 이력의 작성자 uid가 가리키는 대상이
 * 사라지지 않게). 소속 기관이 있었다면 그 기관 규정의 편집자 목록(editorUids)에서 uid를 뺀다.
 *
 * 익명화 update가 status를 'disabled'로 바꾸므로 setCustomClaims 트리거도 같은 정리를 시도한다.
 * 여기서 직접 한 번 더 하는 이유: 이미 비활성인 계정을 삭제하면 상태 전환이 없어 그쪽이 돌지 않고,
 * arrayRemove는 멱등이라 두 번 실행돼도 결과가 같다.
 */
import * as functions from 'firebase-functions/v1';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { log } from "../../utils/helpers";
import { removeEditorFromOrgRegulations } from "../../services/organization/removeRegulationEditor";

export const onUserDelete = functions
    .region('asia-northeast3')
    .auth.user()
    .onDelete(async (user) => {
        const uid = user.uid;
        const db = getFirestore();

        const userRef = db.collection('users').doc(uid);
        let orgId: string | null = null;
        try {
            const snap = await userRef.get();
            if (!snap.exists) {
                log('INFO', 'onUserDelete', '유저 문서가 존재하지 않아 익명화를 생략합니다.', { uid });
                return;
            }
            orgId = (snap.data()?.organizationId as string | undefined) || null;

            await userRef.update({
                name: '*** (탈퇴된 사용자)',
                email: `deleted-user-${uid}@example.com`,
                phone: '***-****-****',
                status: 'disabled',
                photoURL: '',
                deletedAt: FieldValue.serverTimestamp()
            });
            log('INFO', 'onUserDelete', '유저 익명화 처리 완료', { uid });
        } catch (error: unknown) {
            // error가 null이거나 원시 타입일 수 있어 객체 가드 후 접근한다.
            const e = error && typeof error === 'object' ? (error as { code?: number; message?: string }) : {};
            if (e.code === 5) {
                // 조회와 갱신 사이에 문서가 지워진 경우
                log('INFO', 'onUserDelete', '유저 문서가 존재하지 않아 익명화를 생략합니다.', { uid });
            } else {
                log('ERROR', 'onUserDelete', '유저 익명화 실패', { uid, error: e.message ?? String(error) });
            }
        }

        if (orgId) {
            try {
                await removeEditorFromOrgRegulations(orgId, uid);
            } catch (error: unknown) {
                log('ERROR', 'onUserDelete', '규정 편집자 정리 실패', { uid, orgId, error: (error as Error)?.message ?? String(error) });
            }
        }
    });
