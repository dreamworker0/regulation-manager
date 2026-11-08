/**
 * 초대 코드 입력 보조.
 *
 * 알림톡·메일의 링크는 `https://regulation.socialprism.co.kr?code=XXXXXX`(첫 화면)다.
 * 첫 화면이 코드를 /join?code=로 넘기는데, 로그인하지 않았으면 그 사이에 Google 로그인 팝업을
 * 거친다. 그 과정에서 코드가 사라지지 않도록 가입이 끝날 때까지 sessionStorage에도 보관한다
 * (약관 링크를 새 탭으로 열었다 돌아와도 남는다). 가입에 성공하면 지운다.
 */

const STORAGE_KEY = 'pendingInviteCode';

/** 공백 제거 + 대문자 + 6자 */
export function normalizeInviteCode(raw: string): string {
    return raw.replace(/\s/g, '').toUpperCase().slice(0, 6);
}

export function savePendingInviteCode(code: string) {
    try {
        sessionStorage.setItem(STORAGE_KEY, normalizeInviteCode(code));
    } catch {
        // 저장소를 못 쓰는 환경(사생활 보호 모드 등)이면 URL·라우터 state로만 넘긴다
    }
}

export function readPendingInviteCode(): string {
    try {
        return normalizeInviteCode(sessionStorage.getItem(STORAGE_KEY) ?? '');
    } catch {
        return '';
    }
}

export function clearPendingInviteCode() {
    try {
        sessionStorage.removeItem(STORAGE_KEY);
    } catch {
        // 무시
    }
}

/** 혼동 문자(0/O/1/I) 제외 32자 — functions/src/utils/inviteCode.ts와 같은 알파벳 */
const INVITE_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * 브라우저 암호학적 난수로 초대 코드를 만든다.
 * 시스템 관리자 승인에서 regenerateInviteCode가 시간당 상한(uid당 5회)에 걸렸을 때만 쓰는 대체 경로다
 * (차량운행일지의 수동 승인과 같은 방식). 평소에는 서버가 발급한다.
 */
export function generateInviteCodeLocal(): string {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    let code = '';
    for (const b of bytes) code += INVITE_CODE_ALPHABET[b & 31];
    return code;
}
