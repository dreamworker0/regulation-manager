// 첫 화면(LandingPage)용 실제 화면 캡처 → src/assets/landing/{view,compare}.webp (번호 표시 없음, 2배 해상도)
// 데이터가 섞이지 않게 먼저 에뮬레이터 Firestore를 비우고 시드한다:
//   curl -X DELETE "http://127.0.0.1:8080/emulator/v1/projects/demo-regulation/databases/(default)/documents" && npm run seed:emulator
// 캡처를 바꾼 뒤에는 scripts/build-og-image.cjs로 오픈 그래프 그림도 다시 만든다.
//
// 준비: npm run emulators, npm run dev:emulator(5174), npm run seed:emulator
// 실행: node scripts/capture-landing-screens.cjs
// 예시 규정(복무규정 v1.0 시행 2026-11-01 → v1.1 시행 2026-11-10)은 이 스크립트가 에뮬레이터에 직접 만든다.
// 이미지는 src/assets에 둬서 빌드 때 파일 이름에 해시가 붙는다(호스팅이 이미지를 1년 캐시하므로 다시 찍어도 새로 받게).
// Playwright는 다른 프로젝트(차량운행일지)에 설치된 것을 빌려 쓴다 — PLAYWRIGHT_FROM으로 바꿀 수 있다.
const fs = require('fs');
const path = require('path');
const req = require('module').createRequire(process.env.PLAYWRIGHT_FROM || 'D:/apps/차량운행일지/package.json');
const { chromium } = req('playwright-core');

const OUT = path.join(__dirname, '..', 'src', 'assets', 'landing');
const BASE = 'http://localhost:5174';

/** 에뮬레이터에 예시 규정을 만든다 — 브라우저 안에서 callable을 부른다 */
async function makeSample(page) {
    return page.evaluate(async () => {
        const names = performance.getEntriesByType('resource').map((e) => e.name);
        const dep = (re) => { const u = new URL(names.find((n) => re.test(n))); return u.pathname + u.search; };
        const fa = await import(dep(/deps\/firebase_auth\.js/));
        const { auth, functions } = await import('/src/lib/firebase.ts');
        await fa.signInWithCredential(auth, fa.GoogleAuthProvider.credential(JSON.stringify({ sub: 'google-test-admin', email: 'admin@test.local', email_verified: true })));
        const orgId = (await auth.currentUser.getIdTokenResult(true)).claims.orgId;
        const fn = await import(dep(/deps\/firebase_functions\.js/));
        const call = (n, d) => fn.httpsCallable(functions, n)(d).then((r) => r.data);

        const { regId } = await call('createRegulation', { orgId, name: '복무규정' });
        const base = { orgId, regId };
        let hash = (await call('previewCommit', base)).draftHash;
        const save = async (article) => {
            const r = await call('saveDraftArticle', { ...base, article, expectedHash: hash });
            hash = r.draftHash;
            return r.articleId;
        };
        const ch1 = await save({ type: '장', number: '제1장', title: '총칙', body: '' });
        await save({ type: '조', number: '제1조', title: '목적', body: '이 규정은 테스트복지관 직원의 복무에 관한 사항을 정함을 목적으로 한다.', parent: ch1 });
        await save({ type: '조', number: '제2조', title: '적용 범위', body: '이 규정은 테스트복지관에 근무하는 모든 직원에게 적용한다.', parent: ch1 });
        const ch2 = await save({ type: '장', number: '제2장', title: '근무', body: '' });
        const a3 = await save({ type: '조', number: '제3조', title: '근무시간', body: '', parent: ch2 });
        await save({ type: '항', number: '①', body: '직원의 근무시간은 1일 8시간, 1주 40시간으로 한다.', parent: a3 });
        const p2 = await save({ type: '항', number: '②', body: '근무시간은 오전 9시부터 오후 6시까지로 하며, 휴게시간은 낮 12시부터 오후 1시까지로 한다.', parent: a3 });
        await save({ type: '조', number: '제4조', title: '출장', body: '직원이 출장할 때에는 미리 기관장의 승인을 받아야 한다.', parent: ch2 });
        await save({ type: '조', number: '제5조', title: '복장', body: '직원은 근무 중 단정한 복장을 갖추어야 한다.', parent: ch2 });
        await save({ type: '부칙', number: '부칙', title: '', body: '이 규정은 2026년 11월 1일부터 시행한다.' });

        const commit = async (reason, basis, approved, effective) => {
            const p = await call('previewCommit', base);
            await call('createCommit', { ...base, reason, basis, approved, effective, draftHash: p.draftHash, baseCommitId: p.baseCommitId, baseSnapshotHash: p.baseSnapshotHash });
        };
        await commit('제정', '2026년 제4차 이사회 의결', '2026-10-28', '2026-11-01');
        hash = (await call('previewCommit', base)).draftHash;
        await save({ id: p2, type: '항', number: '②', body: '근무시간은 오전 8시 30분부터 오후 5시 30분까지로 하며, 휴게시간은 낮 12시부터 오후 1시까지로 한다.', parent: a3 });
        await commit('근무 시작 시간 조정', '2026년 제5차 이사회 의결', '2026-11-05', '2026-11-10');
        // 제목·편집 권한 표시가 보이게 편집 화면에서 쓸 초안 변경 하나(확정 대기 표시)
        return regId;
    });
}

async function shot(page, name) {
    // 떠 있는 '사용법 묻기' 버튼이 본문을 가리지 않게 숨긴다
    await page.addStyleTag({ content: 'button[aria-label="사용법 묻기"], button[aria-label="물어보기"] { display: none !important; }' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 80 });
    console.log('찍음', name);
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--lang=ko-KR'] });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, colorScheme: 'light', locale: 'ko-KR', deviceScaleFactor: 2 });
    await ctx.addInitScript(() => localStorage.setItem('theme', 'light'));
    const page = await ctx.newPage();
    await page.goto(BASE + '/');
    await page.waitForTimeout(2500);
    const regId = await makeSample(page);
    console.log('예시 규정', regId);

    // 1. 규정 보기 — 오늘 기준 현행(v1.1)과 <개정> 표기
    await page.goto(`${BASE}/app/r/${regId}`);
    await page.getByText('개정 2026. 11. 5.', { exact: false }).first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    await shot(page, 'view');

    // 2. 신구대비 v1.0 → v1.1
    await page.goto(`${BASE}/app/r/${regId}/compare`);
    await page.locator('#cmp-base').waitFor({ timeout: 20000 });
    await page.selectOption('#cmp-base', { label: 'v1.0 (시행 2026-11-01)' });
    await page.selectOption('#cmp-target', { label: 'v1.1 (시행 2026-11-10)' });
    await page.locator('main table').waitFor({ timeout: 20000 });
    await page.mouse.move(5, 5); // 마우스 올림 표시가 찍히지 않게
    await shot(page, 'compare');

    await browser.close();

    // 웹용으로 webp로 바꾸고(절반 크기) jpg는 지운다 — Pillow 필요(pip install pillow)
    require('child_process').execFileSync('python', ['-c', `
from PIL import Image; import os
for n in ['view','compare']:
    p=os.path.join(r'${OUT}', n)
    Image.open(p+'.jpg').save(p+'.webp','WEBP',quality=80,method=6); os.remove(p+'.jpg'); print('webp', n, os.path.getsize(p+'.webp')//1024, 'KB')
`], { stdio: 'inherit' });
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
