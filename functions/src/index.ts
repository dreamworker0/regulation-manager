/**
 * Cloud Functions 진입점 — 새 함수는 여기서 export해야 배포된다.
 */
import "./core/firebase";

// 기관 가입·AI 서류 인증·초대코드·알림톡·권한 클레임 (차량운행일지 보일러플레이트에서 이식)
export * from "./org";

// 규정 (설계 04 §4) — 규칙 판단은 shared/regulation, 여기서는 권한·저장
export * from "./regulation";
// 상위 법령 연동 — 법제처 OPEN API(시크릿 LAW_OC)
export { checkRegulationLaws } from "./law/lawCheck";
export { reviewRegulationLaws } from "./law/lawReview";

// 시스템관리자 운영 화면 — 대시보드·의견·관리자·헬스 체크·전체 공지 (차량운행일지에서 이식)
export * from "./super";
