// 앱 아이콘을 만든다 → public/favicon.svg, public/icons/*.png
//
// 모양: 사이드바와 같은 책(heroicons book-open)을 주 색상(primary-600 #2563eb) 바탕에 흰 선으로.
//  - icon-192/512: 모서리 둥근 사각형(일반 아이콘, 브라우저 탭·설치 목록)
//  - maskable-512: 바탕을 꽉 채우고 책을 안전 영역(가운데 원) 안에 — 안드로이드가 원·물방울 모양으로 잘라도 책이 남게
//  - apple-touch-icon(180): 바탕을 꽉 채운 사각형 — 아이폰이 모서리를 알아서 깎는다
// 실행: node scripts/build-app-icons.cjs
// Playwright는 이 프로젝트에 없어 다른 프로젝트(차량운행일지)에 설치된 것을 빌려 쓴다 — PLAYWRIGHT_FROM으로 바꿀 수 있다.
const fs = require('fs');
const path = require('path');
const req = require('module').createRequire(process.env.PLAYWRIGHT_FROM || 'D:/apps/차량운행일지/package.json');
const { chromium } = req('playwright-core');

const PUBLIC = path.join(__dirname, '..', 'public');
const BOOK = 'M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25';
const BLUE = '#2563eb';

/** size 정사각형 SVG. glyph: 책이 차지할 폭 비율, radius: 모서리 비율(0이면 꽉 찬 사각형) */
function svg(size, { glyph, radius }) {
    const scale = (size * glyph) / 18; // 책 경로의 폭은 18 단위(x 3~21)
    const t = size / 2 - 12 * scale; // 경로 중심(12,12)을 가운데로
    const r = size * radius;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
<rect width="${size}" height="${size}" rx="${r}" ry="${r}" fill="${BLUE}"/>
<g transform="translate(${t.toFixed(2)} ${t.toFixed(2)}) scale(${scale.toFixed(4)})"><path d="${BOOK}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
</svg>`;
}

const ICONS = [
    { file: 'icons/icon-192.png', size: 192, glyph: 0.6, radius: 0.22 },
    { file: 'icons/icon-512.png', size: 512, glyph: 0.6, radius: 0.22 },
    { file: 'icons/maskable-512.png', size: 512, glyph: 0.46, radius: 0 },
    { file: 'icons/apple-touch-icon.png', size: 180, glyph: 0.56, radius: 0 },
    { file: 'icons/favicon-32.png', size: 32, glyph: 0.66, radius: 0.22 },
];

(async () => {
    fs.mkdirSync(path.join(PUBLIC, 'icons'), { recursive: true });
    // 브라우저 탭 아이콘(SVG) — 작은 크기라 책을 조금 크게
    fs.writeFileSync(path.join(PUBLIC, 'favicon.svg'), svg(64, { glyph: 0.66, radius: 0.22 }) + '\n');
    console.log('만듦 favicon.svg');

    const browser = await chromium.launch();
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    for (const ic of ICONS) {
        await page.setViewportSize({ width: ic.size, height: ic.size });
        await page.setContent(`<html><body style="margin:0;background:transparent">${svg(ic.size, ic)}</body></html>`);
        await page.locator('svg').screenshot({ path: path.join(PUBLIC, ic.file), omitBackground: true });
        console.log('만듦', ic.file);
    }
    await browser.close();
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
