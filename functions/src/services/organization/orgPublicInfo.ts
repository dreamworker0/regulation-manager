/**
 * 기관 공개 정보 — 직원(기관 구성원)이 읽는 organizations/{orgId}/public/info 문서의 내용.
 *
 * 기관 문서에는 신청자 이름·연락처·이메일, 고유번호·증빙서류 경로, 자동 확인 결과, 반려·해지 사유가 함께 있다.
 * 예전에는 구성원이면 누구나 이 문서 전체를 읽을 수 있었다(2026-11-14 점검). 직원 화면이 실제로 쓰는 것은
 * 기관 이름, 상태(삭제 여부·누가 삭제했는지), 기능 사용 토글뿐이라 이것만 따로 두고,
 * 기관 문서는 기관관리자·시스템관리자만 읽게 했다(firestore.rules).
 *
 * 이 문서는 서버만 쓴다 — 트리거(syncOrgPublicInfo)가 기관 문서가 바뀔 때마다 맞추고,
 * 처음 한 번은 scripts/backfill-org-public.mjs가 기존 기관 몫을 만든다.
 */
export const ORG_PUBLIC_DOC = "info";

export interface OrgPublicInfo {
    name: string;
    status: string | null;
    deletedBy: string | null;
    features: Record<string, boolean>;
}

/** 기관 문서 → 공개 정보. features는 참/거짓 값만 옮긴다(토글 외의 것이 섞여 나가지 않게) */
export function orgPublicInfo(data: Record<string, unknown>): OrgPublicInfo {
    const features: Record<string, boolean> = {};
    const f = data.features;
    if (f && typeof f === "object" && !Array.isArray(f)) {
        for (const [k, v] of Object.entries(f as Record<string, unknown>)) if (typeof v === "boolean") features[k] = v;
    }
    return {
        name: typeof data.name === "string" ? data.name : "",
        status: typeof data.status === "string" ? data.status : null,
        deletedBy: typeof data.deletedBy === "string" ? data.deletedBy : null,
        features,
    };
}

export const samePublicInfo = (a: OrgPublicInfo, b: OrgPublicInfo) => JSON.stringify(a) === JSON.stringify(b);
