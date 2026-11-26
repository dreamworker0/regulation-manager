/**
 * 개정이력 (HISTORY-01) — 버전 목록, 버전별 변경 전후, 조항별 이력, 초안으로 복원.
 * 복원은 초안만 바꾼다. 공식 확정본·이력은 그대로다. 확인 문구를 정확히 입력해야 한다.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { articleHistory, hashArticles, RESTORE_CONFIRM_TEXT, type CommitRecord, type ArticleHistoryEntry, type Article } from '../../../../shared/regulation';
import { useReg } from '../RegulationPage';
import { loadCommitChanges, loadDraft, type CommitMeta } from '../../../lib/regulationData';
import { callFn, errorMessage } from '../../../lib/callables';
import { articleHead, KIND_BADGE, FIELD_LABEL } from '../../../components/regulation/articleView';
import { Card, Notice, Spinner, BusySpinner } from '../../../components/common/ui';
import { WordDiffText } from '../../../components/regulation/WordDiff';

/** 변경 전후 값 — other가 있으면 본문 안의 바뀐 어절을 따로 강조한다 */
function Value({ a, other, side }: { a: Article | null; other?: Article | null; side?: 'before' | 'after' }) {
    if (!a) return <span className="text-surface-500 dark:text-surface-400">(없음)</span>;
    const mine = `${articleHead(a)} ${a.body}`;
    const theirs = other ? `${articleHead(other)} ${other.body}` : null;
    return (
        <span className="whitespace-pre-wrap">
            {theirs !== null && side ? <WordDiffText before={side === 'before' ? mine : theirs} after={side === 'before' ? theirs : mine} side={side} /> : mine}
            {a.note && <span className="block text-xs text-surface-500 dark:text-surface-400">[비고] {a.note.startsWith('@@') ? '(별지 표·원문 연혁·그림)' : a.note}</span>}
        </span>
    );
}

export default function HistoryTab() {
    const { orgId, reg, commits, canEdit } = useReg();
    // 규정 보기의 [개정이력에서 이 판 자세히 보기]는 ?v=판id로 온다 — 그 판을 골라 연다(2026-11-16)
    const [params] = useSearchParams();
    const wantVersion = params.get('v');
    const [selected, setSelected] = useState<CommitMeta | null>(() => commits.find((c) => c.id === wantVersion) ?? null);
    useEffect(() => {
        const c = commits.find((x) => x.id === wantVersion);
        if (c) setSelected(c);
    }, [wantVersion, commits]);
    const [record, setRecord] = useState<CommitRecord | null>(null);
    const [articleTrail, setArticleTrail] = useState<{ title: string; entries: ArticleHistoryEntry[] } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [confirmText, setConfirmText] = useState('');
    const [restoreMsg, setRestoreMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
    // 복원 중복 클릭 방지·조문 이력 불러오는 중 표시(2026-11-15)
    const [restoring, setRestoring] = useState(false);
    const [trailLoading, setTrailLoading] = useState<string | null>(null);
    const ordered = [...commits].reverse();

    useEffect(() => {
        if (!selected) return;
        setRecord(null);
        setArticleTrail(null);
        setRestoreMsg(null);
        setError(null); // 다른 버전을 고르면 이전 버전의 오류는 지운다
        // 이 화면은 변경 목록만 쓴다 — 본문(스냅샷)은 받지 않는다(2026-11-15)
        loadCommitChanges(orgId, reg.id, selected)
            .then((changes) => setRecord({ id: selected.id, sequence: selected.sequence, version: selected.version, approved: selected.approved, effective: selected.effective, reason: selected.reason, mode: selected.mode, snapshot: [], changes }))
            .catch((e) => setError(errorMessage(e)));
    }, [orgId, reg.id, selected]);

    async function showArticle(id: string, title: string) {
        setTrailLoading(id);
        try {
            // 조문별 이력도 변경 목록만으로 계산한다
            const all = await Promise.all(
                commits.map(async (c) => ({ id: c.id, sequence: c.sequence, version: c.version, approved: c.approved, effective: c.effective, reason: c.reason, mode: c.mode, snapshot: [], changes: await loadCommitChanges(orgId, reg.id, c) })),
            );
            setArticleTrail({ title, entries: articleHistory(all, id) });
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setTrailLoading(null);
        }
    }

    async function restore() {
        if (!selected || restoring) return;
        setRestoreMsg(null);
        setRestoring(true);
        try {
            const draft = await loadDraft(orgId, reg);
            await callFn('restoreCommitToDraft', { orgId, regId: reg.id, commitId: selected.id, expectedHash: await hashArticles(draft), confirmText });
            setRestoreMsg({ tone: 'success', text: `초안을 ${selected.version} 내용으로 바꿨습니다. 공식 확정본은 그대로입니다.` });
            setConfirmText('');
        } catch (e) {
            setRestoreMsg({ tone: 'error', text: errorMessage(e) });
        } finally {
            setRestoring(false);
        }
    }

    if (commits.length === 0) return <Notice tone="info">아직 확정된 버전이 없습니다.</Notice>;

    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <section className="space-y-2">
                {/* 폐지·폐지 취소 기록(2026-11-15) — 고를 수 있는 판이 아니라 글로만. 최신이 위 */}
                {[...(reg.abolitionLog ?? [])].reverse().map((e, i) => (
                    <div key={`abol-${i}`} className="rounded-xl border border-dashed border-surface-300 bg-white px-4 py-3 dark:border-surface-600 dark:bg-surface-900">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className={e.type === 'abolish' ? 'badge-danger' : 'badge-neutral'}>{e.type === 'abolish' ? '폐지' : '폐지 취소'}</span>
                            <span className="text-sm text-surface-500 dark:text-surface-400">
                                {e.type === 'abolish' ? `${e.effective}부터 효력 없음${e.approved ? ` · 의결 ${e.approved}` : ''}` : `${e.effective} 폐지를 취소`}
                            </span>
                        </div>
                        <p className="mt-1 text-sm text-surface-600 dark:text-surface-300">
                            {e.reason}
                            {e.basis ? ` · ${e.basis}` : ''}
                            {e.replacedByName ? ` · ${e.replacedByName}(으)로` : ''}
                        </p>
                        <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                            {e.byName ? `${e.byName} · ` : ''}
                            {e.at.slice(0, 10)} 기록
                        </p>
                    </div>
                ))}
                {ordered.map((c) => (
                    <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelected(c)}
                        aria-current={selected?.id === c.id ? 'true' : undefined}
                        className={`w-full rounded-xl border px-4 py-3 text-left ${selected?.id === c.id ? 'border-primary-400 dark:border-primary-600 bg-primary-50 dark:bg-primary-900/30' : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:border-primary-200 dark:hover:border-primary-800'}`}
                    >
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{c.version}</span>
                            {c.mode === 'BASELINE' && <span className="badge-neutral">기준본</span>}
                            <span className="text-sm text-surface-500 dark:text-surface-400">시행 {c.effective} · 승인 {c.approved}</span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-sm text-surface-600 dark:text-surface-300">{c.reason}</p>
                        <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                            {c.mode === 'BASELINE'
                                ? `${c.changeCount}개 항목 이관`
                                : `신설 ${c.changeSummary.added} · 수정 ${c.changeSummary.modified} · 삭제 ${c.changeSummary.deleted} · 이동 ${c.changeSummary.moved}`}
                        </p>
                    </button>
                ))}
            </section>

            <section className="space-y-3">
                {error && <Notice tone="error">{error}</Notice>}
                {!selected ? (
                    <Notice tone="info">버전 목록에서 하나를 고르면 변경 내용을 보여 줍니다.</Notice>
                ) : !record ? (
                    error ? null : <Spinner />
                ) : (
                    <>
                        <Card>
                            <h2 className="font-semibold">{selected.version} 상세</h2>
                            <dl className="mt-2 grid grid-cols-[6rem_1fr] gap-y-1 text-sm">
                                <dt className="text-surface-500 dark:text-surface-400">승인일</dt><dd>{selected.approved}</dd>
                                <dt className="text-surface-500 dark:text-surface-400">시행일</dt><dd>{selected.effective}</dd>
                                <dt className="text-surface-500 dark:text-surface-400">사유</dt><dd className="whitespace-pre-wrap">{selected.reason}</dd>
                                <dt className="text-surface-500 dark:text-surface-400">승인 근거</dt><dd>{selected.basis}</dd>
                                {selected.source && (<><dt className="text-surface-500 dark:text-surface-400">원본 출처</dt><dd>{selected.source}</dd></>)}
                                {selected.createdBy && (<><dt className="text-surface-500 dark:text-surface-400">등록자</dt><dd>{selected.createdBy.name}</dd></>)}
                            </dl>
                        </Card>
                        {selected.mode !== 'BASELINE' && (
                            <Card>
                                <h3 className="font-semibold">변경 {record.changes.length}건</h3>
                                <ul className="mt-2 divide-y divide-surface-100 dark:divide-surface-800 text-sm">
                                    {record.changes.map((ch) => {
                                        const a = (ch.after ?? ch.before)!;
                                        return (
                                            <li key={ch.articleId} className="py-2">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className={KIND_BADGE[ch.kind] ?? 'badge-neutral'}>{ch.kind}</span>
                                                    <span className="font-medium">{a.type} {articleHead(a)}</span>
                                                    {ch.fields.length > 0 && <span className="text-surface-500 dark:text-surface-400">({ch.fields.map((f) => FIELD_LABEL[f]).join('·')})</span>}
                                                    <button type="button" className="ml-auto text-xs text-primary-700 dark:text-primary-300 underline" disabled={trailLoading !== null} onClick={() => void showArticle(ch.articleId, `${a.type} ${articleHead(a)}`)}>
                                                        <BusySpinner on={trailLoading === ch.articleId} />
                                                        {trailLoading === ch.articleId ? '불러오는 중…' : '이 조문의 이력'}
                                                    </button>
                                                </div>
                                                {(ch.kind === '수정' || ch.kind === '이동') && (
                                                    <div className="mt-1 grid gap-2 sm:grid-cols-2">
                                                        <div className="diff-del rounded p-2 pl-3"><Value a={ch.before} other={ch.after} side="before" /></div>
                                                        <div className="diff-add rounded p-2 pl-3"><Value a={ch.after} other={ch.before} side="after" /></div>
                                                    </div>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </Card>
                        )}
                        {articleTrail && (
                            <Card>
                                <h3 className="font-semibold">{articleTrail.title} — 조문별 이력</h3>
                                <ul className="mt-2 space-y-1 text-sm">
                                    {articleTrail.entries.map((e) => (
                                        <li key={e.commitId}>
                                            <span className={KIND_BADGE[e.kind] ?? 'badge-neutral'}>{e.kind}</span> {e.version} · 승인 {e.approved} · 시행 {e.effective} — {e.reason}
                                        </li>
                                    ))}
                                </ul>
                            </Card>
                        )}
                        {canEdit && (
                            <Card>
                                <h3 className="font-semibold">이 버전으로 초안 복원</h3>
                                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">
                                    현재 작업 초안을 {selected.version}(정정 반영) 내용으로 통째로 바꿉니다. 공식 확정본과 이력은 바뀌지 않습니다. 계속하려면 <b>{RESTORE_CONFIRM_TEXT}</b>를 입력하세요.
                                </p>
                                <div className="mt-2 flex gap-2">
                                    <label className="sr-only" htmlFor="restore-confirm">확인 문구</label>
                                    <input id="restore-confirm" className="input" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder={RESTORE_CONFIRM_TEXT} />
                                    <button type="button" className="btn-danger shrink-0" disabled={confirmText !== RESTORE_CONFIRM_TEXT || restoring} onClick={() => void restore()}>
                                        <BusySpinner on={restoring} />{restoring ? '복원 중…' : '복원'}
                                    </button>
                                </div>
                                {restoreMsg && <div className="mt-2"><Notice tone={restoreMsg.tone}>{restoreMsg.text}</Notice></div>}
                            </Card>
                        )}
                    </>
                )}
            </section>
        </div>
    );
}
