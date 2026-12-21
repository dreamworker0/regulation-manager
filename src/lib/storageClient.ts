/**
 * Firebase Storage는 쓰는 화면에서만 불러온다(첫 화면 크기를 키우지 않게) — 의견 첨부 사진·승인 공문이 같이 쓴다(2026-12-21 feedback.ts에서 옮김).
 */
import { app, USE_EMULATOR } from './firebase';

let storageReady: Promise<typeof import('firebase/storage') & { storage: import('firebase/storage').FirebaseStorage }> | null = null;
export function loadStorage() {
    storageReady ??= import('firebase/storage').then((m) => {
        const storage = m.getStorage(app);
        if (USE_EMULATOR) m.connectStorageEmulator(storage, '127.0.0.1', 9199);
        return { ...m, storage };
    });
    return storageReady;
}
