/**
 * 신구조문대비표 (COMPARE-01).
 * 기준: 빈 상태 또는 확정본 / 대상: 확정본 또는 작업 초안(편집 권한자만).
 * 기본 선택: 편집 권한자는 "최신 확정본 → 초안", 그 외는 "직전 확정본 → 최신 확정본".
 * 비교 대상은 정정이 반영된 확정본이다. 초안 대비표에는 "승인·확정된 규정이 아님"을 표시한다.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { prepareComparison, type Article } from '../../../../shared/regulation';
import { useReg } from '../RegulationPage';
import { loadCurrentArticles, loadDraft } from '../../../lib/regulationData';
import { errorMessage } from '../../../lib/callables';
import { FormatMenu } from '../../../components/regulation/FormatMenu';
import { useBranding } from '../../../lib/orgLogo';
import { Card, Notice, Spinner } from '../../../components/common/ui';
import { recordExport } from '../../../lib/accessLog';
// 정적 import — Google 권한 창이 클릭 직후 열려야 팝업 차단에 걸리지 않는다(SaveMenu와 같은 이유)
import { isGoogleDocsExportEnabled, uploadAsGoogleDoc } from '../../../lib/exportGoogleDocs';
import { comparisonFileName } from '../../../../shared/regulation';
import { markPractice } from '../../../lib/practice';
import { AiSummaryButton } from '../../../components/regulation/AiSummary';

import { WordDiffText } from '../../../components/regulation/WordDiff';
import type { CompareLine } from '../../../../shared/regulation';

/**
 * 맞은편 칸에서 같은 조문(articleId)의 같은 순번 줄 — 그 줄도 바뀌었으면 어절 비교 상대로 쓴다. 없으면 null
 */
function partnerLine(other: readonly CompareLine[], mine: readonly CompareLine[], i: number): string | null {
    const me = mine[i]!;
    if (!me.articleId) return null;
    const nth = mine.slice(0, i).filter((l) => l.articleId === me.articleId).length;
    const theirs = other.filter((l) => l.articleId === me.articleId);
    const p = theirs[nth];
    return p && p.changed ? p.text : null;
}

const EMPTY = 'EMPTY';
const DRAFT = 'DRAFT';

export default function CompareTab() {
    const { orgId, reg, commits, canEdit } = useReg();
    const branding = useBranding(orgId);
    const last = commits[commits.length - 1];
    const prev = commits[commits.length - 2];
    const [base, setBase] = useState<string>(canEdit ? (last?.id ?? EMPTY) : (prev?.id ?? EMPTY));
    const [target, setTarget] = useState<string>(canEdit ? DRAFT : (last?.id ?? DRAFT));
    const [reason, setReason] = useState('');
    const [draft, setDraft] = useState<Article[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    // 고른 두 확정본(정정 반영)만 읽는다 — 예전에는 비교 하나에 모든 확정본의 스냅샷·변경 이력을 다 받았다(2026-11-15).
    // 확정본 본문은 캐시(loadCommitSnapshot)를 다시 쓰고, 정정이 바뀌면(correctionSeq) 다시 읽는다
    const [loaded, setLoaded] = useState<Record<string, Article[]>>({});
    const [srcError, setSrcError] = useState<string | null>(null);
    // 규정·정정이 바뀌면 세대를 올려 이전 요청 결과를 버린다(겹친 요청은 세대별로 한 번만)
    const gen = useRef(0);
    const pending = useRef(new Set<string>());
    useEffect(() => {
        gen.current++;
        setLoaded({});
        setSrcError(null);
    }, [orgId, reg.id, reg.correctionSeq]);
    useEffect(() => {
        const g = gen.current;
        for (const key of new Set([base, target])) {
            if (key === EMPTY || key === DRAFT || loaded[key] || pending.current.has(`${g}:${key}`)) continue;
            const meta = commits.find((c) => c.id === key);
            if (!meta) continue;
            pending.current.add(`${g}:${key}`);
            loadCurrentArticles(orgId, reg.id, meta)
                .then((rows) => g === gen.current && setLoaded((m) => ({ ...m, [key]: rows })))
                .catch((e) => g === gen.current && setSrcError(errorMessage(e)))
                .finally(() => pending.current.delete(`${g}:${key}`));
        }
    }, [orgId, reg.id, base, target, commits, loaded]);

    useEffect(() => {
        // 작업 초안은 편집 권한자만 읽을 수 있다(규칙) — 아니면 권한 오류만 난다
        if (!canEdit || (target !== DRAFT && base !== DRAFT)) return;
        loadDraft(orgId, reg).then(setDraft).catch((e) => setError(errorMessage(e)));
    }, [orgId, reg, target, base, canEdit]);

    const rowsOf = (key: string): Article[] | null => {
        if (key === EMPTY) return [];
        if (key === DRAFT) return draft;
        return loaded[key] ?? null;
    };
    const labelOf = (key: string) => (key === EMPTY ? 'EMPTY' : key === DRAFT ? 'DRAFT' : (commits.find((c) => c.id === key)?.version ?? key));
    const targetCommit = commits.find((c) => c.id === target);

    const result = useMemo(() => {
        const b = rowsOf(base);
        const t = rowsOf(target);
        if (!b || !t) return null;
        return prepareComparison(b, t, {
            baseLabel: labelOf(base),
            targetLabel: labelOf(target),
            isDraft: target === DRAFT,
            reason,
            targetCommitReason: targetCommit?.reason,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [base, target, reason, loaded, draft]);
    // 연습 안내의 '신구대비로 비교하기' — 확정본 둘을 비교해 바뀐 곳이 나오면 해낸 것으로 본다
    useEffect(() => {
        if (reg.practice && result?.ok && target !== DRAFT && result.result.groups.length > 0) markPractice(reg.id, 'compare');
    }, [reg.practice, reg.id, result, target]);

    // 확정본이 없고 초안도 볼 수 없으면 비교할 것이 없다 — 예전에는 초안을 읽으려다 권한 오류가 났다(2026-11-14)
    if (commits.length === 0 && !canEdit) {
        return (
            <Notice tone="info" title="아직 비교할 확정본이 없습니다">
                이 규정은 아직 확정된 적이 없어 신구조문대비표를 만들 수 없습니다. 확정본이 생기면 여기서 비교할 수 있습니다.
            </Notice>
        );
    }

    const options = (
        <>
            {commits.map((c) => (
                <option key={c.id} value={c.id}>
                    {c.version} (시행 {c.effective})
                </option>
            ))}
        </>
    );

    return (
        <div className="space-y-4">
            <Card className="print:hidden">
                <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                        <label className="label" htmlFor="cmp-base">현행 (기준)</label>
                        <select id="cmp-base" className="input" value={base} onChange={(e) => setBase(e.target.value)}>
                            <option value={EMPTY}>빈 상태 (제정)</option>
                            {options}
                        </select>
                    </div>
                    <div>
                        <label className="label" htmlFor="cmp-target">개정안 (대상)</label>
                        <select id="cmp-target" className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
                            {options}
                            {canEdit && <option value={DRAFT}>작업 초안</option>}
                        </select>
                    </div>
                    <div>
                        <label className="label" htmlFor="cmp-reason">개정 사유 (선택)</label>
                        <input id="cmp-reason" className="input" maxLength={4000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={target === DRAFT ? '' : '비우면 확정 사유 사용'} />
                    </div>
                </div>
                {/* 최신 확정본 → 작업 초안일 때만 — 서버가 요약하는 범위(최신 확정본 대비 초안)와 화면의 비교 범위가 같아야 한다 */}
                {/* 바뀐 조문이 있을 때만 — 없으면 아래에 '바뀐 조문이 없습니다'가 나오는데 버튼만 남아 눌러 보게 했다 */}
                {canEdit && target === DRAFT && last && base === last.id && result?.ok && (
                    <div className="mt-3">
                        <AiSummaryButton orgId={orgId} regId={reg.id} current={reason} onApply={setReason} singleLine />
                    </div>
                )}
                {/* 규정 보기처럼 출력 버튼은 오른쪽 끝에(2026-11-15) */}
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <button type="button" className="btn-secondary" disabled={!result?.ok} onClick={() => window.print()}>인쇄·PDF</button>
                    {/* [HWPX 저장 ▾] — 신구조문대비표는 한글 표·가로 쪽(규정 보기는 2026-11-15부터 [저장·인쇄 ▾] 하나) */}
                    <FormatMenu
                        primaryLabel="HWPX 저장"
                        disabled={!result?.ok}
                        onError={setError}
                        onSaved={(f) => recordExport(orgId, reg.id, f, 'compare')}
                        items={
                            result?.ok
                                ? (() => {
                                      const opts = { regulationName: reg.name, baseLabel: labelOf(base), targetLabel: labelOf(target), reason: result.reason, warning: result.warning, groups: result.result.groups, branding };
                                      const fileBase = comparisonFileName(opts.regulationName, opts.baseLabel, opts.targetLabel);
                                      const text = (f: 'txt' | 'html' | 'md') => async () => {
                                          const t = await import('../../../lib/exportText');
                                          if (f === 'txt') t.downloadTextFile('\uFEFF' + t.comparisonTxt(opts, branding), 'text/plain;charset=utf-8', `${fileBase}.txt`);
                                          if (f === 'html') t.downloadTextFile(t.comparisonHtml(opts, branding), 'text/html;charset=utf-8', `${fileBase}.html`);
                                          if (f === 'md') t.downloadTextFile(t.comparisonMd(opts, branding), 'text/markdown;charset=utf-8', `${fileBase}.md`);
                                      };
                                      return [
                                          { key: 'hwpx', label: 'HWPX', hint: '한글 문서 (가로)', run: async () => (await import('../../../lib/exportHwpx')).downloadComparisonHwpx(opts) },
                                          { key: 'docx', label: 'DOCX', hint: '워드 문서 (가로)', run: async () => (await import('../../../lib/exportDocx')).downloadComparisonDocx(opts) },
                                          ...(isGoogleDocsExportEnabled() && branding.googleDocs
                                              ? [
                                                    {
                                                        key: 'gdoc',
                                                        label: 'Google 문서로 열기',
                                                        hint: '내 드라이브에 만들기',
                                                        run: () => uploadAsGoogleDoc(async () => (await import('../../../lib/exportDocx')).buildComparisonDocx(opts)),
                                                    },
                                                ]
                                              : []),
                                          { key: 'txt', label: 'TXT', hint: '메모장용 글', run: text('txt') },
                                          { key: 'html', label: 'HTML', hint: '웹 브라우저로 열기 (가로 인쇄)', run: text('html') },
                                          { key: 'md', label: 'MD', hint: '마크다운 (표)', run: text('md') },
                                      ];
                                  })()
                                : []
                        }
                    />
                </div>
            </Card>

            {(error || srcError) && <Notice tone="error">{error || srcError}</Notice>}
            {!result ? (
                error || srcError ? null : <Spinner />
            ) : !result.ok ? (
                <Notice tone={result.code === 'NO_CHANGES' ? 'info' : 'warning'}>{result.message}</Notice>
            ) : (
                <article className="rounded-2xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-4 sm:p-6">
                    {/* 웹 인쇄도 HWPX·DOCX·HTML 내려받기처럼 가로 쪽 — 세로 A4에서는 세 칸이 좁고 오른쪽 끝이 잘릴 수 있었다 */}
                    <style>{'@media print { @page { size: A4 landscape; margin: 12mm; } }'}</style>
                    <h2 className="text-center text-lg font-bold">{reg.name} 신구조문대비표</h2>
                    <p className="text-center text-sm text-surface-500 dark:text-surface-400">{labelOf(base)} → {labelOf(target)} · 변경 조문 {result.result.total}개</p>
                    {result.warning && <p className="mt-2 text-center text-sm font-semibold text-red-700 dark:text-red-300">※ {result.warning}</p>}
                    {result.reason && <p className="mt-2 text-sm"><b>개정 사유:</b> {result.reason}</p>}
                    <div className="mt-4 overflow-x-auto print:overflow-visible">
                        <table className="w-full min-w-[640px] border-collapse text-sm print:min-w-0">
                            <thead>
                                <tr className="bg-surface-100 dark:bg-surface-800">
                                    <th className="w-[38%] border border-surface-200 dark:border-surface-700 p-2">현행</th>
                                    <th className="w-[38%] border border-surface-200 dark:border-surface-700 p-2">개정안</th>
                                    <th className="border border-surface-200 dark:border-surface-700 p-2">개정 내용 및 사유</th>
                                </tr>
                            </thead>
                            <tbody>
                                {result.result.groups.map((g) => (
                                    <tr key={g.rootId} className="align-top">
                                        {[g.before, g.after].map((lines, k) => (
                                            <td key={k} className="border border-surface-200 dark:border-surface-700 p-2">
                                                {lines.map((l, i) => (
                                                    <p key={i} className={`whitespace-pre-wrap ${l.changed ? (k === 0 ? 'diff-del' : 'diff-add') : ''}`} style={{ paddingLeft: `${l.indent}rem` }}>
                                                        {(() => {
                                                            // 같은 조문의 같은 자리 줄이 맞은편에 있으면 줄 안의 바뀐 어절만 따로 강조한다
                                                            const partner = l.changed ? partnerLine(k === 0 ? g.after : g.before, lines, i) : null;
                                                            return partner !== null ? <WordDiffText before={k === 0 ? l.text : partner} after={k === 0 ? partner : l.text} side={k === 0 ? 'before' : 'after'} /> : l.text;
                                                        })()}
                                                    </p>
                                                ))}
                                            </td>
                                        ))}
                                        <td className="border border-surface-200 dark:border-surface-700 p-2 text-surface-600 dark:text-surface-300">{g.summary}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </article>
            )}
        </div>
    );
}
