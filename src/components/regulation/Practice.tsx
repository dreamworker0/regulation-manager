/**
 * 연습용 규정 화면 조각 — 시작 버튼과 규정 화면 위의 '연습 안내' 상자
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { callFn, errorMessage } from '../../lib/callables';
import { clearPracticeFlags, startPractice, usePracticeFlags } from '../../lib/practice';
import type { CommitMeta, RegulationMeta } from '../../lib/regulationData';
import { confirmDialog } from '../common/ConfirmDialog';
import { BusySpinner } from '../common/ui';

/** [연습용 규정으로 해 보기] — 누구나. 이미 있으면 그 연습용 규정을 연다 */
export function PracticeStartButton({ orgId, className = 'btn-secondary', label = '연습용 규정으로 해 보기' }: { orgId: string; className?: string; label?: string }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();
    return (
        <span className="inline-flex flex-col items-start gap-1">
            <button
                type="button"
                className={className}
                disabled={busy}
                onClick={() => {
                    setBusy(true);
                    setError('');
                    startPractice(orgId)
                        .then((id) => navigate(`/app/r/${id}`))
                        .catch((e) => setError(errorMessage(e)))
                        .finally(() => setBusy(false));
                }}
            >
                <BusySpinner on={busy} />{busy ? '준비하는 중…' : label}
            </button>
            {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
        </span>
    );
}

interface Step {
    done: boolean;
    title: string;
    hint: string;
    to: string;
    go: string;
}

/** 규정 화면 위의 연습 안내 — 단계가 저절로 체크되고, 다음에 할 일을 알려 준다 */
export function PracticeGuide({ orgId, reg, commits }: { orgId: string; reg: RegulationMeta; commits: CommitMeta[] }) {
    const flags = usePracticeFlags(reg.id);
    const navigate = useNavigate();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const base = `/app/r/${reg.id}`;
    const effective = commits[0]?.effective;
    const steps: Step[] = [
        {
            done: reg.draftCount > 0 || commits.length > 0,
            title: '가져오기로 원문 넣기',
            hint: "'예문 넣기'를 누르고 → 기존 초안과 비교하기 → 초안에 반영을 누르세요.",
            to: `${base}/import`,
            go: '가져오기',
        },
        { done: flags.includes('edit'), title: '조문 하나 고쳐 보기', hint: '작업 초안 목록에서 조문을 골라 본문을 고치고 초안 저장을 누르세요.', to: `${base}/edit`, go: '규정 편집' },
        {
            done: commits.length >= 1,
            title: '첫 확정 (제정)',
            hint: "'제정'을 고르고 변경사항 비교하기 → 시행일·사유·근거를 넣고 개정 확정을 누르세요.",
            to: `${base}/commit`,
            go: '검토·확정',
        },
        {
            done: flags.includes('save'),
            title: '규정 보기에서 파일로 저장',
            hint: `규정 보기에서 확정본을 연 뒤(시행일${effective ? `(${effective})` : ''} 전이면 '시행 예정' 판이 보입니다) [저장·인쇄 ▾]에서 HWPX를 고르세요.`,
            to: base,
            go: '규정 보기',
        },
        { done: commits.length >= 2, title: '개정해 보기 (v1.1)', hint: '조문을 하나 더 고친 뒤 검토·확정에서 두 번째로 확정하세요. 시행일은 직전보다 뒤여야 합니다.', to: `${base}/edit`, go: '규정 편집' },
        { done: flags.includes('compare'), title: '신구대비로 비교하기', hint: '현행 v1.0, 개정안 v1.1을 골라 바뀐 곳을 확인하세요.', to: `${base}/compare`, go: '신구대비' },
    ];
    const doneCount = steps.filter((s) => s.done).length;
    const next = steps.find((s) => !s.done);

    async function finish() {
        if (!await confirmDialog({ title: '연습용 규정을 지울까요?', body: '연습한 내용이 모두 사라집니다. 언제든 다시 만들 수 있습니다.', confirmLabel: '지우기', danger: true })) return;
        setBusy(true);
        setError('');
        try {
            await callFn('deleteRegulation', { orgId, regId: reg.id, confirmName: reg.name });
            clearPracticeFlags(reg.id);
            navigate('/app', { replace: true });
        } catch (e) {
            setError(errorMessage(e));
            setBusy(false);
        }
    }

    return (
        <details open className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 print:hidden dark:border-amber-700/60 dark:bg-amber-900/15">
            <summary className="cursor-pointer font-semibold text-amber-900 dark:text-amber-200">
                연습 안내 · {doneCount} / {steps.length} 완료
                <span className="ml-2 text-sm font-normal text-amber-800/80 dark:text-amber-200/70">실제 규정이 아니어서 마음껏 확정해도 됩니다. 30일 뒤 자동으로 지워집니다.</span>
            </summary>
            <ol className="mt-3 grid gap-1.5 sm:grid-cols-2">
                {steps.map((s, i) => (
                    <li key={s.title} className="flex items-center gap-2 text-sm">
                        <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.done ? 'bg-emerald-600 text-white' : 'bg-white text-surface-600 ring-1 ring-amber-300 dark:bg-surface-800 dark:text-surface-300 dark:ring-amber-700/60'}`}
                            aria-label={s.done ? '완료' : `${i + 1}단계`}
                        >
                            {s.done ? '✓' : i + 1}
                        </span>
                        <span className={s.done ? 'text-surface-500 line-through dark:text-surface-400' : 'text-surface-900 dark:text-surface-100'}>{s.title}</span>
                    </li>
                ))}
            </ol>
            {next ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-white p-3 text-sm dark:bg-surface-900">
                    <span className="font-semibold text-amber-900 dark:text-amber-200">지금 할 일</span>
                    <span className="min-w-0 flex-1 text-surface-700 dark:text-surface-300">{next.hint}</span>
                    <Link to={next.to} className="btn-primary btn-sm">
                        {next.go} 열기
                    </Link>
                </div>
            ) : (
                <p className="mt-3 rounded-xl bg-white p-3 text-sm font-medium text-emerald-700 dark:bg-surface-900 dark:text-emerald-300">
                    🎉 모두 해 보셨습니다! 실제 규정도 같은 순서로 하면 됩니다. 실제 규정은 '기준본 이관'으로 처음 등록하세요.
                </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                <Link to="/app/help#editor" className="text-amber-900 underline underline-offset-2 dark:text-amber-200">
                    사용 안내 보기
                </Link>
                <button type="button" className="btn-ghost btn-sm text-red-600 dark:text-red-400" disabled={busy} onClick={() => void finish()}>
                    <BusySpinner on={busy} />{busy ? '지우는 중…' : '연습 끝내기 (연습용 규정 지우기)'}
                </button>
                {error && <span className="text-red-600 dark:text-red-400">{error}</span>}
            </div>
        </details>
    );
}
