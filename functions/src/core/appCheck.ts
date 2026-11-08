/**
 * App Check 강제 여부.
 *
 * 운영에서는 항상 강제한다. Functions 에뮬레이터(FUNCTIONS_EMULATOR=true)에서만 끈다 —
 * 에뮬레이터 환경에는 reCAPTCHA 토큰이 없어 로컬 개발·화면 테스트에서 모든 호출이 401이 되기 때문이다.
 * FUNCTIONS_EMULATOR는 에뮬레이터가 직접 설정하는 값이라 배포 환경에는 존재하지 않는다.
 */
export const ENFORCE_APP_CHECK = process.env.FUNCTIONS_EMULATOR !== "true";
