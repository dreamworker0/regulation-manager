/**
 * Firebase 초기화.
 *
 * - VITE_USE_EMULATOR=true면 Auth·Firestore·Functions 에뮬레이터에 연결한다(로컬 개발·E2E). Storage는 쓰는 곳(lib/feedback)에서 연결한다.
 * - VITE_RECAPTCHA_SITE_KEY가 있으면 App Check(reCAPTCHA Enterprise)를 켠다. joinOrganization·ocrDocument 등
 *   기관 관련 함수가 App Check를 강제하므로 운영에서는 이 키가 없으면 직원 합류가 안 된다.
 *   키는 gcloud로 만들고 App Check에 등록했다(배포 안내 docs/DEPLOY.md). 사이트 키는 공개값이다.
 * - 오프라인 우선(IndexedDB 캐시)은 쓰지 않는다 — 규정 편집은 온라인 전제다(설계 04 §8).
 */
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

export const USE_EMULATOR = import.meta.env.VITE_USE_EMULATOR === 'true';

export const app = initializeApp({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
});

const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
if (!USE_EMULATOR && siteKey && typeof window !== 'undefined') {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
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
    // 브라우저 테스트(e2e/)용 로그인 — 에뮬레이터 모드에서만 생긴다. Google 팝업 없이 시드 계정으로 들어간다(2026-11-15)
    (window as unknown as { __e2eSignIn?: (uid: string, email: string) => Promise<unknown> }).__e2eSignIn = async (uid, email) => {
        const { signInWithCredential } = await import('firebase/auth');
        return signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: `google-${uid}`, email, email_verified: true })));
    };
}
