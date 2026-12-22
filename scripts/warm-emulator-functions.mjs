/**
 * 브라우저 테스트(e2e/) 준비 — 테스트가 부르는 함수를 에뮬레이터에 하나씩 미리 띄운다(2026-12-22).
 *
 * 함수 에뮬레이터는 함수마다 처음 부를 때 코드를 새로 읽고, 30초 안에 못 뜨면 "Failed to load function"으로 끊는다
 * (firebase-tools에 고정된 값). 시드가 트리거 여러 개를 한꺼번에 깨우는 때와 겹치면 이 PC에서 30초를 넘겨,
 * 코드와 상관없이 테스트가 하루에 두 번 실패했다. 한 번 뜬 함수는 그대로 남아 테스트에서는 바로 답한다.
 *
 * 로그인 없이 부르므로 함수는 뜨기만 하고 401로 거절한다 — 데이터를 만들지 않는다. 에뮬레이터 주소만 부른다.
 */
const BASE = 'http://127.0.0.1:5001/demo-regulation/asia-northeast3';
/** e2e/core-flow.spec.ts가 거치는 순서대로. 테스트가 새 함수를 부르면 여기에 더한다(빠져도 테스트는 돌지만 느리다) */
const NAMES = ['recordSession', 'createRegulation', 'saveDraftArticle', 'previewCommit', 'createCommit'];
const TRIES = 5;

for (const name of NAMES) {
    const start = Date.now();
    let status = 0;
    for (let i = 1; i <= TRIES && status !== 401; i++) {
        status = await fetch(`${BASE}/${name}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"data":{}}',
            signal: AbortSignal.timeout(45_000),
        }).then((r) => r.status, () => 0);
    }
    const sec = Math.round((Date.now() - start) / 1000);
    if (status !== 401) {
        console.error(`함수를 띄우지 못했습니다: ${name} (마지막 응답 ${status || '없음'}, ${sec}초) — 위 에뮬레이터 기록을 확인하세요.`);
        process.exit(1);
    }
    console.log(`함수 준비: ${name} (${sec}초)`);
}
