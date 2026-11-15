/**
 * 규정 callable — 버전 표시 데이터 (조회 사용자).
 * 2026-11-15 callables.ts에서 나눴다(동작은 그대로). 공통 규칙은 callables.ts 머리 주석 참고.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { wrapCallableHandler } from "../utils/helpers";
import { actorOf, canViewSync, requireActiveMember, requireOrgMember } from "./access";
import { getRegulation, loadHistoryUpTo } from "./store";
import { buildVersionView } from "../../../shared/regulation";
import { WRITE, OPTS, str, type RegTarget, target } from "./callableCommon";

// ───────────────────────── 표시 캐시 (조회 사용자) ─────────────────────────

/**
 * 버전 표시 데이터 — 설계 04 D-6.
 * 지금은 매 호출 계산해서 돌려준다. 캐시(views/{commitId})는 조회량이 늘면 붙인다.
 */
export const getVersionView = onCall(
    OPTS,
    wrapCallableHandler("getVersionView", WRITE, async (request: CallableRequest<RegTarget & { commitId: string }>) => {
        const actor = actorOf(request);
        const { orgId, regId } = target(request.data);
        const commitId = str(request.data.commitId, "commitId");
        requireOrgMember(actor, orgId);
        // 비활성화·강등 직후의 옛 토큰을 믿지 않는다 — 최신 역할로 공개 범위를 판단(2026-11-15)
        await requireActiveMember(actor, orgId);
        const { ref, reg } = await getRegulation(orgId, regId);
        if (reg.status === "deleting") throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
        if (!canViewSync(actor, orgId, reg)) throw new HttpsError("permission-denied", "공개 범위에 포함되지 않은 규정입니다.");
        // 그 확정본까지의 이력만 읽는다(초안·이후 확정본은 읽지 않음)
        const commitSnap = await ref.collection("commits").doc(commitId).get();
        if (!commitSnap.exists || commitSnap.get("status") !== "COMMITTED") throw new HttpsError("not-found", "확정본을 찾을 수 없습니다.");
        const sources = await loadHistoryUpTo(ref, Number(commitSnap.get("sequence")));
        return buildVersionView(sources, commitId);
    }),
);
