// 오픈 그래프 미리보기 그림 → public/og.jpg (1200×630, 카카오톡·메일·SNS 링크 미리보기)
//
// 왼쪽: 앱 아이콘·서비스 이름·한 줄 소개, 오른쪽: 신구조문대비표 실제 화면(src/assets/landing/compare.webp).
// 먼저 scripts/capture-landing-screens.cjs로 캡처를 만든 뒤 실행한다: node scripts/build-og-image.cjs
// 글꼴은 앱과 같은 Pretendard(CDN)를 쓴다 — 인터넷 연결이 필요하다.
// 다시 만들면 index.html의 og:image 주소 ?v= 숫자를 올린다(이미지는 1년 캐시, 카카오도 주소로 캐시한다).
const fs = require('fs');
const path = require('path');
const req = require('module').createRequire(process.env.PLAYWRIGHT_FROM || 'D:/apps/차량운행일지/package.json');
const { chromium } = req('playwright-core');

const ROOT = path.join(__dirname, '..');
const shot = fs.readFileSync(path.join(ROOT, 'src/assets/landing/compare.webp')).toString('base64');
const icon = fs.readFileSync(path.join(ROOT, 'public/favicon.svg'), 'utf8');

const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>
  * { margin: 0; box-sizing: border-box; }
  body { width: 1200px; height: 630px; overflow: hidden; font-family: 'Pretendard Variable', sans-serif;
         background: linear-gradient(135deg, #eff6ff 0%, #ffffff 55%, #f8fafc 100%); color: #0f172a; position: relative; }
  .text { position: absolute; left: 72px; top: 0; bottom: 0; width: 520px; display: flex; flex-direction: column; justify-content: center; }
  .brand { display: flex; align-items: center; gap: 16px; font-size: 30px; font-weight: 700; }
  .brand svg { width: 64px; height: 64px; }
  h1 { margin-top: 40px; font-size: 52px; line-height: 1.25; font-weight: 800; letter-spacing: -0.02em; }
  p { margin-top: 24px; font-size: 26px; line-height: 1.5; color: #475569; }
  .tag { margin-top: 32px; display: inline-block; align-self: flex-start; padding: 10px 18px; border-radius: 999px; background: #dbeafe; color: #1d4ed8; font-size: 22px; font-weight: 600; }
  .shot { position: absolute; left: 640px; top: 70px; width: 880px; border-radius: 20px; overflow: hidden;
          box-shadow: 0 24px 60px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(15, 23, 42, 0.08); }
  .shot img { display: block; width: 100%; }
</style></head><body>
<div class="text">
  <div class="brand">${icon}<span>운영규정 관리</span></div>
  <h1>기관 운영규정을<br>개정 절차대로,<br>이력까지 한곳에서</h1>
  <p>신구조문대비표·연혁 표기·날짜별 현행 조회</p>
  <span class="tag">사회복지기관·비영리단체 무료</span>
</div>
<div class="shot"><img src="data:image/webp;base64,${shot}" alt=""></div>
</body></html>`;

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(ROOT, 'public/og.jpg'), type: 'jpeg', quality: 88 });
    await browser.close();
    console.log('만듦 public/og.jpg', Math.round(fs.statSync(path.join(ROOT, 'public/og.jpg')).size / 1024), 'KB');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
