import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
    plugins: [react(), tailwindcss()],
    server: { port: 5174 },
    build: {
        sourcemap: false,
        rollupOptions: {
            output: {
                manualChunks: {
                    firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/functions'],
                    react: ['react', 'react-dom', 'react-router-dom'],
                    // 차트는 통계·대시보드 화면에서만 쓴다 — 따로 묶어 다른 화면의 첫 내려받기를 가볍게(2026-11-15)
                    recharts: ['recharts'],
                },
            },
        },
    },
});
