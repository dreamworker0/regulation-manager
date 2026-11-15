/**
 * 규정 보기 목차 — 넓은 화면은 본문 왼쪽에 붙어 따라오고, 좁은 화면은 본문 위 접는 [목차].
 * 누르면 그 조문으로 부드럽게 이동하고, 지금 읽는 위치를 목차에 표시한다. 인쇄에서는 빠진다.
 * 법령 대조 점검 뒤에는 결과가 있는 조 옆에 ⚖를 붙인다(2026-11-15) — 어디에 표시가 있는지 한눈에.
 */
import { useEffect, useState } from 'react';
import type { TocItem } from '../../lib/regulationToc';
import { MARK_LABEL, type MarkLevel } from '../../lib/lawMarks';
import { ICON, Icon } from '../common/icons';
import { TOC_TONE } from './LawMark';

type Marks = Map<string, MarkLevel> | undefined;

const INDENT = ['', 'pl-3', 'pl-5'] as const;

function go(target: string) {
    const el = document.getElementById(`a-${target}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(null, '', `${location.pathname}${location.search}#a-${target}`);
}

/** 화면 위쪽에 가장 가까이 지나간 목차 항목. 페이지 끝에 닿으면 마지막 항목(짧은 규정은 끝까지 올라오지 못한다) */
function useActive(items: TocItem[]): [string | null, (id: string) => void] {
    const [active, setActive] = useState<string | null>(null);
    useEffect(() => {
        if (!items.length) return;
        const els = items.map((i) => document.getElementById(`a-${i.id}`) ?? document.getElementById(`a-${i.target}`)).filter((e): e is HTMLElement => !!e);
        // 스크롤마다 바로 재지 않고 한 프레임에 한 번만(긴 규정에서 스크롤이 무거워지지 않게, 2026-11-15)
        let frame = 0;
        const measure = () => {
            frame = 0;
            let current: string | null = null;
            for (const el of els) {
                if (el.getBoundingClientRect().top <= 120) current = el.id.slice(2);
                else break;
            }
            const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
            if (atBottom && window.scrollY > 0 && els.length) current = els[els.length - 1]!.id.slice(2);
            setActive(current ?? items[0]?.id ?? null);
        };
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(measure);
        };
        measure();
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            window.removeEventListener('scroll', onScroll);
            if (frame) cancelAnimationFrame(frame);
        };
    }, [items]);
    return [active, setActive];
}

function List({ items, active, onPick, marks }: { items: TocItem[]; active: string | null; onPick?: (id: string) => void; marks?: Marks }) {
    return (
        <ul className="space-y-0.5 text-sm">
            {items.map((i) => {
                const on = active === i.id || active === i.target;
                const mark = marks?.get(i.id);
                return (
                    <li key={i.id}>
                        <a
                            href={`#a-${i.target}`}
                            onClick={(e) => {
                                e.preventDefault();
                                go(i.target);
                                onPick?.(i.id);
                            }}
                            aria-current={on ? 'location' : undefined}
                            className={`flex items-center gap-1 rounded-md px-2 py-1 ${INDENT[i.level]} ${
                                i.level < 2 ? 'mt-1.5 font-semibold text-surface-800 dark:text-surface-200' : 'text-surface-600 dark:text-surface-300'
                            } ${on ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300' : 'hover:bg-surface-100 dark:hover:bg-surface-800'}`}
                            title={mark ? `${i.label} — 법령 대조: ${MARK_LABEL[mark]}` : i.label}
                        >
                            <span className="min-w-0 truncate">{i.label}</span>
                            {mark && (
                                <span className={`shrink-0 ${TOC_TONE[mark]}`}>
                                    <Icon d={ICON.scale} className="h-4 w-4" />
                                    <span className="sr-only">(법령 대조: {MARK_LABEL[mark]})</span>
                                </span>
                            )}
                        </a>
                    </li>
                );
            })}
        </ul>
    );
}

/** 넓은 화면 — 본문 왼쪽에 붙어 따라온다 */
export function TocSidebar({ items, marks }: { items: TocItem[]; marks?: Marks }) {
    const [active, setActive] = useActive(items);
    return (
        <nav aria-label="목차" className="sticky top-6 hidden max-h-[calc(100dvh-3rem)] overflow-y-auto pr-1 lg:block print:hidden">
            <p className="mb-1 px-2 text-xs font-semibold text-surface-500 dark:text-surface-400">목차</p>
            <List items={items} active={active} onPick={setActive} marks={marks} />
        </nav>
    );
}

/** 좁은 화면 — 본문 위에서 접었다 편다 */
export function TocDisclosure({ items, marks }: { items: TocItem[]; marks?: Marks }) {
    const [open, setOpen] = useState(false);
    return (
        <details
            className="rounded-2xl border border-surface-200 bg-white px-4 py-2 lg:hidden print:hidden dark:border-surface-700 dark:bg-surface-900"
            open={open}
            onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
        >
            <summary className="cursor-pointer py-1 text-sm font-semibold text-surface-700 dark:text-surface-200">목차 ({items.filter((i) => i.level === 2).length}개 조)</summary>
            <nav aria-label="목차" className="max-h-72 overflow-y-auto pb-2">
                <List items={items} active={null} onPick={() => setOpen(false)} marks={marks} />
            </nav>
        </details>
    );
}
