/**
 * 법령 대조 점검 — 규정 조문을 관련 상위 법령의 현행 조문과 비교해 어긋날 수 있는 곳을 짚는다(서버 reviewRegulationLaws, 2026-11-14).
 * 기관이 설정 › 기능 사용 › '법령 대조 점검'을 켰고, 이 규정의 편집자·기관관리자일 때만 보인다. 누를 때만 부른다.
 * AI 결과라 검토 참고용으로만 보여 주고, 근거 법령 원문을 함께 연다.
 * 규정에 적힌 인용이 법제처에 없는 것, 규정 승인 뒤 개정 시행된 법령도 함께 알린다(2026-11-15 '인용 법령'을 합침).
 *
 * 결과는 점검한 조건(기관·규정·조회일·시행 판·정정 순번)에 묶는다(2026-11-15). 조건이 바뀌면 이전 결과를 지우고,
 * 점검 중에 조건이 바뀌면 늦게 온 응답은 버린다 — 다른 날짜·판의 결과를 지금 결과로 보이지 않게.
 * source="draft"(2026-11-15): 확정본 대신 작업 초안을 점검한다(편집 화면 'AI와 상의'). 이때 commitId 자리에 'draft:초안 해시'를 넣어
 * 초안이 바뀌면 결과를 지운다.
 */
import { useEffect, useRef, useState } from 'react';
import { callFn, errorMessage } from '../../lib/callables';
import { useOrgFeature } from '../../lib/orgPublic';
import { BusySpinner } from '../common/ui';
import type { Article } from '../../../shared/regulation';
import { CompareChips, ComparePanel, useCompare } from './LawCompare';

interface Place {
    articleId: string;
    label: string;
}
interface Finding {
    level: 'conflict' | 'check';
    regulation: string;
    lawRule: string;
    reason: string;
    items: Place[];
    law: { key: string; name: string; label: string; url: string };
}
interface Checked {
    key: string;
    name: string;
    label: string;
    text: string;
    effective: string;
    url: string;
    cited: boolean;
    changedAfterReg?: boolean;
    items: Place[];
}
interface Result {
    /** 점검 기준일(YYYY-MM-DD)과 그때의 정정 순번 — 서버가 실제로 점검한 조건 */
    date?: string;
    correctionSeq?: number;
    version: string | null;
    approved?: string;
    pending?: boolean;
    effective?: string;
    findings: Finding[];
    checked: Checked[];
    notFound: string[];
    /** 법제처 응답 오류로 확인하지 못한 조문(찾지 못함과 다름) */
    unavailable?: string[];
    partial: boolean;
}

/** 점검 조건 열쇠 — 이 값이 같을 때만 결과를 보여 준다 */
export const reviewKey = (p: { orgId: string; regId: string; date: string; commitId: string; correctionSeq: number }) =>
    [p.orgId, p.regId, p.date, p.commitId, p.correctionSeq].join('|');

const muted = 'text-surface-500 dark:text-surface-400';
/** 받침이 있으면 '을', 없으면 '를' — '작업 초안을', 'v1.2를' */
const objParticle = (word: string) => {
    const c = word.trim().slice(-1);
    if (/[0-9]/.test(c)) return '136780'.includes(c) ? '을' : '를';
    const code = c.charCodeAt(0) - 0xac00;
    return code >= 0 && code <= 11171 && code % 28 !== 0 ? '을' : '를';
};

function Places({ items, prefix }: { items: Place[]; prefix: string }) {
    if (items.length === 0) return null;
    return (
        <span>
            {prefix}{' '}
            {items.map((p, i) => (
                <span key={`${p.articleId}-${i}`}>
                    {i > 0 && ', '}
                    <a className="underline underline-offset-2" href={`#a-${p.articleId}`}>
                        {p.label || '해당 조문'}
                    </a>
                </span>
            ))}
        </span>
    );
}

type Rows = readonly Article[] | undefined;

/** 짚은 곳 한 건 — 오른쪽 조번호 버튼으로 그 자리에서 규정·법령을 나란히 본다(2026-11-15) */
function FindingRow({ f, law, rows }: { f: Finding; law?: Checked; rows: Rows }) {
    const cmp = useCompare();
    return (
        <li className="rounded-xl border border-surface-200 p-3 dark:border-surface-700">
            <div className="flex flex-wrap items-start justify-between gap-2">
                {/* 제목 칸이 최소 너비 아래로 줄지 않게 — 좁은 화면에서는 조번호 버튼이 다음 줄로 내려간다 */}
                <div className="flex min-w-0 flex-[1_1_16rem] flex-wrap items-center gap-2">
                    <span className={f.level === 'conflict' ? 'badge-danger' : 'badge-warning'}>{f.level === 'conflict' ? '어긋날 수 있음' : '확인 필요'}</span>
                    <span className="text-sm font-semibold">
                        <Places items={f.items} prefix="" />
                    </span>
                    <span className={`text-xs ${muted}`}>↔</span>
                    <a className="text-sm font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300" href={f.law.url} target="_blank" rel="noopener noreferrer">
                        {f.law.name} {f.law.label} (새 창)
                    </a>
                </div>
                <CompareChips places={f.items} cmp={cmp} />
            </div>
            <dl className="mt-2 grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
                {f.regulation && (
                    <>
                        <dt className={muted}>규정</dt>
                        <dd className="break-keep">{f.regulation}</dd>
                    </>
                )}
                {f.lawRule && (
                    <>
                        <dt className={muted}>법 기준</dt>
                        <dd className="break-keep">{f.lawRule}</dd>
                    </>
                )}
                <dt className={muted}>이유</dt>
                <dd className="break-keep">{f.reason}</dd>
            </dl>
            <ComparePanel cmp={cmp} places={f.items} rows={rows} law={{ name: f.law.name, label: f.law.label, url: f.law.url, text: law?.text, effective: law?.effective }} />
        </li>
    );
}

/** 비교한 법령 조문 한 줄 — 제목을 누르면 조문 원문, 오른쪽 조번호 버튼을 누르면 규정과 나란히 비교(2026-11-15) */
function CheckedRow({ c, rows }: { c: Checked; rows: Rows }) {
    const cmp = useCompare();
    const [showLaw, setShowLaw] = useState(false);
    const lawId = `${cmp.panelId}-law`;
    return (
        <li>
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-[1_1_16rem] text-sm">
                    <button type="button" className="text-left" aria-expanded={showLaw} aria-controls={lawId} onClick={() => setShowLaw((v) => !v)}>
                        <span aria-hidden="true" className="mr-1 inline-block w-3">
                            {showLaw ? '▾' : '▸'}
                        </span>
                        <span className="font-medium">
                            {c.name} {c.label}
                        </span>
                    </button>{' '}
                    <span className="badge-neutral whitespace-nowrap">{c.cited ? '규정에 적힌 인용' : 'AI가 찾은 관련 조문'}</span>
                    {c.changedAfterReg && <span className="badge-warning ml-1">승인 뒤 개정</span>}
                </div>
                <CompareChips places={c.items} cmp={cmp} />
            </div>
            {showLaw && (
                <div id={lawId}>
                    <p className="mt-2 whitespace-pre-wrap break-keep text-sm leading-relaxed">{c.text}</p>
                    <p className={`mt-1 text-xs ${muted}`}>
                        현행 시행 {c.effective} ·{' '}
                        <a className="underline underline-offset-2" href={c.url} target="_blank" rel="noopener noreferrer">
                            조문 원문 (새 창)
                        </a>
                    </p>
                </div>
            )}
            <ComparePanel cmp={cmp} places={c.items} rows={rows} law={{ name: c.name, label: c.label, url: c.url, text: c.text, effective: c.effective }} />
        </li>
    );
}

export function LawReviewPanel({
    orgId,
    regId,
    date,
    commitId,
    correctionSeq,
    canEdit,
    rows,
    onClose,
    onResult,
    source,
}: {
    orgId: string;
    regId: string;
    date: string;
    /** 조회일에 시행 중인 확정본 id */
    commitId: string;
    correctionSeq: number;
    canEdit: boolean;
    /** 보기 화면의 조문 줄(같은 조회일·판) — 나란히 비교에서 규정 조문을 보여 준다 */
    rows?: readonly Article[];
    /** 규정 보기의 [법령 대조]로 연 상자를 닫는다(2026-11-15) */
    onClose?: () => void;
    /** 점검 결과(지금 조건)가 바뀔 때 — 규정 보기가 본문에 표시한다. 조건이 바뀌거나 결과가 없으면 null */
    onResult?: (result: Result | null) => void;
    /** 'draft'면 작업 초안을 점검한다(commitId에는 'draft:초안 해시'를 넣는다) */
    source?: 'draft';
}) {
    const enabled = useOrgFeature(orgId, 'lawReview');
    const key = reviewKey({ orgId, regId, date, commitId, correctionSeq });
    const keyRef = useRef(key);
    keyRef.current = key;
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [state, setState] = useState<{ key: string; result: Result | null; error: string | null } | null>(null);
    // 조건이 바뀌면 이전 조건의 결과·오류를 지운다
    useEffect(() => setState((s) => (s && s.key !== key ? null : s)), [key]);
    // 지금 조건의 결과를 규정 보기에 알린다 — 본문 조문 옆 표시에 쓴다(2026-11-15). 조건이 바뀌면 null로 지운다
    const current = state?.key === key ? state.result : null;
    const onResultRef = useRef(onResult);
    onResultRef.current = onResult;
    useEffect(() => onResultRef.current?.(current), [current]);
    if (!enabled || !canEdit) return null;

    const busy = busyKey === key;
    const result = current;
    const error = state?.key === key ? state.error : null;
    // 본문에 표시한 곳 — 바로가기 링크로 보여 준다(2026-11-15, 중복 없이 처음 나온 순서)
    const marked: Place[] = [];
    if (result) {
        const seen = new Set<string>();
        for (const p of [...result.findings, ...result.checked].flatMap((x) => x.items)) if (!seen.has(p.articleId) && seen.add(p.articleId)) marked.push(p);
    }

    async function run() {
        const asked = key;
        setBusyKey(asked);
        setState({ key: asked, result: null, error: null });
        try {
            const r = await callFn<unknown, Result>('reviewRegulationLaws', { orgId, regId, date, ...(source ? { source } : {}) });
            // 기다리는 동안 조회일·판이 바뀌었으면 이 응답은 버린다
            if (keyRef.current === asked) setState({ key: asked, result: r, error: null });
        } catch (e) {
            if (keyRef.current === asked) setState({ key: asked, result: null, error: errorMessage(e) });
        } finally {
            setBusyKey((b) => (b === asked ? null : b));
        }
    }

    const conflicts = result?.findings.filter((f) => f.level === 'conflict').length ?? 0;
    const changed = result?.checked.filter((c) => c.changedAfterReg) ?? [];
    const checks = (result?.findings.length ?? 0) - conflicts;

    return (
        <section className="rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-900 print:hidden" aria-labelledby="law-review-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                    <h2 id="law-review-title" className="font-semibold">
                        법령 대조 점검 <span className="badge-neutral align-middle">AI</span>
                    </h2>
                    <p className={`text-xs ${muted}`}>
                        법령 이름을 적지 않은 조항도 AI가 관련 법령 조문을 찾아, 법제처의 현행 조문과 비교해 어긋날 수 있는 곳을 짚습니다. 검토 참고용입니다.
                    </p>
                </div>
                <div className="flex gap-2">
                    <button type="button" className="btn-secondary btn-sm" onClick={() => void run()} disabled={busy}>
                        <BusySpinner on={busy} />{busy ? '점검하는 중…(30초쯤)' : result ? '다시 점검' : '법령 대조 점검'}
                    </button>
                    {onClose && (
                        <button type="button" className="btn-ghost btn-sm" onClick={onClose}>
                            닫기
                        </button>
                    )}
                </div>
            </div>
            {error && (
                <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">
                    {error}
                </p>
            )}
            {result && (
                <div className="mt-3 space-y-3" role="status">
                    <p className={`text-xs ${muted}`}>
                        점검 기준일 {result.date ?? date} · {result.version ?? '시행 중인 판 없음'}
                        {result.correctionSeq ? ` · 정정 ${result.correctionSeq}회 반영` : ''}
                    </p>
                    {onResult && marked.length > 0 && (
                        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
                            <span className="font-medium">본문에 {marked.length}곳 표시함 —</span>
                            {marked.map((p) => (
                                <a
                                    key={p.articleId}
                                    href={`#a-${p.articleId}`}
                                    className="rounded-full bg-primary-100 px-2.5 py-0.5 text-xs font-semibold text-primary-800 underline-offset-2 hover:underline dark:bg-primary-900/50 dark:text-primary-200"
                                >
                                    {p.label || '해당 조문'}
                                </a>
                            ))}
                        </p>
                    )}
                    {result.version === null ? (
                        <p className={`text-sm ${muted}`}>이 날짜에 확정된 버전이 없어 점검하지 못했습니다.</p>
                    ) : result.checked.length === 0 ? (
                        <p className={`text-sm ${muted}`}>
                            {result.version}에서 법령과 비교할 조문을 찾지 못했습니다. 근로시간·휴가·임금·징계처럼 법이 기준을 정한 조항이 있으면 찾습니다.
                        </p>
                    ) : (
                        <p className="text-sm">
                            {result.version}
                            {result.pending && result.effective ? `(${result.effective} 시행 예정)` : ''}{objParticle(result.pending && result.effective ? ')' : result.version)} 법령 조문 {result.checked.length}개와 비교했습니다.{' '}
                            {result.findings.length === 0 ? (
                                <span className={muted}>짚을 곳을 찾지 못했습니다.</span>
                            ) : (
                                <span className="font-medium">
                                    어긋날 수 있음 {conflicts}건 · 확인 필요 {checks}건
                                </span>
                            )}
                        </p>
                    )}

                    {result.findings.length > 0 && (
                        <ul className="space-y-2">
                            {result.findings.map((f, i) => (
                                <FindingRow key={i} f={f} law={result.checked.find((c) => c.key === f.law.key)} rows={rows} />
                            ))}
                        </ul>
                    )}

                    {result.notFound.length > 0 && (
                        <p className="text-sm text-amber-800 dark:text-amber-200">
                            규정에 적힌 인용 가운데 법제처 현행 법령에서 찾지 못한 것: {result.notFound.join(', ')} — 법령 이름·조문 번호를 확인해 주세요.
                        </p>
                    )}

                    {changed.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100">
                            <p className="font-medium">규정 승인({result.approved}) 뒤에 개정 시행된 법령 — 검토 필요</p>
                            <ul className="mt-1 list-inside list-disc">
                                {changed.map((c) => (
                                    <li key={c.key}>
                                        <a className="underline underline-offset-2" href={c.url} target="_blank" rel="noopener noreferrer">
                                            {c.name} {c.label}
                                        </a>{' '}
                                        (현행 시행 {c.effective}) · <Places items={c.items} prefix="관련 규정:" />
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {result.checked.length > 0 && (
                        <details className="rounded-lg bg-surface-50 px-3 py-2 dark:bg-surface-950">
                            <summary className="cursor-pointer text-sm font-medium">비교한 법령 조문 {result.checked.length}개</summary>
                            <ul className="mt-2 space-y-2">
                                {result.checked.map((c) => (
                                    <CheckedRow key={c.key} c={c} rows={rows} />
                                ))}
                            </ul>
                        </details>
                    )}

                    {(result.unavailable?.length ?? 0) > 0 && (
                        <p className="text-sm text-red-700 dark:text-red-300">
                            법제처 응답 오류로 확인하지 못한 조문: {result.unavailable!.join(', ')} — 법령이 없는 것이 아니라 일시적인 연결 문제일 수 있으니 잠시 뒤 다시
                            점검해 주세요.
                        </p>
                    )}

                    {result.partial && <p className={`text-xs ${muted}`}>규정이 길어 앞부분만 점검했습니다.</p>}
                    <p className={`text-xs ${muted}`}>
                        AI가 법령 조문 원문만 놓고 비교한 결과로, 놓치거나 잘못 짚을 수 있습니다. 법의 예외, 시행령·고시, 기관 규모에 따라 달라질 수 있으며 법률
                        자문이 아닙니다. 판단은 법령 원문과 담당자(필요하면 노무사·변호사) 검토로 하세요. 규정 조문은 Google Gemini 또는 Anthropic Claude로 전송되며 저장하지 않습니다.
                    </p>
                </div>
            )}
        </section>
    );
}
