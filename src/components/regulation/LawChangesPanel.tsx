/**
 * 법령 개정 확인 — 기관관리자 대시보드(2026-12-02, 서버 checkLawChanges).
 *
 * 규정마다 가장 최근 확정한 판(시행 예정 판 포함, 2026-12-02)에서 본문에 적힌 「법령」 제N조를 모아, 법제처 현행 조문을 보고 규정 승인일 뒤에 개정·삭제된 곳을
 * 규정별로 보여 준다. AI를 쓰지 않고 법제처에는 법령 이름·조문 번호만 보낸다. 결과는 저장하지 않는다(새로고침하면 사라짐).
 * 상태는 색과 함께 글(배지)로도 구분한다(접근성). 이상 없는 인용은 접어 둔다.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { callFn, errorMessage } from '../../lib/callables';
import { BusySpinner } from '../common/ui';
import type { LawLinkStatus } from '../../../shared/regulation';

const muted = 'text-surface-500 dark:text-surface-400';

interface Place {
    articleId: string;
    label: string;
}
interface LinkItem {
    law: string;
    article: string;
    url: string;
    status: LawLinkStatus;
    changedOn?: string;
    places: Place[];
}
interface Reg {
    regId: string;
    regName: string;
    version: string;
    approved: string;
    effective?: string;
    pending: boolean;
    links: LinkItem[];
}
export interface LawChangesResult {
    date: string;
    regs: Reg[];
    regsChecked: number;
    lawsChecked: number;
    articlesChecked: number;
    partial: boolean;
    counts: Record<LawLinkStatus, number>;
}

/** 상태 배지 — 글로 구분하고 색은 거든다 */
export const STATUS_LABEL: Record<LawLinkStatus, string> = {
    deleted: '조문 삭제됨',
    changed: '승인 뒤 개정됨',
    lawChanged: '법령 개정됨',
    notFound: '찾지 못함',
    unavailable: '확인하지 못함',
    ok: '바뀐 표시 없음',
};
const STATUS_BADGE: Record<LawLinkStatus, string> = {
    deleted: 'badge-danger',
    changed: 'badge-warning',
    lawChanged: 'badge-warning',
    notFound: 'badge-neutral',
    unavailable: 'badge-neutral',
    ok: 'badge-success',
};
const STATUS_HINT: Record<LawLinkStatus, string> = {
    deleted: '법령에서 이 조문이 삭제되었습니다. 다른 조문으로 옮겨졌는지 원문에서 확인하세요.',
    changed: '규정을 승인한 뒤 이 조문이 개정되었습니다. 바뀐 내용이 규정에 영향을 주는지 확인하세요.',
    lawChanged: '조 번호 없이 법령만 적은 인용입니다. 규정 승인 뒤 법령이 개정 시행되었으니 관련 조문을 확인하세요.',
    notFound: '법제처에서 이 법령·조문을 찾지 못했습니다. 법령 이름이 바뀌었거나 폐지되었거나, 조 번호가 틀렸을 수 있습니다.',
    unavailable: '법제처 응답 오류나 한 번에 확인하는 조문 수 제한으로 확인하지 못했습니다. 잠시 뒤 다시 확인하세요.',
    ok: '',
};

const ATTENTION = new Set<LawLinkStatus>(['deleted', 'changed', 'lawChanged']);
const needs = (links: readonly LinkItem[]) => links.filter((l) => ATTENTION.has(l.status)).length;
const unsureOf = (links: readonly LinkItem[]) => links.filter((l) => l.status === 'notFound' || l.status === 'unavailable').length;

function LinkRow({ l, regId }: { l: LinkItem; regId: string }) {
    return (
        <li className="space-y-1 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={STATUS_BADGE[l.status]}>{STATUS_LABEL[l.status]}</span>
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="font-medium text-surface-900 underline-offset-2 hover:underline dark:text-surface-100">
                    「{l.law}」 {l.article}
                    <span className="sr-only">(새 창에서 법령 원문 열기)</span> ↗
                </a>
                {l.changedOn && <span className={`text-xs ${muted}`}>{l.status === 'lawChanged' ? `${l.changedOn} 시행` : `${l.changedOn} 개정`}</span>}
            </div>
            {STATUS_HINT[l.status] && <p className={`text-xs ${muted}`}>{STATUS_HINT[l.status]}</p>}
            {l.places.length > 0 && (
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
                    <span className={muted}>인용한 곳</span>
                    {l.places.map((p) => (
                        <Link
                            key={p.articleId}
                            to={`/app/r/${regId}#a-${p.articleId}`}
                            className="rounded-full bg-primary-100 px-2.5 py-0.5 text-xs font-semibold text-primary-800 underline-offset-2 hover:underline dark:bg-primary-900/50 dark:text-primary-200"
                        >
                            {p.label}
                        </Link>
                    ))}
                </p>
            )}
        </li>
    );
}

export default function LawChangesPanel({ orgId }: { orgId: string }) {
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<LawChangesResult | null>(null);
    const [error, setError] = useState<string | null>(null);

    async function run() {
        setBusy(true);
        setError(null);
        try {
            setResult(await callFn<{ orgId: string }, LawChangesResult>('checkLawChanges', { orgId }));
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setBusy(false);
        }
    }

    const attention = result ? result.counts.deleted + result.counts.changed + result.counts.lawChanged : 0;
    const unsure = result ? result.counts.notFound + result.counts.unavailable : 0;

    return (
        <section aria-labelledby="dash-law" className="rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-[1_1_16rem]">
                    <h2 id="dash-law" className="font-semibold text-surface-900 dark:text-surface-100">
                        법령 개정 확인
                    </h2>
                    <p className={`text-xs ${muted}`}>
                        규정마다 가장 최근 확정한 판(시행 예정 판 포함)에 적힌 「법령」 제N조를 법제처 현행 조문과 맞춰 보고, 규정 승인 뒤 개정·삭제된 곳을 찾습니다. AI를 쓰지 않고 법령 이름과 조문 번호만
                        법제처에 보냅니다.
                    </p>
                </div>
                <button type="button" className="btn-secondary btn-sm" onClick={() => void run()} disabled={busy}>
                    <BusySpinner on={busy} />
                    {busy ? '확인하는 중…' : result ? '다시 확인' : '법령 개정 확인'}
                </button>
            </div>
            {error && (
                <p className="mt-2 text-sm text-red-700 dark:text-red-300" role="alert">
                    {error}
                </p>
            )}
            {result && (
                <div className="mt-3 space-y-3" role="status">
                    <p className="text-sm">
                        {result.date} 기준 · 규정 {result.regsChecked}개, 법령 {result.lawsChecked}개, 조문 {result.articlesChecked}개를 확인했습니다.{' '}
                        {result.regs.length === 0 ? (
                            <span className={muted}>규정 본문에 「법령」 제N조처럼 적은 인용이 없습니다.</span>
                        ) : attention > 0 ? (
                            <span className="font-medium">살펴볼 곳 {attention}곳{unsure ? ` · 확인 못 한 곳 ${unsure}곳` : ''}</span>
                        ) : (
                            <span className={muted}>규정 승인 뒤 바뀐 인용 조문이 없습니다.{unsure ? ` (확인 못 한 곳 ${unsure}곳)` : ''}</span>
                        )}
                    </p>
                    {result.partial && <p className={`text-xs ${muted}`}>인용 조문이 많아 조문 {result.articlesChecked}개까지만 법제처에서 받았습니다. 나머지는 '확인하지 못함'으로 표시합니다.</p>}
                    {result.regs.map((r) => {
                        const issues = r.links.filter((l) => l.status !== 'ok');
                        const fine = r.links.filter((l) => l.status === 'ok');
                        return (
                            <div key={r.regId} className="overflow-hidden rounded-xl border border-surface-200 dark:border-surface-700">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-surface-50 px-4 py-2 dark:bg-surface-800/60">
                                    <Link to={`/app/r/${r.regId}`} className="font-medium text-surface-900 underline-offset-2 hover:underline dark:text-surface-100">
                                        {r.regName}
                                    </Link>
                                    <span className={`text-xs ${muted}`}>
                                        {r.version}
                                        {r.approved ? ` · ${r.approved} 승인` : ''}
                                        {r.pending ? ` · 시행 예정 판 기준${r.effective ? `(${r.effective} 시행)` : ''}` : ''}
                                    </span>
                                    <span className={`ml-auto text-xs ${muted}`}>
                                        {/* 위 요약과 같은 기준 — 찾지 못함·확인 못 함은 '살펴볼 곳'에 넣지 않는다 */}
                                        인용 {r.links.length}곳{needs(r.links) ? ` · 살펴볼 곳 ${needs(r.links)}` : ''}
                                        {unsureOf(r.links) ? ` · 확인 못 한 곳 ${unsureOf(r.links)}` : ''}
                                    </span>
                                </div>
                                {issues.length > 0 && (
                                    <ul className="divide-y divide-surface-100 dark:divide-surface-800">
                                        {issues.map((l) => (
                                            <LinkRow key={`${l.law}|${l.article}`} l={l} regId={r.regId} />
                                        ))}
                                    </ul>
                                )}
                                {fine.length > 0 && (
                                    <details className="border-t border-surface-100 dark:border-surface-800">
                                        <summary className={`cursor-pointer px-4 py-2 text-sm ${muted}`}>바뀐 표시 없는 인용 {fine.length}곳</summary>
                                        <ul className="divide-y divide-surface-100 dark:divide-surface-800">
                                            {fine.map((l) => (
                                                <LinkRow key={`${l.law}|${l.article}`} l={l} regId={r.regId} />
                                            ))}
                                        </ul>
                                    </details>
                                )}
                            </div>
                        );
                    })}
                    <p className={`text-xs ${muted}`}>
                        개정 날짜는 법령 원문의 &lt;개정&gt; 표기(공포일)를 따릅니다. 법령 이름 없이 내용만 적은 조항은 여기 나오지 않으니, 규정마다 [법령 대조] 점검을 함께
                        쓰세요. 검토 참고용이며, 판단은 법령 원문으로 합니다.
                    </p>
                </div>
            )}
        </section>
    );
}
