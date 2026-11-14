/**
 * 인용 법령 — 규정 보기에서 이 버전이 인용한 상위 법령·조문을 법제처에서 확인한다(서버 checkRegulationLaws, 2026-11-14).
 * 기관이 설정 › 기능 사용 › '인용 법령 확인'을 켰을 때만 보인다. 누를 때만 부른다(화면을 열 때마다 부르지 않음).
 */
import { useState } from 'react';
import { callFn, errorMessage } from '../../lib/callables';
import { useOrgFeature } from '../../lib/orgPublic';
import { BusySpinner } from '../common/ui';

interface Cited {
    articleId: string;
    label: string;
}
interface CheckedArticle {
    jo: number;
    branch?: number;
    hang?: number;
    raw: string;
    status: 'ok' | 'missing';
    label?: string;
    text?: string;
    url: string;
    citedIn: Cited[];
}
interface CheckedLaw {
    cited: string;
    found: boolean;
    name?: string;
    kind?: string;
    effective?: string;
    url?: string;
    changedAfterReg?: boolean;
    error?: string;
    articles: CheckedArticle[];
    citedIn: Cited[];
}
interface Result {
    version: string | null;
    approved: string | null;
    citations: number;
    laws: CheckedLaw[];
    truncated: boolean;
}

const joLabel = (a: Pick<CheckedArticle, 'jo' | 'branch' | 'hang'>) => `제${a.jo}조${a.branch ? `의${a.branch}` : ''}${a.hang ? ` 제${a.hang}항` : ''}`;

function CitedLinks({ items }: { items: Cited[] }) {
    if (items.length === 0) return null;
    return (
        <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">
            인용한 곳:{' '}
            {items.map((c, i) => (
                <span key={`${c.articleId}-${i}`}>
                    {i > 0 && ', '}
                    <a className="underline underline-offset-2" href={`#a-${c.articleId}`}>
                        {c.label || '해당 조문'}
                    </a>
                </span>
            ))}
        </p>
    );
}

export function LawPanel({ orgId, regId, date }: { orgId: string; regId: string; date: string }) {
    const enabled = useOrgFeature(orgId, 'lawCheck');
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<Result | null>(null);
    const [error, setError] = useState<string | null>(null);
    if (!enabled) return null;

    async function run() {
        setBusy(true);
        setError(null);
        try {
            setResult(await callFn<unknown, Result>('checkRegulationLaws', { orgId, regId, date }));
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-900 print:hidden" aria-labelledby="law-panel-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h2 id="law-panel-title" className="font-semibold">
                        인용 법령
                    </h2>
                    <p className="text-xs text-surface-500 dark:text-surface-400">이 버전이 인용한 「법령」 제N조를 국가법령정보센터의 현행 법령과 맞춰 봅니다.</p>
                </div>
                <button type="button" className="btn-secondary btn-sm" onClick={() => void run()} disabled={busy}>
                    <BusySpinner on={busy} />{busy ? '법제처에서 확인하는 중…' : result ? '다시 확인' : '인용 법령 확인'}
                </button>
            </div>
            {error && (
                <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">
                    {error}
                </p>
            )}
            {result && (
                <div className="mt-3 space-y-3" role="status">
                    {result.laws.length === 0 ? (
                        <p className="text-sm text-surface-500 dark:text-surface-400">
                            이 버전에서 인용한 법령을 찾지 못했습니다. 「근로기준법」 제50조, 근로기준법 제60조 같은 꼴을 찾습니다.
                        </p>
                    ) : (
                        result.laws.map((law) => (
                            <div key={law.cited} className="rounded-xl border border-surface-200 p-3 dark:border-surface-700">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold">{law.name ?? law.cited}</span>
                                    {law.kind && <span className="badge-neutral">{law.kind}</span>}
                                    {law.effective && <span className="text-xs text-surface-500 dark:text-surface-400">현행 시행 {law.effective}</span>}
                                    {law.changedAfterReg && <span className="badge-warning">규정 승인({result.approved}) 뒤 개정 시행 — 검토 필요</span>}
                                    {!law.found && !law.error && <span className="badge-danger">법제처에서 찾지 못함 — 법령 이름 확인</span>}
                                    {law.url && (
                                        <a className="text-xs font-medium text-primary-700 underline underline-offset-2 dark:text-primary-300" href={law.url} target="_blank" rel="noopener noreferrer">
                                            법령 원문 (새 창)
                                        </a>
                                    )}
                                </div>
                                {law.error && <p className="mt-1 text-sm text-red-700 dark:text-red-300">{law.error}</p>}
                                <CitedLinks items={law.citedIn} />
                                {law.articles.length > 0 && (
                                    <ul className="mt-2 space-y-1.5">
                                        {law.articles.map((a) => (
                                            <li key={`${a.jo}-${a.branch ?? 0}`}>
                                                <details className="rounded-lg bg-surface-50 px-3 py-2 dark:bg-surface-950">
                                                    <summary className="cursor-pointer text-sm">
                                                        <span className="font-medium">{a.status === 'ok' ? (a.label ?? joLabel(a)) : joLabel(a)}</span>
                                                        {a.status === 'missing' && <span className="badge-danger ml-2">현행 법령에 없는 조문</span>}
                                                    </summary>
                                                    {a.text && <p className="mt-2 whitespace-pre-wrap break-keep text-sm leading-relaxed">{a.text}</p>}
                                                    {a.status === 'missing' && (
                                                        <p className="mt-2 text-sm">조문 번호가 바뀌었거나 삭제되었을 수 있습니다. 법령 원문에서 확인해 규정을 고쳐 주세요.</p>
                                                    )}
                                                    <a className="mt-1 inline-block text-xs underline underline-offset-2" href={a.url} target="_blank" rel="noopener noreferrer">
                                                        조문 원문 (새 창)
                                                    </a>
                                                    <CitedLinks items={a.citedIn} />
                                                </details>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        ))
                    )}
                    {result.truncated && <p className="text-xs text-surface-500 dark:text-surface-400">인용이 많아 앞의 일부만 확인했습니다.</p>}
                    <p className="text-xs text-surface-500 dark:text-surface-400">출처: 법제처 국가법령정보센터(현행 법령, 하루 단위로 새로 받음). 법률 판단은 원문과 담당자 검토로 확인하세요.</p>
                </div>
            )}
        </section>
    );
}
