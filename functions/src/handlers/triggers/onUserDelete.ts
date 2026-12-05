/**
 * onUserDelete — Auth 계정 삭제 시 사용자 문서 익명화 + 규정 편집자 정리
 *
 * 하는 일은 services/user/anonymizeDeletedUser.ts에 있다.
 *
 * ⚠️ 없앨 예정(2026-12-05): 1세대 함수라 Node 24 런타임을 쓸 수 없다(2세대에는 계정 삭제 트리거가 없다).
 * 같은 일을 매일 대조하는 2세대 예약 함수 reconcileDeletedUsersScheduled가 이어받는다.
 * 그 함수가 운영에서 도는 것을 확인한 뒤 이 트리거를 빼고 functions 런타임을 24로 올린다.
 */
import * as functions from 'firebase-functions/v1';
import { anonymizeDeletedUser } from "../../services/user/anonymizeDeletedUser";

export const onUserDelete = functions
    .region('asia-northeast3')
    .auth.user()
    .onDelete(async (user) => {
        await anonymizeDeletedUser(user.uid, 'onUserDelete');
    });
