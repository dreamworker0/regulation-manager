import { defineConfig } from 'vitest/config';

export default defineConfig({
    // 화면 부품 테스트(.tsx)도 React 17+ 방식으로 JSX를 바꾼다
    esbuild: { jsx: 'automatic' },
    // 테스트는 .env·.env.local을 읽지 않고 아래 가짜 값만 쓴다(2026-11-15).
    // 이 PC에는 실제 키가 든 .env.local이 있어 통과하지만 CI에는 없어서, src/lib/firebase를 불러오는 테스트 7개가
    // auth/invalid-api-key로 실패했다. 어디서 돌려도 같은 조건이 되게 고정한다. 실제 서버에는 접속하지 않는다.
    envDir: false,
    test: {
        env: {
            VITE_FIREBASE_API_KEY: 'test-api-key',
            VITE_FIREBASE_AUTH_DOMAIN: 'demo-regulation.firebaseapp.com',
            VITE_FIREBASE_PROJECT_ID: 'demo-regulation',
            VITE_FIREBASE_STORAGE_BUCKET: 'demo-regulation.appspot.com',
            VITE_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
            VITE_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000',
            VITE_RECAPTCHA_SITE_KEY: '',
            VITE_USE_EMULATOR: 'false',
            VITE_GOOGLE_DOCS_EXPORT: '',
        },
        include: ['shared/**/__tests__/**/*.test.ts', 'src/**/__tests__/**/*.test.{ts,tsx}', 'functions-doc/src/**/__tests__/**/*.test.ts'],
        environment: 'node',
        // 화면이 뜨기를 5초까지 기다리므로(vitest.setup.ts) 테스트 하나의 제한도 기본 5초보다 길게
        setupFiles: ['./vitest.setup.ts'],
        testTimeout: 20_000,
    },
});
