# HWPX 출력 틀

웹앱이 HWPX(한글 문서)를 만들 때 쓰는 고정 파일입니다. `build.ts`가 이 틀에 본문(`section0.xml`)만 채워 ZIP으로 묶습니다.

| 파일 | 내용 |
|---|---|
| `header.xml` | 글꼴·글자 모양·문단 모양·테두리 정의. `build.ts`의 `PARA`·`CHAR`·`BORDER`(표 칸 실선, 머리 칸 음영) 번호가 여기를 가리킵니다. |
| `section-head.xml` | 본문의 첫 문단(쪽 크기 A4·여백 등 구역 설정). `<!--HEADER-->` 자리에 머리말(로고·기관명)이 들어갑니다. |
| `content.hpf` | 파일 목록. 로고가 있으면 `BinData/BIN0001.*`를 추가합니다. |
| 나머지 | `version.xml`, `settings.xml`, `META-INF/*` — 그대로 씁니다. |

## 다시 만들기

글자 크기·들여쓰기 같은 모양을 바꾸려면 손으로 고치지 말고 스크립트를 고쳐 다시 만듭니다.

```bash
pip install python-hwpx
python scripts/build-hwpx-template.py
```

스크립트가 출력하는 모양 번호가 `build.ts`의 `PARA`·`CHAR`와 다르면 그 표를 고칩니다. 그다음 웹앱에서 HWPX를 받아 **한컴오피스 한글에서 열리는지** 꼭 확인합니다(자동 테스트는 파일 구조만 봅니다).

2026-11-14 만든 틀은 python-hwpx 6.8.0으로 만들었고, 한컴오피스(HOffice9)에서 열기·PDF 저장까지 확인했습니다.
