/**
 * 규정 보기 (VIEW-01) — 오늘 또는 지정한 날짜에 시행 중인 버전을 연혁 표기와 함께 보여준다.
 * 초안은 여기 절대 나오지 않는다(CORE-01). 시행 대기 중인 미래 버전은 따로 안내한다.
 *
 * 2026-11-15 화면 정리: 본문이 첫 화면에 보이도록 위쪽을 줄였다 — 도구는 한 줄(조회일·조문 찾기·[법령 대조]·[저장·인쇄 ▾]),
 * 시행 대기 안내는 한 줄 글, 법령 대조 점검은 [법령 대조]를 누를 때만 펼친다(닫아도 결과는 남는다).
 * 점검 결과는 본문 조문 옆에도 표시한다(AI가 비교한 조문 — 누르면 그 자리에서 짚은 내용·법령 원문, lib/lawMarks).
 *
 * 2026-11-16 판 목록: 넓은 화면은 왼쪽 칸에 판 목록(현행·시행 예정·지난 판, 개정이력과 같은 모양)과 그 아래 목차,
 * 좁은 화면은 '판' 고르기 칸. 처음엔 현행 판, 현행 판이 없으면 가장 최근 판을 안내와 함께(lib/versionPick).
 * '조회 기준일'은 '날짜로 찾기'가 되어 그날 시행 중이던 판을 고른다. 예전엔 모두 시행 전이면 본문 대신 빈 안내만 나왔다.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { confirmDialog } from '../../../components/common/ConfirmDialog';
import { LawReviewPanel } from '../../../components/regulation/LawReviewPanel';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { todayKST, isValidDate, isAbolishedAt, dayBefore } from '../../../../shared/regulation';
import { resolvePick, reviewDateFor, versionStatus, type VersionPick } from '../../../lib/versionPick';
import { VersionList, VersionSelect, VersionStatusBadge } from '../../../components/regulation/VersionList';
import { ChangeMarkedArticle, changeMarksFor } from '../../../components/regulation/ChangeMark';
import { useReg } from '../RegulationPage';
import { useVersionSources, useVersionView } from './useVersionView';
import { ArticleBlock } from '../../../components/regulation/articleView';
import { EmptyState, Notice, Spinner } from '../../../components/common/ui';
import { SaveMenu } from '../../../components/regulation/SaveMenu';
import { TocDisclosure, TocSidebar } from '../../../components/regulation/RegulationToc';
import { buildToc } from '../../../lib/regulationToc';
import { matchesTerms, searchTerms } from '../../../lib/regulationSearch';
import { useBranding } from '../../../lib/orgLogo';
import { recordExport } from '../../../lib/accessLog';
import { markPractice } from '../../../lib/practice';
import { useOrgFeature } from '../../../lib/orgPublic';
import { ICON, Icon } from '../../../components/common/icons';
import { LawMarkedArticle } from '../../../components/regulation/LawMark';
import { buildLawMarks, rollUpMarks, type LawReviewLike } from '../../../lib/lawMarks';

export default function ViewTab() {
    const { orgId, reg, commits, canEdit } = useReg();
    const today = todayKST();
    // 규정 목록의 전체 검색에서 오면 ?q=검색어#a-조문ID, 규정 질문 답의 시행 예정 근거에서 오면 ?date=시행일#a-조문ID
    const [params] = useSearchParams();
    const dateParam = params.get('date');
    const [pick, setPick] = useState<VersionPick>(() => (dateParam && isValidDate(dateParam) ? { kind: 'date', date: dateParam } : { kind: 'auto' }));
    // 이미 이 규정을 보던 중에 다른 날짜 링크가 와도 따라간다
    useEffect(() => {
        if (dateParam && isValidDate(dateParam)) setPick({ kind: 'date', date: dateParam });
    }, [dateParam]);
    const location = useLocation();
    const [q, setQ] = useState(() => params.get('q') ?? '');
    const branding = useBranding(orgId);
    const [saveError, setSaveError] = useState('');
    // 어느 판을 보여 줄지 — 처음엔 현행, 없으면 가장 최근 판. 폐지(2026-11-15)된 뒤면 폐지 안내
    const resolved = resolvePick(commits, today, reg.abolition, pick);
    const abolishedNow = resolved.abolished;
    const effective = resolved.commit;
    const statuses = useMemo(() => versionStatus(commits, today, reg.abolition), [commits, today, reg.abolition]);
    const status = effective ? statuses.get(effective.id) : undefined;
    const current = commits.find((c) => statuses.get(c.id) === 'now') ?? null;
    const pending = commits.filter((c) => statuses.get(c.id) === 'soon');
    // 법령 대조는 서버가 날짜로 판을 고른다 — 고른 판이 시행 중인 날(없으면 점검 단추를 숨긴다)
    const reviewDate = effective ? reviewDateFor(commits, effective, today) : null;
    const pickVersion = (id: string) => setPick({ kind: 'version', id });
    const { state: sources, error } = useVersionSources(orgId, reg.id, commits, effective?.id ?? null, reg.historyVersion + reg.correctionSeq * 1000);
    const view = useVersionView(sources, effective?.id ?? null);
    // 법령 대조 점검 — 기관이 켰고 편집자·기관관리자일 때만 [법령 대조] 버튼이 보인다
    const lawReview = useOrgFeature(orgId, 'lawReview') && canEdit;
    const [lawOpen, setLawOpen] = useState(false);
    const lawButton = useRef<HTMLButtonElement>(null);
    const [lawResult, setLawResult] = useState<LawReviewLike | null>(null);
    const lawMarks = useMemo(() => buildLawMarks(lawReview ? lawResult : null), [lawReview, lawResult]);
    // 고른 판에서 바뀐 조문 표시(2026-11-16, ChangeMark) — 첫 판은 표시하지 않는다. 끄면 본문만 읽는다
    const [showChanges, setShowChanges] = useState(true);
    const firstSequence = useMemo(() => Math.min(...commits.map((c) => c.sequence)), [commits]);
    const changeMarks = useMemo(() => changeMarksFor(view?.commit, firstSequence), [view, firstSequence]);
    // 목차 옆 ⚖ — 항·호의 표시를 소속 조로 올린다
    const tocMarks = useMemo(() => rollUpMarks(view?.rows ?? [], lawMarks), [view, lawMarks]);

    // 검색 결과 — matched는 실제로 일치한 항목, context는 문맥으로 함께 보여 줄 상위 조(제목 줄만)
    const { rows, matchedCount, context } = useMemo(() => {
        if (!view) return { rows: [], matchedCount: 0, context: new Set<string>() };
        const terms = searchTerms(q).map((t) => t.replace(/\s+/g, ''));
        if (!terms.length) return { rows: view.rows, matchedCount: view.rows.length, context: new Set<string>() };
        // 띄어쓰기 무시·여러 단어 모두 포함 (규정 전체 검색과 같은 기준)
        const matched = new Set(view.rows.filter((r) => matchesTerms(`${r.number} ${r.title} ${r.body}`, terms)).map((r) => r.id));
        // 항·호·목만 일치하면 어느 조인지 알 수 없어 상위 조 제목도 보여 준다(2026-11-14)
        const byId = new Map(view.rows.map((r) => [r.id, r]));
        const ctx = new Set<string>();
        for (const id of matched) {
            let p = byId.get(id)?.parent;
            for (let i = 0; p && i < 5; i++) {
                const up = byId.get(p);
                if (!up) break;
                if (up.type === '조') {
                    if (!matched.has(up.id)) ctx.add(up.id);
                    break;
                }
                p = up.parent;
            }
        }
        return { rows: view.rows.filter((r) => matched.has(r.id) || ctx.has(r.id)), matchedCount: matched.size, context: ctx };
    }, [view, q]);

    // 목차 — 검색 중이면 보이는 조문만. 조가 몇 개 안 되면 목차를 띄우지 않는다
    const toc = useMemo(() => {
        if (!view) return [];
        const items = buildToc(view.rows, q.trim() ? new Set(rows.map((r) => r.id)) : undefined);
        return items.filter((i) => i.level === 2).length >= 3 || (q.trim() && items.length > 0) ? items : [];
    }, [view, rows, q]);

    // 검색 결과·규정 질문 답의 근거 링크에서 고른 조문으로 스크롤한다 — 같은 #는 한 번만, 새 #가 오면 다시
    // (예전에는 한 번만 스크롤해, 이미 이 규정을 보던 중에 다른 근거 조문을 누르면 움직이지 않았다)
    const [scrolledHash, setScrolledHash] = useState<string | null>(null);
    useEffect(() => {
        if (!location.hash || location.hash === scrolledHash || rows.length === 0) return;
        const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (!el) return;
        el.scrollIntoView({ block: 'center' });
        el.classList.add('ring-2', 'ring-amber-300', 'rounded-lg');
        setTimeout(() => el.classList.remove('ring-2', 'ring-amber-300', 'rounded-lg'), 2500);
        setScrolledHash(location.hash);
    }, [rows, location.hash, scrolledHash]);

    if (commits.length === 0) {
        return (
            <EmptyState title="아직 확정된 규정이 없습니다">
                {canEdit ? (
                    <div className="mx-auto max-w-md space-y-2 text-left">
                        <p>확정하면 여기에 공식 규정이 표시됩니다. 처음 등록하는 순서:</p>
                        <ol className="ml-5 list-decimal space-y-1">
                            <li>
                                <Link className="text-primary-700 underline dark:text-primary-300" to={`/app/r/${reg.id}/import`}>
                                    가져오기
                                </Link>
                                에 지금 쓰는 규정 원문을 붙여넣기 (새로 만드는 규정이면{' '}
                                <Link className="text-primary-700 underline dark:text-primary-300" to={`/app/r/${reg.id}/edit`}>
                                    규정 편집
                                </Link>
                                에서 조문 추가)
                            </li>
                            <li>규정 편집에서 잘못 나뉜 조문 고치기</li>
                            <li>
                                <Link className="text-primary-700 underline dark:text-primary-300" to={`/app/r/${reg.id}/commit`}>
                                    검토·확정
                                </Link>
                                에서 &lsquo;기준본 이관&rsquo;(이미 시행 중인 규정) 또는 &lsquo;제정&rsquo;(새 규정)
                            </li>
                        </ol>
                        <p>
                            <Link className="text-primary-700 underline dark:text-primary-300" to="/app/help#editor">
                                사용 안내에서 자세히 보기
                            </Link>
                        </p>
                    </div>
                ) : (
                    '편집 담당자가 규정을 확정하면 여기에 표시됩니다.'
                )}
            </EmptyState>
        );
    }

    return (
        <div className="space-y-4">
            <VersionSelect commits={commits} statuses={statuses} selectedId={effective?.id ?? null} onPick={pickVersion} />
            <div className="flex flex-wrap items-center gap-2 print:hidden">
                <label className="text-sm text-surface-600 dark:text-surface-400" htmlFor="view-date">
                    날짜로 찾기
                </label>
                <input
                    id="view-date"
                    type="date"
                    className="input w-auto py-2"
                    value={pick.kind === 'date' ? pick.date : ''}
                    title="그날 시행 중이던 판을 보여 줍니다"
                    onChange={(e) => setPick(isValidDate(e.target.value) ? { kind: 'date', date: e.target.value } : { kind: 'auto' })}
                />
                <div className="relative min-w-48 flex-1">
                    <label className="sr-only" htmlFor="view-q">
                        조문 찾기 (번호·제목·본문)
                    </label>
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-surface-500 dark:text-surface-400">
                        <Icon d={ICON.search} />
                    </span>
                    <input id="view-q" type="search" className="input py-2 pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="조문 찾기 (예: 제3조)" />
                </div>
                <div className="flex flex-wrap gap-2">
                    {lawReview && effective && reviewDate && (
                        <button
                            ref={lawButton}
                            type="button"
                            className={`btn-secondary ${lawOpen ? 'ring-2 ring-primary-500/40' : ''}`}
                            aria-expanded={lawOpen}
                            aria-controls="law-review-box"
                            onClick={() => setLawOpen((v) => !v)}
                        >
                            <Icon d={ICON.scale} />
                            법령 대조
                        </button>
                    )}
                    <SaveMenu
                        regulationName={reg.name}
                        commit={view?.commit ? effective : null}
                        rows={view?.rows ?? []}
                        branding={branding}
                        onError={setSaveError}
                        onPrint={async () => {
                            // 검색 중에 인쇄하면 걸러진 조문만 나와 일부만 인쇄되는 사고가 났다 — 검색을 풀고 전체를 인쇄할지 묻는다(2026-11-15)
                            if (q.trim()) {
                                const ok = await confirmDialog({
                                    title: '검색을 지우고 전체 본문을 인쇄할까요?',
                                    body: '지금은 검색 결과만 보이고 있어 그대로 인쇄하면 규정의 일부만 나옵니다.',
                                    confirmLabel: '전체 인쇄',
                                });
                                if (!ok) return;
                                flushSync(() => setQ(''));
                            }
                            window.print();
                        }}
                        onSaved={(f) => {
                            if (f === 'print') return; // 인쇄는 파일 내려받기가 아니어서 접속기록·연습 단계에 넣지 않는다
                            recordExport(orgId, reg.id, f, 'view');
                            if (reg.practice) markPractice(reg.id, 'save');
                        }}
                        googleDocs={branding.googleDocs}
                    />
                </div>
            </div>

            {reg.abolition && !isAbolishedAt(reg.abolition, today) && (
                <p className="flex items-start gap-1.5 text-sm font-medium text-amber-800 dark:text-amber-200 print:hidden">
                    <Icon d={ICON.info} className="mt-0.5 h-4 w-4" />
                    <span>
                        {reg.abolition.effective} 폐지 예정 — {reg.abolition.reason}
                        {reg.abolition.replacedByName ? ` (대신할 규정: ${reg.abolition.replacedByName})` : ''}
                    </span>
                </p>
            )}
            {status === 'now' && pending.length > 0 && (
                <p className="flex items-start gap-1.5 text-sm text-primary-700 dark:text-primary-300 print:hidden">
                    <Icon d={ICON.info} className="mt-0.5 h-4 w-4" />
                    <span>
                        시행 예정 판: {pending.map((c) => `${c.version}(${c.effective}부터)`).join(', ')} — 판을 골라 미리 볼 수 있습니다.
                    </span>
                </p>
            )}
            {error && <Notice tone="error" title="규정을 불러오지 못했습니다">{error}</Notice>}
            {/* 닫아도 지우지 않고 숨긴다 — 다시 열면 이전 점검 결과가 그대로 있다 */}
            {lawReview && effective && reviewDate && (
                <div id="law-review-box" hidden={!lawOpen}>
                    <LawReviewPanel
                        orgId={orgId}
                        regId={reg.id}
                        date={reviewDate}
                        commitId={effective.id}
                        correctionSeq={reg.correctionSeq}
                        canEdit={canEdit}
                        rows={view?.rows}
                        onClose={() => {
                            setLawOpen(false);
                            lawButton.current?.focus();
                        }}
                        onResult={setLawResult}
                    />
                </div>
            )}
            {saveError && (
                <div className="print:hidden">
                    <Notice tone="error" title="파일을 만들지 못했습니다">{saveError}</Notice>
                </div>
            )}

            <div className="space-y-4 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6 lg:space-y-0">
            <aside className="hidden space-y-4 lg:block print:hidden">
                <VersionList commits={commits} statuses={statuses} selectedId={effective?.id ?? null} onPick={pickVersion} />
                {toc.length > 0 && view && <TocSidebar items={toc} marks={tocMarks} />}
            </aside>
            <div className="min-w-0 space-y-4 lg:self-start">
            {abolishedNow && reg.abolition ? (
                <section className="rounded-2xl border border-surface-300 bg-white p-5 dark:border-surface-600 dark:bg-surface-900" aria-labelledby="abolished-title">
                    <h2 id="abolished-title" className="font-semibold">
                        이 규정은 {reg.abolition.effective}에 폐지되었습니다
                    </h2>
                    <p className="mt-1 text-sm text-surface-600 dark:text-surface-300">
                        사유: {reg.abolition.reason} · 근거: {reg.abolition.basis} · 의결 {reg.abolition.approved}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {reg.abolition.replacedBy && (
                            <Link to={`/app/r/${reg.abolition.replacedBy}`} className="btn-secondary btn-sm">
                                {reg.abolition.replacedByName || '대신할 규정'} 보기
                            </Link>
                        )}
                        <button type="button" className="btn-secondary btn-sm" onClick={() => setPick({ kind: 'date', date: dayBefore(reg.abolition!.effective) })}>
                            폐지 전 마지막 판 보기
                        </button>
                    </div>
                </section>
            ) : !effective ? (
                <EmptyState title={`${pick.kind === 'date' ? pick.date : today}에 시행 중인 판이 없습니다`}>첫 확정본의 시행일은 {commits[0]!.effective}입니다. 판 목록에서 다른 판을 고를 수 있습니다.</EmptyState>
            ) : !view ? (
                // 불러오기에 실패했으면 위 오류 안내만 남긴다 (계속 도는 로딩 표시는 기다리면 된다는 오해를 준다)
                error ? null : <Spinner />
            ) : (
                <>
                {toc.length > 0 && <TocDisclosure items={toc} marks={tocMarks} />}
                <article className="rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-5 sm:p-8">
                    <header className="mb-4 border-b border-surface-100 dark:border-surface-800 pb-4">
                        <h2 className="text-lg font-bold">{reg.name}</h2>
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-surface-500 dark:text-surface-400">
                            <span>
                                {effective.version} · 시행 {effective.effective} · 승인 {effective.approved}
                                {effective.mode === 'BASELINE' && ' · 기준본'}
                            </span>
                            {status && <VersionStatusBadge status={status} />}
                        </p>
                        {/* 현행이 아닌 판은 본문 위에 분명히 알린다 — 시행 전·지난 내용을 지금 규정으로 읽지 않게 */}
                        {status === 'soon' && (
                            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-100" role="note">
                                시행 예정 판입니다 — {effective.effective}부터 효력이 있습니다.
                                {resolved.fallbackLatest && ' 아직 시행 중인 판이 없어 가장 최근 판을 보여 줍니다.'}
                            </p>
                        )}
                        {status === 'old' && (
                            <p className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-surface-100 px-3 py-2 text-sm text-surface-700 dark:bg-surface-800 dark:text-surface-200" role="note">
                                <span>지난 판입니다{current ? ` — 지금 효력이 있는 판은 ${current.version}입니다.` : '.'}</span>
                                {current && (
                                    <button type="button" className="btn-secondary btn-sm print:hidden" onClick={() => pickVersion(current.id)}>
                                        현행 판 보기
                                    </button>
                                )}
                            </p>
                        )}
                    </header>
                    {changeMarks.size > 0 && (
                        <label className="mb-3 flex items-center gap-2 text-sm text-surface-600 dark:text-surface-300 print:hidden">
                            <input type="checkbox" checked={showChanges} onChange={(e) => setShowChanges(e.target.checked)} />
                            이 판에서 바뀐 곳 표시 ({changeMarks.size}곳)
                        </label>
                    )}
                    {q && <p className="mb-3 text-sm text-surface-500 dark:text-surface-400 print:hidden">검색 결과 {matchedCount}건</p>}
                    <div className="space-y-1">
                        {rows.map((r) => {
                            const block = <ArticleBlock key={r.id + (r.deleted ? '-d' : '')} a={r} highlight={q.trim()} headOnly={context.has(r.id)} />;
                            const m = context.has(r.id) ? undefined : lawMarks.get(r.id);
                            const lawBlock = m ? (
                                <LawMarkedArticle key={`m-${r.id}`} mark={m}>
                                    {block}
                                </LawMarkedArticle>
                            ) : (
                                block
                            );
                            const ch = showChanges && !context.has(r.id) ? changeMarks.get(r.id) : undefined;
                            return ch && effective ? (
                                <ChangeMarkedArticle
                                    key={`c-${r.id}`}
                                    change={ch}
                                    version={effective.version}
                                    reason={effective.reason}
                                    historyLink={`/app/r/${reg.id}/history?v=${encodeURIComponent(effective.id)}`}
                                >
                                    {lawBlock}
                                </ChangeMarkedArticle>
                            ) : (
                                lawBlock
                            );
                        })}
                    </div>
                </article>
                </>
            )}
            </div>
            </div>
        </div>
    );
}
