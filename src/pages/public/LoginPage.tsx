/**
 * LoginPage — Google 로그인 (팝업)
 *
 * 로그인 뒤 이동은 **클레임** 기준이다(useAuth가 users 문서와 클레임을 맞춘 뒤 loading을 끝낸다).
 * - 비활성 계정 → /disabled
 * - superAdmin → /super
 * - 기관 소속(orgId) → location.state.from 또는 /app
 * - 미소속 → /join (초대 링크로 왔으면 from의 /join?code=… 그대로)
 */
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { readPendingInviteCode } from '../../lib/inviteCode';
import { BackButton, BrandMark, GoogleLogo, InAppBrowserNotice, LegalLinks } from '../../components/org/public';

function pickDestination(opts: { from: string | null; isSuperAdmin: boolean; orgId: string | null; disabled: boolean }): string {
    const { from, isSuperAdmin, orgId, disabled } = opts;
    if (disabled) return '/disabled';
    if (isSuperAdmin) return '/super';
    if (orgId) {
        // 소속 사용자는 이전에 가려던 앱 화면으로 (초대 코드·로그인 화면은 제외)
        if (from && from.startsWith('/app')) return from;
        return '/app';
    }
    if (from && from.startsWith('/join')) return from;
    const pending = readPendingInviteCode();
    return pending ? `/join?code=${encodeURIComponent(pending)}` : '/join';
}

export default function LoginPage() {
    const navigate = useNavigate();
    const location = useLocation();
    const { user, userDoc, orgId, isSuperAdmin, loading, signInWithGoogle } = useAuth();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const from = (location.state as { from?: string } | null)?.from ?? null;

    // 이미 로그인돼 있거나 방금 로그인했으면 클레임에 따라 보낸다
    useEffect(() => {
        if (loading || !user) return;
        navigate(
            pickDestination({ from, isSuperAdmin, orgId, disabled: userDoc?.status === 'disabled' }),
            { replace: true },
        );
    }, [loading, user, userDoc, orgId, isSuperAdmin, from, navigate]);

    const handleLogin = async () => {
        setBusy(true);
        setError('');
        try {
            await signInWithGoogle();
        } catch (e) {
            const code = (e as { code?: string }).code ?? '';
            if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
                // 사용자가 창을 닫음 — 안내 없이 둔다
            } else if (code === 'auth/popup-blocked') {
                setError('브라우저가 로그인 창을 막았습니다. 팝업을 허용한 뒤 다시 시도해 주세요.');
            } else if (code === 'auth/user-disabled') {
                setError('사용이 중지된 계정입니다. 기관 관리자에게 문의해 주세요.');
            } else {
                setError('로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.');
            }
        } finally {
            setBusy(false);
        }
    };

    const waiting = busy || (!!user && loading);

    return (
        <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-br dark:from-surface-950 dark:via-surface-950 dark:to-surface-900 from-primary-50 via-white to-surface-50 px-4 py-10">
            <div className="w-full max-w-sm">
                <BackButton to="/" label="첫 화면으로" />
                <div className="mb-8 text-center">
                    <BrandMark className="text-2xl" />
                    <p className="mt-2 text-sm text-surface-500 dark:text-surface-400">기관 운영규정을 개정 절차대로 관리합니다</p>
                </div>

                <div className="glass-card space-y-5 p-6">
                    <div className="text-center">
                        <h1 className="text-lg font-semibold text-surface-800 dark:text-surface-200">로그인</h1>
                        <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">Google 계정으로 로그인하세요</p>
                    </div>

                    <InAppBrowserNotice />

                    {error && (
                        <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 px-4 py-3 text-sm text-red-700 dark:text-red-300" role="alert">
                            {error}
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={handleLogin}
                        disabled={waiting}
                        className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 px-4 py-3 font-medium text-surface-700 dark:text-surface-200 transition hover:bg-surface-50 dark:hover:bg-surface-950 hover:shadow-md disabled:opacity-50"
                    >
                        {waiting ? <span className="spinner h-5 w-5" aria-hidden /> : <GoogleLogo />}
                        {waiting ? '로그인 중…' : 'Google로 로그인'}
                    </button>

                    <p className="text-center text-xs text-surface-500 dark:text-surface-400">
                        아직 기관 등록 전이라면{' '}
                        <Link to="/apply" className="font-medium text-primary-700 dark:text-primary-300 underline underline-offset-2">
                            기관 신청
                        </Link>
                        을 먼저 해 주세요.
                    </p>
                </div>

                <LegalLinks className="mt-6 text-surface-500 dark:text-surface-400" />
            </div>
        </div>
    );
}
