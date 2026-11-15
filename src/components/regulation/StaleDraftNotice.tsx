/**
 * 편집 폼을 연 뒤 다른 화면에서 초안이 바뀌었을 때의 안내 — 내 입력과 최신 초안 비교, 복사·이어서 저장·다시 불러오기.
 * 2026-11-15 EditTab에서 뗐다(동작 그대로).
 */
import { Notice } from '../common/ui';

export function StaleDraftNotice({ mine, latest, onCopy, onKeepMine, onReopen }: { mine: string; latest?: string; onCopy: () => void; onKeepMine: () => void; onReopen: () => void }) {
    return (
        <Notice tone="warning" title="다른 화면에서 초안이 바뀌었습니다">
            <p>이 폼은 이전 초안을 기준으로 열렸습니다. 그대로 저장하면 거부됩니다. 내 입력은 아래 칸에 그대로 있습니다.</p>
            {latest !== undefined && (
                <details className="mt-2">
                    <summary className="cursor-pointer font-medium">최신 내용과 비교</summary>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <div className="diff-del rounded p-2 pl-3">
                            <b>내 입력</b>
                            <p className="whitespace-pre-wrap">{mine}</p>
                        </div>
                        <div className="diff-add rounded p-2 pl-3">
                            <b>최신 초안</b>
                            <p className="whitespace-pre-wrap">{latest}</p>
                        </div>
                    </div>
                </details>
            )}
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                <button type="button" className="font-semibold underline" onClick={onCopy}>
                    내 입력 복사
                </button>
                <button type="button" className="font-semibold underline" onClick={onKeepMine}>
                    내 입력으로 이어서 저장
                </button>
                <button type="button" className="font-semibold underline" onClick={onReopen}>
                    최신 내용 다시 불러오기
                </button>
            </div>
        </Notice>
    );
}
