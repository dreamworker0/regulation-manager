/**
 * PendingApprovalPage — 기관 신청 심사 안내 (/pending)
 *
 * 이 서비스의 신청은 로그인 없이 접수되므로(submitOrgApplication), 신청 상태를 계정으로 조회하지 않는다.
 * 결과는 신청자 이메일·알림톡으로 간다. 이 화면은 그 과정을 안내하고, 초대 코드를 받은 사람을
 * 합류 화면으로 보낸다.
 */
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { BrandMark } from '../../components/org/public';

export default function PendingApprovalPage() {
    const { user, signOut } = useAuth();

    return (
        <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-br dark:from-surface-950 dark:via-surface-950 dark:to-surface-900 from-surface-50 to-amber-50 px-4 py-10">
            <div className="w-full max-w-sm text-center">
                <BrandMark className="mb-6" />
                <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/40">
                    <svg aria-hidden className="h-10 w-10 text-amber-600 dark:text-amber-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
                    </svg>
                </div>
                <h1 className="mb-2 text-2xl font-bold text-surface-900 dark:text-surface-100">기관 신청 심사 중</h1>
                <p className="mb-2 text-surface-600 dark:text-surface-300">제출한 서류를 확인하고 있습니다.</p>
                <p className="mb-8 text-sm text-surface-500 dark:text-surface-400">
                    승인되면 신청서에 적은 이메일과 휴대전화(카카오 알림톡)로 초대 코드를 보내 드립니다.
                    <br />
                    추가 확인이 필요하면 영업일 기준 1~2일이 걸릴 수 있습니다.
                </p>

                <div className="space-y-2">
                    <Link to={user ? '/join' : '/login'} className="btn-primary min-h-[48px] w-full">
                        초대 코드를 받았어요
                    </Link>
                    <Link to="/" className="btn-secondary min-h-[48px] w-full">
                        첫 화면으로
                    </Link>
                    {user && (
                        <button type="button" onClick={() => void signOut()} className="btn-ghost min-h-[44px] w-full text-sm text-surface-500 dark:text-surface-400">
                            로그아웃 ({user.email})
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
