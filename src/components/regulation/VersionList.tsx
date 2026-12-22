/**
 * 규정 보기의 판 목록(2026-11-16) — 넓은 화면은 왼쪽 칸에 개정이력과 같은 모양의 목록, 좁은 화면은 '판 고르기' 칸 하나.
 * 판마다 오늘 기준 상태(현행·시행 예정·지난 판)를 색과 글·아이콘으로 함께 보인다(색만으로 구분하지 않음).
 */
import type { CommitMeta } from '../../lib/regulationData';
import type { VersionStatus } from '../../lib/versionPick';
import { ICON, Icon } from '../common/icons';

const STATUS: Record<VersionStatus, { label: string; cls: string; icon: string }> = {
    now: { label: '현행', cls: 'badge-success', icon: ICON.checkCircle },
    soon: { label: '시행 예정', cls: 'badge-warning', icon: ICON.clock },
    old: { label: '지난 판', cls: 'badge-neutral', icon: ICON.archiveBox },
};

/** version을 주면 판 번호까지 — 규정 제목 옆 '현행 v1.0'(2026-12-22) */
export function VersionStatusBadge({ status, version }: { status: VersionStatus; version?: string }) {
    const s = STATUS[status];
    return (
        <span className={`${s.cls} whitespace-nowrap`}>
            <Icon d={s.icon} className="h-3.5 w-3.5" />
            {version ? `${s.label} ${version}` : s.label}
        </span>
    );
}

/** 최신 판이 위로 */
const newestFirst = (commits: readonly CommitMeta[]) => [...commits].sort((a, b) => b.sequence - a.sequence);

export function VersionList({
    commits,
    statuses,
    selectedId,
    onPick,
}: {
    commits: readonly CommitMeta[];
    statuses: Map<string, VersionStatus>;
    selectedId: string | null;
    onPick: (id: string) => void;
}) {
    return (
        <nav aria-label="판 목록" className="space-y-1.5">
            <p className="px-1 text-xs font-semibold text-surface-500 dark:text-surface-400">판</p>
            {newestFirst(commits).map((c) => {
                const on = c.id === selectedId;
                return (
                    <button
                        key={c.id}
                        type="button"
                        onClick={() => onPick(c.id)}
                        aria-current={on ? 'true' : undefined}
                        className={`w-full rounded-xl border px-3 py-2 text-left ${on ? 'border-primary-400 bg-primary-50 dark:border-primary-600 dark:bg-primary-900/30' : 'border-surface-200 bg-white hover:border-primary-200 dark:border-surface-700 dark:bg-surface-900 dark:hover:border-primary-800'}`}
                    >
                        <span className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold">{c.version}</span>
                            <VersionStatusBadge status={statuses.get(c.id) ?? 'old'} />
                        </span>
                        <span className="mt-0.5 block text-xs text-surface-500 dark:text-surface-400">
                            시행 {c.effective} · 승인 {c.approved}
                        </span>
                        {c.reason && <span className="mt-0.5 block truncate text-xs text-surface-600 dark:text-surface-300">{c.reason}</span>}
                    </button>
                );
            })}
        </nav>
    );
}

/** 좁은 화면 — 목록을 다 펼치면 본문이 아래로 밀려 칸 하나로 고른다 */
export function VersionSelect({
    commits,
    statuses,
    selectedId,
    onPick,
}: {
    commits: readonly CommitMeta[];
    statuses: Map<string, VersionStatus>;
    selectedId: string | null;
    onPick: (id: string) => void;
}) {
    return (
        <div className="flex items-center gap-2 lg:hidden print:hidden">
            <label htmlFor="view-version" className="shrink-0 text-sm text-surface-600 dark:text-surface-400">
                판
            </label>
            <select id="view-version" className="input py-2" value={selectedId ?? ''} onChange={(e) => onPick(e.target.value)}>
                {selectedId === null && <option value="">판을 고르세요</option>}
                {newestFirst(commits).map((c) => (
                    <option key={c.id} value={c.id}>
                        {c.version} · {STATUS[statuses.get(c.id) ?? 'old'].label} · 시행 {c.effective}
                    </option>
                ))}
            </select>
        </div>
    );
}
