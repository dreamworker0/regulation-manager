/**
 * 핵심 흐름 브라우저 테스트(e2e/) — 에뮬레이터 위에서만 돈다(2026-11-15).
 * 실행: npm run test:e2e  (에뮬레이터를 띄우고 시드한 뒤 이 설정으로 실행한다)
 * 브라우저는 내려받지 않고 이 PC의 Chrome을 쓴다(channel: 'chrome').
 */
import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: 'e2e',
    // 함수 에뮬레이터는 함수마다 처음 부를 때 코드를 읽느라 이 PC에서 30~40초씩 걸린다(2026-12-13 추적 파일:
    // createRegulation 39초, 서버 실행은 2초). 20초 기다림으로는 '초안 저장'에서 매번 끊겼다 — 처음 부르는 함수가 많아 전체도 늘린다.
    timeout: 480_000,
    expect: { timeout: 90_000 },
    fullyParallel: false,
    workers: 1,
    reporter: [['list']],
    use: {
        baseURL: 'http://localhost:5174',
        channel: 'chrome',
        headless: true,
        locale: 'ko-KR',
        timezoneId: 'Asia/Seoul',
        trace: 'retain-on-failure',
    },
    webServer: {
        command: 'npm run dev:emulator -- --strictPort',
        url: 'http://localhost:5174',
        reuseExistingServer: false,
        timeout: 120_000,
    },
});
