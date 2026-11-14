/**
 * 확인 모달 — 브라우저 확인 창(window.confirm) 대신 쓴다(2026-11-14 요청: "팝업은 없어야 해").
 *
 *   if (!(await confirmDialog({ title: '이 의견을 삭제할까요?', body: '되돌릴 수 없습니다.', confirmLabel: '삭제', danger: true }))) return;
 *
 * 어디서든 부를 수 있게 모듈 상태에 요청을 두고, 앱 뿌리의 <ConfirmHost />가 그린다(공용 Modal = 브라우저 <dialog>).
 * 확인 → true, 취소·Esc·바깥 클릭 → false. 이미 열려 있는데 또 부르면 앞의 요청은 취소(false)로 끝낸다.
 * 새로고침·창 닫기 때의 경고(beforeunload)는 브라우저만 띄울 수 있어 그대로 남는다.
 */
import { useId, useSyncExternalStore } from 'react';
import { Modal } from './ui';

export interface ConfirmOptions {
    /** 묻는 말 — 무엇을 할지(예: "이 의견을 삭제할까요?") */
    title: string;
    /** 덧붙이는 설명(줄바꿈 유지) */
    body?: string;
    /** 확인 버튼 — 동사로(예: "삭제", "이관"). 기본 "확인" */
    confirmLabel?: string;
    /** 되돌릴 수 없는 일(삭제·제거 등)이면 빨간 버튼 */
    danger?: boolean;
}

interface Pending extends ConfirmOptions {
    resolve: (ok: boolean) => void;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
        pending?.resolve(false);
        pending = { ...opts, resolve };
        emit();
    });
}

function settle(ok: boolean) {
    const p = pending;
    pending = null;
    emit();
    p?.resolve(ok);
}

export function ConfirmHost() {
    const p = useSyncExternalStore(
        (l) => {
            listeners.add(l);
            return () => listeners.delete(l);
        },
        () => pending,
    );
    const id = useId();
    if (!p) return null;
    return (
        // 요청마다 새로 그려 열 때의 포커스·되돌리기를 Modal이 다시 하게 한다
        <Modal key={String(p.title) + (p.body ?? '')} labelledBy={`${id}-t`} onClose={() => settle(false)} className="max-w-md">
            <div className="p-5">
                <h2 id={`${id}-t`} className="text-lg font-semibold text-pretty">
                    {p.title}
                </h2>
                {p.body && <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-surface-600 dark:text-surface-300">{p.body}</p>}
                <div className="mt-5 flex flex-wrap justify-end gap-2">
                    <button type="button" className="btn-ghost" onClick={() => settle(false)}>
                        취소
                    </button>
                    {/* 먼저 확인 버튼에 포커스 — Enter로 바로 진행. 되돌릴 수 없는 일은 취소에 두지 않는다(실수 방지) */}
                    <button type="button" className={p.danger ? 'btn-danger' : 'btn-primary'} onClick={() => settle(true)} autoFocus={!p.danger}>
                        {p.confirmLabel ?? '확인'}
                    </button>
                </div>
            </div>
        </Modal>
    );
}
