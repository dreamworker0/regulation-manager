/**
 * Firebase 초기화.
 *
 * - VITE_USE_EMULATOR=true면 Auth·Firestore·Functions 에뮬레이터에 연결한다(로컬 개발·E2E).
 * - VITE_RECAPTCHA_SITE_KEY가 있으면 App Check(reCAPTCHA v3)를 켠다. ocrDocument는 App Check를
 *   강제하므로 운영에서는 이 키가 있어야 서류 OCR이 동작한다.
 * - 오프라인 우선(IndexedDB 캐시)은 쓰지 않는다 — 규정 편집은 온라인 전제다(설계 04 §8).
 */
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';

export const USE_EMULATOR = import.meta.env.VITE_USE_EMULATOR === 'true';

const app = initializeApp({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
});

const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
if (!USE_EMULATOR && siteKey && typeof window !== 'undefined') {
    initializeAppCheck(app, { provider: new ReCaptchaV3Provider(siteKey), isTokenAutoRefreshEnabled: true });
}

export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app, 'asia-northeast3');
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

if (USE_EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
