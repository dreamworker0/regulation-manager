import { defineConfig } from 'vitest/config';

export default defineConfig({
    // 화면 부품 테스트(.tsx)도 React 17+ 방식으로 JSX를 바꾼다
    esbuild: { jsx: 'automatic' },
    test: {
        include: ['shared/**/__tests__/**/*.test.ts', 'src/**/__tests__/**/*.test.{ts,tsx}', 'functions-doc/src/**/__tests__/**/*.test.ts'],
        environment: 'node',
    },
});
