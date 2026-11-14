/**
 * [AI로 초안 쓰기] — 작업 초안이 최신 확정본에서 바뀐 내용을 보고 '개정 사유'·'주요 개정 내용' 초안을 받는다(서버 draftRevisionSummary).
 *
 * 기관이 설정 › 기능 사용 › 'AI 개정 요약 초안'을 켰을 때만 보인다(서버도 같은 값으로 막는다).
 * 받은 글은 저장하지 않고 화면에만 보여 준다. 담당자가 [개정 사유에 넣기]를 눌러야 입력 칸에 들어간다.
 */
import { useState } from 'react';
import { callFn, errorMessage } from '../../lib/callables';
import { useOrgFeature } from '../../lib/orgPublic';
import { confirmDialog } from '../common/ConfirmDialog';
import { BusySpinner } from '../common/ui';

interface Summary {
    reason: string;
    points: string[];
    groups: number;
    omitted: number;
}

/** 입력 칸에 넣을 글 — 사유만, 또는 사유 뒤에 '주요 개정 내용' 목록 */
export function summaryText(s: Pick<Summary, 'reason' | 'points'>, withPoints: boolean): string {
    if (!withPoints || s.points.length === 0) return s.reason;
    return [s.reason, '', '주요 개정 내용', ...s.points.map((p) => `- ${p}`)].filter((l, i) => i > 0 || l).join('\n').trim();
}

/** @param singleLine 한 줄 입력 칸(신구대비의 개정 사유)이면 '주요 개정 내용까지 넣기'를 감춘다 — 줄바꿈이 사라지므로 */
export function AiSummaryButton({ orgId, regId, current, onApply, singleLine = false }: { orgId: string; regId: string; current: string; onApply: (text: string) => void; singleLine?: boolean }) {
    const enabled = useOrgFeature(orgId, 'aiRevisionSummary');
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<Summary | null>(null);
    const [error, setError] = useState<string | null>(null);
    if (!enabled) return null;

    async function run() {
        setBusy(true);
        setError(null);
        try {
            setResult(await callFn<unknown, Summary>('draftRevisionSummary', { orgId, regId }));
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setBusy(false);
        }
    }
    async function apply(withPoints: boolean) {
        if (!result) return;
        if (current.trim() && !await confirmDialog({ title: '지금 적어 둔 개정 사유를 AI 초안으로 바꿀까요?', body: '적어 둔 내용은 사라집니다.', confirmLabel: '바꾸기' })) return;
        onApply(summaryText(result, withPoints));
        setResult(null);
    }

    return (
        <div className="space-y-2">
            <button type="button" className="btn-secondary btn-sm" onClick={() => void run()} disabled={busy}>
                <BusySpinner on={busy} />{busy ? 'AI가 초안을 쓰는 중…' : result ? 'AI로 다시 쓰기' : 'AI로 초안 쓰기'}
            </button>
            {error && <p className="text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
            {result && (
                <div className="rounded-xl border border-primary-200 bg-primary-50/60 p-3 text-sm dark:border-primary-800 dark:bg-primary-900/20" role="status">
                    <p className="text-xs font-semibold text-primary-700 dark:text-primary-300">AI 초안 — 바뀐 조문과 맞는지 꼭 확인하고 고쳐 쓰세요</p>
                    <p className="mt-2 font-medium text-surface-500 dark:text-surface-400">개정 사유</p>
                    <p className="break-keep text-surface-900 dark:text-surface-100">{result.reason || '(없음)'}</p>
                    {result.points.length > 0 && (
                        <>
                            <p className="mt-2 font-medium text-surface-500 dark:text-surface-400">주요 개정 내용</p>
                            <ul className="list-disc space-y-0.5 break-keep pl-5 text-surface-900 dark:text-surface-100">
                                {result.points.map((p, i) => (
                                    <li key={i}>{p}</li>
                                ))}
                            </ul>
                        </>
                    )}
                    {result.omitted > 0 && (
                        <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">바뀐 조문 묶음이 많아 앞의 {result.groups - result.omitted}개만 보고 썼습니다. 나머지 {result.omitted}개는 직접 보태 주세요.</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" className="btn-primary btn-sm" onClick={() => apply(false)} disabled={!result.reason}>
                            개정 사유에 넣기
                        </button>
                        {result.points.length > 0 && !singleLine && (
                            <button type="button" className="btn-secondary btn-sm" onClick={() => apply(true)}>
                                주요 개정 내용까지 넣기
                            </button>
                        )}
                        <button type="button" className="btn-ghost btn-sm" onClick={() => setResult(null)}>
                            닫기
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
