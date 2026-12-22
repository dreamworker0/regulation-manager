import { defineConfig } from 'vitest/config';

// 보안 규칙 테스트 — Firestore 에뮬레이터 필요 (npm run test:rules)
export default defineConfig({
    test: {
        include: ['tests/**/*.test.ts'],
        environment: 'node',
        testTimeout: 20_000,
        // 준비(beforeAll)에서 에뮬레이터가 규칙을 처음 읽는다 — PC가 바쁘면 기본 10초를 넘겨 테스트가 시작도 못 했다(2026-12-22)
        hookTimeout: 60_000,
        fileParallelism: false,
    },
});
