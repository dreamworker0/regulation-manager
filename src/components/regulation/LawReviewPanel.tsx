/**
 * 법령 대조 점검 — 규정 조문을 관련 상위 법령의 현행 조문과 비교해 어긋날 수 있는 곳을 짚는다(서버 reviewRegulationLaws, 2026-11-14).
 * 기관이 설정 › 기능 사용 › '법령 대조 점검'을 켰고, 이 규정의 편집자·기관관리자일 때만 보인다. 누를 때만 부른다.
 * AI 결과라 검토 참고용으로만 보여 주고, 근거 법령 원문을 함께 연다.
 * 규정에 적힌 인용이 법제처에 없는 것, 규정 승인 뒤 개정 시행된 법령도 함께 알린다(2026-11-15 '인용 법령'을 합침).
 */
import { useState } from 'react';
import { callFn, errorMessage } from '../../lib/callables';
import { useOrgFeature } from '../../lib/orgPublic';
import { BusySpinner } from '../common/ui';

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
    version: string | null;
    approved?: string;
    pending?: boolean;
    effective?: string;
    findings: Finding[];
    checked: Checked[];
    notFound: string[];
    partial: boolean;
}

const muted = 'text-surface-500 dark:text-surface-400';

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

export function LawReviewPanel({ orgId, regId, date, canEdit }: { orgId: string; regId: string; date: string; canEdit: boolean }) {
    const enabled = useOrgFeature(orgId, 'lawReview');
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<Result | null>(null);
    const [error, setError] = useState<string | null>(null);
    if (!enabled || !canEdit) return null;

    async function run() {
        setBusy(true);
        setError(null);
        try {
            setResult(await callFn<unknown, Result>('reviewRegulationLaws', { orgId, regId, date }));
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setBusy(false);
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
                <button type="button" className="btn-secondary btn-sm" onClick={() => void run()} disabled={busy}>
                    <BusySpinner on={busy} />{busy ? '점검하는 중…(30초쯤)' : result ? '다시 점검' : '법령 대조 점검'}
                </button>
            </div>
            {error && (
                <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">
                    {error}
                </p>
            )}
            {result && (
                <div className="mt-3 space-y-3" role="status">
                    {result.version === null ? (
                        <p className={`text-sm ${muted}`}>이 날짜에 확정된 버전이 없어 점검하지 못했습니다.</p>
                    ) : result.checked.length === 0 ? (
                        <p className={`text-sm ${muted}`}>
                            {result.version}에서 법령과 비교할 조문을 찾지 못했습니다. 근로시간·휴가·임금·징계처럼 법이 기준을 정한 조항이 있으면 찾습니다.
                        </p>
                    ) : (
                        <p className="text-sm">
                            {result.version}
                            {result.pending && result.effective ? `(${result.effective} 시행 예정)` : ''}를 법령 조문 {result.checked.length}개와 비교했습니다.{' '}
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
                                <li key={i} className="rounded-xl border border-surface-200 p-3 dark:border-surface-700">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className={f.level === 'conflict' ? 'badge-danger' : 'badge-warning'}>{f.level === 'conflict' ? '어긋날 수 있음' : '확인 필요'}</span>
                                        <span className="text-sm font-semibold">
                                            <Places items={f.items} prefix="" />
                                        </span>
                                        <span className={`text-xs ${muted}`}>↔</span>
                                        <a className="text-sm font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300" href={f.law.url} target="_blank" rel="noopener noreferrer">
                                            {f.law.name} {f.law.label} (새 창)
                                        </a>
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
                                </li>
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
                                    <li key={c.key}>
                                        <details>
                                            <summary className="cursor-pointer text-sm">
                                                <span className="font-medium">
                                                    {c.name} {c.label}
                                                </span>{' '}
                                                <span className="badge-neutral">{c.cited ? '규정에 적힌 인용' : 'AI가 찾은 관련 조문'}</span>
                                                {c.changedAfterReg && <span className="badge-warning ml-1">승인 뒤 개정</span>}
                                            </summary>
                                            <p className="mt-2 whitespace-pre-wrap break-keep text-sm leading-relaxed">{c.text}</p>
                                            <p className={`mt-1 text-xs ${muted}`}>
                                                현행 시행 {c.effective} ·{' '}
                                                <a className="underline underline-offset-2" href={c.url} target="_blank" rel="noopener noreferrer">
                                                    조문 원문 (새 창)
                                                </a>{' '}
                                                · <Places items={c.items} prefix="비교한 규정:" />
                                            </p>
                                        </details>
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}

                    {result.partial && <p className={`text-xs ${muted}`}>규정이 길어 앞부분만 점검했습니다.</p>}
                    <p className={`text-xs ${muted}`}>
                        AI가 법령 조문 원문만 놓고 비교한 결과로, 놓치거나 잘못 짚을 수 있습니다. 법의 예외, 시행령·고시, 기관 규모에 따라 달라질 수 있으며 법률
                        자문이 아닙니다. 판단은 법령 원문과 담당자(필요하면 노무사·변호사) 검토로 하세요. 규정 조문은 Google Gemini로 전송되며 저장하지 않습니다.
                    </p>
                </div>
            )}
        </section>
    );
}
