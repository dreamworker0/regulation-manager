/**
 * [○○ 저장 ▾] — 기본 형식 버튼 + 다른 형식 메뉴 (규정 보기·신구대비 공용)
 *
 * 각 형식의 run()이 파일을 만들어 내려받는다. Google 문서처럼 주소를 돌려주면 "열기" 링크를 보여 준다
 * (새 탭을 자동으로 열지 않는 이유는 lib/exportGoogleDocs 참고).
 *
 * 메뉴(role="menu")가 아니라 펼침 버튼 + 버튼 목록이다. 메뉴 역할은 화살표 키 이동을 약속하는데
 * 여기서는 Tab으로 오가므로 역할을 쓰지 않는다(2026-11-14 화면 점검).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { errorMessage } from '../../lib/callables';
import { BusySpinner } from '../common/ui';

export interface FormatItem {
    key: string;
    label: string;
    hint: string;
    /** 파일을 만든다. 주소를 돌려주면 "열기" 링크로 보여 준다 */
    run: () => Promise<string | void>;
}

export function FormatMenu({
    items,
    primaryLabel,
    menuLabel,
    disabled,
    onError,
    onSaved,
    alignStartOnPhone,
}: {
    items: FormatItem[];
    primaryLabel: string;
    /** 있으면 [기본 형식 | ▾] 두 버튼 대신 이 이름의 버튼 하나로 목록만 연다(규정 보기 [저장·인쇄 ▾], 2026-11-15) */
    menuLabel?: string;
    disabled?: boolean;
    onError: (message: string) => void;
    /** 파일을 만든 뒤 — 접속기록(recordExport)에 남길 때 쓴다 */
    onSaved?: (key: string) => void;
    /** 휴대폰 폭에서 목록을 버튼 왼쪽 끝에 맞춘다 — 머리 단추 줄이 왼쪽으로 줄바꿈되는 곳(규정집 내려받기, 2026-12-21)에서 화면 밖으로 잘리지 않게 */
    alignStartOnPhone?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [link, setLink] = useState<{ url: string; label: string } | null>(null);
    const box = useRef<HTMLDivElement>(null);
    const toggle = useRef<HTMLButtonElement>(null);
    const listId = useId();

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
        // Esc로 닫으면 메뉴를 연 버튼으로 포커스를 돌린다(키보드 사용자가 자리를 잃지 않게, 2026-11-15)
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            setOpen(false);
            toggle.current?.focus();
        };
        document.addEventListener('mousedown', onDown);
        window.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDown);
            window.removeEventListener('keydown', onKey);
        };
    }, [open]);

    // 동기적으로 run()을 시작해야 권한 팝업이 클릭의 효력 안에서 열린다 — await 앞에 다른 비동기 작업을 두지 않는다
    function run(item: FormatItem) {
        setOpen(false);
        setLink(null);
        setBusy(true);
        item
            .run()
            .then((url) => {
                onSaved?.(item.key);
                if (url) setLink({ url, label: item.label });
            })
            .catch((e) => onError(errorMessage(e)))
            .finally(() => setBusy(false));
    }

    const off = disabled || busy || items.length === 0;
    return (
        <div ref={box} className="relative inline-flex">
            {menuLabel ? (
                <button ref={toggle} type="button" className="btn-secondary" disabled={off} aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
                    <BusySpinner on={busy} />
                    {busy ? '만드는 중…' : menuLabel}
                    <span aria-hidden="true">▾</span>
                </button>
            ) : (
                <>
                    <button type="button" className="btn-secondary rounded-r-none" disabled={off} onClick={() => items[0] && run(items[0])}>
                        <BusySpinner on={busy} />{busy ? '만드는 중…' : primaryLabel}
                    </button>
                    <button
                        ref={toggle}
                        type="button"
                        className="btn-secondary rounded-l-none border-l border-surface-300 px-2.5 dark:border-surface-600"
                        disabled={off}
                        aria-expanded={open}
                        aria-controls={listId}
                        aria-label="다른 형식으로 저장"
                        onClick={() => setOpen(!open)}
                    >
                        ▾
                    </button>
                </>
            )}
            {/* 알림 영역은 처음부터 두고 글만 바꾼다 — 나중에 생긴 영역은 화면 읽기 프로그램이 놓칠 수 있다 */}
            <div role="status" className={link ? 'absolute right-0 top-full z-30 mt-1 flex w-64 items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm dark:border-emerald-800 dark:bg-emerald-900/30' : 'sr-only'}>
                {link && (
                    <>
                        <span className="text-emerald-800 dark:text-emerald-200">{link.label}: 만들었습니다</span>
                        <a href={link.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-700 underline dark:text-emerald-300" onClick={() => setTimeout(() => setLink(null), 0)}>
                            열기
                        </a>
                    </>
                )}
            </div>
            {open && (
                // 너비 18rem — 'Google 문서로 열기'·'인쇄·PDF'가 두 줄로 쪼개지지 않게(2026-11-15, 예전 14rem에서 넘쳤다)
                <ul id={listId} className={`absolute ${alignStartOnPhone ? 'left-0 sm:left-auto sm:right-0' : 'right-0'} top-full z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-surface-200 bg-white py-1 shadow-lg dark:border-surface-700 dark:bg-surface-900`}>
                    {items.map((i) => (
                        <li key={i.key}>
                            <button
                                type="button"
                                className="flex w-full items-baseline justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-surface-50 dark:hover:bg-surface-800"
                                onClick={() => run(i)}
                            >
                                <span className="whitespace-nowrap font-medium text-surface-900 dark:text-surface-100">{i.label}</span>
                                <span className="text-right text-xs text-surface-500 dark:text-surface-400">{i.hint}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
