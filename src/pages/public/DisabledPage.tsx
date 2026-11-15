/**
 * DisabledPage — 사용이 중지된 계정 (/disabled)
 *
 * 기관 관리자가 직원 관리 화면에서 계정을 비활성화하면 users/{uid}.status = 'disabled'가 되고,
 * RequireOrg 가드가 이 화면으로 보낸다.
 */
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { BrandMark } from '../../components/org/public';
import { FullPageSpinner } from '../../components/common/ui';

export default function DisabledPage() {
    const navigate = useNavigate();
    const { user, userDoc, loading, signOut } = useAuth();

    if (loading) return <FullPageSpinner />;
    if (!user) return <Navigate to="/login" replace />;
    // 다시 활성화되면 정상 화면으로
    if (userDoc?.status !== 'disabled') return <Navigate to="/app" replace />;

    return (
        <div className="flex min-h-dvh flex-col items-center justify-center bg-surface-50 dark:bg-surface-950 px-4 py-10">
            <div className="w-full max-w-sm text-center">
                <BrandMark className="mb-6" />
                <h1 className="mb-2 text-2xl font-bold text-surface-900 dark:text-surface-100">사용이 중지된 계정입니다</h1>
                <p className="mb-8 text-sm text-surface-600 dark:text-surface-300">
                    기관 관리자가 이 계정의 사용을 중지했습니다. 다시 사용하려면 소속 기관의 관리자에게 문의해 주세요.
                </p>
                <p className="mb-6 truncate text-xs text-surface-500 dark:text-surface-400">{user.email}</p>
                <button
                    type="button"
                    onClick={() => void signOut().then(() => navigate('/', { replace: true }))}
                    className="btn-secondary min-h-[48px] w-full"
                >
                    로그아웃
                </button>
            </div>
        </div>
    );
}
