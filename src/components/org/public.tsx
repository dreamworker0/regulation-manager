/**
 * 공개 화면(첫 화면·로그인·신청·약관) 공용 조각.
 */
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SERVICE_NAME } from '../../lib/legal';
import { copyText } from '../../lib/orgTypes';

/** 서비스 로고 글자 */
export function BrandMark({ className = '' }: { className?: string }) {
    return (
        <span className={`inline-flex items-center gap-2 font-bold text-surface-900 dark:text-surface-100 ${className}`}>
            {/* 앱 아이콘(public/favicon.svg) — 홈 화면·탭 아이콘과 같은 모양 */}
            <img src="/favicon.svg?v=1" alt="" width={24} height={24} className="h-6 w-6" />
            {SERVICE_NAME}
        </span>
    );
}

/** 뒤로가기 버튼 — to가 없으면 브라우저 뒤로 */
export function BackButton({ to, label = '돌아가기' }: { to?: string; label?: string }) {
    const navigate = useNavigate();
    return (
        <button
            type="button"
            onClick={() => (to ? navigate(to) : navigate(-1))}
            className="-ml-2 mb-4 flex min-h-[44px] items-center gap-1 px-2 text-sm text-surface-500 dark:text-surface-400 hover:text-surface-800 dark:hover:text-surface-200"
        >
            <svg aria-hidden className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
            {label}
        </button>
    );
}

export function GoogleLogo() {
    return (
        <svg aria-hidden className="h-5 w-5" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
        </svg>
    );
}

/** 카카오톡·네이버 등 인앱 브라우저인가 — Google은 인앱 브라우저의 로그인 팝업을 막는다 */
export function isInAppBrowser(): boolean {
    if (typeof navigator === 'undefined') return false;
    return /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp|SamsungBrowser\/[^ ]+ CrossApp/i.test(navigator.userAgent);
}

/** 인앱 브라우저 안내 — 주소를 복사해 Chrome·Safari에서 열도록 안내한다 */
export function InAppBrowserNotice() {
    const [copied, setCopied] = useState(false);
    if (!isInAppBrowser()) return null;
    return (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-sm text-amber-800 dark:text-amber-200" role="status">
            <p className="font-semibold">앱 안의 브라우저에서는 Google 로그인이 막힐 수 있습니다.</p>
            <p className="mt-1">주소를 복사해 Chrome이나 Safari에서 열어 주세요.</p>
            <button
                type="button"
                className="btn-secondary btn-sm mt-2"
                onClick={async () => setCopied(await copyText(window.location.href))}
            >
                {copied ? '복사했습니다' : '주소 복사'}
            </button>
        </div>
    );
}

/** 약관·처리방침·오픈소스 안내 링크 묶음 */
export function LegalLinks({ className = '' }: { className?: string }) {
    return (
        <nav aria-label="약관" className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs ${className}`}>
            <Link to="/terms" className="underline underline-offset-2 hover:text-surface-900 dark:hover:text-surface-100">
                이용약관
            </Link>
            <Link to="/privacy" className="underline underline-offset-2 hover:text-surface-900 dark:hover:text-surface-100">
                개인정보 처리방침
            </Link>
            <Link to="/open-source" className="underline underline-offset-2 hover:text-surface-900 dark:hover:text-surface-100">
                오픈소스·자료 출처
            </Link>
        </nav>
    );
}

/** 약관·처리방침 문서 틀 */
export function LegalDocLayout({
    title,
    effectiveDate,
    placeholder,
    children,
}: {
    title: string;
    /** 없으면 시행일 줄을 숨긴다(오픈소스·자료 출처처럼 시행일이 없는 안내) */
    effectiveDate?: string;
    /** 시행일이 자리표시 값이면 검토 전 경고를 보인다 */
    placeholder?: boolean;
    children: ReactNode;
}) {
    return (
        <div className="min-h-dvh bg-gradient-to-br dark:from-surface-950 dark:via-surface-950 dark:to-surface-900 from-surface-50 to-primary-50 px-4 py-8">
            <div className="mx-auto w-full max-w-2xl">
                <BackButton />
                <article className="space-y-8 rounded-2xl bg-white dark:bg-surface-900 p-5 shadow-sm sm:p-8">
                    <header className="border-b border-surface-100 dark:border-surface-800 pb-6 text-center">
                        <h1 className="mb-1 text-2xl font-bold text-surface-900 dark:text-surface-100">{title}</h1>
                        {effectiveDate && <p className="text-sm text-surface-400 dark:text-surface-500">시행일: {effectiveDate}</p>}
                    </header>
                    {placeholder && (
                        <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-4 py-3 text-sm text-red-800 dark:text-red-200" role="alert">
                            <p className="font-semibold">검토 전 초안입니다.</p>
                            <p className="mt-1">
                                이 문서는 운영자의 법무 검토와 시행일 확정을 거치지 않았습니다. 정식 공개 전에 내용이 바뀔 수 있습니다.
                            </p>
                        </div>
                    )}
                    {children}
                </article>
            </div>
        </div>
    );
}

/** 약관 조항 */
export function Article({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="space-y-2">
            <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">{title}</h2>
            <div className="space-y-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{children}</div>
        </section>
    );
}
