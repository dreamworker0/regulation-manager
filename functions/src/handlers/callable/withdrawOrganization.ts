/**
 * withdrawOrganization — 기관관리자의 서비스 해지 (차량운행일지에서 이식)
 *
 * 차량운행일지는 소속 사용자 문서까지 지웠지만, 여기서는 시스템관리자의 "기관 삭제"와 똑같이
 * 기관 상태만 deleted로 바꾼다(30일 안에 기관 관리 › 삭제된 기관에서 복구 가능, 규정·사용자 그대로).
 * 소속 사용자는 RequireOrg 가드가 "소속 기관이 삭제되었습니다"를 보여 주고 규정 화면을 막는다.
 * 기관명을 그대로 입력해야 처리한다(화면의 확인 입력을 서버에서도 확인).
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { db } from "../../core/firebase";
import { sendDiscordAlert } from "../../core/discord";
import { wrapHandler } from "../../utils/helpers";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { RATE_LIMITS } from "../../utils/constants";
import { parseWithdrawInput } from "../../services/organization/withdraw";
import { actorOf, requireOrgAdmin } from "../../regulation/access";

export const withdrawOrganization = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK },
    wrapHandler("withdrawOrganization", async (request: CallableRequest) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const { uid, token } = request.auth;
        await checkRateLimitByUid("withdrawOrganization", uid, RATE_LIMITS.withdrawOrganization.max, RATE_LIMITS.withdrawOrganization.windowSec);

        const parsed = parseWithdrawInput(request.data);
        if (!parsed.ok) throw new HttpsError("invalid-argument", parsed.error);
        const { organizationId, reason, reasonDetail, confirmName } = parsed.value;
        if (token.role !== "admin" || token.orgId !== organizationId) {
            throw new HttpsError("permission-denied", "이 기관의 기관관리자만 해지할 수 있습니다.");
        }
        // 토큰은 최대 1시간 옛 값이 남는다 — 지금 사용자 문서로도 기관관리자(활성)인지 확인한다(2026-11-14)
        await requireOrgAdmin(actorOf(request), organizationId);

        const ref = db.collection("organizations").doc(organizationId);
        const name = await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists) throw new HttpsError("not-found", "기관을 찾을 수 없습니다.");
            const org = snap.data()!;
            if (org.status !== "approved") throw new HttpsError("failed-precondition", "이미 해지되었거나 승인되지 않은 기관입니다.");
            if (String(org.name ?? "").trim() !== confirmName) throw new HttpsError("invalid-argument", "기관명이 일치하지 않습니다.");
            tx.update(ref, {
                status: "deleted",
                deletedAt: FieldValue.serverTimestamp(),
                deletedBy: "admin",
                withdrawnBy: uid,
                withdrawReason: reason,
                withdrawReasonDetail: reasonDetail,
            });
            return String(org.name ?? "");
        });

        await sendDiscordAlert({
            title: "🚪 기관 서비스 해지",
            description: `${name} 기관이 서비스를 해지했습니다. 30일 안에 기관 관리 › 삭제된 기관에서 복구할 수 있습니다.`,
            color: 0x6b7280,
            fields: [
                { name: "사유", value: reason, inline: true },
                // 직접 적은 상세 사유는 외부 서비스로 보내지 않는다 — 기관 관리 › 삭제된 기관의 사유 배지에 마우스를 올려 본다(2026-12-13)
                ...(reasonDetail ? [{ name: "상세", value: "직접 적은 사유 있음 — 기관 관리에서 확인" }] : []),
            ],
        });
        return { success: true };
    }),
);
