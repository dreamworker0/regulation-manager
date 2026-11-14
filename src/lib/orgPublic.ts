/**
 * 직원용 기관 공개 정보 — organizations/{orgId}/public/info (이름·상태·삭제한 쪽·기능 토글).
 *
 * 기관 문서(organizations/{orgId})에는 신청자 연락처·고유번호 같은 신청 정보가 함께 있어 기관관리자·시스템관리자만
 * 읽는다(2026-11-14 민감 항목 분리). 모든 구성원이 거치는 화면(메뉴의 기관 이름, 삭제 기관 차단, 출력 머리·기능 토글)은
 * 이 문서를 읽는다. 서버 트리거(syncOrgPublicInfo)가 기관 문서와 맞춘다.
 */
import { doc } from 'firebase/firestore';
import { db } from './firebase';

export interface OrgPublicInfo {
    name?: string;
    status?: string | null;
    deletedBy?: string | null;
    features?: Record<string, boolean>;
}

export const orgPublicRef = (orgId: string) => doc(db, 'organizations', orgId, 'public', 'info');
