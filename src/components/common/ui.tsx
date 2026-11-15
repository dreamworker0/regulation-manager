/**
 * 공용 UI 조각 — 버튼·입력 스타일은 index.css의 컴포넌트 클래스(btn-primary, input, badge-*)를 쓴다.
 */
import { rovingKeyDown } from '../../lib/rovingFocus';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * 대화창 — 브라우저 기본 <dialog>를 showModal()로 연다.
 * 창 밖 화면 잠금·포커스 가두기·Esc 닫기를 브라우저가 하고, 닫히면 창을 연 요소로 포커스를 돌려준다.
 * (직접 만든 role="dialog"는 Tab으로 창 밖에 나가고 닫은 뒤 위치를 잃었다 — 2026-11-14 화면 점검)
 * 바깥(배경)을 누르거나 Esc를 누르면 onClose. 열고 닫는 상태는 부모가 정한다(그릴 때 열림).
 */
export function Modal({ labelledBy, onClose, children, className = '' }: { labelledBy: string; onClose: () => void; children: ReactNode; className?: string }) {
    const ref = useRef<HTMLDialogElement>(null);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        const opener = document.activeElement as HTMLElement | null;
        dialog.showModal();
        const onCancel = (e: Event) => {
            e.preventDefault(); // 닫는 것은 부모 상태로 — Esc도 onClose를 거친다
            closeRef.current();
        };
        dialog.addEventListener('cancel', onCancel);
        return () => {
            dialog.removeEventListener('cancel', onCancel);
            if (dialog.open) dialog.close();
            // 연 버튼이 그 사이 화면에서 사라졌으면(목록이 다시 그려짐 등) 본문으로 포커스를 돌린다(2026-11-15)
            if (opener?.isConnected) opener.focus?.();
            else (document.getElementById('main-content') ?? document.body).focus?.();
        };
    }, []);

    return (
        <dialog
            ref={ref}
            aria-labelledby={labelledBy}
            // 배경(dialog 자신)을 누르면 닫는다 — 안쪽 내용 클릭은 target이 다르다
            onClick={(e) => e.target === e.currentTarget && closeRef.current()}
            className={`m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-2xl bg-white p-0 text-surface-900 shadow-xl backdrop:bg-black/40 dark:bg-surface-900 dark:text-surface-100 ${className}`}
        >
            {children}
        </dialog>
    );
}

/**
 * 버튼 안 작업 표시 — '…하는 중' 글 앞에 도는 표시를 붙여 멈춘 것이 아님을 보여 준다(2026-11-14 요청).
 * 버튼(.btn)은 inline-flex·gap이라 글 앞에 그대로 놓으면 된다. 글이 상태를 말하므로 읽기 프로그램에는 숨긴다.
 */
export function BusySpinner({ on }: { on: boolean }) {
    return on ? <span className="spinner h-4 w-4 shrink-0" aria-hidden /> : null;
}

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

/** 기관 관리 화면과 같은 모양의 탭 (시스템관리자 화면 공용) */
export function SegmentTabs<K extends string>({
    tabs,
    value,
    onChange,
    label,
    filter = false,
}: {
    tabs: { key: K; label: ReactNode }[];
    value: K;
    onChange: (k: K) => void;
    label: string;
    /** 탭 패널을 바꾸는 탭이 아니라 목록을 거르는 조건이면 true — role="group" + aria-pressed 토글 버튼으로 그린다 */
    filter?: boolean;
}) {
    if (filter) {
        return (
            <div className="mb-4 flex gap-1 rounded-xl bg-surface-100 p-1 dark:bg-surface-800" role="group" aria-label={label}>
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        aria-pressed={value === t.key}
                        onClick={() => onChange(t.key)}
                        className={`min-h-[44px] flex-1 rounded-lg px-2 text-sm font-medium ${
                            value === t.key ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-700 dark:text-white' : 'text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-100'
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>
        );
    }
    return (
        <div
            className="mb-4 flex gap-1 rounded-xl bg-surface-100 p-1 dark:bg-surface-800"
            role="tablist"
            aria-label={label}
            onKeyDown={(e) => rovingKeyDown(e, tabs.map((t) => t.key), value, onChange)}
        >
            {tabs.map((t) => (
                <button
                    key={t.key}
                    type="button"
                    role="tab"
                    data-roving
                    tabIndex={value === t.key ? 0 : -1}
                    aria-selected={value === t.key}
                    onClick={() => onChange(t.key)}
                    className={`min-h-[44px] flex-1 rounded-lg px-2 text-sm font-medium ${
                        value === t.key ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-700 dark:text-white' : 'text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-100'
                    }`}
                >
                    {t.label}
                </button>
            ))}
        </div>
    );
}

/** 빨간 휴지통 아이콘 버튼 (기관 관리의 구성원 제거와 같은 모양) */
export function TrashButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
    return (
        <button
            type="button"
            className="btn-icon btn-ghost hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
            aria-label={label}
            title={label}
            onClick={onClick}
            disabled={disabled}
        >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden>
                <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
                />
            </svg>
        </button>
    );
}
