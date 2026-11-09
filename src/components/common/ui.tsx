/**
 * 공용 UI 조각 — 버튼·입력 스타일은 index.css의 컴포넌트 클래스(btn-primary, input, badge-*)를 쓴다.
 */
import type { ReactNode } from 'react';

export function Spinner({ label = '불러오는 중…' }: { label?: string }) {
    return (
        <div className="flex items-center justify-center gap-3 py-16 text-surface-500 dark:text-surface-400" role="status">
            <span className="spinner h-5 w-5" aria-hidden />
            <span className="text-sm">{label}</span>
        </div>
    );
}

export function FullPageSpinner() {
    return (
        <div className="flex min-h-dvh items-center justify-center">
            <Spinner />
        </div>
    );
}

type NoticeTone = 'info' | 'warning' | 'error' | 'success';
const TONE: Record<NoticeTone, string> = {
    info: 'bg-primary-50 dark:bg-primary-900/30 text-primary-800 dark:text-primary-200 border-primary-200 dark:border-primary-800',
    warning: 'bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800',
    error: 'bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800',
    success: 'bg-accent-50 dark:bg-accent-900/20 text-accent-800 dark:text-accent-200 border-accent-200 dark:border-accent-800',
};

export function Notice({ tone = 'info', title, children }: { tone?: NoticeTone; title?: string; children?: ReactNode }) {
    return (
        <div className={`rounded-xl border px-4 py-3 text-sm ${TONE[tone]}`} role={tone === 'error' ? 'alert' : 'status'}>
            {title && <p className="font-semibold">{title}</p>}
            {children && <div className={title ? 'mt-1' : ''}>{children}</div>}
        </div>
    );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
    return <section className={`rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-5 shadow-sm ${className}`}>{children}</section>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
    return (
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
                <h1 className="text-xl font-bold text-surface-900 dark:text-surface-100">{title}</h1>
                {subtitle && <div className="mt-1 text-sm text-surface-500 dark:text-surface-400">{subtitle}</div>}
            </div>
            {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
    );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
    return (
        <div className="rounded-2xl border border-dashed border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-900 px-6 py-12 text-center">
            <p className="font-semibold text-surface-700 dark:text-surface-200">{title}</p>
            {children && <div className="mt-2 text-sm text-surface-500 dark:text-surface-400">{children}</div>}
        </div>
    );
}
