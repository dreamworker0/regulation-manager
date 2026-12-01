/**
 * super — 시스템관리자 운영 화면의 배포 함수 묶음 (차량운행일지 superAdmin 메뉴에서 이식)
 *
 * 운영 대시보드·의견 관리·관리자 관리·헬스 체크·전체 공지.
 * functions/src/index.ts에서 `export * from "./super";`로 연결한다.
 */
import "../core/firebase";

// ── 운영 대시보드 ──
export { refreshDashboardStats } from "../handlers/callable/refreshDashboardStats";
export { nightlyStatsBatch } from "../handlers/scheduled/nightlyStatsBatch";

// ── 의견 관리 ──
export { notifyNewFeedback } from "../handlers/triggers/notifyNewFeedback";
export { sendFeedbackReply } from "../handlers/callable/sendFeedbackReply";

// ── 관리자 관리 ──
export { setSuperAdmin } from "../handlers/callable/setSuperAdmin";

// ── 헬스 체크 ──
export { apiHealthCheck } from "../handlers/callable/apiHealthCheck";
export { setAiSettings } from "../handlers/callable/setAiSettings";

// ── 전체 공지 ──
export { sendBroadcastNotice } from "../handlers/callable/sendBroadcastNotice";
