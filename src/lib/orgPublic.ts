/**
 * 직원용 기관 공개 정보 — organizations/{orgId}/public/info (이름·상태·삭제한 쪽·기능 토글).
 *
 * 기관 문서(organizations/{orgId})에는 신청자 연락처·고유번호 같은 신청 정보가 함께 있어 기관관리자·시스템관리자만
 * 읽는다(2026-11-14 민감 항목 분리). 모든 구성원이 거치는 화면(메뉴의 기관 이름, 삭제 기관 차단, 출력 머리·기능 토글)은
 * 이 문서를 읽는다. 서버 트리거(syncOrgPublicInfo)가 기관 문서와 맞춘다.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';

export interface OrgPublicInfo {
    name?: string;
    status?: string | null;
    deletedBy?: string | null;
    features?: Record<string, boolean>;
}

export const orgPublicRef = (orgId: string) => doc(db, 'organizations', orgId, 'public', 'info');

/**
 * 공유 구독 — 같은 기관의 public/info에 화면 여러 곳(삭제 기관 차단·메뉴 기관 이름·기능 토글·출력 머리)이 각자
 * onSnapshot을 걸던 것을 기관마다 리스너 하나로 모은다(2026-11-15). 쓰는 화면이 하나도 없으면 구독을 끊는다.
 * 기능 토글을 바꾸면 저장 메뉴(useBranding)에도 바로 반영된다(예전에는 한 번 읽고 말았다).
 */
export interface OrgPublicSnapshot {
    /** 처음 응답을 받았는가 */
    loaded: boolean;
    /** 문서 내용 — 없거나 읽지 못했으면 null */
    info: OrgPublicInfo | null;
}

const LOADING: OrgPublicSnapshot = { loaded: false, info: null };
const NONE: OrgPublicSnapshot = { loaded: true, info: null };

interface Entry {
    snap: OrgPublicSnapshot;
    listeners: Set<() => void>;
    unsub: (() => void) | null;
}
const entries = new Map<string, Entry>();

function subscribe(orgId: string, cb: () => void): () => void {
    let e = entries.get(orgId);
    if (!e) {
        const entry: Entry = { snap: LOADING, listeners: new Set(), unsub: null };
        entries.set(orgId, entry);
        e = entry;
        entry.unsub = onSnapshot(
            orgPublicRef(orgId),
            (s) => {
                entry.snap = { loaded: true, info: s.exists() ? (s.data() as OrgPublicInfo) : null };
                entry.listeners.forEach((f) => f());
            },
            () => {
                entry.snap = NONE;
                entry.listeners.forEach((f) => f());
            },
        );
    }
    e.listeners.add(cb);
    return () => {
        const cur = entries.get(orgId);
        if (!cur) return;
        cur.listeners.delete(cb);
        if (cur.listeners.size === 0) {
            cur.unsub?.();
            entries.delete(orgId);
        }
    };
}

/** 기관 공개 정보(공유 구독). orgId가 없으면 내용 없음으로 바로 끝난다 */
export function useOrgPublic(orgId: string | null): OrgPublicSnapshot {
    // 구독 함수는 기관이 바뀔 때만 새로 만든다 — 렌더마다 바뀌면 React가 매번 끊었다 다시 걸어 구독이 새로 생긴다
    const sub = useCallback((cb: () => void) => (orgId ? subscribe(orgId, cb) : () => undefined), [orgId]);
    const get = useCallback(() => (orgId ? (entries.get(orgId)?.snap ?? LOADING) : NONE), [orgId]);
    return useSyncExternalStore(sub, get, () => LOADING);
}

/** 지금 열려 있는 공유 구독 수 — 시험용 */
export const openOrgPublicSubscriptions = () => entries.size;

/** 기관 기능 토글 하나(설정 › 기능 사용) — 새 기능은 기본 꺼짐이라 `=== true`일 때만 켜진 것으로 본다. 바꾸면 바로 반영된다 */
export function useOrgFeature(orgId: string | null, key: string): boolean {
    return useOrgPublic(orgId).info?.features?.[key] === true;
}
