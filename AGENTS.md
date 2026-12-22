# 운영규정 관리 — 에이전트 작업 규칙

이 파일은 Claude·Codex·Gemini 등 코딩 에이전트가 이 저장소에서 일할 때 지키는 규칙이다(CLAUDE.md·GEMINI.md가 이 파일을 불러온다).
사람용 소개는 [README.md](README.md), 배포·운영 설정은 [docs/DEPLOY.md](docs/DEPLOY.md).

## 무엇인가

사회복지기관용 운영규정 버전 관리 서비스. 운영 Firebase 프로젝트 `regulation-socialprism`(asia-northeast3), 주소 https://regulation.socialprism.co.kr.
실제 기관이 쓰는 운영 서비스다 — 운영 데이터·배포는 신중하게.

| 폴더 | 내용 |
|---|---|
| `src/` | 웹(React 19·Vite 7·Tailwind 4) |
| `functions/` | Cloud Functions 기본 묶음(codebase `default`) |
| `functions-doc/` | 옛 한글(.hwp) 읽기 `readHwpFile`(codebase `doc`, 의존성을 나눈 별도 묶음) |
| `shared/regulation/` | 웹·함수가 함께 쓰는 규정 엔진(순수 함수, Firebase·DOM 의존 없음) |
| `firestore.rules`·`storage.rules`·`tests/` | 보안 규칙과 규칙 테스트 |
| `sites/` | 별도 소개 사이트 작업 폴더 — 이 저장소에 넣지 않는다(.gitignore) |

코드 주석의 "명세 01 §…", "설계 04 D-…"는 저장소 밖 원본 문서다: `D:\apps\운영규정확인프로그램\새프로젝트_전달자료\`(01 명세, 02 시나리오, 04 데이터 모델).
이 PC에는 이 폴더가 없다(2026-12-22 확인). 원본이 필요하면 사용자에게 요청하고, 없으면 코드 주석과 `shared/regulation`의 테스트를 기준으로 삼는다.

## 절대 하지 않는 것

- **비밀값 파일을 읽거나 고치지 않는다**: `.env`, `.env.local`, `.env.production*`, `functions/.env`, `**/.secret.local`. (`.env.example`·`.env.emulator`는 읽어도 된다.) 빌드·배포 명령이 이 파일을 쓰는 것은 괜찮다.
- **약관·처리방침 시행일(`shared/legal/versions.ts`의 `0000-00-00` 등 날짜)을 바꾸지 않는다** — 법무 검토 후 운영자가 직접 넣는다.
- **`firebase deploy`에 `--force`를 붙이지 않는다** — 소스에 없는 운영 함수를 묻지 않고 지운다. 배포는 `npm run deploy`로 한다(아래).
- 사용자가 요청하지 않은 커밋·푸시·배포를 하지 않는다. 운영 데이터를 바꾸는 스크립트는 먼저 미리 보기(쓰지 않음)로 돌리고 건수를 보고한다.

Claude Code에서는 위 앞의 세 가지를 `.claude/hooks/guard.mjs`(PreToolUse 훅, `.claude/settings.json`)가 실제로 막는다. `npm run deploy`를 거치지 않는 `firebase deploy`, 운영 함수·데이터의 `--force` 삭제, 비밀값을 화면에 내는 명령(`functions:secrets:access` 등)도 막는다(2026-12-22). 막히면 우회하지 말고 이유를 사용자에게 알린다. 훅 규칙을 바꾸면 `node .claude/hooks/guard.test.mjs`(verify에 포함)를 함께 고친다. 다른 에이전트는 이 글을 지켜야 한다.

## 검사

```bash
npm run verify:quick   # 타입 검사(웹·서버·HWP)·단위 테스트(Vitest·Jest)·빌드 — 에뮬레이터 없이
npm run verify         # 위 + 보안 규칙·규정 저장 통합·핵심 흐름 브라우저 테스트(에뮬레이터를 스스로 띄우고 끈다)
```

- 코드를 고치면 끝내기 전에 최소 `verify:quick`, 규칙·저장·화면 흐름을 건드렸으면 `verify`.
- 서버 함수 단위 테스트는 `cd functions && npx jest --testPathIgnorePatterns=emulator --testPathIgnorePatterns=lib`(vitest 아님).
- 이 PC의 Node, 함수 런타임, GitHub Actions CI(`.github/workflows/ci.yml`, verify:quick와 보안 규칙 테스트)는 모두 Node 24다(2026-12-10, 1세대 `onUserDelete`를 빼고 올림 — `docs/DEPLOY.md` §4-1).
- 에뮬레이터는 검사에 필요할 때 켜고, 끝나면 반드시 끈다(켜 둔 채 끝내지 않는다). 로그인용 시드: `npm run seed:emulator`.

## 배포

```bash
npm run deploy                 # 검사(verify:quick + 보안 규칙 테스트) → 웹 빌드 → hosting → Firestore 규칙·색인·Storage 규칙 → 함수(default) → 함수(doc) → 운영 확인
npm run deploy -- --only hosting,functions   # 일부만(순서는 항상 위 순서)
npm run deploy -- --dry-run    # 할 일만 보여 주기
```

- 순서는 **웹(hosting) 먼저, 함수 나중** — 화면이 서버보다 먼저 새 형식을 읽을 수 있어야 한다(예: 규정 묶음 `itemsJson` 전환).
- 커밋하지 않은 변경이 있으면 배포하지 않는다(배포본 = 커밋). 함수가 새로 생기거나 지워질 상황이면 멈추고 사람에게 묻는다.
- 비밀값 파일(`.env.local`·`functions/.env`)이 없으면 스크립트가 멈춘다(2026-12-09). 2026-12-05부터 비밀값은 압축 백업에만 있을 수 있다 — 에이전트는 풀지 말고 사람에게 풀어 달라고 한다.
  스크립트가 운영 함수 목록과 소스를 미리 대조해 멈춘다. 새 함수가 맞다는 사람의 확인을 받은 뒤에만 `--allow-new-functions`를 붙인다. 사라진 함수는 스크립트가 지우지 않는다.
- 단계가 실패하면 스크립트가 남은 단계만 이어서 하는 명령(`--only … --skip-verify`)을 알려 준다. 코드를 고쳤으면 커밋하고 `--skip-verify` 없이 다시 한다.
- 함수 배포는 PC 부하로 코드 읽기가 느려 `FUNCTIONS_DISCOVERY_TIMEOUT=60`이 필요하다(스크립트가 붙인다).
- 원격 저장소는 `dreamworker0/regulation-manager`(공개, 2026-12-05부터) — 백업·CI용, 배포는 이 PC에서.

## 설계 규칙(바꾸기 전에 원본 명세 확인)

- **규정 데이터는 화면이 직접 쓰지 않는다.** 모든 쓰기는 callable(`functions/src/regulation/*Callables.ts`)이 규정 문서의 기준값(guard)을 트랜잭션으로 확인한 뒤 새 리비전·확정본을 쓰고 포인터만 바꾼다(`store.ts` 머리말). 판단 규칙은 `shared/regulation`에만 둔다.
- 확정본(스냅샷·변경 이력)은 불변이다. 정정은 별도 기록(corrections)으로 덧씌운다. 해시(HASH-01)로 손상을 확인한다.
- **폐지는 보관과 다른 공식 결정이다**(2026-11-15, 원본 명세에 없음). 확정본 이력(commits)에 넣지 않고 규정 문서의 `abolition`(지금 상태)·`abolitionLog`(폐지·취소 기록)에 둔다 — 판단은 `shared/regulation/abolition.ts`(`isAbolishedAt`). 폐지일부터 효력 없음·그 전 날짜 조회는 그대로, 폐지일 전에만 취소, 폐지(예정)이면 `requireEditor`가 편집을 막는다. 날짜로 규정을 고르는 곳(조회·질문 답변·법령 점검·목록)은 `isAbolishedAt`을 함께 본다.
- **그림은 조문 비고(리치 비고 `images`)에 담는다**(2026-11-26, 원본 명세에 없음). 별도 Storage 없이 규정 데이터와 같은 권한·해시·확정본 불변을 따른다. 확정본마다 통째로 복사되므로 한도를 작게 둔다(`limits.ts` — 그림당·조문당·규정당), 가져오기·편집은 브라우저가 줄여 넣는다(`src/lib/imageShrink.ts`). 그림이 없는 비고는 `images` 키를 쓰지 않아 기존 비고의 직렬화(=해시)가 바뀌지 않게 한다. 비고를 새로 조립하는 곳(병합·연혁 유지 등)은 그림을 잃지 않게 한다. AI 프롬프트·검색에는 그림 데이터를 넣지 않는다.
- 묶음(chunk) 형식을 바꿀 때는 옛 형식 읽기를 웹(`src/lib/chunkJoin.ts`)·서버(`functions/src/regulation/chunks.ts`) 모두에 남긴다 — 운영 DB에 옛 문서가 있다.
- callable의 입출력 계약과 함수 이름은 그대로 둔다(배포된 화면·함수 이름이 묶여 있다). 파일을 나눠도 `callables.ts`가 다시 내보낸다.
- 권한은 클레임만 믿지 않는다 — 쓰기·민감 읽기는 `requireActiveMember`로 사용자 문서의 최신 역할·상태를 다시 본다.
- 새 기관용 선택 기능은 설정 › 기능 사용 토글(기본 꺼짐)로 켜고, 서버도 같은 토글을 확인한다.
- AI(Gemini)에 보내는 기능은 화면·처리방침 안내("전송되며 저장하지 않음, 참고용")와 맞춘다. 서버 기록에는 내용 없는 요약만.
- **CSP는 강제 적용 중이다**(`firebase.json` 호스팅 헤더). 새 외부 스크립트·API·글꼴·iframe 도메인을 쓰면 허용 목록에 먼저 넣는다 — 빠지면 운영에서 막힌다.

## 코드·문서 관례

- 화면 문구·주석·커밋 메시지·사용자 보고는 **한국어**, 쉬운 말로. 주석에는 "왜"와 날짜(예: 2026-11-15)를 남긴다.
- 화면 변경은 라이트·다크 모드와 휴대폰 폭에서 확인한다. 바뀐 부분 강조는 색만으로 구분하지 않는다(접근성).
- **설명서는 같은 변경에서 함께 고친다.** 화면·버튼·탭 이름을 바꾸거나 기능을 더하면 끝내기 전에 두 곳을 맞춘다:
  사용 안내 화면(`src/pages/HelpPage.tsx`, 캡처를 다시 찍으면 `HELP_SHOTS_VERSION`도)과 사용법 도우미(AI)가 읽는 설명서(`shared/help/guide.ts` — 여기 없는 것은 도우미가 답하지 않는다).
  AI·외부로 보내는 기능이면 설정 토글 문구와 처리방침(`src/pages/public/PrivacyPage.tsx`)도. 기능 토글 이름이 두 설명서에 다 있는지는 `shared/help/__tests__/guide.test.ts`가 확인한다.
- 줄바꿈은 LF(`.gitattributes`). Windows 셸에서 heredoc 안 백슬래시가 줄어드는 일이 있으니, 정규식이 든 치환은 파일로 쓴 스크립트나 편집 도구로 한다.
- HWPX 출력을 바꾸면 한컴오피스(PowerShell COM `HWPFrame.HwpObject`)로 실제로 열리는지 확인한다. 한컴오피스가 없는 PC면(이 PC는 2026-12-21부터 없음)
  `readHwpx`로 다시 읽어 보는 테스트까지만 하고, 한글에서 열어 보지 못했다고 사용자에게 알린다.
