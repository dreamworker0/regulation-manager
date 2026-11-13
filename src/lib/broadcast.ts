/**
 * 전체 공지 (broadcasts) — sendBroadcastNotice가 쓰고 기관 사용자 화면이 배너로 보여 준다
 */
import { collection, getDocs, limit, orderBy, query, type Timestamp } from 'firebase/firestore';
import { db } from './firebase';

export const BROADCAST_TITLE_MAX = 100;
export const BROADCAST_MESSAGE_MAX = 1000;
/** 이 기간이 지난 공지는 배너로 띄우지 않는다 */
export const BANNER_DAYS = 30;

export interface Broadcast {
    id: string;
    title: string;
    message: string;
    recipientCount?: number;
    sentAt?: Timestamp | null;
    endedAt?: Timestamp | null;
}

export async function fetchBroadcasts(n: number): Promise<Broadcast[]> {
    const s = await getDocs(query(collection(db, 'broadcasts'), orderBy('sentAt', 'desc'), limit(n)));
    return s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Broadcast, 'id'>) }));
}

/** 배너로 띄울 공지인가 — 내리지 않았고 30일 안에 보낸 것 */
export function isBannerActive(b: Pick<Broadcast, 'endedAt' | 'sentAt'>, now = Date.now()): boolean {
    if (b.endedAt) return false;
    const sent = b.sentAt?.toMillis?.();
    return typeof sent === 'number' && now - sent < BANNER_DAYS * 86_400_000;
}

/** 공지 ID — 24자리 16진수 (서버 패턴 [A-Za-z0-9_-]{8,64}) */
export function newNoticeId(): string {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
