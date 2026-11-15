/**
 * 화면 모드 — 라이트 / 다크 / 시스템(운영체제 설정을 따름).
 *
 * - 선택은 브라우저(localStorage)에 저장한다. 기기마다 따로 정해도 되는 개인 설정이라 서버에 두지 않는다.
 * - <html>에 `dark` 클래스를 붙이고 뗀다 (index.css의 `@custom-variant dark`).
 * - 첫 화면이 번쩍이지 않도록 index.html의 인라인 스크립트가 같은 규칙으로 먼저 적용한다.
 * - 인쇄할 때는 항상 라이트 — 흰 종이에 밝은 글씨가 나오지 않게 한다.
 */
import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';
const KEY = 'theme';

export function readThemeMode(): ThemeMode {
    try {
        const v = localStorage.getItem(KEY);
        return v === 'light' || v === 'dark' ? v : 'system';
    } catch {
        return 'system';
    }
}

const systemDark = () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;

export function applyTheme(mode: ThemeMode) {
    const dark = mode === 'dark' || (mode === 'system' && systemDark());
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

export function useThemeMode(): [ThemeMode, (m: ThemeMode) => void] {
    const [mode, setMode] = useState<ThemeMode>(readThemeMode);

    useEffect(() => {
        applyTheme(mode);
        try {
            if (mode === 'system') localStorage.removeItem(KEY);
            else localStorage.setItem(KEY, mode);
        } catch {
            /* 저장 불가(시크릿 창 등) — 이번 화면에만 적용 */
        }
        if (mode !== 'system') return;
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const onChange = () => applyTheme('system');
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, [mode]);

    return [mode, setMode];
}

/** 인쇄 동안만 라이트로 바꾼다 — main.tsx에서 한 번 설치 */
export function installPrintLightMode() {
    window.addEventListener('beforeprint', () => {
        document.documentElement.classList.remove('dark');
        document.documentElement.style.colorScheme = 'light';
    });
    // 인쇄 전 상태를 기억하지 않고 저장된 설정으로 되돌린다 — 다른 코드가 먼저 dark를 떼어도 color-scheme이 남지 않게
    window.addEventListener('afterprint', () => applyTheme(readThemeMode()));
}

/**
 * 지금 다크 모드인가 — <html class="dark">를 지켜본다(설정·시스템 변경·인쇄 전환 모두 따라간다).
 * 차트처럼 CSS 클래스를 못 쓰는 곳의 색을 고를 때 쓴다(2026-11-15).
 */
export function useIsDark(): boolean {
    const read = () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
    const [dark, setDark] = useState(read);
    useEffect(() => {
        const ob = new MutationObserver(() => setDark(read()));
        ob.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        return () => ob.disconnect();
    }, []);
    return dark;
}

/** 차트 축·범례 글자색 — 라이트 #6b7280(흰 바탕 4.8:1), 다크 #9ca3af */
export const chartTextColor = (dark: boolean) => (dark ? '#9ca3af' : '#6b7280');
