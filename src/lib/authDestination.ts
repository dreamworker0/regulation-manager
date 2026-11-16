/**
 * 로그인한 사용자가 갈 곳 — 로그인 화면과 첫 화면(소개)이 같은 기준을 쓴다(2026-11-16, LoginPage에서 옮김).
 * 판단 근거는 클레임(orgId·superAdmin)이다(useAuth가 users 문서와 클레임을 맞춘 뒤 loading을 끝낸다).
 */
import { readPendingInviteCode } from './inviteCode';

export interface DestinationInput {
    from: string | null;
    isSuperAdmin: boolean;
    orgId: string | null;
    disabled: boolean;
}

export function pickDestination(opts: DestinationInput): string {
    const { from, isSuperAdmin, orgId, disabled } = opts;
    if (disabled) return '/disabled';
    if (isSuperAdmin) return '/super';
    if (orgId) {
        // 소속 사용자는 이전에 가려던 앱 화면으로 (초대 코드·로그인 화면은 제외)
        if (from && from.startsWith('/app')) return from;
        return '/app';
    }
    if (from && from.startsWith('/join')) return from;
    const pending = readPendingInviteCode();
    return pending ? `/join?code=${encodeURIComponent(pending)}` : '/join';
}

/**
 * 첫 화면(소개)을 건너뛰고 바로 앱으로 보낼까 — 기관 소속·시스템관리자·사용 중지 계정만.
 * 소속 기관이 없는 사람(기관 신청·승인 대기 중)은 첫 화면의 [기관 신청하기]가 필요해 그대로 둔다.
 * 초대 링크(?code=)는 따로 처리하고, ?intro면 로그인했어도 소개를 보여 준다(다른 기관에 보여 줄 때).
 */
export function shouldSkipLanding(opts: { loggedIn: boolean; hasCode: boolean; intro: boolean } & Omit<DestinationInput, 'from'>): boolean {
    if (!opts.loggedIn || opts.hasCode || opts.intro) return false;
    return opts.disabled || opts.isSuperAdmin || !!opts.orgId;
}
