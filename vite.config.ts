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
                // 자주 안 바뀌는 라이브러리는 따로 묶어, 배포해도 사용자가 다시 받지 않게(캐시 유지) 한다.
                // 예전 목록 방식은 react-dom 본체(약 200KB)·App Check가 앱 묶음(index)에 섞여 배포마다 다시 받았다(2026-11-15).
                // Storage는 의견 첨부에서만 늦게 쓰므로 firebase 묶음에 넣지 않는다(첫 화면에 끌려오지 않게).
                manualChunks(id) {
                    if (!id.includes('node_modules')) return undefined;
                    if (/node_modules[\/](react|react-dom|scheduler|react-router|react-router-dom)[\/]/.test(id)) return 'react';
                    if (/node_modules[\/](@firebase[\/](app|app-check|auth|firestore|functions|util|component|logger|webchannel-wrapper)|firebase[\/](app|app-check|auth|firestore|functions)|re2js|idb)[\/]/.test(id)) return 'firebase';
                    // 차트는 통계·대시보드 화면에서만 쓴다 — 따로 묶어 다른 화면의 첫 내려받기를 가볍게
                    if (/node_modules[\/]recharts[\/]/.test(id)) return 'recharts';
                    return undefined;
                },
            },
        },
    },
});
