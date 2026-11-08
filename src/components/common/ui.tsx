/**
 * 공용 UI 조각 — 버튼·입력 스타일은 index.css의 컴포넌트 클래스(btn-primary, input, badge-*)를 쓴다.
 */
import type { ReactNode } from 'react';

export function Spinner({ label = '불러오는 중…' }: { label?: string }) {
    return (
        <div className="flex items-center justify-center gap-3 py-16 text-surface-500" role="status">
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
    info: 'bg-primary-50 text-primary-800 border-primary-200',
    warning: 'bg-amber-50 text-amber-800 border-amber-200',
    error: 'bg-red-50 text-red-800 border-red-200',
    success: 'bg-accent-50 text-accent-800 border-accent-200',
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
    return <section className={`rounded-2xl border border-surface-200 bg-white p-5 shadow-sm ${className}`}>{children}</section>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
    return (
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
                <h1 className="text-xl font-bold text-surface-900">{title}</h1>
                {subtitle && <div className="mt-1 text-sm text-surface-500">{subtitle}</div>}
            </div>
            {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
    );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
    return (
        <div className="rounded-2xl border border-dashed border-surface-300 bg-white px-6 py-12 text-center">
            <p className="font-semibold text-surface-700">{title}</p>
            {children && <div className="mt-2 text-sm text-surface-500">{children}</div>}
        </div>
    );
}
