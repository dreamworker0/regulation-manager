# 배포 안내 — 운영규정 관리 (`regulation-socialprism`)

## 0. 현재 상태 (2026-11-09 첫 배포 완료)

| 항목 | 상태 | 비고 |
|---|---|---|
| Firebase 프로젝트 | 완료 | `regulation-socialprism`, 계정 ehsheh@gmail.com |
| Blaze 요금제 | 완료 | 결제 계정 연결됨 |
| Firestore | 완료 | asia-northeast3, 관리형 주간 백업 98일 |
| Storage | 완료 | asia-northeast3 |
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

## 2. 배포 순서

```bash
firebase deploy --only firestore:rules,firestore:indexes,storage --project regulation-socialprism
```

```bash
firebase deploy --only functions --project regulation-socialprism
```

```bash
npm run build && firebase deploy --only hosting --project regulation-socialprism
```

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

## 로컬 개발

```bash
npm run emulators
```

```bash
npm run dev:emulator
```

에뮬레이터에서는 App Check를 끈다(`functions/src/core/appCheck.ts`). 비밀값은 `functions/.secret.local`의 더미값을 쓴다.
