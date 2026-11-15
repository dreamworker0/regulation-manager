/**
 * 핵심 흐름 — 편집 → 확정(제정) → 조회 → 개정 → 신구대비 (2026-11-15)
 * 에뮬레이터 + 시드 계정(admin@test.local, 기관관리자)으로 새 규정을 만들어 끝까지 간다.
 */
import { expect, test, type Page } from '@playwright/test';

const kstDate = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date(Date.now() + offsetDays * 86_400_000));

async function signIn(page: Page) {
    await page.goto('/');
    await page.waitForFunction(() => typeof (window as unknown as { __e2eSignIn?: unknown }).__e2eSignIn === 'function');
    await page.evaluate(() => (window as unknown as { __e2eSignIn: (u: string, e: string) => Promise<unknown> }).__e2eSignIn('test-admin', 'admin@test.local'));
    await page.goto('/app');
}

async function addArticle(page: Page, number: string, title: string, body: string) {
    await page.getByRole('button', { name: '새 조항' }).click();
    await page.locator('#f-number').fill(number);
    await page.locator('#f-title').fill(title);
    await page.locator('#f-body').fill(body);
    await page.getByRole('button', { name: '초안 저장' }).click();
    await expect(page.getByText('초안에 저장했습니다')).toBeVisible();
}

async function commit(page: Page, regPath: string, opts: { first: boolean; effective: string; version: string }) {
    await page.goto(`${regPath}/commit`);
    if (opts.first) await page.getByRole('radio', { name: /제정/ }).check();
    await page.getByRole('button', { name: '변경사항 비교하기' }).click();
    await page.locator('#c-effective').fill(opts.effective);
    await page.locator('#c-reason').fill('브라우저 테스트');
    await page.locator('#c-basis').fill('시험 — 2026년 이사회 의결');
    await page.getByRole('button', { name: '개정 확정' }).click();
    // 확인 모달(브라우저 확인 창 아님)
    await page.getByRole('dialog').getByRole('button', { name: '확정' }).click();
    // 성공 문구가 나올 때까지 기다린다 — 확정이 끝나기 전에 다음 화면으로 가지 않게
    await expect(page.getByText(`${opts.version}로 확정했습니다`)).toBeVisible();
}

test('편집 → 제정 확정 → 규정 보기 → 개정 → 신구대비', async ({ page }) => {
    await signIn(page);

    // 1. 새 규정
    const name = `시험 규정 ${Date.now()}`;
    await page.getByRole('button', { name: /새 규정|첫 규정 만들기/ }).first().click();
    await page.getByPlaceholder('예: 운영규정, 인사규정').fill(name);
    await page.getByRole('dialog').getByRole('button', { name: '만들기', exact: true }).click();
    await page.waitForURL(/\/app\/r\/[^/]+\/import$/);
    const regPath = new URL(page.url()).pathname.replace(/\/import$/, '');

    // 2. 편집 — 조문 두 개
    await page.goto(`${regPath}/edit`);
    await addArticle(page, '제1조', '목적', '이 규정은 시험용 규정이다.');
    await addArticle(page, '제2조', '근무시간', '근무시간은 1일 8시간으로 한다.');

    // 3. 제정 확정(오늘 시행)
    await commit(page, regPath, { first: true, effective: kstDate(), version: 'v1.0' });

    // 4. 규정 보기 — 확정본이 보인다
    await page.goto(regPath);
    await expect(page.getByText('근무시간은 1일 8시간으로 한다.')).toBeVisible();

    // 5. 개정 — 제2조를 고쳐 내일 시행으로 확정
    await page.goto(`${regPath}/edit`);
    // 목록 줄 버튼('2단계 조 제2조(근무시간)')만 — 옆의 '제2조(근무시간) 메뉴'(⋯) 버튼과 구분한다(2026-11-15)
    await page.getByRole('button', { name: /단계 조 제2조\(근무시간\)$/ }).click();
    await page.locator('#f-body').fill('근무시간은 1일 7시간으로 한다.');
    await page.getByRole('button', { name: '초안 저장' }).click();
    await expect(page.getByText('초안에 저장했습니다')).toBeVisible();
    await commit(page, regPath, { first: false, effective: kstDate(1), version: 'v1.1' });

    // 6. 신구대비 — 현행(v1.0)과 개정안(v1.1)의 바뀐 줄이 강조된다
    await page.goto(`${regPath}/compare`);
    // 편집 권한자는 처음에 '최신 확정본 → 작업 초안'으로 열린다 — 두 확정본을 고른다
    await page.getByLabel('현행 (기준)').selectOption({ label: `v1.0 (시행 ${kstDate()})` });
    await page.getByLabel('개정안 (대상)').selectOption({ label: `v1.1 (시행 ${kstDate(1)})` });
    await expect(page.locator('.diff-del', { hasText: '1일 8시간' })).toBeVisible();
    await expect(page.locator('.diff-add', { hasText: '1일 7시간' })).toBeVisible();
});
