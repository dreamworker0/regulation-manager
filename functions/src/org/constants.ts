/**
 * org/constants — 기관 가입·심사 흐름이 공유하는 서비스 표기
 *
 * 메일·알림톡·Discord 문구에 서비스명과 URL이 흩어져 있으면 도메인을 바꿀 때 한 곳씩 빠진다.
 * 사용자에게 보이는 서비스명·주소는 여기서만 정의한다.
 */

/** 사용자에게 보이는 서비스명 */
export const SERVICE_NAME = "운영규정 관리";

/** 서비스 주소 — 승인 안내(초대 코드 링크)·메일 버튼이 가리킨다. 끝에 슬래시를 붙이지 않는다. */
export const SERVICE_URL = "https://regulation.socialprism.co.kr";

/** 시스템 관리자 신청 심사 화면 — 신규 신청 알림 메일의 버튼이 가리킨다 */
export const ADMIN_APPLICATIONS_URL = `${SERVICE_URL}/super-admin/applications`;

/** 초대 코드가 담긴 가입 링크 */
export function buildInviteLink(inviteCode: string): string {
    return `${SERVICE_URL}?code=${encodeURIComponent(inviteCode)}`;
}
