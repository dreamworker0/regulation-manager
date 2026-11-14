/**
 * 변경 기록 — 직원 관리·규정 작업을 접속기록(auditLogs)에 남긴다
 *
 * 근거: 「개인정보의 안전성 확보조치 기준」 제16조 — 접속기록의 '수행업무'. 로그인(recordSession)과
 * 같은 컬렉션·보관 규약(at, expiresAt 1년)을 쓴다. 바뀐 **값의 내용**(규정 본문 등)은 남기지 않는다.
 *
 * 기록 실패가 본 작업(규정 확정·권한 변경)을 실패시키지 않게 삼키고 로그만 남긴다.
 */
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { auditExpiresAt, SYSTEM_ORG_ID } from "./writeAuditEntry";
import { log } from "../../utils/helpers";

export interface ChangeEntry {
    organizationId: string;
    action: string;
    actorUid: string;
    subjectUids?: string[];
    /** 대상 이름 스냅숏 — 대상(직원·규정)이 사라져도 무엇이었는지 남긴다 */
    targetName?: string | null;
    regId?: string;
    regTitle?: string | null;
    [extra: string]: unknown;
}

export async function writeChangeEntries(entries: ChangeEntry[]): Promise<void> {
    if (!entries.length) return;
    try {
        const db = getFirestore();
        const batch = db.batch();
        for (const e of entries) {
            const doc: Record<string, unknown> = { subjectUids: [], ...e, at: FieldValue.serverTimestamp(), expiresAt: auditExpiresAt() };
            for (const k of Object.keys(doc)) if (doc[k] === undefined) delete doc[k];
            batch.set(db.collection("auditLogs").doc(), doc);
        }
        await batch.commit();
    } catch (err) {
        log("WARNING", "changeAudit", "변경 기록을 남기지 못했습니다", { actions: entries.map((e) => e.action), error: (err as Error).message });
    }
}

type UserDoc = Record<string, unknown> | undefined;

const millis = (v: unknown): number | null => (v as { toMillis?: () => number } | null)?.toMillis?.() ?? null;

/**
 * 사용자 문서 변경 → 직원 관리 기록.
 *
 * 누가 바꿨는가:
 * - 화면(기관관리자·시스템관리자)은 lastEditedByUid와 lastEditedAt(서버 시각)을 함께 쓴다. 규칙이 이 둘을
 *   본인 uid·요청 시각으로만 허용하므로, lastEditedAt이 이번 쓰기에서 바뀌었으면 lastEditedByUid가 행위자다.
 * - 그렇지 않은데 소속이 없다가 생겼으면 본인의 초대 코드 합류(joinOrganization)다.
 * - 나머지는 서버 처리(계정 삭제 익명화 등) — 'system'.
 */
export function memberChangeEntries(uid: string, before: UserDoc, after: UserDoc): ChangeEntry[] {
    if (!after) return []; // 문서 삭제 — 기관 파기는 따로 기록한다
    const b = before ?? {};
    const orgBefore = (b.organizationId as string) || null;
    const orgAfter = (after.organizationId as string) || null;
    const stamped = millis(after.lastEditedAt) !== null && millis(after.lastEditedAt) !== millis(b.lastEditedAt);
    const actorUid = stamped && typeof after.lastEditedByUid === "string" ? after.lastEditedByUid : !orgBefore && orgAfter ? uid : "system";
    const targetName = String(after.name || after.email || b.name || b.email || "") || null;
    const base = { actorUid, subjectUids: [uid], targetName };
    const out: ChangeEntry[] = [];

    if (orgBefore !== orgAfter) {
        if (orgBefore) out.push({ ...base, organizationId: orgBefore, action: "member.remove" });
        if (orgAfter) out.push({ ...base, organizationId: orgAfter, action: "member.join", roleTo: after.role ?? "employee" });
        return out; // 소속이 바뀐 쓰기의 역할 변화는 합류·제거에 포함된다
    }
    const org = orgAfter ?? SYSTEM_ORG_ID;
    if (!before) return out;
    if ((b.role ?? "employee") !== (after.role ?? "employee")) {
        out.push({ ...base, organizationId: org, action: "member.role", roleFrom: b.role ?? "employee", roleTo: after.role ?? "employee" });
    }
    const disabledBefore = b.status === "disabled";
    const disabledAfter = after.status === "disabled";
    if (disabledBefore !== disabledAfter) out.push({ ...base, organizationId: org, action: disabledAfter ? "member.disable" : "member.enable" });
    if ((b.name ?? "") !== (after.name ?? "") && stamped) out.push({ ...base, organizationId: org, action: "member.rename" });
    return out;
}
