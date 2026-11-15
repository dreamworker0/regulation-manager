/**
 * 규정 callable 함수 — 설계 04 §4.
 *
 * 각 함수는 같은 모양이다: 권한 확인 → 상태 적재 → shared 엔진(순수 함수)으로 계산 →
 * 큰 데이터 쓰기 → guard 트랜잭션으로 포인터·head 갱신.
 * 규칙 판단은 전부 shared/regulation에 있다. 여기에는 저장과 권한만 있다.
 *
 * 오류: 엔진의 CONFLICT → aborted(409), INVALID → invalid-argument, NOT_ALLOWED → failed-precondition.
 * details.code에 엔진의 세부 코드를, details.issues에 조문별 문제를 담아 화면이 위치를 짚을 수 있게 한다.
 *
 * 2026-11-15부터 역할별 파일로 나눴다 — manageCallables(규정 관리)·draftCallables(초안)·commitCallables(확정·정정)·
 * viewCallables(표시). 이 파일은 함수 이름을 그대로 다시 내보낸다(배포 이름·import 경로 유지).
 */
export { createRegulation, PRACTICE_NAME, createPracticeRegulation, saveRegulationSettings, setRegulationEditors, setRegulationViewers, archiveRegulation, deleteRegulation } from "./manageCallables";
export { saveDraftArticle, deleteDraftArticle, previewImportPlan, applyImport, restoreCommitToDraft } from "./draftCallables";
export { previewCommit, createCommit, createBaseline, previewCorrection, applyCorrection } from "./commitCallables";
export { getVersionView } from "./viewCallables";
export { abolishRegulation, cancelAbolition } from "./abolishCallables";
