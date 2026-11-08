# 운영규정 관리

사회복지기관용 운영규정 버전 관리 서비스 (`regulation.socialprism.co.kr`, 준비 중).
차량운행일지 프로젝트를 보일러플레이트로 사용한다.

- 요구사항: `D:\apps\운영규정확인프로그램\새프로젝트_전달자료\01_재구현_명세서.md`
- 테스트 시나리오: 같은 폴더 `02_테스트_시나리오.md`
- 데이터 모델 설계: 같은 폴더 `04_Firestore_데이터모델_설계.md` (v0.2)

## 현재 상태

| 단계 | 내용 | 상태 |
|---|---|---|
| 2. 핵심 엔진 | `shared/regulation/` 검증·정렬·해시·비교 | 구현, 테스트 통과 |
| 5. 가져오기 | 텍스트 파서·원문 연혁·가져오기 계획(MERGE/REPLACE_SCOPED) | 구현, 테스트 통과 |
| 5. 가져오기 | HTML 표(별지) 가져오기 TABLE-01 | 예정 (브라우저 DOMParser 필요) |
| 6. 연혁 | 날짜별 현행·법제처식 연혁·삭제 행·정정 오버레이·보존 연혁 | 구현, 테스트 통과 |
| 7. 대비표 | 신구조문대비표 묶음·한도·사유·파일명 | 구현, 테스트 통과. DOCX/PDF 생성은 화면 단계 |
| 3·4·8 작업 검증 | 초안 저장·삭제, 개정 확정, 기준본 이관, 초안 복원, 단순 정정, 규정명 | 구현, 테스트 통과 (전체 180개). 저장은 callable 단계 |
| 1·3·4 | 보일러플레이트·Firebase·callable | 예정 |

## 명령

```bash
npm install
npm test          # vitest
npm run type-check
```

## shared/regulation 구성

| 파일 | 명세 |
|---|---|
| `types.ts` | 조항 8필드 (01 §3.1) |
| `validate.ts` | 구조 규칙 TREE-01, 전체 검증 TREE-02 |
| `normalize.ts` · `numbering.ts` | 자동 정렬 TREE-03 |
| `hash.ts` | 콘텐츠 해시 HASH-01, 규정 크기(설계 D-9) |
| `diff.ts` | 변경 비교 DIFF-01 |
| `richNote.ts` | 리치 비고 자료형·제한 TABLE-01 |
| `ids.ts` | 조항ID 발급 |
| `parser.ts` · `originalHistory.ts` | 텍스트 파서 IMPORT-01, 원문 연혁 IMPORT-02 |
| `paths.ts` · `importPlan.ts` | 조문 경로, 가져오기 계획·반영 검증 IMPORT-03 |
| `dates.ts` | 날짜 검증·법제처 표기·KST 오늘 |
| `history.ts` | 날짜별 유효 버전 VIEW-01, 연혁 HISTORY-02·03, 정정 오버레이, 조항별 이력 |
| `compare.ts` | 신구조문대비표 COMPARE-01, 출력 파일명 EXPORT-01 |
| `operations.ts` | 쓰기 작업 검증·계산 DRAFT-01, COMMIT-01, BASE-01, HISTORY-01 복원, CORRECT-01, ADMIN-01 — 순수 함수, 저장은 호출자 |

웹과 Cloud Functions가 같은 코드를 쓴다(설계 D-7). Firebase·DOM 의존 없음.
