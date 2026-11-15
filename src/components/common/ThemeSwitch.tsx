/**
 * 화면 모드 선택 — 라이트 / 다크 / 시스템 세 칸 버튼.
 */
import { useThemeMode, type ThemeMode } from '../../lib/theme';
import { rovingKeyDown } from '../../lib/rovingFocus';

const OPTIONS: { value: ThemeMode; label: string; icon: string }[] = [
    {
        value: 'light',
        label: '라이트',
        icon: 'M12 3v2.25m6.364.386-1.591 1.591M21 12h-2.25m-.386 6.364-1.591-1.591M12 18.75V21m-4.773-4.227-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z',
    },
    {
        value: 'dark',
        label: '다크',
        icon: 'M21.752 15.002A9.72 9.72 0 0 1 18 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 0 0 3 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 0 0 9.002-5.998Z',
    },
    {
        value: 'system',
        label: '시스템',
        icon: 'M9 17.25v1.007a3 3 0 0 1-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0 1 15 18.257V17.25m6-12V15a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 15V5.25m18 0A2.25 2.25 0 0 0 18.75 3H5.25A2.25 2.25 0 0 0 3 5.25m18 0V12a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 12V5.25',
    },
];

export function ThemeSwitch({ className = '' }: { className?: string }) {
    const [mode, setMode] = useThemeMode();
    return (
        <div
            role="radiogroup"
            aria-label="화면 모드"
            className={`flex rounded-xl bg-surface-100 p-1 dark:bg-surface-800 ${className}`}
            onKeyDown={(e) => rovingKeyDown(e, OPTIONS.map((o) => o.value), mode, setMode)}
        >
            {OPTIONS.map((o) => {
                const active = mode === o.value;
                return (
                    <button
                        key={o.value}
                        type="button"
                        role="radio"
                        data-roving
                        tabIndex={active ? 0 : -1}
                        aria-checked={active}
                        onClick={() => setMode(o.value)}
                        className={`flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors ${
                            active
                                ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-600 dark:text-white'
                                : 'text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-100'
                        }`}
                    >
                        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" d={o.icon} />
                        </svg>
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}
