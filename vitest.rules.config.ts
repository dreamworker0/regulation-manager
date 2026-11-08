import { defineConfig } from 'vitest/config';

// 보안 규칙 테스트 — Firestore 에뮬레이터 필요 (npm run test:rules)
export default defineConfig({
    test: {
        include: ['tests/**/*.test.ts'],
        environment: 'node',
        testTimeout: 20_000,
        fileParallelism: false,
    },
});
