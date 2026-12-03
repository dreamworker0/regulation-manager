/**
 * 가져오기 도우미 패널(2026-12-03) — 판단은 lib/importGuide(규칙, AI 아님), 여기는 보여 주기만 한다.
 * 넓은 화면에서는 오른쪽에 붙어 따라오고(sticky), 좁은 화면에서는 맨 위에 놓인다.
 * 단계는 글자·기호로도 구분한다(완료 ✓·지금 ●·건너뜀 –) — 색만으로 구분하지 않게.
 * 접어 두기는 이 브라우저에만 기억한다(localStorage, 못 쓰면 늘 펼침).
 */
import { useState } from 'react';
import { GUIDE_STEPS, type GuideActionId, type GuideState } from '../../lib/importGuide';
import { BusySpinner } from '../common/ui';
import { ICON, Icon } from '../common/icons';

const HIDE_KEY = 'importGuide:hidden';

function readHidden(): boolean {
    try {
        return localStorage.getItem(HIDE_KEY) === '1';
    } catch {
        return false;
    }
}

const TONE: Record<GuideState['tone'], string> = {
    info: 'border-primary-200 bg-primary-50 dark:border-primary-700 dark:bg-primary-900/30',
    warning: 'border-amber-300 bg-amber-50 dark:border-amber-700/60 dark:bg-amber-900/20',
    success: 'border-emerald-300 bg-emerald-50 dark:border-emerald-700/60 dark:bg-emerald-900/20',
    busy: 'border-surface-200 bg-surface-50 dark:border-surface-700 dark:bg-surface-800/60',
};

export function ImportGuidePanel({ guide, onAction }: { guide: GuideState; onAction: (id: GuideActionId) => void }) {
    const [hidden, setHidden] = useState(readHidden);
    const toggle = (v: boolean) => {
        setHidden(v);
        try {
            localStorage.setItem(HIDE_KEY, v ? '1' : '0');
        } catch {
            /* 저장 못 해도 이번 화면에서는 접힌다 */
        }
    };
    const shown = GUIDE_STEPS.filter((s) => !(guide.skipped.includes(s.key) && s.key !== guide.step));
    const current = shown.findIndex((s) => s.key === guide.step);

    if (hidden) {
        return (
            <button type="button" className="btn-secondary btn-sm w-full justify-center" onClick={() => toggle(false)}>
                <Icon d={ICON.chat} /> 가져오기 도우미 열기
            </button>
        );
    }

    return (
        <section aria-labelledby="import-guide-title" className="rounded-2xl border border-surface-200 bg-white p-4 shadow-sm dark:border-surface-700 dark:bg-surface-900">
            <div className="flex items-center justify-between gap-2">
                <h2 id="import-guide-title" className="flex items-center gap-2 font-semibold">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/50 dark:text-primary-200">
                        <Icon d={ICON.chat} />
                    </span>
                    가져오기 도우미
                </h2>
                <button type="button" className="text-xs text-surface-500 underline dark:text-surface-400" onClick={() => toggle(true)}>
                    접기
                </button>
            </div>

            {/* 단계 — 넓은 화면은 세로 목록, 좁은 화면은 "2/4 규정 나누기" 한 줄 */}
            <p className="mt-2 text-xs text-surface-500 lg:hidden dark:text-surface-400">
                {current + 1}/{shown.length} 단계 · {shown[current]?.label}
            </p>
            <ol className="mt-3 hidden space-y-1 text-sm lg:block" aria-label="가져오기 단계">
                {shown.map((s, k) => {
                    const done = k < current;
                    const now = k === current;
                    return (
                        <li key={s.key} className={`flex items-center gap-2 ${now ? 'font-semibold text-surface-900 dark:text-surface-100' : 'text-surface-500 dark:text-surface-400'}`} aria-current={now ? 'step' : undefined}>
                            <span className="w-4 text-center" aria-hidden="true">
                                {done ? '✓' : now ? '●' : '○'}
                            </span>
                            {k + 1}. {s.label}
                            {done && <span className="sr-only">(완료)</span>}
                            {now && <span className="sr-only">(지금)</span>}
                        </li>
                    );
                })}
            </ol>

            <div className={`mt-3 rounded-xl border px-3 py-2.5 text-sm ${TONE[guide.tone]}`} aria-live="polite">
                <p className="flex items-center gap-2 font-semibold">
                    {guide.tone === 'busy' && <BusySpinner on />}
                    {guide.title}
                </p>
                {guide.body && <p className="mt-1 leading-relaxed text-surface-700 dark:text-surface-200">{guide.body}</p>}
            </div>

            {guide.actions.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2 lg:flex-col">
                    {guide.actions.map((a) => (
                        <button key={a.id} type="button" className={`${a.primary ? 'btn-primary' : 'btn-secondary'} btn-sm lg:w-full lg:justify-center`} onClick={() => onAction(a.id)}>
                            {a.label}
                        </button>
                    ))}
                </div>
            )}
        </section>
    );
}
