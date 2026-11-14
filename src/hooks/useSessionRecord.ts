/**
 * useSessionRecord — 로그인 세션을 접속기록에 남긴다 (차량운행일지에서 이식)
 *
 * IP·접속 환경은 서버(recordSession)가 요청에서 직접 읽는다.
 *
 * - 브라우저 세션(탭)당 1번: 세션 식별자를 sessionStorage에 두고 서버 문서 ID로 쓴다. 성공 표식도 남겨
 *   새로고침·모바일 재부팅 때는 호출 자체를 건너뛴다. 탭을 닫으면 비워져 다음 접속은 새 기록이 된다.
 * - 실패해도 화면을 막지 않는다(사용자가 손쓸 일이 아니다). 일시적 네트워크 오류만 두 번 더 시도한다 —
 *   같은 식별자라 다시 불러도 기록이 늘지 않는다.
 */
import { useEffect, useRef } from 'react';
import { callFn, CallError } from '../lib/callables';
import { useAuth } from './useAuth';

const SESSION_KEY = 'auditSessionId';
/** 기록에 성공한 `uid:sessionId` */
const RECORDED_KEY = 'auditSessionRecorded';

function newSessionId(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function storage<T>(fn: () => T, fallback: T): T {
    try {
        return fn();
    } catch {
        return fallback; // 사파리 개인정보 보호 모드 등 — 기록을 포기하지 않고 매번 새로 남긴다
    }
}

function sessionId(): string {
    return storage(() => {
        const old = sessionStorage.getItem(SESSION_KEY);
        if (old) return old;
        const id = newSessionId();
        sessionStorage.setItem(SESSION_KEY, id);
        return id;
    }, newSessionId());
}

const TRANSIENT = new Set(['unavailable', 'deadline-exceeded', 'internal']);

export function useSessionRecord() {
    const { user, orgId, isSuperAdmin } = useAuth();
    const sentFor = useRef<string | null>(null);

    useEffect(() => {
        // 기관이 정해지기 전에 부르면 서버가 기관을 못 찾아 시스템 기록으로 남는다
        if (!user || (!orgId && !isSuperAdmin)) return;
        if (sentFor.current === user.uid) return;
        sentFor.current = user.uid;

        const id = sessionId();
        const mark = `${user.uid}:${id}`;
        if (storage(() => sessionStorage.getItem(RECORDED_KEY) === mark, false)) return;

        // 정리 함수로 끊지 않는다 — StrictMode 이중 마운트에서 첫 호출이 끊기면 sentFor 때문에 다시 부르지 않는다
        void (async () => {
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    await callFn('recordSession', { sessionId: id });
                    storage(() => sessionStorage.setItem(RECORDED_KEY, mark), undefined);
                    return;
                } catch (e) {
                    const code = e instanceof CallError ? e.code : '';
                    if (!TRANSIENT.has(code)) {
                        console.warn('[접속기록] 남기지 못했습니다', e);
                        return;
                    }
                    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
                }
            }
        })();
    }, [user, orgId, isSuperAdmin]);
}
