/**
 * 의견 (feedbacks) — 기관 사용자가 쓰고 시스템관리자가 답한다 (차량운행일지에서 이식)
 *
 * 쓰기 모양은 firestore.rules의 feedbacks create 조건과 맞아야 한다(필드 목록·작성자·기관·길이·사진 경로).
 *
 * 사진(최대 3장): 브라우저에서 긴 변 1600px JPEG로 줄여 Storage feedbacks/{uid}/에 올리고,
 * 의견 문서에는 다운로드 주소가 아니라 저장 경로(imagePaths)만 남긴다. 그래야 규칙이 "본인 폴더의 파일"만
 * 허용할 수 있고(외부 주소를 끼워 넣지 못함), 시스템관리자 화면은 권한을 확인해 주소를 받아 보여 준다.
 * Storage SDK는 사진을 고를 때만 불러온다(다른 화면 번들을 키우지 않게).
 */
import { addDoc, collection, serverTimestamp, type Timestamp } from 'firebase/firestore';
import { app, db, USE_EMULATOR } from './firebase';
import { fitSize } from './orgLogo';

export const FEEDBACK_MAX = 5000;
export const FEEDBACK_IMAGES_MAX = 3;
/** 고르는 원본 상한 — 줄인 뒤에는 2MB 아래로 맞춘다(storage.rules와 같은 상한) */
export const FEEDBACK_IMAGE_PICK_MAX_BYTES = 15 * 1024 * 1024;
export const FEEDBACK_IMAGE_UPLOAD_MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_MAX_SIDE = 1600;

export type FeedbackStatus = 'unread' | 'resolved';

export interface Feedback {
    id: string;
    message: string;
    userName?: string;
    userEmail?: string;
    organizationId?: string | null;
    organizationName?: string;
    authorUid?: string;
    /** Storage 경로 (feedbacks/{authorUid}/...) */
    imagePaths?: string[];
    status: FeedbackStatus | 'read';
    reply?: string;
    repliedAt?: Timestamp | null;
    createdAt?: Timestamp | null;
}

/** 레거시 'read'는 처리완료로 본다 (차량운행일지와 같은 기준) */
export function isResolved(f: Pick<Feedback, 'status'>): boolean {
    return f.status === 'resolved' || f.status === 'read';
}

/** 이 의견의 작성자 폴더에 있는 사진 경로만 — 화면에서 한 번 더 거른다 */
export function safeImagePaths(f: Pick<Feedback, 'imagePaths' | 'authorUid'>): string[] {
    if (!f.authorUid || !Array.isArray(f.imagePaths)) return [];
    const prefix = `feedbacks/${f.authorUid}/`;
    return f.imagePaths.filter((p) => typeof p === 'string' && p.startsWith(prefix) && !p.slice(prefix.length).includes('/')).slice(0, FEEDBACK_IMAGES_MAX);
}

let storageReady: Promise<typeof import('firebase/storage') & { storage: import('firebase/storage').FirebaseStorage }> | null = null;
function loadStorage() {
    storageReady ??= import('firebase/storage').then((m) => {
        const storage = m.getStorage(app);
        if (USE_EMULATOR) m.connectStorageEmulator(storage, '127.0.0.1', 9199);
        return { ...m, storage };
    });
    return storageReady;
}

/** 사진 한 장을 긴 변 1600px JPEG로 줄인다 (2MB를 넘으면 더 줄인다) */
export async function shrinkImage(file: File): Promise<Blob> {
    if (!file.type.startsWith('image/')) throw new Error('사진 파일만 올릴 수 있습니다.');
    if (file.size > FEEDBACK_IMAGE_PICK_MAX_BYTES) throw new Error('15MB 이하 사진을 골라 주세요.');
    const url = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error('사진을 읽지 못했습니다. 다른 파일로 시도해 주세요.'));
            i.src = url;
        });
        for (const [max, quality] of [[IMAGE_MAX_SIDE, 0.82], [1200, 0.75], [900, 0.7]] as const) {
            const { width, height } = fitSize(img.naturalWidth, img.naturalHeight, max);
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#ffffff'; // 투명 PNG가 검게 되지 않게
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
            if (blob && blob.size <= FEEDBACK_IMAGE_UPLOAD_MAX_BYTES) return blob;
        }
        throw new Error('사진이 너무 커서 줄이지 못했습니다. 다른 사진을 골라 주세요.');
    } finally {
        URL.revokeObjectURL(url);
    }
}

export async function submitFeedback(params: {
    message: string;
    uid: string;
    email: string;
    name: string;
    orgId: string;
    orgName: string;
    /** 이미 줄인 사진 (shrinkImage) */
    images?: Blob[];
}) {
    const message = params.message.trim();
    if (!message) throw new Error('내용을 입력하세요.');
    if (message.length > FEEDBACK_MAX) throw new Error(`${FEEDBACK_MAX}자까지 쓸 수 있습니다.`);
    const images = (params.images ?? []).slice(0, FEEDBACK_IMAGES_MAX);
    const imagePaths: string[] = [];
    if (images.length) {
        const s = await loadStorage();
        const stamp = Date.now();
        for (const [i, blob] of images.entries()) {
            const path = `feedbacks/${params.uid}/${stamp}_${i + 1}.jpg`;
            await s.uploadBytes(s.ref(s.storage, path), blob, { contentType: 'image/jpeg' });
            imagePaths.push(path);
        }
    }
    await addDoc(collection(db, 'feedbacks'), {
        message,
        userName: params.name,
        userEmail: params.email,
        organizationId: params.orgId,
        organizationName: params.orgName,
        authorUid: params.uid,
        ...(imagePaths.length ? { imagePaths } : {}),
        status: 'unread',
        createdAt: serverTimestamp(),
    });
}

/** 시스템관리자 화면 — 경로 → 볼 수 있는 주소 (Storage 규칙이 시스템관리자 읽기를 허용). 못 받은 사진은 null */
export async function feedbackImageUrls(paths: string[]): Promise<(string | null)[]> {
    if (!paths.length) return [];
    const s = await loadStorage();
    const got = await Promise.allSettled(paths.map((p) => s.getDownloadURL(s.ref(s.storage, p))));
    return got.map((r) => (r.status === 'fulfilled' ? r.value : null));
}

/** 의견을 지울 때 사진도 지운다 (실패해도 의견 삭제는 진행 — 남은 파일은 운영자가 정리) */
export async function deleteFeedbackImages(paths: string[]): Promise<void> {
    if (!paths.length) return;
    const s = await loadStorage();
    await Promise.allSettled(paths.map((p) => s.deleteObject(s.ref(s.storage, p))));
}
