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
    let wasDark = false;
    window.addEventListener('beforeprint', () => {
        wasDark = document.documentElement.classList.contains('dark');
        document.documentElement.classList.remove('dark');
        document.documentElement.style.colorScheme = 'light';
    });
    window.addEventListener('afterprint', () => {
        if (wasDark) applyTheme(readThemeMode());
    });
}
