/**
 * 저장하지 않은 입력이 있는 동안 떠나기 전에 확인한다.
 *  - 새로고침·창 닫기·주소 이동: 브라우저 확인 창(beforeunload)
 *  - 앱 안의 링크(사이드바·위쪽 탭 등): "버리고 이동할까요?" 확인 모달 — 취소하면 이동하지 않는다(2026-11-14)
 *
 * 앱 안 이동은 React Router의 이동 차단(useBlocker)을 쓰지 않는다 — BrowserRouter라 쓸 수 없어서, 문서 전체에
 * 캡처 단계 클릭 처리기를 둔다. 캡처 단계는 React(루트 요소에서 처리)보다 먼저 받으므로, 취소하면 전파를 멈춰
 * Link가 이동하지 못한다. 막지 못하는 것: 브라우저 뒤로 가기, 코드에서 부르는 navigate().
 */
import { useEffect } from 'react';
import { confirmDialog } from '../components/common/ConfirmDialog';

export const LEAVE_MESSAGE = '저장하지 않은 내용을 버리고 이동할까요?';

/** 이 클릭이 확인이 필요한 앱 안 이동인가 — 새 탭·내려받기·다른 사이트·같은 화면 안 이동은 제외 */
export function isInAppNavigation(e: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented' | 'target'>, here: Location | URL): boolean {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return false;
    const url = new URL(a.getAttribute('href')!, here.href);
    if (url.origin !== here.origin) return false; // 다른 사이트는 beforeunload가 맡는다
    return !(url.pathname === here.pathname && url.search === here.search); // 같은 화면의 #이동은 그대로
}

export function useUnsavedWarning(active: boolean) {
    useEffect(() => {
        if (!active) return;
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = ''; // 일부 브라우저는 이 값이 있어야 확인 창을 띄운다
        };
        // 확인 모달은 기다려야 해서 일단 이동을 막고, 확인하면 같은 링크를 다시 눌러(a.click) 원래 처리(Link 이동·메뉴 닫기)를 그대로 태운다
        let replaying = false;
        const onClick = (e: MouseEvent) => {
            if (replaying || !isInAppNavigation(e, window.location)) return;
            const a = (e.target as Element).closest('a[href]') as HTMLAnchorElement;
            e.preventDefault();
            e.stopPropagation();
            void confirmDialog({ title: LEAVE_MESSAGE, confirmLabel: '버리고 이동', danger: true }).then((ok) => {
                if (!ok || !a.isConnected) return;
                replaying = true;
                try {
                    a.click();
                } finally {
                    replaying = false;
                }
            });
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        document.addEventListener('click', onClick, true);
        return () => {
            window.removeEventListener('beforeunload', onBeforeUnload);
            document.removeEventListener('click', onClick, true);
        };
    }, [active]);
}
