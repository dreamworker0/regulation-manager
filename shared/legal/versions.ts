/**
 * 약관·처리방침 버전 — 화면(src/lib/legal.ts)과 서버(동의 기록 함수)가 함께 쓰는 하나의 기준(2026-11-15).
 *
 * TODO(법무 검토): 아래 버전은 **자리표시 값**이다. 운영자가 이용약관·개인정보 처리방침 본문을 법무 검토한 뒤
 * 실제 시행일(YYYY-MM-DD)로 바꿔야 한다. '0000-'으로 시작하는 동안에는 약관·처리방침 화면에 "검토 전 초안" 경고가
 * 보이고, 배포 전 검사(npm run verify)가 경고를 낸다(npm run check:legal -- --strict는 실패로 막는다).
 *
 * 동의 기록:
 * - 서버는 이 파일의 현재 버전과 같은 버전에 대한 동의만 받는다(임의 버전·옛 화면의 동의는 거부 → 새로고침 안내).
 * - 동의 일시는 서버 시각, 문서 종류·버전을 함께 남긴다. 그 버전의 문서 본문은 git 기록(이 파일과
 *   src/pages/public/TermsPage.tsx·PrivacyPage.tsx의 같은 시점 커밋)으로 추적한다.
 * - 버전을 올려도 기존 동의 기록은 지우거나 고치지 않는다. 재동의를 받을지는 운영자가 정한다(아직 받지 않음).
 */
export const TERMS_VERSION = '0000-00-00';
export const PRIVACY_VERSION = '0000-00-00';

const VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 시행일 버전이 아직 자리표시 값인가 */
export const isPlaceholderVersion = (version: string) => version.startsWith('0000-');

/**
 * 동의 요청의 버전 검사 — 문제가 없으면 null, 있으면 사용자에게 보일 문구.
 * privacy는 기관 신청(약관+처리방침)에만, 직원 합류는 약관만 보낸다.
 */
export function consentVersionProblem(sent: { terms: unknown; privacy?: unknown }, needPrivacy: boolean): string | null {
    const bad = (v: unknown) => typeof v !== 'string' || !VERSION_PATTERN.test(v);
    if (bad(sent.terms) || (needPrivacy && bad(sent.privacy))) return '동의한 약관 버전 정보가 올바르지 않습니다.';
    if (sent.terms !== TERMS_VERSION || (needPrivacy && sent.privacy !== PRIVACY_VERSION)) {
        return '약관·개인정보 처리방침이 바뀌었습니다. 화면을 새로고침한 뒤 바뀐 내용을 보고 다시 동의해 주세요.';
    }
    return null;
}
