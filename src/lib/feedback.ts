/**
 * 의견 (feedbacks) — 기관 사용자가 쓰고 시스템관리자가 답한다 (차량운행일지에서 이식)
 *
 * 쓰기 모양은 firestore.rules의 feedbacks create 조건과 맞아야 한다(필드 목록·작성자·기관·길이).
 */
import { addDoc, collection, serverTimestamp, type Timestamp } from 'firebase/firestore';
import { db } from './firebase';

export const FEEDBACK_MAX = 5000;

export type FeedbackStatus = 'unread' | 'resolved';

export interface Feedback {
    id: string;
    message: string;
    userName?: string;
    userEmail?: string;
    organizationId?: string | null;
    organizationName?: string;
    authorUid?: string;
    status: FeedbackStatus | 'read';
    reply?: string;
    repliedAt?: Timestamp | null;
    createdAt?: Timestamp | null;
}

/** 레거시 'read'는 처리완료로 본다 (차량운행일지와 같은 기준) */
export function isResolved(f: Pick<Feedback, 'status'>): boolean {
    return f.status === 'resolved' || f.status === 'read';
}

export async function submitFeedback(params: {
    message: string;
    uid: string;
    email: string;
    name: string;
    orgId: string;
    orgName: string;
}) {
    const message = params.message.trim();
    if (!message) throw new Error('내용을 입력하세요.');
    if (message.length > FEEDBACK_MAX) throw new Error(`${FEEDBACK_MAX}자까지 쓸 수 있습니다.`);
    await addDoc(collection(db, 'feedbacks'), {
        message,
        userName: params.name,
        userEmail: params.email,
        organizationId: params.orgId,
        organizationName: params.orgName,
        authorUid: params.uid,
        status: 'unread',
        createdAt: serverTimestamp(),
    });
}
