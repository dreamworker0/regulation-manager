import type { RegulationMeta } from './regulationData';

/**
 * 이 사람이 규정 본문을 볼 수 있는가 — firestore.rules의 canView, 서버 canViewSync와 같은 기준.
 * 목록·사이드바·전체 검색에서 볼 수 없는 규정을 숨길 때 쓴다(본문은 보안 규칙이 막는다).
 */
/** 남이 만든 연습용 규정 — 목록·사이드바에서 숨긴다(기관관리자도 주소로만 연다) */
export function isOthersPractice(reg: Pick<RegulationMeta, 'practice' | 'practiceOwnerUid'>, uid: string | undefined): boolean {
    return !!reg.practice && reg.practiceOwnerUid !== uid;
}

export function canViewRegulation(reg: Pick<RegulationMeta, 'visibility' | 'viewerUids' | 'editorUids'>, uid: string | undefined, isAdmin: boolean): boolean {
    if (isAdmin || reg.visibility !== 'restricted') return true;
    return !!uid && ((reg.viewerUids ?? []).includes(uid) || (reg.editorUids ?? []).includes(uid));
}
