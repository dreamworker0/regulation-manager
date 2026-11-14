/**
 * Google 문서로 열기 — 확정본 DOCX를 사용자의 Google 드라이브에 올리며 Google 문서로 바꾸고 새 탭에서 연다.
 *
 * 만든 뒤 화면이 "열기" 링크를 보여 준다(팝업 차단을 피하려고 자동으로 새 탭을 열지 않는다).
 * 권한: drive.file (이 앱이 만든 파일에만 접근 — 드라이브의 다른 파일은 보지 못한다).
 * 처음 누를 때 같은 Google 계정으로 권한을 한 번 더 묻는다(reauthenticateWithPopup). 받은 토큰은 이 탭에서 50분 쓴다.
 *
 * 운영 준비(운영자): Google Cloud 콘솔에서 ① Drive API 사용 설정 ② OAuth 동의 화면에 drive.file 범위 추가.
 * 준비가 끝나기 전에는 메뉴에 보이지 않게 VITE_GOOGLE_DOCS_EXPORT=true 일 때만 켠다(isGoogleDocsExportEnabled).
 */
import { GoogleAuthProvider, reauthenticateWithPopup } from 'firebase/auth';
import { auth } from './firebase';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DOC_MIME = 'application/vnd.google-apps.document';
const TOKEN_TTL_MS = 50 * 60_000;

export function isGoogleDocsExportEnabled(): boolean {
    return import.meta.env.VITE_GOOGLE_DOCS_EXPORT === 'true';
}

let cached: { uid: string; token: string; until: number } | null = null;

/** 로그아웃하면 드라이브 토큰을 메모리에서 지운다 — uid 확인이 있어 다른 계정은 못 쓰지만 남겨 둘 이유가 없다 */
export function clearDriveToken(): void {
    cached = null;
}

async function driveToken(): Promise<string> {
    const user = auth.currentUser;
    if (!user) throw new Error('로그인이 필요합니다.');
    if (cached && cached.uid === user.uid && cached.until > Date.now()) return cached.token;
    const provider = new GoogleAuthProvider();
    provider.addScope(DRIVE_SCOPE);
    if (user.email) provider.setCustomParameters({ login_hint: user.email });
    let result;
    try {
        result = await reauthenticateWithPopup(user, provider);
    } catch (e) {
        const code = (e as { code?: string }).code ?? '';
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') throw new Error('Google 드라이브 권한 창을 닫아 취소했습니다.');
        if (code === 'auth/popup-blocked') throw new Error('브라우저가 권한 창을 막았습니다. 팝업을 허용한 뒤 다시 눌러 주세요.');
        if (code === 'auth/user-mismatch') throw new Error('지금 로그인한 Google 계정으로 다시 골라 주세요.');
        throw e;
    }
    const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    if (!token) throw new Error('Google 드라이브 권한을 받지 못했습니다.');
    cached = { uid: user.uid, token, until: Date.now() + TOKEN_TTL_MS };
    return token;
}

/** 드라이브 업로드 요청 본문 (multipart/related) — 순수 함수라 테스트한다 */
export function multipartBody(name: string, file: Blob, boundary: string): Blob {
    const meta = JSON.stringify({ name, mimeType: DOC_MIME });
    return new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
        `--${boundary}\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n`,
        file,
        `\r\n--${boundary}--`,
    ]);
}

/**
 * DOCX를 Google 문서로 올리고 그 주소를 돌려준다.
 * 새 탭은 여기서 열지 않는다 — 권한 창과 새 탭을 한 번의 클릭에서 둘 다 열면 둘째가 팝업 차단에 걸린다.
 * 화면이 "열기" 링크를 보여 주고, 사용자가 그 링크를 눌러 연다.
 * 권한 창(reauthenticateWithPopup)이 클릭 직후 열리도록 이 함수의 첫 단계가 권한 요청이다.
 */
export async function uploadAsGoogleDoc(build: () => Promise<{ blob: Blob; name: string }>): Promise<string> {
    const [token, { blob, name }] = await Promise.all([driveToken(), build()]);
    const boundary = `reg-${crypto.randomUUID()}`;
    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: multipartBody(name, blob, boundary),
    });
    if (res.status === 401) cached = null;
    if (!res.ok) {
        const reason = res.status === 403 ? ' (운영자가 Google Drive API를 켜야 할 수 있습니다)' : '';
        throw new Error(`Google 드라이브에 올리지 못했습니다. [${res.status}]${reason}`);
    }
    const { id, webViewLink } = (await res.json()) as { id: string; webViewLink?: string };
    return webViewLink ?? `https://docs.google.com/document/d/${id}/edit`;
}
