/**
 * 기관 문서(organizations/{orgId})와 구성원 문서의 화면용 타입·표기 도우미.
 *
 * 필드는 서버(submitOrgApplication·autoVerifyDocument)와 시스템 관리자 심사 화면이 쓰는 것만 둔다.
 */
import type { Timestamp } from 'firebase/firestore';
import type { Role } from '../hooks/useAuth';

export type OrgStatus = 'pending' | 'approved' | 'rejected' | 'deleted';

export interface AiVerifyDetail {
    documentType?: string | null;
    uniqueNumber?: string | null;
    extractedName?: string | null;
    nameMatch?: boolean | null;
    address?: string | null;
    /** 자동 반려된 경우 */
    rejected?: boolean;
    reason?: string;
    /** 같은 고유번호의 기관이 이미 있어 수동 심사로 넘긴 경우 — 그 기관 ID(2026-12-13, 자동 반려하지 않는다) */
    duplicateOfOrgId?: string;
}

export interface Organization {
    id: string;
    name: string;
    status: OrgStatus;
    inviteCode?: string;
    applicantName?: string;
    applicantEmail?: string;
    applicantPhone?: string;
    message?: string;
    uniqueNumber?: string;
    address?: string;
    uniqueNumberImagePath?: string;
    /** 레거시(토큰 URL) — 이식 데이터 호환 */
    uniqueNumberImageUrl?: string;
    aiVerified?: boolean;
    aiVerifyDetail?: AiVerifyDetail | null;
    rejectReason?: string;
    createdAt?: Timestamp | Date | null;
    approvedAt?: Timestamp | Date | null;
    rejectedAt?: Timestamp | Date | null;
}

export interface MemberDoc {
    id: string;
    email?: string;
    name?: string;
    role?: Role;
    organizationId?: string | null;
    status?: 'active' | 'disabled';
}

export interface PreRegistered {
    id: string;
    email: string;
    name: string;
    /** 초대 메일을 마지막으로 보낸 때 — sendStaffInvite가 쓴다(2026-12-21). 화면 표시용 */
    lastInvitedAt?: Date | null;
}

/** 기관에 증빙서류가 있는가 (신규: 경로, 레거시: 토큰 URL) */
export function hasOrgDocument(org: Pick<Organization, 'uniqueNumberImagePath' | 'uniqueNumberImageUrl'>): boolean {
    return !!(org.uniqueNumberImagePath || org.uniqueNumberImageUrl);
}

/** 증빙서류 Storage 경로 — 레거시 토큰 URL이면 경로를 역추출한다 */
export function resolveOrgDocumentPath(org: Pick<Organization, 'uniqueNumberImagePath' | 'uniqueNumberImageUrl'>): string | null {
    if (org.uniqueNumberImagePath) return org.uniqueNumberImagePath;
    const match = org.uniqueNumberImageUrl?.match(/\/o\/([^?#]+)/);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/** 비영리 증빙으로 인정되는 문서 유형인가 (서버 documentScreen과 같은 판정) */
export function isNonProfitDocType(t: string | null | undefined): boolean {
    return t === '고유번호증' || t === '사업자등록증(비영리)';
}

function toDate(v: Timestamp | Date | null | undefined): Date | null {
    if (!v) return null;
    if (v instanceof Date) return v;
    if (typeof (v as Timestamp).toDate === 'function') return (v as Timestamp).toDate();
    return null;
}

/** 'YYYY. M. D. HH:mm' 형식 */
export function formatDateTime(v: Timestamp | Date | null | undefined): string {
    const d = toDate(v);
    if (!d) return '-';
    return d.toLocaleString('ko-KR', {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    });
}

/** 클립보드 복사 — 실패하면 false */
export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
        } catch {
            return false;
        }
    }
}
