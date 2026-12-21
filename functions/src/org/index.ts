/**
 * org — 기관 가입·심사·구성원 흐름의 배포 함수 묶음 (차량운행일지에서 이식)
 *
 * functions/src/index.ts에서 `export * from "./org";`로 연결한다.
 * (전역 옵션 setGlobalOptions — region asia-northeast3·memory 256MiB·concurrency 80 — 은
 *  core/firebase가 설정하므로, index.ts에서 그 import가 이 묶음보다 먼저 와야 한다.)
 */
import "../core/firebase";

// ── 가입 신청·서류 판별 ──
export { submitOrgApplication } from "../handlers/https/submitOrgApplication";
export { ocrDocument } from "../handlers/callable/ocrDocument";
export { autoVerifyDocument } from "../handlers/triggers/autoVerifyDocument";
export { notifyNewApplication } from "../handlers/triggers/notifyNewApplication";
export { getOrgDocumentUrl } from "../handlers/callable/getOrgDocumentUrl";

// ── 심사 결과 통지 ──
export { sendApprovalEmail } from "../handlers/callable/sendApprovalEmail";
export { sendRejectionEmail } from "../handlers/callable/sendRejectionEmail";
export { sendManualApprovalAlimtalk } from "../handlers/callable/sendManualApprovalAlimtalk";
export { sendManualRejectionAlimtalk } from "../handlers/callable/sendManualRejectionAlimtalk";
export { sendInactiveOrgAlimtalkScheduled } from "../handlers/scheduled/sendInactiveOrgAlimtalkScheduled";
export { purgeDeletedOrgsScheduled } from "../handlers/scheduled/purgeDeletedOrgsScheduled";
export { cleanupOrgFilesOnDelete } from "../handlers/triggers/cleanupOrgFilesOnDelete";
export { syncOrgPublicInfo } from "../handlers/triggers/syncOrgPublicInfo";

// ── 구성원 ──
export { joinOrganization } from "../handlers/callable/joinOrganization";
export { regenerateInviteCode } from "../handlers/callable/regenerateInviteCode";
export { sendStaffInvite } from "../handlers/callable/sendStaffInvite";
export { setCustomClaims } from "../handlers/triggers/setCustomClaims";
// 계정 삭제 익명화는 매일 대조로 한다 — 1세대 onUserDelete는 Node 24 전환 때 뺐다(2026-12-10)
export { reconcileDeletedUsersScheduled } from "../handlers/scheduled/reconcileDeletedUsersScheduled";

// ── 기관관리자 설정 ──
export { withdrawOrganization } from "../handlers/callable/withdrawOrganization";

// ── 접속기록 (고시 제16조) ──
export { recordSession } from "../handlers/callable/recordSession";
export { recordExport } from "../handlers/callable/recordExport";

// ── 사용법 도우미 (설명서 기반, Gemini) ──
export { askHelp } from "../handlers/callable/askHelp";
