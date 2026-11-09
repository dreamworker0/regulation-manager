/**
 * OrgApplicationsPage — 기관 신청 심사 (/super, /super/applications · 시스템 관리자)
 *
 * 로직: useOrgApplications (읽기·쓰기 경로와 콜러블 목록은 그 파일 머리 주석 참고)
 */
import { useMemo, useState } from 'react';
import useOrgApplications, { type AppTab } from '../../hooks/useOrgApplications';
import OrgAppCard from '../../components/org/OrgAppCard';
import { EmptyState, Notice, PageHeader, Spinner } from '../../components/common/ui';

const TABS: { key: AppTab; label: string; empty: string }[] = [
    { key: 'pending', label: '대기 중', empty: '대기 중인 신청이 없습니다' },
    { key: 'approved', label: '승인됨', empty: '승인된 기관이 없습니다' },
    { key: 'rejected', label: '반려됨', empty: '반려된 신청이 없습니다' },
];

export default function OrgApplicationsPage() {
    const {
        lists,
        loading,
        loadError,
        busy,
        flash,
        setFlash,
        reload,
        approve,
        reject,
        moveToPending,
        remove,
        aiReanalyze,
        resendApproval,
        resendRejection,
        regenerateCode,
    } = useOrgApplications();
    const [tab, setTab] = useState<AppTab>('pending');
    const [search, setSearch] = useState('');

    const current = useMemo(() => {
        const q = search.trim().toLowerCase();
        const list = lists[tab];
        if (!q) return list;
        return list.filter(
            (a) =>
                a.name?.toLowerCase().includes(q) ||
                a.applicantName?.toLowerCase().includes(q) ||
                a.applicantEmail?.toLowerCase().includes(q) ||
                a.applicantPhone?.includes(q) ||
                a.uniqueNumber?.toLowerCase().includes(q) ||
                a.inviteCode?.toLowerCase().includes(q) ||
                a.address?.toLowerCase().includes(q),
        );
    }, [lists, tab, search]);

    const total = lists.pending.length + lists.approved.length + lists.rejected.length;

    return (
        <div className="mx-auto max-w-4xl">
            <PageHeader
                title="기관 신청 심사"
                subtitle="신청 서류를 확인하고 승인·반려합니다. 승인하면 초대 코드가 발급되어 신청자에게 메일·알림톡으로 안내됩니다."
                actions={
                    <button type="button" className="btn-secondary btn-sm" onClick={() => void reload()} disabled={loading}>
                        새로고침
                    </button>
                }
            />

            {flash && (
                <div className="mb-4">
                    <Notice tone={flash.tone}>
                        <div className="flex items-start justify-between gap-3">
                            <p className="whitespace-pre-wrap">{flash.text}</p>
                            <button type="button" className="shrink-0 text-xs underline" onClick={() => setFlash(null)} aria-label="알림 닫기">
                                닫기
                            </button>
                        </div>
                    </Notice>
                </div>
            )}

            {/* 탭 */}
            <div className="mb-4 flex gap-1 rounded-xl bg-surface-100 dark:bg-surface-800 p-1" role="tablist" aria-label="신청 상태">
                {TABS.map((t) => {
                    const active = tab === t.key;
                    const count = lists[t.key].length;
                    return (
                        <button
                            key={t.key}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setTab(t.key)}
                            className={`min-h-[44px] flex-1 rounded-lg px-2 text-sm font-medium transition ${
                                active ? 'bg-white dark:bg-surface-900 text-surface-900 dark:text-surface-100 shadow-sm' : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200'
                            }`}
                        >
                            {t.label}
                            {count > 0 && (
                                <span className={`ml-1 ${t.key === 'pending' ? 'badge-warning' : t.key === 'rejected' ? 'badge-danger' : 'badge-neutral'}`}>
                                    {count}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>

            {total > 0 && (
                <div className="mb-4">
                    <label htmlFor="app-search" className="sr-only">
                        신청 검색
                    </label>
                    <input
                        id="app-search"
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="input min-h-[44px]"
                        placeholder="기관명, 신청자, 이메일, 전화번호, 초대 코드 검색"
                    />
                </div>
            )}

            {loading ? (
                <Spinner />
            ) : loadError ? (
                <Notice tone="error" title="목록을 불러오지 못했습니다">
                    {loadError}
                </Notice>
            ) : current.length === 0 ? (
                <EmptyState title={search.trim() ? '검색 결과가 없습니다' : (TABS.find((t) => t.key === tab)?.empty ?? '')} />
            ) : (
                <div className="space-y-4" role="tabpanel">
                    {current.map((app) => (
                        <OrgAppCard
                            key={app.id}
                            app={app}
                            tab={tab}
                            busy={busy[app.id] ?? null}
                            onApprove={approve}
                            onReject={reject}
                            onDelete={remove}
                            onMoveToPending={moveToPending}
                            onAiReanalyze={aiReanalyze}
                            onResendApproval={resendApproval}
                            onResendRejection={resendRejection}
                            onRegenerateCode={regenerateCode}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}
