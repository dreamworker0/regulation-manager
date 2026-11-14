/**
 * 저장하지 않은 입력이 있는 동안 떠나기 전에 확인한다.
 *  - 새로고침·창 닫기·다른 사이트로 이동: 브라우저 확인 창(beforeunload) — 웹페이지가 모달로 바꿀 수 없다
 *  - 앱 안의 이동(링크·사이드바·탭, 브라우저 뒤로/앞으로 가기, 코드의 navigate()): useBlocker로 막고 확인 모달을 띄운다.
 *    취소하면 이동하지 않고 지금 화면과 입력이 그대로 남는다(2026-11-15 — 예전에는 링크 클릭만 가로채 뒤로 가기·navigate()는 막지 못했다).
 *  - 같은 화면 안의 #이동(목차 등)은 막지 않는다.
 * 데이터 라우터(App.tsx의 createBrowserRouter) 안에서만 쓸 수 있다.
 */
import { useEffect, useRef } from 'react';
import { useBlocker, type Location } from 'react-router-dom';
import { confirmDialog } from '../components/common/ConfirmDialog';

export const LEAVE_MESSAGE = '저장하지 않은 내용을 버리고 이동할까요?';

/** 확인이 필요한 이동인가 — 경로나 조건(?…)이 바뀌는 이동만. 같은 화면의 #이동은 제외 */
export function isLeaving(current: Pick<Location, 'pathname' | 'search'>, next: Pick<Location, 'pathname' | 'search'>): boolean {
    return current.pathname !== next.pathname || current.search !== next.search;
}

export function useUnsavedWarning(active: boolean) {
    const blocker = useBlocker(({ currentLocation, nextLocation }) => active && isLeaving(currentLocation, nextLocation));
    const blockerRef = useRef(blocker);
    blockerRef.current = blocker;

    useEffect(() => {
        if (blocker.state !== 'blocked') return;
        let done = false;
        void confirmDialog({ title: LEAVE_MESSAGE, confirmLabel: '버리고 이동', danger: true }).then((ok) => {
            if (done) return;
            const b = blockerRef.current;
            if (b.state !== 'blocked') return;
            if (ok) b.proceed();
            else b.reset();
        });
        return () => {
            done = true;
        };
    }, [blocker.state]);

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
