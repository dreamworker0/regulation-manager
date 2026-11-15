/**
 * 탭·라디오 묶음의 방향키 이동(WAI-ARIA 로빙 tabIndex, 2026-11-15).
 * ←/→(↑/↓)로 앞뒤, Home/End로 처음·끝 — 고른 것을 바로 선택하고 그 버튼으로 포커스를 옮긴다.
 * 묶음 안 버튼은 선택된 하나만 tabIndex 0, 나머지는 -1로 둔다(Tab 한 번에 묶음을 지나가게).
 */
import type { KeyboardEvent } from 'react';

export function rovingKeyDown<K>(e: KeyboardEvent<HTMLElement>, keys: readonly K[], current: K, select: (k: K) => void): void {
    const i = keys.indexOf(current);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % keys.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + keys.length) % keys.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = keys.length - 1;
    if (next < 0) return;
    e.preventDefault();
    select(keys[next]!);
    const buttons = e.currentTarget.querySelectorAll<HTMLElement>('[data-roving]');
    buttons[next]?.focus();
}
