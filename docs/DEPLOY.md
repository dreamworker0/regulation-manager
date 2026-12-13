# 배포 안내 — 운영규정 관리 (`regulation-socialprism`)

## 0. 현재 상태 (2026-11-09 첫 배포 완료)

| 항목 | 상태 | 비고 |
|---|---|---|
| Firebase 프로젝트 | 완료 | `regulation-socialprism`, 계정 ehsheh@gmail.com |
| Blaze 요금제 | 완료 | 결제 계정 연결됨 |
| Firestore | 완료 | asia-northeast3, 관리형 주간 백업 98일 |
| Storage | 완료 | asia-northeast3, 소프트 삭제 7일 |
| Firestore 삭제 방지 | 완료 | 2026-11-14 delete protection 켬 |
| Google 문서로 열기 | 완료 | 2026-11-14 Drive API·`drive.file` 범위·운영 스위치 켬, 기관별 토글(설정 › 기능 사용, 기본 꺼짐) |
| 원격 저장소 | 완료 | GitHub `dreamworker0/regulation-manager`(공개, 2026-12-05부터) — Actions는 빠른 검사(CI)만 GitHub 서버에서, 배포는 이 PC에서 |
| Google 로그인 | 완료 | 승인 도메인에 `regulation.socialprism.co.kr` 추가함 |
| 웹 앱 등록 | 완료 | 설정값은 `.env.local`(git 제외) |
| App Check | 완료 | reCAPTCHA Enterprise 키 `6Lf0KxYu…`(공개값) 생성·등록, 프런트 연결 |
| 비밀값 3개 | 완료 | 차량운행일지 값 복사, 해시 비교로 동일 확인 |
| 첫 배포 | 완료 | 규칙·인덱스·Storage, Functions 29개, Hosting → https://regulation-socialprism.web.app |
| 서명 URL 권한(3-1) | 완료 | 2026-11-09 운영자가 PowerShell로 실행 |
| Functions 환경변수 | 완료 | `functions/.env`(git 제외) — 차량운행일지와 같은 Gmail·알림톡 프록시·Discord |

## 1. 비밀값 등록 (운영자가 직접)

차량운행일지 프로젝트의 값을 그대로 복사한다. 값이 화면에 출력되지 않도록 파이프로 넘긴다.
**Git Bash에서 실행한다** — PowerShell 5.1의 파이프는 값 끝에 줄바꿈을 붙여 키가 깨진다.

```bash
for s in GEMINI_API_KEY GMAIL_APP_PASSWORD ALIMTALK_PROXY_TOKEN; do gcloud secrets versions access latest --secret=$s --project=vehicle-drive-log | gcloud secrets create $s --project=regulation-socialprism --replication-policy=automatic --data-file=-; done
```

확인 (이름만 나온다):

```bash
gcloud secrets list --project=regulation-socialprism --format="value(name)"
```

값을 바꿔야 할 때: `gcloud secrets versions add <이름> --project=regulation-socialprism --data-file=-`

이 프로젝트에만 있는 시크릿(운영자가 `firebase functions:secrets:set <이름> --project regulation-socialprism`로 직접 넣는다):

- `LAW_OC` — 법제처 OPEN API 인증키(법령 대조 점검)
- `ANTHROPIC_API_KEY` — Claude API 키(2026-12-01). AI와 상의·AI 개정 요약 초안·법령 대조 점검의 기본 AI다(시스템관리자 › 헬스 체크 › AI 사용 설정에서 기능마다 Gemini로 바꿀 수 있다).
  키가 없거나 크레딧이 떨어지면 그 기능은 Gemini로 넘어간다. 키를 바꾸면 consultDraft·draftRevisionSummary·reviewRegulationLaws·apiHealthCheck를 다시 배포해야 새 값을 쓴다.

## 2. 배포 순서

2026-11-15부터 배포는 스크립트 하나로 한다. 커밋 확인 → 빠른 검사 → 함수 생성·삭제 사전 확인 → 웹 → 규칙·색인·Storage 규칙 → 함수(default) → 함수(doc) → 운영 확인 순서로 진행한다.

```bash
npm run deploy -- --dry-run
```

```bash
npm run deploy
```

- 일부만: `npm run deploy -- --only hosting,rules,functions`(default·doc만 따로도 됨). 순서는 항상 웹 먼저, 함수 나중.
- 커밋하지 않은 변경이 있으면 멈춘다. 운영에 없는 새 함수가 생기면 멈춘다(확인 후 `--allow-new-functions`). 소스에서 사라진 운영 함수는 지우지 않고 멈춘다.
- 비밀값 파일이 없으면 아무것도 올리지 않고 멈춘다(2026-12-09): 웹 설정(`.env.local`의 `VITE_FIREBASE_*`·`VITE_RECAPTCHA_SITE_KEY`, 프로젝트 ID까지),
  함수 설정(`functions/.env`에 소스가 `define…`로 선언한 이름과 `GMAIL_USER`·`ALIMTALK_PROXY_URL` 값 — `ADMIN_NOTIFICATION_EMAIL`은 비면 `GMAIL_USER`로 보내 선택). 웹을 올리기 직전에는
  빌드 결과에 Firebase 설정값이 실제로 들었는지 한 번 더 본다. 값은 출력하지 않는다.
  2026-12-08에 비밀값을 압축 백업(`regulation-secrets.zip`)으로만 둔 채 배포해 웹이 설정 없이 올라가 운영이 약 5분 빈 화면이었다(hosting 이력에서 직전 판으로 되돌려 복구).
  되돌리기: Firebase 콘솔 › Hosting › 출시 기록에서 직전 판 '롤백', 또는 Hosting REST `channels/live/releases?versionName=…`.
- 단계가 실패하면 남은 단계만 이어서 하는 명령을 알려 준다. `firebase deploy`에 `--force`는 쓰지 않는다.
- 아래 명령은 스크립트가 내부에서 쓰는 것과 같다(직접 칠 일은 드물다): `firebase deploy --only hosting|firestore:rules,firestore:indexes,storage|functions:default|functions:doc --project regulation-socialprism --non-interactive`

처음 Functions 배포 때 "2세대 Functions를 처음 써서 설정에 시간이 더 걸린다"며 일부가 실패할 수 있다 — 몇 분 뒤 실패한 함수만 다시 배포하면 된다(2026-11-09 실제로 11개 실패 후 재시도 성공).
Cloud Functions·Cloud Build·Artifact Registry·Cloud Run·Eventarc API가 자동으로 켜진다(몇 분 걸림).
배포 후 Artifact Registry 정리 정책을 물으면 1일 보관으로 설정한다(이미지 보관 비용 방지).

## 3. 배포 후 1회 설정

### 3-1. 서명 URL 권한 (기관 증빙 서류 보기)
`getOrgDocumentUrl`은 Storage 서명 URL을 만든다. 실행 서비스 계정에 자기 자신에 대한 토큰 생성 권한이 필요하다.

```bash
gcloud iam service-accounts add-iam-policy-binding 244689651607-compute@developer.gserviceaccount.com --member="serviceAccount:244689651607-compute@developer.gserviceaccount.com" --role="roles/iam.serviceAccountTokenCreator" --project=regulation-socialprism
```

### 3-2. 도메인 연결
Firebase 콘솔 → Hosting → 커스텀 도메인 추가 → `regulation.socialprism.co.kr`
안내되는 DNS 레코드를 socialprism.co.kr DNS(차량운행일지 `drivelog` 레코드가 있는 곳)에 추가한다. 인증서 발급까지 최대 24시간.

### 3-3. 시스템관리자 지정
첫 시스템관리자(superAdmin)는 콘솔에서 지정한다: Firestore `users/{본인 uid}` 문서의 `role`을 `superAdmin`으로.
(`setCustomClaims` 트리거가 클레임을 맞춘다. 다시 로그인하면 적용)

## 4. 출시 전 남은 결정

- 이용약관·개인정보처리방침: 법무 검토 후 `src/lib/legal.ts`의 `TERMS_VERSION`·`PRIVACY_VERSION`을 실제 시행일로
- 알림톡 템플릿 UN_4742~4744 검수 승인 확인, 서브타이틀 파라미터 필요 여부 실제 발송으로 확인
- 자동 반려 키워드(종교단체·학교·병원) 유지 여부

## 4-1. 함수 런타임 Node 24 전환 (2026-12-05 시작, 2026-12-10 소스 전환 — 운영 배포 전)

`functions`(기본 묶음)의 `onUserDelete`는 1세대 함수라 Node 24를 쓸 수 없고, 2세대에는 계정 삭제 트리거가 없다.
같은 일(익명화·규정 편집자 정리, `services/user/anonymizeDeletedUser.ts`)을 매일 대조하는 2세대 예약 함수
`reconcileDeletedUsersScheduled`(새벽 4:10)가 이어받는다. 두 번에 나눠 배포한다.

1. 1차: `reconcileDeletedUsersScheduled` 추가(런타임 22, `onUserDelete` 유지). 새 함수라 확인 뒤 `--allow-new-functions`.
   배포 다음 날 기록에서 `삭제 계정 대조 끝`(anonymized 0, aborted false가 정상)을 확인한다.
2. 2차: 소스에서 `onUserDelete`를 빼고 `functions`·`functions-doc` engines와 CI를 24로. 배포 스크립트는 사라진 함수를
   지우지 않으므로 운영의 `onUserDelete`를 확인 받고 먼저 지운 뒤(`firebase functions:delete onUserDelete --region asia-northeast3`) 배포한다.

진행: 1차 배포 뒤 12-05~09 매일 `삭제 계정 대조 끝`(14명 확인, 후보 0, aborted false)을 확인했다. 2차 소스 변경은
2026-12-10에 했다(engines·CI 24, `onUserDelete` 삭제). 남은 일: 운영 `onUserDelete` 삭제 → `npm run deploy`(함수 57개가 Node 24로 다시 올라간다).
지우는 순간부터 다음 새벽 4:10 대조까지 지운 계정의 익명화가 늦어질 수 있다(계정은 콘솔에서만 지우므로 그 사이 지울 일이 없으면 영향 없음).

## 로컬 개발

```bash
npm run emulators
```

```bash
npm run dev:emulator
```

에뮬레이터에서는 App Check를 끈다(`functions/src/core/appCheck.ts`). 비밀값은 `functions/.secret.local`의 더미값을 쓴다.

## 5. Google 문서로 열기 켜기 (선택)

규정 보기 › [HWPX 저장 ▾] 메뉴의 "Google 문서로 열기"는 확정본 DOCX를 사용자의 Google 드라이브에 올려 Google 문서로 바꿉니다. 권한은 `drive.file`(이 앱이 만든 파일에만 접근)입니다. 아래 준비가 끝나기 전에는 메뉴에 보이지 않습니다.

**2026-11-14 운영 준비 완료(1~3).** 운영 스위치를 켠 뒤에도 기관마다 기관관리자가 **설정 › 기능 사용 › Google 문서로 열기**를 켜야 메뉴가 생깁니다(`organizations/{id}.features.googleDocsExport`, 기본 꺼짐).

1. Google Cloud 콘솔(`regulation-socialprism`) → API 및 서비스 → 라이브러리 → **Google Drive API** 사용 설정
2. API 및 서비스 → OAuth 동의 화면 → 범위(데이터 액세스) → `https://www.googleapis.com/auth/drive.file` 추가
   - 콘솔이 앱 확인(심사)을 요구하면 그 안내를 따릅니다. 심사 전에는 사용자에게 "확인되지 않은 앱" 경고가 뜰 수 있습니다.
3. `.env.local`에 `VITE_GOOGLE_DOCS_EXPORT=true`를 넣고 다시 빌드·배포합니다.
4. 실제 서비스에서 규정 하나를 "Google 문서로 열기"로 만들어 열리는지 확인합니다(에뮬레이터에서는 시험할 수 없습니다).
