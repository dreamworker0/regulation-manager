/**
 * LandingPage — 서비스 소개 (첫 화면)
 *
 * 승인 알림톡·메일의 링크는 `https://regulation.socialprism.co.kr?code=XXXXXX`로 이 화면에 온다.
 * `?code=`가 있으면 초대 코드 화면(/join?code=)으로 넘긴다. 로그인하지 않았으면 로그인을 먼저
 * 거치게 하고, 로그인 화면이 끝나면 /join?code=로 돌아오게 한다.
 *
 * 2026-11-16: 로그인한 기관 소속·시스템관리자는 이 화면을 건너뛰고 바로 앱으로 간다(lib/authDestination).
 *   소속 기관이 없는 사람은 [기관 신청하기]가 필요해 그대로 보여 주고, ?intro면 로그인했어도 소개를 보여 준다.
 * 2026-11-15: 소개 사이트(sites/regulation-guide)를 참고해 내용을 보강했다 — AI 기능 3가지와 사용 안내(Gemini 전송·참고용),
 * 공유·저장 형식, 기존 문서 가져오기, 실제 화면 둘러보기. 디자인은 앱과 같은 톤을 유지하고, 아직 없는 기능(예: Slack 연동)은 소개하지 않는다.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { pickDestination, shouldSkipLanding } from '../../lib/authDestination';
import { Spinner } from '../../components/common/ui';
import { normalizeInviteCode, savePendingInviteCode } from '../../lib/inviteCode';
import { BrandMark, LegalLinks } from '../../components/org/public';
// 실제 화면 캡처(scripts/capture-landing-screens.cjs) — src/assets에 둬서 빌드 때 파일 이름에 해시가 붙는다
import viewShot from '../../assets/landing/view.webp';
import compareShot from '../../assets/landing/compare.webp';
// 둘러보기 화면 — AI·저장 메뉴는 실제 앱 화면에서 AI 응답만 예시로 넣어 찍은 캡처(2026-11-15, scripts/capture-landing-screens.cjs),
// 나머지는 사용 안내(public/help)의 실제 화면
import aiSearchShot from '../../assets/landing/ai-search.webp';
import aiSummaryShot from '../../assets/landing/ai-summary.webp';
import aiLawShot from '../../assets/landing/ai-law.webp';
import googleDocsShot from '../../assets/landing/google-docs.webp';
import importShot from '../../assets/landing/import.webp';
import historyShot from '../../assets/landing/history.webp';
import settingsShot from '../../assets/landing/settings.webp';
import { rovingKeyDown } from '../../lib/rovingFocus';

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
        title: '편집자·열람 범위 지정',
        desc: '규정마다 편집할 직원을 지정하고, 전체 직원 또는 지정한 직원만 보도록 공개 범위를 정합니다.',
    },
    {
        icon: '📥',
        title: '기존 문서 가져오기',
        desc: 'HWP·HWPX·DOCX·PDF·TXT 파일이나 붙여 넣은 글을 조문으로 나눕니다. 반영 전에 기존 초안과 비교해 확인합니다.',
    },
];

/** AI 기능 — 기관관리자가 설정에서 켠 경우에만 쓸 수 있다 */
const AI_FEATURES = [
    {
        icon: '💬',
        title: '규정 질문 답변',
        desc: '궁금한 것을 평소 말로 물으면, 시행 중인 우리 기관 규정에서 근거 조문을 찾아 답합니다. 근거를 누르면 원문으로 이동합니다.',
    },
    {
        icon: '📝',
        title: '개정 요약 초안',
        desc: '현행 규정과 작업 초안의 차이를 바탕으로 개정 사유와 주요 개정 내용의 초안을 만듭니다. 담당자가 확인하고 고쳐 씁니다.',
    },
    {
        icon: '⚖️',
        title: '법령 대조 점검',
        desc: '관련 법령 조문을 찾아 법제처의 현행 조문과 비교하고, 검토가 필요한 곳을 짚습니다. 승인 뒤 개정된 법령도 알려 줍니다.',
    },
];

/** 실제 화면 둘러보기 — 탭으로 바꿔 본다 */
const TOUR = [
    { key: 'ask', label: 'AI 질문 답변', src: aiSearchShot, w: 1280, h: 800, title: '질문에서 근거 조문까지', desc: '‘물어보기’의 ‘우리 규정’에서 질문하면 답과 근거 조문이 함께 나옵니다. 조문을 누르면 원문으로 이동합니다.', note: '실제 화면 · 설명용 예시 답변' },
    { key: 'summary', label: 'AI 개정 요약', src: aiSummaryShot, w: 1280, h: 800, title: '개정 사유 쓰기를 가볍게', desc: '‘검토·확정’에서 ‘AI로 초안 쓰기’를 누르면 개정 사유와 주요 내용의 초안이 나옵니다. 확인한 뒤 입력 칸에 반영합니다.', note: '실제 화면 · 설명용 예시 응답' },
    { key: 'law', label: '법령 대조 점검', src: aiLawShot, w: 1280, h: 800, title: '검토할 곳과 관련 법령을 함께', desc: '규정 보기에서 ‘법령 대조’로 점검하면 확인이 필요한 조문이 본문에 표시되고, 누르면 관련 법령 원문을 그 자리에서 봅니다. 판단은 법령 원문과 담당자 검토로 합니다.', note: '설명용 예시 · 실제 법령 판단 결과가 아닙니다' },
    { key: 'import', label: '원문 가져오기', src: importShot, w: 1280, h: 1466, title: '기존 규정을 옮기는 첫 단계', desc: '원문을 붙여 넣거나 파일을 열면 조문별로 나눠 보여 줍니다. 기존 초안과 비교한 반영 계획을 확인한 뒤 적용합니다.', note: '사용 안내의 예시 기관 화면' },
    { key: 'access', label: '편집자·열람 범위', src: settingsShot, w: 1280, h: 1050, title: '편집할 사람과 볼 사람을 나눠서', desc: '규정마다 편집 담당자를 지정하고, 전체 직원 또는 지정한 직원만 보도록 공개 범위를 정합니다.', note: '사용 안내의 예시 기관 화면' },
    { key: 'history', label: '개정 이력·복원', src: historyShot, w: 1280, h: 1000, title: '버전마다 승인 정보와 변경 내용', desc: '버전을 고르면 승인일·시행일·사유와 바뀐 조문이 보입니다. 필요하면 예전 버전을 작업 초안으로 복원합니다.', note: '사용 안내의 예시 기관 화면' },
    { key: 'gdoc', label: 'Google 문서 저장', src: googleDocsShot, w: 1280, h: 800, title: '저장 메뉴에서 내 Google 문서로', desc: '규정 보기의 ‘저장·인쇄 ▾’(신구대비는 저장 버튼 옆 ▾)에서 ‘Google 문서로 열기’를 고르면, 권한 승인 후 내 드라이브에 문서를 만듭니다.', note: '실제 저장 메뉴 · 기관이 기능을 켠 경우' },
] as const;

/** 저장할 수 있는 형식 */
const FORMATS = ['한글 HWPX', '워드 DOCX', 'Google 문서', 'TXT · HTML · MD', '인쇄 · PDF'];

/** 그림으로 보는 소개(별도 소개 사이트) */
const GUIDE_URL = 'https://regulation-guide-jw.sasw-4929.chatgpt.site/';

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

/** 실제 화면 둘러보기 — 탭(←/→로 이동)과 그림. 그림은 화면에 들어올 때 내려받는다 */
function Tour() {
    const [tab, setTab] = useState<(typeof TOUR)[number]['key']>(TOUR[0].key);
    const cur = TOUR.find((t) => t.key === tab)!;
    return (
        <div className="mt-6">
            <div
                role="tablist"
                aria-label="둘러볼 화면"
                className="flex flex-wrap gap-1 rounded-xl bg-surface-100 p-1 dark:bg-surface-800"
                onKeyDown={(e) => rovingKeyDown(e, TOUR.map((t) => t.key), tab, setTab)}
            >
                {TOUR.map((t) => (
                    <button
                        key={t.key}
                        id={`tour-tab-${t.key}`}
                        type="button"
                        role="tab"
                        data-roving
                        tabIndex={tab === t.key ? 0 : -1}
                        aria-selected={tab === t.key}
                        aria-controls="tour-panel"
                        onClick={() => setTab(t.key)}
                        className={`min-h-[44px] grow rounded-lg px-3 text-sm font-medium sm:grow-0 ${
                            tab === t.key ? 'bg-white text-surface-900 shadow-sm dark:bg-surface-700 dark:text-white' : 'text-surface-600 hover:text-surface-900 dark:text-surface-300 dark:hover:text-white'
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>
            <div id="tour-panel" role="tabpanel" aria-labelledby={`tour-tab-${cur.key}`} className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
                <div>
                    <h3 className="text-lg font-semibold text-surface-900 dark:text-surface-100">{cur.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{cur.desc}</p>
                    <p className="mt-3 text-xs text-surface-500 dark:text-surface-400">{cur.note}</p>
                </div>
                <img
                    key={cur.key}
                    src={cur.src}
                    alt={`${cur.label} 화면 — ${cur.title}`}
                    width={cur.w}
                    height={cur.h}
                    loading="lazy"
                    decoding="async"
                    className="max-h-[560px] w-full rounded-2xl bg-white object-contain object-top shadow-lg outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
                />
            </div>
        </div>
    );
}

export default function LandingPage() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const { user, loading, orgId, isSuperAdmin, userDoc } = useAuth();
    const code = normalizeInviteCode(params.get('code') ?? '');
    const intro = params.has('intro');
    const disabled = userDoc?.status === 'disabled';
    const skip = !loading && shouldSkipLanding({ loggedIn: !!user, hasCode: !!code, intro, orgId, isSuperAdmin, disabled });

    // 로그인한 기관 소속·시스템관리자는 소개 없이 바로 앱으로
    useEffect(() => {
        if (skip) navigate(pickDestination({ from: null, isSuperAdmin, orgId, disabled }), { replace: true });
    }, [skip, isSuperAdmin, orgId, disabled, navigate]);

    // 초대 링크(?code=)로 들어오면 초대 코드 화면으로 넘긴다
    useEffect(() => {
        if (!code || loading) return;
        savePendingInviteCode(code);
        const target = `/join?code=${encodeURIComponent(code)}`;
        if (user) navigate(target, { replace: true });
        else navigate('/login', { replace: true, state: { from: target } });
    }, [code, user, loading, navigate]);

    // 로그인 확인 중이거나 앱으로 넘어가는 중에는 소개가 번쩍 보이지 않게(초대 링크·?intro는 바로 그린다)
    if ((loading && !code && !intro) || skip) {
        return (
            <div className="grid min-h-dvh place-items-center bg-surface-50 dark:bg-surface-950">
                <Spinner />
            </div>
        );
    }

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
                            다시 볼 수 있고, 연혁 표기와 신구조문대비표가 함께 만들어집니다. AI 질문 답변·개정 요약·법령 대조 점검으로
                            찾고 검토하는 일도 돕습니다.
                        </p>
                        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                            <Link to="/apply" className="btn-primary btn-lg">
                                기관 신청하기
                            </Link>
                            <Link to="/login" className="btn-secondary btn-lg">
                                {user ? '내 규정으로 가기' : '로그인'}
                            </Link>
                        </div>
                        <p className="mt-4 text-sm text-surface-500 dark:text-surface-400">기관 인증을 마치면 무료로 사용할 수 있습니다 · Google 계정으로 시작</p>
                        <Screenshot
                            src={viewShot}
                            alt="규정 보기 화면 — 목차와 함께 오늘 시행 중인 복무규정 본문이 보이고, 개정된 조문 끝에 <개정 2026. 11. 5.> 표기가 붙어 있습니다."
                            caption="규정 보기 — 현행·시행 예정·지난 판을 골라 보고, 연혁 표기도 함께"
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

                {/* AI */}
                <section className="mx-auto max-w-5xl px-4 py-14" aria-labelledby="ai-title">
                    <h2 id="ai-title" className="text-2xl font-bold text-surface-900 dark:text-surface-100">
                        찾고, 정리하고, 검토하는 일은 AI와 함께
                    </h2>
                    <p className="mt-2 text-surface-600 dark:text-surface-300">우리 기관 규정에서 근거를 찾고, 담당자의 검토와 정리를 돕습니다.</p>
                    <ul className="mt-6 grid gap-4 md:grid-cols-3">
                        {AI_FEATURES.map((f) => (
                            <li key={f.title} className="rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-5">
                                <span className="text-2xl" aria-hidden>
                                    {f.icon}
                                </span>
                                <h3 className="mt-2 font-semibold text-surface-900 dark:text-surface-100">{f.title}</h3>
                                <p className="mt-1 text-sm leading-relaxed text-surface-600 dark:text-surface-300">{f.desc}</p>
                            </li>
                        ))}
                    </ul>
                    {/* 처리방침과 같은 내용 — AI를 소개할 때는 이 안내를 함께 둔다 */}
                    <p className="mt-4 rounded-2xl border border-surface-200 dark:border-surface-700 bg-surface-100/60 dark:bg-surface-800/50 p-4 text-sm leading-relaxed text-surface-600 dark:text-surface-300">
                        AI 기능은 기관관리자가 설정에서 켠 경우에 쓸 수 있습니다. 질문과 관련 규정 조문은 답을 만들기 위해 Google Gemini(일부 기능은 서비스 운영자가 정하면 Anthropic Claude)로 전송되며
                        저장하지 않습니다. AI의 답·요약·법령 대조는 참고용이므로 근거 원문과 담당자 검토가 필요하고, 법령 대조 결과는 법률 자문이 아닙니다.
                    </p>
                </section>

                {/* 둘러보기 */}
                <section className="border-y border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900" aria-labelledby="tour-title">
                    <div className="mx-auto max-w-5xl px-4 py-14">
                        <h2 id="tour-title" className="text-2xl font-bold text-surface-900 dark:text-surface-100">
                            실제 화면으로 둘러보기
                        </h2>
                        <p className="mt-2 text-surface-600 dark:text-surface-300">기관·규정·AI 답변은 기능을 설명하기 위한 예시입니다.</p>
                        <Tour />
                        <div className="mt-10">
                            <h3 className="font-semibold text-surface-900 dark:text-surface-100">검토와 공유에 필요한 형식으로 저장</h3>
                            <ul className="mt-3 flex flex-wrap gap-2" aria-label="저장 형식">
                                {FORMATS.map((f) => (
                                    <li key={f} className="rounded-full border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-950 px-3 py-1.5 text-sm text-surface-700 dark:text-surface-200">
                                        {f}
                                    </li>
                                ))}
                            </ul>
                            <p className="mt-2 text-xs text-surface-500 dark:text-surface-400">Google 문서 저장은 기관이 기능을 켜고, 직원이 드라이브 권한을 승인해야 쓸 수 있습니다.</p>
                        </div>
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
                    <p className="mt-4 text-sm text-surface-500 dark:text-surface-400">
                        기능을 그림으로 더 자세히 보고 싶다면{' '}
                        <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300">
                            소개 사이트(새 창)
                        </a>
                        를 확인하세요.
                    </p>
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
