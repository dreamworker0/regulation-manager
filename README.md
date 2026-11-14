# 운영규정 관리

사회복지기관용 운영규정 버전 관리 서비스. 규정을 초안으로 고치고, 승인 정보와 함께 확정본으로 쌓고,
날짜별 현행·개정 연혁·신구조문대비표를 보여 준다. 차량운행일지 프로젝트를 보일러플레이트로 썼다.

- 운영: https://regulation-socialprism.web.app (Firebase 프로젝트 `regulation-socialprism`, 지역 `asia-northeast3`)
- 배포·운영 설정·출시 전 남은 결정: [`docs/DEPLOY.md`](docs/DEPLOY.md)
- 오픈소스 고지: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)(옮겨 온 코드·직접 쓰는 오픈소스 라이선스), 화면 안내는 `/open-source`
- 요구사항·테스트 시나리오·데이터 모델 원본: `D:\apps\운영규정확인프로그램\새프로젝트_전달자료\` (01 명세, 02 시나리오, 04 데이터 모델)

## 구성

| 폴더 | 내용 |
|---|---|
| `src/` | 웹 앱 — React 19, Vite 7, Tailwind 4. 기관 신청·합류, 규정 보기·연혁·신구대비·편집·가져오기·확정·단순 정정, 기관관리자 대시보드·통계·접속기록·설정, 시스템관리자 메뉴, 사용법 도우미 |
| `functions/` | Cloud Functions v2 (약 45개) — 규정 쓰기 callable(초안 저장·확정·정정 등은 모두 서버에서), 기관·직원 관리, 기관 신청 서류 자동 확인, 알림톡·Discord 알림, 예약 작업(통계 집계, 삭제 기관·연습 규정·저장소 찌꺼기 정리, 미사용 기관 알림) |
| `functions-doc/` | 옛 한글(.hwp) 읽기 함수 `readHwpFile` — kordoc(MIT)을 쓰는 별도 함수 묶음(codebase `doc`). 선택 의존성(OCR 등)을 빼고 설치해 기본 묶음과 무게를 나눈다. 기본 묶음만 배포할 때는 `--only functions:default` |
| `shared/regulation/` | 웹과 함수가 함께 쓰는 규정 엔진(아래). Firebase·DOM 의존 없음 |
| `firestore.rules` · `storage.rules` · `tests/` | 보안 규칙과 규칙 테스트 |
| `firestore.indexes.json` | 복합 색인과 TTL(`auditLogs`·`_rateLimits`의 `expiresAt`) |
| `scripts/` | 에뮬레이터 시드 등 운영 보조 스크립트 |

**내려받기·내보내기:** 규정 보기와 신구조문대비표를 HWPX(한글)·DOCX(워드)·TXT·HTML·MD로 저장하고, 웹에서 바로 인쇄·PDF로 낼 수 있다.
Google 문서로 열기는 기관별 토글(설정 › 기능 사용, 기본 꺼짐)이다.

**쓰기 원칙:** 규정 데이터는 화면이 직접 쓰지 않는다. callable이 규정 문서의 기준값(guard)을 트랜잭션으로 확인한 뒤
새 리비전·확정본을 쓰고 포인터만 바꾼다(`functions/src/regulation/store.ts` 머리말). 보안 규칙은 읽기 범위와 화면이 직접 쓰는 몇 필드만 연다.

## 명령

```bash
npm install && (cd functions && npm install)

npm run dev                 # 웹 개발 서버 (운영 Firebase에 붙음 — .env.local 필요)
npm run emulators           # 에뮬레이터(auth·firestore·functions·storage). 먼저 functions에서 npm run build
npm run dev:emulator        # 에뮬레이터에 붙는 웹 개발 서버 (5174)
npm run seed:emulator       # 테스트 기관·계정 3개(super/admin/staff@test.local) 넣기

npm run type-check          # 웹 타입 검사
npm test                    # 웹·shared 단위 테스트 (vitest)
npm run test:rules          # 보안 규칙 테스트 (에뮬레이터를 스스로 띄움)
npm run test:functions:emulator   # 규정 callable 통합 테스트 (에뮬레이터를 스스로 띄움)
npm run test:e2e            # 핵심 흐름 브라우저 테스트(편집→확정→조회→신구대비, 이 PC의 Chrome, 에뮬레이터를 스스로 띄움)
npm run verify              # 배포 전 검사 전부 (verify:quick은 에뮬레이터 검사 제외)
cd functions && npx tsc --noEmit && npx jest --testPathIgnorePatterns=emulator --testPathIgnorePatterns=lib   # 함수 단위 테스트
npm run build               # 웹 빌드
```

배포는 GitHub Actions 없이 이 PC에서 한다(자세한 순서는 `docs/DEPLOY.md`).
배포 전에는 `npm run verify`로 타입 검사·단위 테스트·보안 규칙·통합·핵심 흐름 브라우저 테스트·빌드를 한 번에 돌린다(하나라도 실패하면 실패, 에뮬레이터는 스스로 띄우고 끈다). 에뮬레이터 없이 빠르게는 `npm run verify:quick`.

```bash
FUNCTIONS_DISCOVERY_TIMEOUT=60 npx firebase deploy --only functions
npx firebase deploy --only firestore:rules,firestore:indexes,storage,hosting
```

## shared/regulation 구성

| 파일 | 명세 |
|---|---|
| `types.ts` | 조항 8필드 (01 §3.1) |
| `validate.ts` | 구조 규칙 TREE-01, 전체 검증 TREE-02 |
| `normalize.ts` · `numbering.ts` | 자동 정렬 TREE-03 (가지 조·호 `제3조의2`·`1의2.` 포함) |
| `hash.ts` | 콘텐츠 해시 HASH-01, 규정 크기(설계 D-9) |
| `diff.ts` | 변경 비교 DIFF-01 |
| `richNote.ts` | 리치 비고 자료형·제한 TABLE-01 (표를 만들어 넣는 가져오기는 아직 없음 — 텍스트 가져오기는 표를 줄글로 넣는다) |
| `ids.ts` | 조항ID 발급 |
| `parser.ts` · `originalHistory.ts` | 텍스트 파서 IMPORT-01, 원문 연혁 IMPORT-02 |
| `paths.ts` · `importPlan.ts` | 조문 경로, 가져오기 계획·반영 검증 IMPORT-03 |
| `dates.ts` | 날짜 검증·법제처 표기·KST 오늘 |
| `history.ts` | 날짜별 유효 버전 VIEW-01, 연혁 HISTORY-02·03, 정정 오버레이, 조항별 이력 |
| `compare.ts` | 신구조문대비표 COMPARE-01, 출력 파일명 EXPORT-01 |
| `operations.ts` | 쓰기 작업 검증·계산 DRAFT-01, COMMIT-01, BASE-01, HISTORY-01 복원, CORRECT-01, ADMIN-01 — 순수 함수, 저장은 호출자 |
