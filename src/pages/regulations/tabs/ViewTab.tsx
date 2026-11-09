/**
 * 규정 보기 (VIEW-01) — 오늘 또는 지정한 날짜에 시행 중인 버전을 연혁 표기와 함께 보여준다.
 * 초안은 여기 절대 나오지 않는다(CORE-01). 시행 대기 중인 미래 버전은 따로 안내한다.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { todayKST, isValidDate } from '../../../../shared/regulation';
import { useReg } from '../RegulationPage';
import { effectiveMetaAt, useHistorySources, useVersionView } from './useVersionView';
import { ArticleBlock } from '../../../components/regulation/articleView';
import { EmptyState, Notice, Spinner } from '../../../components/common/ui';
import { downloadRegulationDocx } from '../../../lib/exportDocx';

export default function ViewTab() {
    const { orgId, reg, commits, canEdit } = useReg();
    const today = todayKST();
    const [date, setDate] = useState(today);
    const [q, setQ] = useState('');
    const validDate = isValidDate(date) ? date : today;
    const effective = effectiveMetaAt(commits, validDate);
    const pending = commits.filter((c) => c.effective > validDate);
    const { sources, error } = useHistorySources(orgId, reg.id, commits, reg.historyVersion + reg.correctionSeq * 1000);
    const view = useVersionView(sources, effective?.id ?? null);

    const rows = useMemo(() => {
        if (!view) return [];
        if (!q.trim()) return view.rows;
        const s = q.trim().toLowerCase();
        return view.rows.filter((r) => `${r.number} ${r.title} ${r.body}`.toLowerCase().includes(s));
    }, [view, q]);

    if (commits.length === 0) {
        return (
            <EmptyState title="아직 확정된 규정이 없습니다">
                {canEdit ? (
                    <>
                        <Link className="text-primary-700 dark:text-primary-300 underline" to={`/app/r/${reg.id}/import`}>
                            기존 규정 원문을 가져온 뒤
                        </Link>{' '}
                        기준본으로 이관하거나 개정 확정하면 여기에 표시됩니다.
                    </>
                ) : (
                    '편집 담당자가 규정을 확정하면 여기에 표시됩니다.'
                )}
            </EmptyState>
        );
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3 print:hidden">
                <div>
                    <label className="label" htmlFor="view-date">
                        조회 기준일
                    </label>
                    <input id="view-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
                <div className="min-w-48 flex-1">
                    <label className="label" htmlFor="view-q">
                        검색 (번호·제목·본문)
                    </label>
                    <input id="view-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: 제3조, 신청" />
                </div>
                <div className="flex gap-2">
                    <button type="button" className="btn-secondary" onClick={() => window.print()} disabled={!view?.commit}>
                        인쇄·PDF
                    </button>
                    <button
                        type="button"
                        className="btn-secondary"
                        disabled={!view?.commit}
                        onClick={() => view?.commit && void downloadRegulationDocx(reg.name, effective!, view.rows)}
                    >
                        DOCX 저장
                    </button>
                </div>
            </div>

            {pending.length > 0 && (
                <Notice tone="info" title="시행 대기 중인 개정이 있습니다">
                    {pending.map((c) => `${c.version}(시행일 ${c.effective})`).join(', ')} — 시행일부터 이 화면에 적용됩니다.
                </Notice>
            )}
            {error && <Notice tone="error" title="규정을 불러오지 못했습니다">{error}</Notice>}

            {!effective ? (
                <EmptyState title={`${validDate}에 시행 중인 규정이 없습니다`}>첫 확정본의 시행일은 {commits[0]!.effective}입니다.</EmptyState>
            ) : !view ? (
                <Spinner />
            ) : (
                <article className="rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-5 sm:p-8">
                    <header className="mb-4 border-b border-surface-100 dark:border-surface-800 pb-4">
                        <h2 className="text-lg font-bold">{reg.name}</h2>
                        <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                            {effective.version} · 시행 {effective.effective} · 승인 {effective.approved}
                            {effective.mode === 'BASELINE' && ' · 기준본'}
                        </p>
                    </header>
                    {q && <p className="mb-3 text-sm text-surface-500 dark:text-surface-400 print:hidden">검색 결과 {rows.length}건</p>}
                    <div className="space-y-1">{rows.map((r) => <ArticleBlock key={r.id + (r.deleted ? '-d' : '')} a={r} highlight={q.trim()} />)}</div>
                </article>
            )}
        </div>
    );
}
