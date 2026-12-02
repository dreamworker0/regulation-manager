/**
 * params — Cloud Functions 시크릿 파라미터 중앙 정의
 *
 * 실제 크리덴셜(외부 서비스 인증 정보)은 defineString/.env 평문이 아닌
 * Google Secret Manager(defineSecret)로 관리한다 (2026-07-11 평가 지적 대응).
 *
 * 배포 전제: 각 시크릿이 미리 등록되어 있어야 배포가 성공한다.
 *   firebase functions:secrets:set <NAME>
 * 그리고 functions/.env에서 동일 키를 제거해야 한다 (이름 충돌 시 배포 거부).
 *
 * 사용 규칙: 이 시크릿을 (간접적으로라도) 읽는 함수는 정의 옵션에
 * `secrets: [...]`를 선언해야 런타임 환경변수(process.env)로 주입된다.
 */
import { defineSecret } from "firebase-functions/params";

/**
 * Gemini API 키 — core/gemini를 (간접적으로라도) 쓰는 함수 전부:
 * ocrDocument·autoVerifyDocument·submitOrgApplication(documentScreen 프리스크린).
 *
 * 2026-09-02 이관. 과금 LLM 키인데 defineString(functions/.env 평문)으로 남아 있어 위 정책과 어긋났다.
 * 함께 지적된 TMAP_API_KEY·HOLIDAY_API_KEY는 이관하지 않는다 — 같은 키가 프론트 번들에
 * VITE_TMAP_API_KEY·VITE_HOLIDAY_API_KEY로 이미 공개돼 있어 서버 사본만 감춰도 얻는 것이 없고,
 * DISCORD_WEBHOOK_URL은 선택 항목(셀프호스팅 §4-2)이라 시크릿으로 강제하면 값이 없는 배포가 막힌다.
 */
export const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");

/**
 * 법제처 국가법령정보센터 OPEN API 인증키(OC) — 법령 대조 점검(reviewRegulationLaws)·법령 개정 확인(checkLawChanges, 2026-12-02).
 * open.law.go.kr에서 무료로 신청한다. 운영자가 `firebase functions:secrets:set LAW_OC`로 직접 넣는다(채팅·저장소에 두지 않음).
 */
export const LAW_OC = defineSecret("LAW_OC");

/**
 * Anthropic Claude API 키 — 상의·개정 요약·법령 점검의 기본 AI(core/claude, 2026-12-01). 시스템관리자가 AI 설정에서 기능마다 Gemini로 바꿀 수 있다.
 * 회사 Claude 계정의 API 크레딧으로 써서, 키가 없거나 크레딧이 떨어지면 Gemini로 넘어간다.
 * 이 키를 쓸 수 있는 함수: consultDraft·draftRevisionSummary·reviewRegulationLaws·apiHealthCheck.
 * 운영자가 `firebase functions:secrets:set ANTHROPIC_API_KEY`로 직접 넣는다(채팅·저장소에 두지 않음).
 */
export const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");

/** Gmail SMTP 앱 비밀번호 — core/mailer 사용 함수 전부 */
export const GMAIL_APP_PASSWORD = defineSecret("GMAIL_APP_PASSWORD");


/** 알림톡 Cafe24 프록시 인증 토큰 — services/alimtalk 사용 함수 전부 */
export const ALIMTALK_PROXY_TOKEN = defineSecret("ALIMTALK_PROXY_TOKEN");
