/**
 * 한 번에 고치기(lib/bulkFixes)로 바뀌는 줄 목록(2026-12-03) — 가져오기 화면과 규정집 나누기가 함께 쓴다.
 * 바뀌기 전은 취소선과 '지금' 글자로, 바뀐 뒤는 '고친 뒤' 글자로 구분한다(색만으로 구분하지 않게).
 */
import type { BulkFixGroup } from '../../lib/bulkFixes';

/** showLines: 줄 번호를 보일지 — 규정집 나누기에서는 규정 안에서 센 번호라 옆의 원문 줄 번호와 헷갈려 숨긴다 */
export function BulkFixChanges({ groups, showLines = true }: { groups: BulkFixGroup[]; showLines?: boolean }) {
    return (
        <ol className="mt-2 max-h-72 space-y-1.5 overflow-y-auto rounded-lg border border-surface-200 bg-white p-2 text-sm dark:border-surface-700 dark:bg-surface-900">
            {groups.flatMap((g) =>
                g.changes.map((c) => (
                    <li key={`${g.kind}-${c.line}`} className={showLines ? 'grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-2' : 'grid grid-cols-1'}>
                        {showLines && <span className="row-span-2 text-xs text-surface-500 dark:text-surface-400">{c.line}행</span>}
                        <span className="truncate text-surface-500 dark:text-surface-400" title={c.before ?? undefined}>
                            <span className="mr-1 text-xs">지금</span>
                            {c.before === null ? '(새 줄을 넣습니다)' : <s>{c.before}</s>}
                        </span>
                        <span className="truncate font-medium" title={c.after}>
                            <span className="mr-1 text-xs font-normal text-surface-500 dark:text-surface-400">고친 뒤</span>
                            {c.after}
                        </span>
                    </li>
                )),
            )}
        </ol>
    );
}
