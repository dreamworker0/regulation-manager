// 사용 안내(/app/help)의 화면 캡처를 다시 찍는다 → public/help/*.jpg
//
// 준비: 1) npm run emulators, npm run dev:emulator(5174) 실행  2) npm run seed:emulator
//       3) 기관관리자로 '복무규정'(v1.0 시행 2026-11-01·v1.1 시행 2026-11-10, 제4조 초안 수정 1건, 편집자 지정)과
//          빈 '인사규정'을 만든다(규정 ID 두 개를 인자로 준다).
// 실행: node scripts/capture-help-screens.cjs <복무규정ID> <인사규정ID>
// Playwright는 이 프로젝트에 없어 다른 프로젝트(차량운행일지)에 설치된 것을 빌려 쓴다 — PLAYWRIGHT_FROM으로 바꿀 수 있다.
const path = require('path');
const req = require('module').createRequire(process.env.PLAYWRIGHT_FROM || 'D:/apps/차량운행일지/package.json');
const { chromium } = req('playwright-core');

const OUT = path.join(__dirname, '..', 'public', 'help');
const BASE = 'http://localhost:5174';
const REG = process.argv[2]; // 복무규정 regId
const REG2 = process.argv[3]; // 인사규정 regId (빈 규정 — 가져오기 화면용)

/** 번호 표시: 대상 요소에 빨간 테두리와 동그라미 번호 */
async function mark(page, items) {
    await page.evaluate((items) => {
        document.querySelectorAll('.__mark').forEach((e) => e.remove());
        const find = (it) => {
            if (it.sel) return document.querySelector(it.sel);
            const all = [...document.querySelectorAll(it.tag || 'button,a,label,h2,h3,summary,select,input,textarea,div,span,p,li,nav')];
            return all.filter((e) => (it.contains ? e.textContent.includes(it.contains) : e.textContent.trim() === it.text))[it.nth || 0];
        };
        for (const it of items) {
            const el = find(it);
            if (!el) {
                console.log('표시 대상 없음', JSON.stringify(it));
                continue;
            }
            const r = el.getBoundingClientRect();
            const pad = it.pad ?? 4;
            const box = document.createElement('div');
            box.className = '__mark';
            Object.assign(box.style, {
                position: 'absolute', left: `${r.left - pad + scrollX}px`, top: `${r.top - pad + scrollY}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`,
                border: '3px solid #ef4444', borderRadius: '10px', zIndex: 9998, pointerEvents: 'none', boxSizing: 'border-box',
            });
            const n = document.createElement('div');
            n.className = '__mark';
            n.textContent = it.n;
            const left = it.side === 'right' ? r.right + pad - 14 : r.left - pad - 14;
            Object.assign(n.style, {
                position: 'absolute', left: `${Math.max(2, left) + scrollX}px`, top: `${Math.max(2, r.top - pad - 14) + scrollY}px`, width: '28px', height: '28px', borderRadius: '50%',
                background: '#ef4444', color: '#fff', font: '700 16px/28px sans-serif', textAlign: 'center', zIndex: 9999, pointerEvents: 'none',
                boxShadow: '0 1px 4px rgba(0,0,0,.35)',
            });
            document.body.append(box, n);
        }
    }, items);
}

async function shot(page, name, fullPage = false) {
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${name}.jpg`), type: 'jpeg', quality: 82, fullPage });
    console.log('찍음', name);
}

async function go(page, url, waitText) {
    await page.goto(BASE + url);
    if (waitText) await page.getByText(waitText, { exact: false }).first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1200);
}

(async () => {
    const browser = await chromium.launch({ args: ['--lang=ko-KR'] });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', locale: 'ko-KR', deviceScaleFactor: 1 });
    await ctx.addInitScript(() => localStorage.setItem('theme', 'light'));
    const page = await ctx.newPage();
    page.on('console', (m) => m.text().includes('표시 대상 없음') && console.log(m.text()));

    // 로그인 (에뮬레이터 — 기관관리자)
    await page.goto(BASE + '/');
    await page.waitForTimeout(2500);
    await page.evaluate(async () => {
        const u = new URL(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /deps\/firebase_auth\.js/.test(n)));
        const fa = await import(u.pathname + u.search);
        const { auth } = await import('/src/lib/firebase.ts');
        await fa.signInWithCredential(auth, fa.GoogleAuthProvider.credential(JSON.stringify({ sub: 'google-test-admin', email: 'admin@test.local', email_verified: true })));
    });
    await page.waitForTimeout(2000);

    if (process.env.ONLY_LAST !== '1') {
    // 1. 규정 보기
    await go(page, `/app/r/${REG}`, '시행');
    await mark(page, [
        { n: 1, sel: '#view-date' },
        { n: 2, sel: 'nav[aria-label="목차"]' },
        { n: 3, sel: '#view-q' },
        { n: 4, text: 'HWPX 저장', tag: 'button' },
        { n: 5, text: '개정 작업', tag: 'span' },
    ]);
    await shot(page, 'view');

    // 2. 가져오기 (빈 인사규정에 예문)
    await go(page, `/app/r/${REG2}/import`, '원문 입력');
    await page.fill('#imp-text', require('fs').readFileSync(path.join(__dirname, '..', 'src', 'lib', 'practice.ts'), 'utf8').match(/PRACTICE_SAMPLE = `([\s\S]*?)`;/)[1].replace(/우리 기관/g, '테스트복지관'));
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: '기존 초안과 비교하기' }).click();
    await page.getByRole('button', { name: '초안에 반영' }).waitFor({ timeout: 20000 });
    await page.evaluate(() => { document.getElementById('imp-text').scrollTop = 0; window.scrollTo(0, 0); });
    await mark(page, [
        { n: 1, sel: '#imp-text' },
        { n: 2, text: '2. 분석 결과', tag: 'h2' },
        { n: 3, text: '기존 초안과 비교하기', tag: 'button' },
        { n: 4, text: '초안에 반영', tag: 'button' },
    ]);
    await shot(page, 'import', true);

    // 3. 규정 편집
    await page.setViewportSize({ width: 1280, height: 900 });
    await go(page, `/app/r/${REG}/edit`, '작업 초안');
    await page.locator('section button', { hasText: '제4조(출장)' }).first().click();
    await page.waitForTimeout(800);
    await mark(page, [
        { n: 1, contains: '제4조(출장)', tag: 'section button' },
        { n: 2, text: '새 조항', tag: 'button' },
        { n: 3, sel: 'form textarea' },
        { n: 4, text: '초안 저장', tag: 'button' },
    ]);
    await shot(page, 'edit');

    // 4. 검토·확정
    await page.setViewportSize({ width: 1280, height: 1100 });
    await go(page, `/app/r/${REG}/commit`, '변경사항 검토');
    await page.getByRole('button', { name: '변경사항 비교하기' }).click();
    await page.getByRole('button', { name: '개정 확정' }).waitFor({ timeout: 20000 });
    await page.fill('#c-reason', '출장 신청 절차 명확화');
    await page.fill('#c-basis', '2026년 제5차 이사회 의결');
    await page.fill('#c-effective', '2026-12-01');
    await page.locator('#c-effective').blur();
    await page.mouse.click(1200, 40);
    await mark(page, [
        { n: 1, text: '변경사항 비교하기', tag: 'button' },
        { n: 2, text: '수정', tag: 'span', nth: 0 },
        { n: 3, sel: '#c-effective' },
        { n: 4, text: '개정 확정', tag: 'button' },
    ]);
    await shot(page, 'commit');

    // 5. 신구대비 (v1.0 → v1.1)
    await page.setViewportSize({ width: 1280, height: 800 });
    await go(page, `/app/r/${REG}/compare`, '현행 (기준)');
    const sels = page.locator('main select');
    await sels.nth(0).selectOption({ label: 'v1.0 (시행 2026-11-01)' });
    await sels.nth(1).selectOption({ label: 'v1.1 (시행 2026-11-10)' });
    await page.locator('main table').waitFor({ timeout: 20000 });
    await mark(page, [
        { n: 1, sel: 'main select' },
        { n: 2, sel: 'main select:nth-of-type(1)', },
        { n: 3, text: 'HWPX 저장', tag: 'button' },
        { n: 4, sel: 'main table' },
    ]);
    // 2번은 두 번째 선택 상자 — 위 sel로 못 잡으면 직접
    await page.evaluate(() => {
        const s = document.querySelectorAll('main select')[1];
        const marks = [...document.querySelectorAll('.__mark')];
        const r = s.getBoundingClientRect();
        // 두 번째 표시(테두리·번호)를 두 번째 선택 상자로 옮긴다
        const [box, num] = [marks[2], marks[3]];
        Object.assign(box.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
        Object.assign(num.style, { left: `${r.left - 18}px`, top: `${r.top - 18}px` });
    });
    await shot(page, 'compare');

    }
    // 6. 개정이력
    await go(page, `/app/r/${REG}/history`, 'v1.1');
    await page.locator('main button', { hasText: 'v1.1' }).first().click();
    await page.getByText('이 버전으로 초안 복원').first().waitFor({ timeout: 20000 });
    await page.setViewportSize({ width: 1280, height: 1000 });
    await mark(page, [
        { n: 1, contains: 'v1.1', tag: 'main button' },
        { n: 2, text: '이 버전으로 초안 복원', tag: 'h3' },
    ]);
    await shot(page, 'history');

    // 7. 관리·설정
    await page.setViewportSize({ width: 1280, height: 1000 });
    await go(page, `/app/r/${REG}/settings`, '편집자');
    await mark(page, [
        { n: 1, text: '편집자', tag: 'h2' },
        { n: 2, text: '공개 범위', tag: 'h2' },
        { n: 3, text: '보관', tag: 'h2' },
    ]);
    await shot(page, 'settings', true);

    await browser.close();
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
