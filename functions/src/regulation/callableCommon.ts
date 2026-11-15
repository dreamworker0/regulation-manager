/**
 * 규정 callable 공통 — 옵션·한도·행위자 스탬프·입력 검사·편집 권한 문맥(2026-11-15 callables.ts에서 나눔).
 */
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { ENFORCE_APP_CHECK } from "../core/appCheck";
import { actorOf, requireEditor, type Actor } from "./access";
import { getRegulation } from "./store";
import type { ActorStamp, RegulationDoc } from "./types";
import type { OpError } from "../../../shared/regulation";

export const WRITE = { rateLimitKey: "regulationWrite" as const };
// App Check — 다른 callable과 같이 운영에서는 강제한다(에뮬레이터만 끔). 2026-11-14 검토에서 이 파일만 빠져 있었다.
export const OPTS = { memory: "512MiB" as const, timeoutSeconds: 120, enforceAppCheck: ENFORCE_APP_CHECK };

export const stamp = (a: Actor): ActorStamp => ({ uid: a.uid, name: a.name, email: a.email });
/** 연습용 규정의 작업은 접속기록에 '연습'으로 표시한다 */
export const practiceTag = (reg: Pick<RegulationDoc, "practice">) => (reg.practice ? { practice: true } : {});

export function throwOpError(e: OpError): never {
    const code = e.kind === "CONFLICT" ? "aborted" : e.kind === "NOT_ALLOWED" ? "failed-precondition" : "invalid-argument";
    throw new HttpsError(code, e.message, { code: e.code, issues: e.issues ?? [] });
}

/**
 * 연습용 규정은 만든 사람만 보는 '나만의 연습판'이다. 이름·편집자·공개 범위·보관을 바꾸면 다른 직원에게 보이거나
 * 30일 자동 삭제 대상인 채로 실제 규정처럼 쓰일 수 있어 막는다(2026-11-14 검토). 지우기는 deleteRegulation.
 */
export function rejectPractice(reg: Pick<RegulationDoc, "practice"> & { status?: RegulationDoc["status"] }): void {
    // 지우는 중인 규정은 어떤 설정도 바꾸지 않는다(2026-11-15)
    if (reg.status === "deleting") throw new HttpsError("failed-precondition", "삭제 중인 규정입니다. 새로고침해 주세요.");
    if (reg.practice) throw new HttpsError("failed-precondition", "연습용 규정은 이름·편집자·공개 범위·보관을 바꿀 수 없습니다. 연습을 마치면 연습 안내에서 지우세요.");
}

export const str = (v: unknown, name: string): string => {
    if (typeof v !== "string" || !v) throw new HttpsError("invalid-argument", `${name} 값이 필요합니다.`);
    return v;
};

export interface RegTarget {
    orgId: string;
    regId: string;
}
export const target = (data: unknown): RegTarget => {
    const d = (data ?? {}) as Record<string, unknown>;
    return { orgId: str(d.orgId, "orgId"), regId: str(d.regId, "regId") };
};

export async function editorContext(request: CallableRequest<unknown>) {
    const actor = actorOf(request);
    const { orgId, regId } = target(request.data);
    const { ref, reg } = await getRegulation(orgId, regId);
    await requireEditor(actor, orgId, reg);
    return { actor, orgId, regId, ref, reg };
}
