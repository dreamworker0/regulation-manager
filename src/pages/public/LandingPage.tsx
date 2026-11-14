/**
 * LandingPage — 서비스 소개 (첫 화면)
 *
 * 승인 알림톡·메일의 링크는 `https://regulation.socialprism.co.kr?code=XXXXXX`로 이 화면에 온다.
 * `?code=`가 있으면 초대 코드 화면(/join?code=)으로 넘긴다. 로그인하지 않았으면 로그인을 먼저
 * 거치게 하고, 로그인 화면이 끝나면 /join?code=로 돌아오게 한다.
 */
import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { normalizeInviteCode, savePendingInviteCode } from '../../lib/inviteCode';
import { BrandMark, LegalLinks } from '../../components/org/public';
// 실제 화면 캡처(scripts/capture-landing-screens.cjs) — src/assets에 둬서 빌드 때 파일 이름에 해시가 붙는다
import viewShot from '../../assets/landing/view.webp';
import compareShot from '../../assets/landing/compare.webp';

const FLOW = [
    {
        step: '1',
        title: '초안 작성',
        desc: '편집 권한이 있는 담당자가 현행 규정을 바탕으로 개정 초안을 작성합니다. 확정 전까지 현행 규정은 바뀌지 않습니다.',
    },
    {
        step: '2',
        title: '변경 검토',
        desc: '무엇이 바뀌었는지 조문 단위로 확인합니다. 신구조문대비표로 개정 전후를 나란히 볼 수 있습니다.',
    },
    {
        step: '3',
        title: '승인 후 개정 확정',
        desc: '승인을 거쳐 개정을 확정하면 시행일과 함께 새 현행 규정이 되고, 이전 규정은 이력으로 남습니다.',
    },
];

const FEATURES = [
    {
        icon: '📅',
        title: '날짜별 현행 조회',
        desc: '날짜를 고르면 그날 시행 중이던 규정 본문을 그대로 볼 수 있습니다.',
    },
    {
        icon: '🏷️',
        title: '연혁 자동 표기',
        desc: '개정을 확정하면 조문 끝의 <개정 …> 같은 법제처식 연혁 표기가 자동으로 붙습니다.',
    },
    {
        icon: '↔️',
        title: '신구조문대비표',
        desc: '개정 전과 개정 후 조문을 나란히 비교하는 표를 만들어 줍니다.',
    },
    {
        icon: '✏️',
        title: '단순 정정',
        desc: '오탈자처럼 내용이 바뀌지 않는 수정은 개정 절차 없이 정정으로 처리하고 기록을 남깁니다.',
    },
    {
        icon: '👥',
        title: '규정별 편집자 지정',
        desc: '규정마다 편집할 수 있는 직원을 지정합니다. 그 밖의 직원은 현행 규정을 열람합니다.',
    },
];

const START_STEPS = [
    { title: '기관 신청', desc: '고유번호증 또는 비영리 사업자등록증을 첨부해 신청합니다.' },
    { title: '기관 인증', desc: '서류 확인 후 승인되면 이메일과 카카오 알림톡으로 초대 코드를 보내 드립니다.' },
    { title: '직원 초대', desc: 'Google 계정으로 로그인하고 초대 코드를 입력하면 기관에 합류합니다.' },
];

/** 실제 화면 캡처 — 2배 해상도(2560×1520)라 화면 폭에 맞춰 줄여 보인다 */
function Screenshot({ src, alt, caption, priority = false }: { src: string; alt: string; caption: string; priority?: boolean }) {
    return (
        <figure className="mt-10">
            <img
                src={src}
                alt={alt}
                width={1280}
                height={760}
                loading={priority ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority={priority ? 'high' : 'auto'}
                className="h-auto w-full rounded-2xl shadow-xl outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
            />
            <figcaption className="mt-3 text-center text-sm text-surface-500 dark:text-surface-400">{caption}</figcaption>
        </figure>
    );
}

export default function LandingPage() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const { user, loading } = useAuth();
    const code = normalizeInviteCode(params.get('code') ?? '');

    // 초대 링크(?code=)로 들어오면 초대 코드 화면으로 넘긴다
    useEffect(() => {
        if (!code || loading) return;
        savePendingInviteCode(code);
        const target = `/join?code=${encodeURIComponent(code)}`;
        if (user) navigate(target, { replace: true });
        else navigate('/login', { replace: true, state: { from: target } });
    }, [code, user, loading, navigate]);

    return (
        <div className="min-h-dvh bg-surface-50 dark:bg-surface-950">
            <header className="border-b border-surface-200 dark:border-surface-700 bg-white/90 dark:bg-surface-900/90 backdrop-blur">
                <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
                    <BrandMark />
                    <nav className="flex items-center gap-2" aria-label="시작하기">
                        {user ? (
                            <Link to="/login" className="btn-primary btn-sm">
                                계속하기
                            </Link>
                        ) : (
                            <>
                                <Link to="/login" className="btn-ghost btn-sm">
                                    로그인
                                </Link>
                                <Link to="/apply" className="btn-primary btn-sm">
                                    기관 신청
                                </Link>
                            </>
                        )}
                    </nav>
                </div>
            </header>

            <main>
                {/* 소개 */}
                <section className="bg-gradient-to-br dark:from-surface-950 dark:via-surface-950 dark:to-surface-900 from-primary-50 via-white to-surface-50">
                    <div className="mx-auto max-w-5xl px-4 py-14 sm:py-20">
                        <p className="mb-3 text-sm font-semibold text-primary-700 dark:text-primary-300">사회복지기관·비영리단체를 위한 규정 관리</p>
                        <h1 className="text-3xl font-bold leading-tight text-surface-900 dark:text-surface-100 sm:text-4xl">
                            기관 운영규정을
                            <br />
                            개정 절차대로, 이력까지 한곳에서
                        </h1>
                        <p className="mt-4 max-w-2xl text-base leading-relaxed text-surface-600 dark:text-surface-300">
                            초안 작성부터 변경 검토, 승인 후 개정 확정까지 한 흐름으로 관리합니다. 확정된 규정은 날짜별로
                            다시 볼 수 있고, 연혁 표기와 신구조문대비표가 함께 만들어집니다.
                        </p>
                        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                            <Link to="/apply" className="btn-primary btn-lg">
                                기관 신청하기
                            </Link>
                            <Link to="/login" className="btn-secondary btn-lg">
                                {user ? '내 규정으로 가기' : '로그인'}
                            </Link>
                        </div>
                        <p className="mt-4 text-sm text-surface-500 dark:text-surface-400">기관 인증을 마치면 무료로 사용할 수 있습니다.</p>
                        <Screenshot
                            src={viewShot}
                            alt="규정 보기 화면 — 목차와 함께 오늘 시행 중인 복무규정 본문이 보이고, 개정된 조문 끝에 <개정 2026. 11. 5.> 표기가 붙어 있습니다."
                            caption="규정 보기 — 조회 기준일에 시행 중인 버전과 연혁 표기"
                            priority
                        />
                    </div>
                </section>

                {/* 개정 흐름 */}
                <section className="mx-auto max-w-5xl px-4 py-14" aria-labelledby="flow-title">
                    <h2 id="flow-title" className="text-2xl font-bold text-surface-900 dark:text-surface-100">
                        개정은 이렇게 진행됩니다
                    </h2>
                    <ol className="mt-6 grid gap-4 md:grid-cols-3">
                        {FLOW.map((f) => (
                            <li key={f.step} className="rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-5">
                                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary-600 text-sm font-bold text-white">
                                    {f.step}
                                </span>
                                <h3 className="mt-3 font-semibold text-surface-900 dark:text-surface-100">{f.title}</h3>
                                <p className="mt-1 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{f.desc}</p>
                            </li>
                        ))}
                    </ol>
                </section>

                {/* 기능 */}
                <section className="border-y border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900" aria-labelledby="features-title">
                    <div className="mx-auto max-w-5xl px-4 py-14">
                        <h2 id="features-title" className="text-2xl font-bold text-surface-900 dark:text-surface-100">
                            주요 기능
                        </h2>
                        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            {FEATURES.map((f) => (
                                <li key={f.title} className="rounded-2xl border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-950 p-5">
                                    <span className="text-2xl" aria-hidden>
                                        {f.icon}
                                    </span>
                                    <h3 className="mt-2 font-semibold text-surface-900 dark:text-surface-100">{f.title}</h3>
                                    <p className="mt-1 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{f.desc}</p>
                                </li>
                            ))}
                        </ul>
                        <Screenshot
                            src={compareShot}
                            alt="신구조문대비표 화면 — 현행 v1.0과 개정안 v1.1의 제3조를 나란히 놓고, 바뀐 항을 빨간색·초록색 바탕으로 표시합니다."
                            caption="신구조문대비표 — 개정 전후를 나란히, HWPX·DOCX로 저장"
                        />
                    </div>
                </section>

                {/* 시작 방법 */}
                <section className="mx-auto max-w-5xl px-4 py-14" aria-labelledby="start-title">
                    <h2 id="start-title" className="text-2xl font-bold text-surface-900 dark:text-surface-100">
                        시작하는 방법
                    </h2>
                    <ol className="mt-6 space-y-3">
                        {START_STEPS.map((s, i) => (
                            <li key={s.title} className="flex gap-4 rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-5">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-50 dark:bg-primary-900/30 text-sm font-bold text-primary-700 dark:text-primary-300">
                                    {i + 1}
                                </span>
                                <div>
                                    <h3 className="font-semibold text-surface-900 dark:text-surface-100">{s.title}</h3>
                                    <p className="mt-1 text-sm text-surface-600 dark:text-surface-300">{s.desc}</p>
                                </div>
                            </li>
                        ))}
                    </ol>
                    <div className="mt-6 rounded-2xl border border-surface-200 dark:border-surface-700 bg-surface-100/60 dark:bg-surface-800/50 p-5 text-sm text-surface-600 dark:text-surface-300">
                        <p className="font-semibold text-surface-800 dark:text-surface-200">이용 대상</p>
                        <p className="mt-1">
                            사회복지기관과 비영리단체가 대상이며, 기관 인증을 거쳐 무료로 제공합니다. 영리 기업과 종교단체·학교·병원은
                            신청이 반려될 수 있습니다.
                        </p>
                    </div>
                    <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                        <Link to="/apply" className="btn-primary btn-lg">
                            기관 신청하기
                        </Link>
                        <Link to="/login" className="btn-secondary btn-lg">
                            초대 코드를 받았어요 · 로그인
                        </Link>
                    </div>
                </section>
            </main>

            <footer className="border-t border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900">
                <div className="mx-auto flex max-w-5xl flex-col items-center gap-3 px-4 py-8 text-surface-500 dark:text-surface-400">
                    <LegalLinks />
                    <p className="text-xs">© 소셜프리즘 · 운영규정 관리</p>
                </div>
            </footer>
        </div>
    );
}
