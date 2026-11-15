/**
 * InviteCodePage — 초대 코드로 기관 합류 (/join, 로그인 필요)
 *
 * 코드는 직접 입력하거나 `?code=`(초대 링크 → 첫 화면 → 여기)로 받는다.
 * 링크로 왔어도 자동 가입하지 않는다 — 이용약관 동의를 사용자가 직접 해야 동의 기록이 의미를 갖는다.
 * 성공하면 클레임을 새로 받고(refreshClaims) /app으로 간다.
 *
 * 콜러블: joinOrganization { code, agreedTerms, termsVersion } → { success, orgId, orgName, role }
 */
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { callFn, CallError } from '../../lib/callables';
import { TERMS_VERSION } from '../../lib/legal';
import { clearPendingInviteCode, normalizeInviteCode, readPendingInviteCode, savePendingInviteCode } from '../../lib/inviteCode';
import { BrandMark } from '../../components/org/public';
import { FullPageSpinner } from '../../components/common/ui';

interface JoinRes {
    success: boolean;
    orgId: string;
    orgName: string;
    role: 'admin' | 'employee';
}

/** 서버 오류 → 안내 문구 */
function joinErrorMessage(e: unknown): string {
    if (e instanceof CallError) {
        switch (e.code) {
            case 'not-found':
                return '유효하지 않은 초대 코드입니다. 코드를 다시 확인해 주세요.';
            case 'already-exists':
                return '이미 기관에 소속되어 있습니다. 로그아웃 후 다시 로그인해 주세요.';
            case 'permission-denied':
                return '사용이 중지된 계정입니다. 기관 관리자에게 문의해 주세요.';
            case 'resource-exhausted':
                return '시도 횟수가 너무 많습니다. 잠시 후 다시 시도해 주세요.';
            case 'failed-precondition':
                return 'Google 계정으로 로그인한 뒤 다시 시도해 주세요.';
            case 'invalid-argument':
                // 서버 동의 검증 실패도 여기로 온다 — 반복 재시도로 시간당 상한에 갇히지 않게 새로고침을 권한다
                return e.message.includes('약관')
                    ? '약관 동의 정보를 확인할 수 없습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.'
                    : e.message;
            default:
                return e.message || '오류가 발생했습니다. 다시 시도해 주세요.';
        }
    }
    return '오류가 발생했습니다. 다시 시도해 주세요.';
}

export default function InviteCodePage() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const { user, orgId, isSuperAdmin, loading, refreshClaims, signOut } = useAuth();

    const [code, setCode] = useState(() => normalizeInviteCode(params.get('code') ?? '') || readPendingInviteCode());
    const [fromLink] = useState(() => code.length === 6);
    const [agreeTerms, setAgreeTerms] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [joined, setJoined] = useState<string | null>(null);

    if (loading) return <FullPageSpinner />;
    // 이미 소속된 사용자·시스템 관리자는 여기 있을 이유가 없다
    if (!joined && isSuperAdmin) return <Navigate to="/super" replace />;
    if (!joined && orgId) return <Navigate to="/app" replace />;

    const showLinkCopy = fromLink && code.length === 6;

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        const finalCode = normalizeInviteCode(code);
        if (finalCode.length !== 6) {
            setError('6자리 초대 코드를 입력해 주세요.');
            return;
        }
        if (!agreeTerms) {
            setError('이용약관에 동의해 주세요.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            const res = await callFn<{ code: string; agreedTerms: boolean; termsVersion: string }, JoinRes>('joinOrganization', {
                code: finalCode,
                agreedTerms: true,
                termsVersion: TERMS_VERSION,
            });
            clearPendingInviteCode();
            setJoined(res.orgName || '기관');
            // 서버가 클레임을 즉시 설정했으므로 토큰을 새로 받는다
            await refreshClaims();
            navigate('/app', { replace: true });
        } catch (err) {
            setError(joinErrorMessage(err));
        } finally {
            setBusy(false);
        }
    };

    if (joined) {
        return (
            <div className="flex min-h-dvh items-center justify-center px-4">
                <div className="text-center" role="status">
                    <span className="spinner mx-auto block h-6 w-6" aria-hidden />
                    <p className="mt-3 text-sm text-surface-600 dark:text-surface-300">{joined}에 합류했습니다. 이동하는 중…</p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-br dark:from-surface-950 dark:via-surface-950 dark:to-surface-900 from-surface-50 to-primary-50 px-4 py-10">
            <div className="w-full max-w-sm">
                <div className="mb-8 text-center">
                    <BrandMark className="mb-4" />
                    <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100">{showLinkCopy ? '기관 합류 확인' : '초대 코드 입력'}</h1>
                    <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                        {showLinkCopy
                            ? '초대 코드를 불러왔습니다. 이용약관에 동의하면 합류가 끝납니다.'
                            : '기관에서 받은 6자리 코드를 입력하세요.'}
                    </p>
                </div>

                <div className="glass-card p-6">
                    <div className="mb-5 flex items-center gap-3 border-b border-surface-100 dark:border-surface-800 pb-4">
                        <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-100 dark:bg-primary-900/50 font-bold text-primary-700 dark:text-primary-300"
                            aria-hidden
                        >
                            {(user?.displayName || user?.email || '?').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-surface-800 dark:text-surface-200">{user?.displayName || '이름 없음'}</p>
                            <p className="truncate text-xs text-surface-500 dark:text-surface-400">{user?.email}</p>
                        </div>
                    </div>

                    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                        <div>
                            <label htmlFor="invite-code" className="label">
                                초대 코드
                            </label>
                            <input
                                id="invite-code"
                                type="text"
                                inputMode="text"
                                autoComplete="one-time-code"
                                autoCapitalize="characters"
                                value={code}
                                onChange={(e) => {
                                    const v = normalizeInviteCode(e.target.value);
                                    setCode(v);
                                    if (v.length === 6) savePendingInviteCode(v);
                                }}
                                className="input min-h-[48px] text-center font-mono text-2xl uppercase tracking-[0.4em]"
                                placeholder="______"
                                maxLength={6}
                                aria-describedby="invite-code-help"
                            />
                            <p id="invite-code-help" className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                                승인 안내 메일·알림톡이나 기관 관리자에게 받은 코드입니다.
                            </p>
                        </div>

                        {/*
                          이용약관 동의 — 개인정보 동의가 아니다. 직원 개인정보의 처리 근거는 기관의 업무 수행이고,
                          정보주체 고지는 위탁자인 기관의 책임이다. 여기서 받는 것은 계정 개설과 약관의 이용자 의무·면책 조항의 효력 근거다.
                        */}
                        <label htmlFor="agree-terms" className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2">
                            <input
                                id="agree-terms"
                                type="checkbox"
                                checked={agreeTerms}
                                onChange={(e) => setAgreeTerms(e.target.checked)}
                                className="mt-0.5 h-4 w-4 rounded border-surface-300 dark:border-surface-600"
                            />
                            <span className="text-sm text-surface-600 dark:text-surface-300">
                                <a
                                    href="/terms"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-medium text-primary-700 dark:text-primary-300 underline underline-offset-2"
                                >
                                    이용약관
                                </a>
                                에 동의합니다. <span className="text-red-500 dark:text-red-400">*</span>
                            </span>
                        </label>
                        <div className="space-y-1.5 text-xs leading-relaxed text-surface-500 dark:text-surface-400">
                            <p>
                                소속 기관이 개인정보처리자이며, 서비스 제공자는 기관의 위탁을 받아 개인정보를 처리하는 수탁자입니다.
                                개인정보의 수집·이용에 관한 고지는 소속 기관이 담당합니다.
                            </p>
                            <p>
                                위탁 계약(약관 제9조)의 당사자는 기관이므로, 위 동의는 서비스 계정 개설을 위한 이용약관 동의입니다.
                                동의 사실과 동의한 문서의 시행일은 기록·보관됩니다.
                            </p>
                        </div>

                        {error && (
                            <p className="text-sm text-red-600 dark:text-red-400" role="alert">
                                {error}
                            </p>
                        )}

                        <button
                            type="submit"
                            disabled={busy || code.length !== 6 || !agreeTerms}
                            className="btn-primary min-h-[48px] w-full"
                        >
                            {busy ? (
                                <>
                                    <span className="spinner h-4 w-4" aria-hidden /> 확인 중…
                                </>
                            ) : (
                                '기관 합류하기'
                            )}
                        </button>
                    </form>

                    <div className="mt-5 space-y-2 border-t border-surface-100 dark:border-surface-800 pt-4">
                        <Link to="/apply" className="btn-secondary min-h-[44px] w-full text-sm">
                            초대 코드가 없나요? 기관 신청하기
                        </Link>
                        <button
                            type="button"
                            onClick={() => void signOut().then(() => navigate('/login'))}
                            className="btn-ghost min-h-[44px] w-full text-sm text-surface-500 dark:text-surface-400"
                        >
                            다른 계정으로 로그인
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
