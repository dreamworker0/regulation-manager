/**
 * 전체 공지 배너 — 가장 최근 공지를 화면 위쪽에 보여 준다.
 * 차량운행일지는 알림함·푸시로 보냈지만 이 서비스에는 알림함이 없어 배너로 대신한다.
 * [닫기]를 누르면 이 브라우저에서는 그 공지를 다시 띄우지 않는다.
 */
import { useEffect, useState } from 'react';
import { fetchBroadcasts, isBannerActive, type Broadcast } from '../../lib/broadcast';

const KEY = 'dismissedBroadcastId';

function readDismissed(): string | null {
    try {
        return localStorage.getItem(KEY);
    } catch {
        return null;
    }
}

export function BroadcastBanner() {
    const [notice, setNotice] = useState<Broadcast | null>(null);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        let alive = true;
        fetchBroadcasts(1)
            .then(([latest]) => {
                if (alive && latest && isBannerActive(latest) && readDismissed() !== latest.id) setNotice(latest);
            })
            .catch(() => {
                // 공지를 못 읽어도 본 화면은 그대로 쓴다
            });
        return () => {
            alive = false;
        };
    }, []);

    if (!notice) return null;

    const dismiss = () => {
        try {
            localStorage.setItem(KEY, notice.id);
        } catch {
            // 저장소를 못 쓰면 이번 화면에서만 닫는다
        }
        setNotice(null);
    };

    return (
        <div className="mb-4 rounded-2xl border border-primary-200 print:hidden bg-primary-50 px-4 py-3 text-sm dark:border-primary-800 dark:bg-primary-900/20" role="status">
            <div className="flex items-start gap-3">
                <span aria-hidden className="mt-0.5">📢</span>
                <div className="min-w-0 flex-1">
                    <button type="button" className="text-left font-semibold text-primary-800 hover:underline dark:text-primary-200" aria-expanded={open} onClick={() => setOpen(!open)}>
                        {notice.title}
                    </button>
                    {open && <p className="mt-2 whitespace-pre-wrap text-surface-700 dark:text-surface-200">{notice.message}</p>}
                </div>
                <button type="button" className="shrink-0 text-xs font-medium text-primary-700 hover:underline dark:text-primary-300" onClick={dismiss}>
                    공지 닫기
                </button>
            </div>
        </div>
    );
}
