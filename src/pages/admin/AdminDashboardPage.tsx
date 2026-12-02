/**
 * 대시보드 — 기관관리자 첫 화면 (차량운행일지 AdminDashboard를 규정 업무에 맞게 이식)
 *
 * 시작하기(규정 만들기 → 첫 확정 → 직원 초대) · 현황 · 시행 예정 개정 · 최근 확정 개정.
 * 데이터는 useOrgActivity(규정·확정 개정·소속 인원)를 화면에서 읽어 계산한다.
 *
 * 2026-11-15 화면 정리(규정 보기·편집과 같은 원칙): 할 일 먼저 — 시작하기를 끝내기 전에는 맨 위에 둔다(예전에는 0뿐인 현황 카드 아래였다).
 * 현황은 상자 4개 대신 한 줄 띠(칸 나눔), 이모지 아이콘은 뺐다. 시작하기 안의 노란 상자·초대 코드 상자는 줄 글과 단계 안으로 옮겼다.
 * 시작하기가 남아 있으면 '아직 확정한 개정이 없습니다' 빈 상자는 숨긴다(같은 안내를 두 번 하지 않게).
 * 2026-12-02: '법령 대조 점검'을 켠 기관이면 현황 아래에 '법령 개정 확인'(규정 전체의 법령 인용이 승인 뒤 바뀌었는지)을 둔다.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../hooks/useAuth';
import { kstDay, kstStartOf, summarizeOrgActivity, useOrgActivity, type CommitRow } from '../../lib/orgActivity';
import { buildInviteLink } from '../../lib/legal';
import { copyText } from '../../lib/orgTypes';
import { Notice, PageHeader, Spinner } from '../../components/common/ui';
import { useOrgLogo } from '../../lib/orgLogo';
import { PracticeStartButton } from '../../components/regulation/Practice';
import LawChangesPanel from '../../components/regulation/LawChangesPanel';

const muted = 'text-surface-500 dark:text-surface-400';

/** 현황 띠의 한 칸 — 누르면 해당 화면으로. attention이면 아래 글을 강조한다(글 자체가 '미확정'·'확정 대기'라 색만으로 구분하지 않음) */
function Stat({ label, value, unit, sub, to, attention }: { label: string; value: number; unit: string; sub?: string; to: string; attention?: boolean }) {
    return (
        <Link to={to} className="block bg-white p-4 transition-colors hover:bg-surface-50 dark:bg-surface-900 dark:hover:bg-surface-800/60">
            <p className={`text-xs font-medium ${muted}`}>{label}</p>
            <p className="mt-1 text-2xl font-bold text-surface-900 dark:text-surface-100">
                {value.toLocaleString()}
                <span className={`ml-1 text-sm font-normal ${muted}`}>{unit}</span>
            </p>
            {sub && <p className={`mt-0.5 text-xs ${attention ? 'font-medium text-amber-700 dark:text-amber-300' : muted}`}>{sub}</p>}
        </Link>
    );
}

function CommitLine({ c, showEffective }: { c: CommitRow; showEffective?: boolean }) {
    const s = c.changeSummary;
    return (
        <li>
            <Link to={`/app/r/${c.regId}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-50 dark:hover:bg-surface-800/50">
                <span className="font-medium text-surface-900 dark:text-surface-100">{c.regName}</span>
                <span className={c.mode === 'BASELINE' ? 'badge-neutral' : 'badge-primary'}>{c.mode === 'BASELINE' ? '제정·현행' : `${c.sequence}차 개정`}</span>
                {c.reason && <span className="min-w-0 flex-1 truncate text-sm text-surface-600 dark:text-surface-300">{c.reason}</span>}
                <span className="ml-auto text-xs text-surface-500 dark:text-surface-400">
                    {showEffective ? `${c.effective} 시행` : `시행 ${c.effective}`}
                    {s && s.total > 0 && ` · 조문 ${s.total}곳`}
                    {c.createdBy?.name && ` · ${c.createdBy.name}`}
                </span>
            </Link>
        </li>
    );
}

export default function AdminDashboardPage() {
    const { orgId } = useAuth();
    const { data, error, loading, reload } = useOrgActivity(orgId);
    const logo = useOrgLogo(orgId);
    const [inviteCode, setInviteCode] = useState('');
    // 법령 개정 확인(2026-12-02)은 '법령 대조 점검'을 켠 기관만 — 같은 법제처 연동이라 같은 토글을 쓴다
    const [lawOn, setLawOn] = useState(false);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!orgId) return;
        getDoc(doc(db, 'organizations', orgId))
            .then((s) => {
                setInviteCode((s.data()?.inviteCode as string) ?? '');
                setLawOn(s.data()?.features?.lawReview === true);
            })
            .catch(() => setInviteCode(''));
    }, [orgId]);

    const summary = useMemo(() => {
        if (!data) return null;
        const now = Date.now();
        const monthStart = kstStartOf(`${kstDay(now).slice(0, 7)}-01`);
        return summarizeOrgActivity(data, now, { start: monthStart, end: now + 1 });
    }, [data]);

    if (loading && !data) return <Spinner />;

    const steps = summary
        ? [
              { done: summary.regulations.active > 0, title: '규정 만들기', text: '운영규정·인사규정처럼 관리할 규정을 만듭니다.', to: '/app', action: '규정 만들기' },
              {
                  done: summary.regulations.active > 0 && summary.regulations.noCommit < summary.regulations.active,
                  title: '현행 규정 확정',
                  text: "규정의 '가져오기'에 지금 쓰는 규정 원문을 붙여넣고, '검토·확정'에서 기준본 이관으로 등록합니다. 이후 개정은 이 현행본에서 시작합니다.",
                  to: '/app',
                  action: '규정으로 가기',
              },
              { done: summary.members.total > 1, title: '직원 초대', text: '초대 코드를 직원에게 보내면 확정된 규정을 함께 볼 수 있습니다.', to: '/app/admin/employees', action: '직원 관리' },
              // 선택 단계 — 끝내지 않아도 시작하기 카드는 닫힌다
              { done: !!logo, optional: true, title: '출력 로고 올리기', text: '파일·인쇄물 머리에 기관명과 함께 로고가 들어갑니다.', to: '/app/admin/settings', action: '설정' },
              {
                  done: summary.members.editors > 0,
                  optional: true,
                  title: '규정별 편집 담당자 지정',
                  text: "규정의 '관리·설정'에서 담당 직원을 지정하면 그 규정을 고치고 확정할 수 있습니다.",
                  to: '/app',
                  action: '규정으로 가기',
              },
          ]
        : [];
    const required = steps.filter((s) => !s.optional);
    const allDone = required.every((s) => s.done);

    const stats = summary && (
        <section aria-label="현황">
            {/* 칸 사이 1px 틈에 배경색을 비쳐 선으로 쓴다 — 상자 4개 대신 띠 하나 */}
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-surface-200 bg-surface-200 dark:border-surface-700 dark:bg-surface-700 lg:grid-cols-4">
                <Stat
                    label="등록 규정"
                    value={summary.regulations.active}
                    unit="개"
                    sub={
                        [
                            summary.regulations.active === 0 ? '아직 없음' : summary.regulations.noCommit ? `현행 미확정 ${summary.regulations.noCommit}개` : '모두 확정됨',
                            summary.regulations.abolished ? `폐지 ${summary.regulations.abolished}` : '',
                        ]
                            .filter(Boolean)
                            .join(' · ')
                    }
                    attention={summary.regulations.noCommit > 0}
                    to="/app"
                />
                <Stat label="이번 달 확정" value={summary.commits.inPeriod} unit="건" sub={`누적 ${summary.commits.total}건`} to="/app/admin/stats" />
                <Stat
                    label="확정 안 한 수정"
                    value={summary.regulations.withDraft}
                    unit="개"
                    sub={summary.regulations.withDraft ? '확정 대기 — 초안에만 있음' : '없음'}
                    attention={summary.regulations.withDraft > 0}
                    to="/app"
                />
                <Stat label="직원" value={summary.members.total} unit="명" sub={`관리자 ${summary.members.admins} · 편집자 ${summary.members.editors}`} to="/app/admin/employees" />
            </div>
        </section>
    );

    const invite = steps[2] && !steps[2].done && inviteCode && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span className={muted}>초대 코드</span>
            <span className="select-all font-mono font-bold tracking-widest text-primary-700 dark:text-primary-300">{inviteCode}</span>
            <button
                type="button"
                className="btn-ghost btn-sm text-primary-700 dark:text-primary-300"
                onClick={() =>
                    void copyText(buildInviteLink(inviteCode)).then((ok) => {
                        setCopied(ok);
                        if (ok) setTimeout(() => setCopied(false), 2000);
                    })
                }
            >
                {copied ? '복사됨' : '초대 링크 복사'}
            </button>
        </div>
    );

    const start = summary && !allDone && (
        <section aria-labelledby="dash-start" className="rounded-2xl border border-primary-200 bg-white p-5 dark:border-primary-800 dark:bg-surface-900">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 id="dash-start" className="text-base font-semibold text-surface-900 dark:text-surface-100">
                    시작하기
                </h2>
                <span className={`text-sm ${muted}`}>
                    {required.filter((x) => x.done).length} / {required.length} 완료
                </span>
                <Link to="/app/help#admin" className="ml-auto text-sm font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300">
                    사용 안내 보기
                </Link>
            </div>
            {orgId && (
                <p className={`mt-1 flex flex-wrap items-center gap-x-2 text-sm ${muted}`}>
                    처음이라면 실제 규정 전에 연습용 규정으로 한 번 따라 해 보세요(나에게만 보이고 30일 뒤 지워집니다).
                    <PracticeStartButton orgId={orgId} className="btn-ghost btn-sm text-primary-700 dark:text-primary-300" label="연습해 보기 →" />
                </p>
            )}
            <ol className="mt-4 space-y-3">
                {steps.map((x, i) => (
                    <li key={x.title} className="flex flex-wrap items-start gap-3">
                        <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${x.done ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-300'}`}
                            aria-label={x.done ? '완료' : `${i + 1}단계`}
                        >
                            {x.done ? '✓' : i + 1}
                        </span>
                        <div className="min-w-0 flex-[1_1_14rem]">
                            <p className={`font-medium ${x.done ? 'text-surface-400 line-through dark:text-surface-500' : 'text-surface-900 dark:text-surface-100'}`}>
                                {x.title}
                                {x.optional && <span className="badge-neutral ml-2 align-middle">선택</span>}
                            </p>
                            {!x.done && <p className={`text-sm ${muted}`}>{x.text}</p>}
                            {i === 2 && invite}
                        </div>
                        {!x.done && (
                            // 좁은 화면에서 설명 아래로 내려가면 번호가 아니라 글줄에 맞춘다
                            <Link to={x.to} className="btn-secondary btn-sm ml-10 sm:ml-0">
                                {x.action}
                            </Link>
                        )}
                    </li>
                ))}
            </ol>
        </section>
    );

    const listBox = 'divide-y divide-surface-100 overflow-hidden rounded-2xl border border-surface-200 bg-white dark:divide-surface-800 dark:border-surface-700 dark:bg-surface-900';

    return (
        <div>
            <PageHeader
                title="대시보드"
                subtitle="기관 규정의 현황과 최근 개정"
                actions={
                    <button type="button" className="btn-ghost btn-sm" disabled={loading} onClick={() => void reload()}>
                        새로고침
                    </button>
                }
            />
            {error && (
                <div className="mb-4">
                    <Notice tone="error" title="현황을 불러오지 못했습니다">{error}</Notice>
                </div>
            )}
            {summary && (
                <div className="space-y-6">
                    {start}
                    {stats}
                    {lawOn && orgId && summary.regulations.active > 0 && <LawChangesPanel orgId={orgId} />}

                    {summary.upcoming.length > 0 && (
                        <section aria-labelledby="dash-upcoming">
                            <h2 id="dash-upcoming" className="mb-2 text-sm font-semibold text-surface-700 dark:text-surface-300">
                                시행 예정 개정
                            </h2>
                            <ul className={listBox}>
                                {summary.upcoming.map((c) => (
                                    <CommitLine key={`${c.regId}-${c.id}`} c={c} showEffective />
                                ))}
                            </ul>
                        </section>
                    )}

                    {/* 시작하기가 남아 있으면 빈 기록 안내는 숨긴다 — 시작하기가 같은 일을 안내한다 */}
                    {(summary.recent.length > 0 || allDone) && (
                        <section aria-labelledby="dash-recent">
                            <h2 id="dash-recent" className="mb-2 text-sm font-semibold text-surface-700 dark:text-surface-300">
                                최근 확정 개정
                            </h2>
                            {summary.recent.length === 0 ? (
                                <p className={`text-sm ${muted}`}>아직 확정한 개정이 없습니다. 규정을 개정해 확정하면 여기에 기록이 쌓입니다.</p>
                            ) : (
                                <ul className={listBox}>
                                    {summary.recent.map((c) => (
                                        <CommitLine key={`${c.regId}-${c.id}`} c={c} />
                                    ))}
                                </ul>
                            )}
                        </section>
                    )}
                </div>
            )}
        </div>
    );
}
