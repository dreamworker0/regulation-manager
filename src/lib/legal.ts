/**
 * 약관·처리방침 버전과 서비스 표기.
 * 버전의 기준은 shared/legal/versions.ts — 서버도 같은 값으로 동의 요청을 검사한다(2026-11-15).
 * 시행일 표기는 이 버전에서 파생시킨다(formatLegalVersion) — 본문 표기와 동의 기록에 남는 버전이 어긋나지 않게.
 */
export { isPlaceholderVersion, PRIVACY_VERSION, TERMS_VERSION } from '../../shared/legal/versions';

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
