/**
 * 헬스 체크 — 외부·내부 서비스와 스케줄러 상태 (차량운행일지 ApiHealthPage에서 이식)
 * 화면에 들어오면 바로 점검하고, [다시 점검]으로 다시 돌린다. 판정은 apiHealthCheck 콜러블이 한다.
 * 2026-12-01: 맨 아래에 AI 사용 설정(기능별 Gemini·Claude)을 둔다 — AI 점검 결과를 보고 그 자리에서 바꿀 수 있게.
 */
import { useCallback, useEffect, useState } from 'react';
import { callFn, errorMessage } from '../../lib/callables';
import { Notice, PageHeader, Spinner, BusySpinner } from '../../components/common/ui';
import AiSettingsCard from '../../components/super/AiSettingsCard';

type Status = 'ok' | 'degraded' | 'error' | 'unconfigured';

interface Result {
    name: string;
    displayName: string;
    status: Status;
    latencyMs: number | null;
    error?: string;
}
interface SchedulerResult {
    name: string;
    displayName: string;
    description: string;
    status: Status;
    lastRun: string | null;
}
interface HealthResponse {
    overall: Status;
    external: Result[];
    internal: Result[];
    schedulers: SchedulerResult[];
    checkedAt: string;
}

const LABEL: Record<Status, { dot: string; text: string; badge: string }> = {
    ok: { dot: '🟢', text: '정상', badge: 'badge-success' },
    degraded: { dot: '🟡', text: '주의', badge: 'badge-warning' },
    error: { dot: '🔴', text: '오류', badge: 'badge-danger' },
    unconfigured: { dot: '⚪', text: '미설정', badge: 'badge-neutral' },
};

const SUMMARY: Record<Status, string> = {
    ok: '모든 서비스가 정상입니다',
    degraded: '확인이 필요한 항목이 있습니다',
    error: '오류가 난 서비스가 있습니다',
    unconfigured: '설정되지 않은 서비스가 있습니다',
};

function fmt(iso: string | null) {
    if (!iso) return '기록 없음';
    return new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function ResultCard({ r }: { r: Result }) {
    const l = LABEL[r.status];
    return (
        <li className="rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-900">
            <div className="flex items-center gap-2">
                <span aria-hidden>{l.dot}</span>
                <span className="flex-1 font-medium text-surface-900 dark:text-surface-100">{r.displayName}</span>
                <span className={l.badge}>{l.text}</span>
            </div>
            <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                {r.latencyMs !== null ? `응답 ${r.latencyMs.toLocaleString()}ms` : '점검하지 않음'}
                {r.error && <span className="block break-words text-red-600 dark:text-red-400">{r.error}</span>}
            </p>
        </li>
    );
}

export default function HealthPage() {
    const [data, setData] = useState<HealthResponse | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const run = useCallback(async () => {
        setBusy(true);
        setError('');
        try {
            setData(await callFn<object, HealthResponse>('apiHealthCheck', {}));
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setBusy(false);
        }
    }, []);

    useEffect(() => {
        void run();
    }, [run]);

    return (
        <div>
            <PageHeader
                title="헬스 체크"
                subtitle="서비스가 기대는 외부·내부 서비스와 정기 작업이 제대로 도는지 점검합니다."
                actions={
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run()}>
                        <BusySpinner on={busy} />{busy ? '점검 중…' : '다시 점검'}
                    </button>
                }
            />
            {error && <div className="mb-3"><Notice tone="error" title="점검하지 못했습니다">{error}</Notice></div>}
            {!data ? (
                busy ? <Spinner label="점검 중…" /> : null
            ) : (
                <div className="space-y-6">
                    <div className="flex items-center gap-3 rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-900">
                        <span className="text-2xl" aria-hidden>{LABEL[data.overall].dot}</span>
                        <div>
                            <p className="font-semibold text-surface-900 dark:text-surface-100">{SUMMARY[data.overall]}</p>
                            <p className="text-xs text-surface-500 dark:text-surface-400">{fmt(data.checkedAt)} 점검</p>
                        </div>
                    </div>

                    <section>
                        <h2 className="mb-2 text-sm font-semibold text-surface-700 dark:text-surface-300">외부 서비스</h2>
                        <ul className="grid gap-3 sm:grid-cols-2">{data.external.map((r) => <ResultCard key={r.name} r={r} />)}</ul>
                    </section>
                    <section>
                        <h2 className="mb-2 text-sm font-semibold text-surface-700 dark:text-surface-300">내부 서비스</h2>
                        <ul className="grid gap-3 sm:grid-cols-3">{data.internal.map((r) => <ResultCard key={r.name} r={r} />)}</ul>
                    </section>
                    <section>
                        <h2 className="mb-2 text-sm font-semibold text-surface-700 dark:text-surface-300">정기 작업</h2>
                        <ul className="space-y-2">
                            {data.schedulers.map((s) => {
                                const l = LABEL[s.status];
                                return (
                                    <li key={s.name} className="flex flex-wrap items-center gap-2 rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-900">
                                        <span aria-hidden>{l.dot}</span>
                                        <div className="min-w-0 flex-1">
                                            <p className="font-medium text-surface-900 dark:text-surface-100">{s.displayName}</p>
                                            <p className="text-xs text-surface-500 dark:text-surface-400">{s.description}</p>
                                        </div>
                                        <span className="text-xs text-surface-500 dark:text-surface-400">마지막 실행 {fmt(s.lastRun)}</span>
                                        <span className={l.badge}>{l.text}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                </div>
            )}
            <div className="mt-6">
                <AiSettingsCard />
            </div>
        </div>
    );
}
