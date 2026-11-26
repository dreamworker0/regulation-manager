# Third-party notices

이 저장소에 코드를 옮겨 왔거나 서비스 기능에 직접 쓰는 오픈소스의 저작권 표시와 라이선스 전문이다(2026-11-14).
화면 안내는 `/open-source`(src/pages/public/OpenSourcePage.tsx). 새 오픈소스를 들이거나 코드를 옮겨 오면 두 곳을 함께 고친다.
그 밖의 의존성 라이선스는 각 패키지(node_modules/*/LICENSE)에 들어 있다.

## korean-law-mcp

- 저장소: https://github.com/chrisryugj/korean-law-mcp
- 쓰는 곳: `functions/src/law/lawApi.ts` — 법제처 OPEN API 호출 방식을 참고했고, 봇 차단 경로 복원(`parseAntibotUrl`, law-antibot.ts)과
  조문 내용 펼치기(`flattenContent`, article-parser.ts) 코드를 옮겨 왔다.

```
MIT License

Copyright (c) 2025 Chris

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## kordoc

- 저장소: https://github.com/chrisryugj/kordoc
- 쓰는 곳: `functions-doc/` — 옛 한글 파일(.hwp)·PDF 읽기(`readHwpFile`). npm 패키지로 그대로 쓴다(코드를 고치지 않음).
  PDF는 kordoc이 pdfjs-dist(Mozilla PDF.js, Apache-2.0)로 읽는다 — 라이선스 전문은 `functions-doc/node_modules/pdfjs-dist/LICENSE`(2026-11-26).

```
MIT License

Copyright (c) 2026 chrisryugj

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
