/**
 * 대시보드 — 기관관리자 첫 화면 (차량운행일지 AdminDashboard를 규정 업무에 맞게 이식)
 *
 * 현황 카드 · 시작하기(규정 만들기 → 첫 확정 → 직원 초대) · 시행 예정 개정 · 최근 확정 개정.
 * 데이터는 useOrgActivity(규정·확정 개정·소속 인원)를 화면에서 읽어 계산한다.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { useAuth } from '../../hooks/useAuth';
import { kstDay, kstStartOf, summarizeOrgActivity, useOrgActivity, type CommitRow } from '../../lib/orgActivity';
import { buildInviteLink } from '../../lib/legal';
import { copyText } from '../../lib/orgTypes';
import { Card, Notice, PageHeader, Spinner } from '../../components/common/ui';
import { useOrgLogo } from '../../lib/orgLogo';
import { PracticeStartButton } from '../../components/regulation/Practice';

function StatCard({ icon, label, value, unit, sub, to }: { icon: string; label: string; value: number; unit: string; sub?: string; to?: string }) {
    const body = (
        <div className="glass-card flex h-full items-start gap-3 p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-50 text-lg dark:bg-primary-900/30" aria-hidden>
                {icon}
            </span>
            <div className="min-w-0">
                <p className="text-xs font-medium text-surface-500 dark:text-surface-400">{label}</p>
                <p className="text-2xl font-bold text-surface-900 dark:text-surface-100">
                    {value.toLocaleString()}
                    <span className="ml-1 text-sm font-normal text-surface-400">{unit}</span>
                </p>
                {sub && <p className="mt-0.5 text-xs text-surface-500 dark:text-surface-400">{sub}</p>}
            </div>
        </div>
    );
    return to ? (
        <Link to={to} className="block rounded-2xl transition hover:-translate-y-0.5 hover:shadow-md">
            {body}
        </Link>
    ) : (
        body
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
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!orgId) return;
        getDoc(doc(db, 'organizations', orgId))
            .then((s) => setInviteCode((s.data()?.inviteCode as string) ?? ''))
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

    return (
        <div>
            <PageHeader
                title="대시보드"
                subtitle="기관 규정의 현황과 최근 개정을 한눈에 봅니다."
                actions={
                    <button type="button" className="btn-secondary" disabled={loading} onClick={() => void reload()}>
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
                <div className="space-y-5">
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <StatCard icon="📘" label="등록 규정" value={summary.regulations.active} unit="개" sub={summary.regulations.noCommit ? `현행 미확정 ${summary.regulations.noCommit}` : '모두 확정됨'} to="/app" />
                        <StatCard icon="✍️" label="이번 달 확정" value={summary.commits.inPeriod} unit="건" sub={`누적 ${summary.commits.total}건`} to="/app/admin/stats" />
                        <StatCard icon="📝" label="확정 안 한 수정" value={summary.regulations.withDraft} unit="개" sub="초안에만 있는 수정" to="/app" />
                        <StatCard icon="👥" label="직원" value={summary.members.total} unit="명" sub={`관리자 ${summary.members.admins} · 편집자 ${summary.members.editors}`} to="/app/admin/employees" />
                    </div>

                    {!allDone && (
                        <Card>
                            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                                <h2 className="text-base font-semibold text-surface-800 dark:text-surface-200">🚀 시작하기</h2>
                                <span className="text-sm text-surface-500 dark:text-surface-400">
                                    {required.filter((s) => s.done).length} / {required.length} 완료
                                </span>
                                <Link to="/app/help#admin" className="ml-auto text-sm font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300">
                                    사용 안내 보기
                                </Link>
                            </div>
                            {orgId && (
                                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm dark:bg-amber-900/15">
                                    <span className="min-w-0 flex-1 text-amber-900 dark:text-amber-200">처음이라면 실제 규정 전에 연습용 규정으로 한 번 따라 해 보세요. 나에게만 보이고 30일 뒤 지워집니다.</span>
                                    <PracticeStartButton orgId={orgId} className="btn-secondary btn-sm" label="연습해 보기" />
                                </div>
                            )}
                            <ol className="space-y-3">
                                {steps.map((s, i) => (
                                    <li key={s.title} className="flex flex-wrap items-center gap-3">
                                        <span
                                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${s.done ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-surface-100 text-surface-600 dark:bg-surface-800 dark:text-surface-300'}`}
                                            aria-label={s.done ? '완료' : `${i + 1}단계`}
                                        >
                                            {s.done ? '✓' : i + 1}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <p className={`font-medium ${s.done ? 'text-surface-400 line-through' : 'text-surface-900 dark:text-surface-100'}`}>
                                                {s.title}
                                                {s.optional && <span className="badge-neutral ml-2 align-middle">선택</span>}
                                            </p>
                                            {!s.done && <p className="text-sm text-surface-500 dark:text-surface-400">{s.text}</p>}
                                        </div>
                                        {!s.done && (
                                            <Link to={s.to} className="btn-secondary btn-sm">
                                                {s.action}
                                            </Link>
                                        )}
                                    </li>
                                ))}
                            </ol>
                            {steps[2] && !steps[2].done && inviteCode && (
                                <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-surface-50 p-3 text-sm dark:bg-surface-800/60">
                                    <span className="text-surface-600 dark:text-surface-300">초대 코드</span>
                                    <span className="select-all font-mono font-bold tracking-widest text-primary-700 dark:text-primary-300">{inviteCode}</span>
                                    <button
                                        type="button"
                                        className="btn-secondary btn-sm ml-auto"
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
                            )}
                        </Card>
                    )}

                    {summary.upcoming.length > 0 && (
                        <section>
                            <h2 className="mb-2 text-sm font-semibold text-surface-700 dark:text-surface-300">📅 시행 예정 개정</h2>
                            <ul className="divide-y divide-surface-100 overflow-hidden rounded-2xl border border-surface-200 bg-white dark:divide-surface-800 dark:border-surface-700 dark:bg-surface-900">
                                {summary.upcoming.map((c) => (
                                    <CommitLine key={`${c.regId}-${c.id}`} c={c} showEffective />
                                ))}
                            </ul>
                        </section>
                    )}

                    <section>
                        <h2 className="mb-2 text-sm font-semibold text-surface-700 dark:text-surface-300">🕘 최근 확정 개정</h2>
                        {summary.recent.length === 0 ? (
                            <div className="rounded-2xl border border-dashed border-surface-300 bg-white px-6 py-10 text-center dark:border-surface-600 dark:bg-surface-900">
                                <p className="font-semibold text-surface-700 dark:text-surface-200">아직 확정한 개정이 없습니다</p>
                                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">규정을 만들고 현행본을 확정하면 여기에 기록이 쌓입니다.</p>
                                <Link to="/app" className="btn-primary mt-4 inline-flex">
                                    규정으로 가기
                                </Link>
                            </div>
                        ) : (
                            <ul className="divide-y divide-surface-100 overflow-hidden rounded-2xl border border-surface-200 bg-white dark:divide-surface-800 dark:border-surface-700 dark:bg-surface-900">
                                {summary.recent.map((c) => (
                                    <CommitLine key={`${c.regId}-${c.id}`} c={c} />
                                ))}
                            </ul>
                        )}
                    </section>
                </div>
            )}
        </div>
    );
}
