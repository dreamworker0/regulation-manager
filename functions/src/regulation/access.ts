/**
 * 권한 판정 — 설계 04 D-10.
 *
 * | 역할 | 근거 |
 * |---|---|
 * | 기관관리자 | 클레임 role == 'admin' && orgId 일치 |
 * | 규정 편집자 | 같은 기관 + 활성 사용자 + regulations.editorUids 포함 |
 * | 조회 사용자 | 같은 기관 |
 *
 * 편집자 목록은 클레임이 아니라 규정 문서에 있으므로 매 요청 서버에서 확인한다.
 * 시스템관리자(superAdmin)도 기관 데이터를 **쓸** 수는 없다 — 테넌트 경계를 서버가 지킨다.
 */
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { db } from "../core/firebase";
import type { RegulationDoc } from "./types";

export interface Actor {
    uid: string;
    name: string;
    email: string;
    orgId: string;
    role: string;
}

export function actorOf(request: CallableRequest<unknown>): Actor {
    if (!request.auth) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
    const t = request.auth.token as Record<string, unknown>;
    return {
        uid: request.auth.uid,
        name: typeof t.name === "string" ? t.name : "",
        email: typeof t.email === "string" ? t.email : "",
        orgId: typeof t.orgId === "string" ? t.orgId : "",
        role: typeof t.role === "string" ? t.role : "employee",
    };
}

export function requireOrgMember(actor: Actor, orgId: string): void {
    if (!orgId || actor.orgId !== orgId) {
        throw new HttpsError("permission-denied", "이 기관의 규정에 접근할 권한이 없습니다.");
    }
}

/**
 * 사용자 문서 기준 활성 여부. 비활성화 직후에는 아직 만료되지 않은 ID 토큰에 옛 클레임이 남아 있으므로
 * (최대 1시간) 쓰기 경로는 클레임만 믿지 않고 문서를 다시 확인한다.
 *
 * 확인한 최신 역할·기관을 돌려주고 **actor.role도 그 값으로 바꾼다**(2026-11-15) — 이 뒤의 canViewSync·canEditSync·
 * 관리자 분기가 강등된 전 관리자의 옛 토큰(role: admin)을 믿지 않게. 그래서 역할로 판단하는 코드보다 먼저 부른다.
 */
export async function requireActiveMember(actor: Actor, orgId: string, opts: { admin?: boolean } = {}): Promise<{ role: string; organizationId: string }> {
    const data = (await db.doc(`users/${actor.uid}`).get()).data() ?? {};
    if (data.organizationId !== orgId || data.status === "disabled") {
        throw new HttpsError("permission-denied", "이 기관에서 사용할 수 있는 상태가 아닙니다.");
    }
    const role = typeof data.role === "string" && data.role ? data.role : "employee";
    actor.role = role;
    actor.orgId = orgId;
    // 기관관리자에서 직원으로 바뀐 직후에도 토큰에는 role: admin이 남아 있으므로 문서의 역할도 본다(2026-11-14)
    if (opts.admin && data.role !== "admin") {
        throw new HttpsError("permission-denied", "기관관리자만 할 수 있습니다.");
    }
    // 시스템관리자가 삭제한 기관(30일 복구 대기)은 쓰기를 막는다
    const org = await db.doc(`organizations/${orgId}`).get();
    if (!org.exists || org.get("status") === "deleted") {
        throw new HttpsError("failed-precondition", "삭제된 기관입니다. 운영자에게 문의하세요.");
    }
    return { role, organizationId: orgId };
}

export async function requireOrgAdmin(actor: Actor, orgId: string): Promise<void> {
    requireOrgMember(actor, orgId);
    if (actor.role !== "admin") throw new HttpsError("permission-denied", "기관관리자만 할 수 있습니다.");
    await requireActiveMember(actor, orgId, { admin: true });
}

/** 편집 권한: 기관관리자 또는 이 규정의 편집자(활성 사용자) */
export async function requireEditor(actor: Actor, orgId: string, reg: RegulationDoc): Promise<void> {
    requireOrgMember(actor, orgId);
    if (reg.status === "archived") {
        throw new HttpsError("failed-precondition", "보관된 규정은 수정할 수 없습니다.");
    }
    if (reg.status === "deleting") {
        throw new HttpsError("failed-precondition", "삭제 중인 규정입니다. 새로고침해 주세요.");
    }
    // 폐지(예정)된 규정은 고치지 않는다(2026-11-15) — 폐지 예정이면 관리·설정에서 먼저 폐지를 취소한다
    if (reg.abolition) {
        throw new HttpsError("failed-precondition", "폐지가 정해진 규정은 수정할 수 없습니다. 폐지일 전이면 관리·설정에서 폐지를 취소한 뒤 고치세요.");
    }
    if (actor.role !== "admin" && !(reg.editorUids ?? []).includes(actor.uid)) {
        throw new HttpsError("permission-denied", "이 규정의 편집자로 지정되지 않았습니다.");
    }
    // 편집자 목록에 없으면 기관관리자 자격으로 들어온 것 — 문서의 역할로도 확인한다
    await requireActiveMember(actor, orgId, { admin: !(reg.editorUids ?? []).includes(actor.uid) });
}

/**
 * 본문 열람 권한 — 공개 범위가 전체 직원(기본)이면 같은 기관 누구나,
 * "지정한 직원만"이면 기관관리자·이 규정 편집자·지정 열람자만. firestore.rules의 canView와 같은 기준.
 */
export function canViewSync(actor: Actor, orgId: string, reg: Pick<RegulationDoc, "visibility" | "viewerUids" | "editorUids">): boolean {
    if (actor.orgId !== orgId) return false;
    if (actor.role === "admin" || reg.visibility !== "restricted") return true;
    return (reg.viewerUids ?? []).includes(actor.uid) || (reg.editorUids ?? []).includes(actor.uid);
}

/** 편집 권한 여부만 (예외 없이) — 초안 반환 여부 판단용 */
export function canEditSync(actor: Actor, orgId: string, reg: RegulationDoc): boolean {
    if (actor.orgId !== orgId) return false;
    return actor.role === "admin" || (reg.editorUids ?? []).includes(actor.uid);
}
