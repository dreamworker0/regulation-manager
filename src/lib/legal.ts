/**
 * 약관·처리방침 버전과 서비스 표기.
 *
 * TODO(법무 검토): 아래 버전은 **자리표시 값**이다. 운영자가 이용약관·개인정보 처리방침 본문을
 * 법무 검토한 뒤 실제 시행일(YYYY-MM-DD)로 바꿔야 한다. '0000-'으로 시작하는 동안에는
 * 약관·처리방침 화면 상단에 "검토 전 초안" 경고가 표시된다.
 *
 * 동의 기록 모델(차량운행일지와 같다):
 * - 기관 신청(submitOrgApplication): 이용약관 + 개인정보 처리방침 동의, 두 버전을 함께 보낸다.
 * - 직원 합류(joinOrganization): 이용약관 동의만 보낸다(직원 개인정보의 처리자는 기관이다).
 * - 서버는 버전이 YYYY-MM-DD 형식인지만 검사하고, 동의 일시는 서버 시각으로 기록한다.
 *
 * 시행일 표기는 이 버전에서 파생시킨다(formatLegalVersion) — 본문 표기와 동의 기록에 남는
 * 버전이 어긋나지 않게 하기 위해서다. 개정할 때는 버전만 바꾸고, 지난 개정 이력의 날짜는
 * 각 페이지의 개정 이력에 고정 문자열로 남긴다.
 */
export const TERMS_VERSION = '0000-00-00';
export const PRIVACY_VERSION = '0000-00-00';

/** 시행일 버전이 아직 자리표시 값인가 */
export const isPlaceholderVersion = (version: string) => version.startsWith('0000-');

/** '2026-08-10' → '2026년 8월 10일' */
export const formatLegalVersion = (version: string) => {
    const [year = '', month = '0', day = '0'] = version.split('-');
    return `${year}년 ${Number(month)}월 ${Number(day)}일`;
};

/** 사용자에게 보이는 서비스명 — functions/src/org/constants.ts와 같은 값 */
export const SERVICE_NAME = '운영규정 관리';

/** 서비스 주소 — 끝에 슬래시를 붙이지 않는다 (functions/src/org/constants.ts와 같은 값) */
export const SERVICE_URL = 'https://regulation.socialprism.co.kr';

/** 초대 코드가 담긴 가입 링크 — 알림톡·메일의 링크와 같은 모양 */
export function buildInviteLink(inviteCode: string): string {
    return `${SERVICE_URL}?code=${encodeURIComponent(inviteCode)}`;
}
