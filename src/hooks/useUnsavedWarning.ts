/**
 * 저장하지 않은 입력이 있으면 새로고침·창 닫기·주소 이동 때 브라우저 확인 창을 띄운다.
 * 앱 안의 메뉴 이동은 막지 못한다 — BrowserRouter라 React Router의 이동 차단(useBlocker)을 쓸 수 없다.
 */
import { useEffect } from 'react';

export function useUnsavedWarning(active: boolean) {
    useEffect(() => {
        if (!active) return;
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = ''; // 일부 브라우저는 이 값이 있어야 확인 창을 띄운다
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [active]);
}
