// 첫 화면(LandingPage)용 실제 화면 캡처 → src/assets/landing/*.webp (번호 표시 없음, 2배 해상도)
//  - view·compare: 규정 보기·신구대비
//  - ai-law·ai-search·ai-summary·google-docs: 실제 앱 화면에서 AI·저장 기능을 연 모습(2026-11-15부터 — 예전엔 별도 캡처 틀).
//    AI 응답은 이 스크립트가 가짜로 돌려준다(외부 AI를 부르지 않음) — 첫 페이지에 '설명용 예시'로 적혀 있다.
//  - import·settings·history: 사용 안내 캡처(public/help, scripts/capture-help-screens.cjs)를 webp로 바꾼다 — 먼저 그것을 찍는다.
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
const HELP = path.join(__dirname, '..', 'public', 'help');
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
        const a4 = await save({ type: '조', number: '제4조', title: '출장', body: '직원이 출장할 때에는 미리 기관장의 승인을 받아야 한다.', parent: ch2 });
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
        // 첫 페이지에 보일 AI·저장 기능을 켠다(기관 설정 › 기능 사용과 같은 값)
        const fs = await import(dep(/deps\/firebase_firestore\.js/));
        const { db } = await import('/src/lib/firebase.ts');
        await fs.updateDoc(fs.doc(db, 'organizations', orgId), { 'features.lawReview': true, 'features.aiRegulationQa': true, 'features.aiRevisionSummary': true, 'features.googleDocsExport': true });
        return [regId, a4, ch2];
    });
}

async function shot(page, name, keepScroll = false, { keepMenus = false } = {}) {
    // 떠 있는 '사용법 묻기' 버튼이 본문을 가리지 않게 숨긴다(물어보기 창을 찍을 때는 그대로)
    // 찍은 뒤 다시 지운다 — 남겨 두면 다음 단계에서 [물어보기]를 누를 수 없다
    const hide = keepMenus ? null : await page.addStyleTag({ content: 'button[aria-label="사용법 묻기"], button[aria-label="물어보기"] { display: none !important; }' });
    if (!keepScroll) await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 80 });
    if (hide) await hide.evaluate((t) => t.remove());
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
    const [regId, a4Id, ch2Id] = await makeSample(page);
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

    // ── AI·저장 기능(2026-11-15) — 실제 앱 화면, AI 응답만 가짜 ──
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE}/app/r/${regId}`);
    await page.getByText('개정 2026. 11. 5.', { exact: false }).first().waitFor({ timeout: 20000 });
    const ids = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[id^="a-"]')].map((e) => [e.textContent.trim().slice(0, 6), e.id.slice(2)])));
    const idOf = (head) => Object.entries(ids).find(([k]) => k.startsWith(head))?.[1];
    const A3 = idOf('제3조'), P2 = idOf('② 근무'), A4 = idOf('제4조');
    const L50 = { key: 'L50', name: '근로기준법', label: '제50조(근로시간)', url: 'https://www.law.go.kr/법령/근로기준법/제50조', text: '① 1주 간의 근로시간은 휴게시간을 제외하고 40시간을 초과할 수 없다.\n② 1일의 근로시간은 휴게시간을 제외하고 8시간을 초과할 수 없다.', effective: '2021-11-19', cited: false, items: [{ articleId: A3, label: '제3조(근무시간)' }] };
    const L54 = { key: 'L54', name: '근로기준법', label: '제54조(휴게)', url: 'https://www.law.go.kr/법령/근로기준법/제54조', text: '① 사용자는 근로시간이 4시간인 경우에는 30분 이상, 8시간인 경우에는 1시간 이상의 휴게시간을 근로시간 도중에 주어야 한다.\n② 휴게시간은 근로자가 자유롭게 이용할 수 있다.', effective: '2021-11-19', cited: false, items: [{ articleId: P2, label: '제3조 ②' }] };
    const fakes = {
        reviewRegulationLaws: {
            date: '2026-11-15', correctionSeq: 0, version: 'v1.1', approved: '2026-11-05', checked: [L50, L54], notFound: [], unavailable: [], partial: false,
            findings: [{ level: 'check', regulation: '휴게시간을 낮 12시부터 오후 1시까지 1시간으로 정함', lawRule: '8시간 근로에 1시간 이상 휴게를 근로시간 도중에', reason: '기준은 채우지만, 연장근로 때 추가 휴게를 어떻게 주는지는 적혀 있지 않습니다.', items: [{ articleId: P2, label: '제3조 ②' }], law: { key: 'L54', name: '근로기준법', label: '제54조(휴게)', url: L54.url } }],
        },
        askRegulation: {
            answer: '복무규정 제4조에 따르면 출장 전에 기관장의 승인을 받아야 합니다.\n아래 근거 조문을 눌러 원문을 확인해 주세요.',
            citations: [{ regId, regName: '복무규정', articleId: A4, label: '제4조(출장)' }],
            partial: false,
        },
        draftRevisionSummary: {
            reason: '출장 신청 절차를 분명히 하기 위해 출장 3일 전까지 출장신청서를 내도록 정함',
            points: ['제4조(출장): 출장 3일 전까지 출장신청서를 작성해 기관장 승인을 받도록 함'],
            groups: 1, omitted: 0,
        },
    };
    await page.route(/\/(reviewRegulationLaws|askRegulation|draftRevisionSummary)$/, (route) => {
        const name = route.request().url().split('/').pop();
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: fakes[name] }) });
    });

    // 법령 대조 — 점검 뒤 본문에 붙은 표시와 펼친 자세히
    await page.getByRole('button', { name: '법령 대조', exact: true }).click();
    await page.getByRole('button', { name: '법령 대조 점검', exact: true }).click();
    await page.getByText('본문에 2곳 표시함', { exact: false }).waitFor({ timeout: 20000 });
    await page.locator('#law-review-box').getByRole('button', { name: '닫기' }).click();
    await page.getByRole('button', { name: /확인 필요 · 근로기준법 제54조/ }).click();
    await page.evaluate((id) => { const el = document.getElementById('a-' + id); window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 150); }, A3);
    await page.mouse.move(5, 5);
    await shot(page, 'ai-law', true);

    // Google 문서 — [저장·인쇄 ▾] 메뉴
    await page.goto(`${BASE}/app/r/${regId}`);
    await page.getByText('개정 2026. 11. 5.', { exact: false }).first().waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: /저장·인쇄/ }).click();
    await page.getByRole('button', { name: /Google 문서로 열기/ }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: /Google 문서로 열기/ }).hover();
    await shot(page, 'google-docs');

    // 질문 답변 — [물어보기] › 우리 규정
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '물어보기' }).click();
    await page.getByRole('tab', { name: '우리 규정' }).click();
    await page.getByPlaceholder('예: 경조사 휴가는 며칠인가요?').fill('출장 갈 때 승인은 누구에게 받나요?');
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByText('제4조(출장)', { exact: false }).last().waitFor({ timeout: 20000 });
    await page.mouse.move(5, 5);
    await shot(page, 'ai-search', false, { keepMenus: true });
    await page.keyboard.press('Escape');

    // AI 개정 요약 — 검토·확정 › [AI로 초안 쓰기]
    await page.evaluate(async ([regId, a4, ch2]) => {
        // 초안 수정 하나(제4조) — 바뀐 것이 있어야 검토·확정에서 요약을 쓸 수 있다
        const names = performance.getEntriesByType('resource').map((e) => e.name);
        const dep = (re) => { const u = new URL(names.find((n) => re.test(n))); return u.pathname + u.search; };
        const { auth, functions } = await import('/src/lib/firebase.ts');
        const orgId = (await auth.currentUser.getIdTokenResult()).claims.orgId;
        const fn = await import(dep(/deps\/firebase_functions\.js/));
        const call = (n, d) => fn.httpsCallable(functions, n)(d).then((r) => r.data);
        const p = await call('previewCommit', { orgId, regId });
        await call('saveDraftArticle', { orgId, regId, expectedHash: p.draftHash, article: { id: a4, type: '조', number: '제4조', title: '출장', body: '직원이 출장할 때에는 출장 3일 전까지 출장신청서를 작성하여 기관장의 승인을 받아야 한다.', note: '', parent: ch2 } });
    }, [regId, a4Id, ch2Id]);
    await page.goto(`${BASE}/app/r/${regId}/commit`);
    await page.getByRole('button', { name: '변경사항 비교하기' }).click();
    await page.getByRole('button', { name: 'AI로 초안 쓰기' }).click();
    await page.getByText('출장신청서를 내도록', { exact: false }).first().waitFor({ timeout: 20000 });
    await page.evaluate(() => { const el = document.querySelector('#c-reason'); window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 260); });
    await page.mouse.move(5, 5);
    await shot(page, 'ai-summary', true);

    await browser.close();

    // 웹용으로 webp로 바꾸고(절반 크기) jpg는 지운다 — Pillow 필요(pip install pillow)
    require('child_process').execFileSync('python', ['-c', `
from PIL import Image; import os
for n in ['view','compare','ai-law','ai-search','ai-summary','google-docs']:
    p=os.path.join(r'${OUT}', n)
    Image.open(p+'.jpg').save(p+'.webp','WEBP',quality=80,method=6); os.remove(p+'.jpg'); print('webp', n, os.path.getsize(p+'.webp')//1024, 'KB')
# 사용 안내 캡처(번호 표시 있음, 1배)를 그대로 옮긴다
for n in ['import','settings','history']:
    im=Image.open(os.path.join(r'${HELP}', n+'.jpg')); q=os.path.join(r'${OUT}', n+'.webp')
    im.save(q,'WEBP',quality=80,method=6); print('webp', n, im.size, os.path.getsize(q)//1024, 'KB')
`], { stdio: 'inherit' });
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
