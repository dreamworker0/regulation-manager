/**
 * sendManualRejectionAlimtalk — 기관 신청 반려 시 알림톡 발송 (Callable Cloud Function)
 *
 * 프론트엔드에서 관리자가 반려 버튼을 누를 때, 반려 이메일과 함께 호출됩니다.
 * 서버 환경변수(ALIMTALK_PROXY_URL/TOKEN)를 사용하여 알림톡을 발송합니다.
 */
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { onCall, type CallableRequest } from "firebase-functions/v2/https";
import { sendRejectionAlimtalk } from "../../services/alimtalk/sendAlimtalk";
import { loadOrgForManualAlimtalk } from "../../services/alimtalk/manualSendHelpers";
import { requireSuperAdmin, requireSuperAdminDoc, wrapHandler } from "../../utils/helpers";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { getKSTDateString } from "../../utils/kstDate";
import { ALIMTALK_PROXY_TOKEN } from "../../core/params";

export const sendManualRejectionAlimtalk = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK, secrets: [ALIMTALK_PROXY_TOKEN] },
    wrapHandler("sendManualRejectionAlimtalk", async (request: CallableRequest) => {
        requireSuperAdmin(request);
        await requireSuperAdminDoc(request.auth.uid);
        // 수동 발송도 시간당 상한(2026-11-15) — 비용이 드는 외부 발송이라 실수로 반복 눌러도 쏟아지지 않게
        await checkRateLimitByUid("sendManualRejectionAlimtalk", request.auth.uid, 30, 3600);

        const { orgId, reason } = request.data as { orgId: string; reason?: string };
        const { org, phone, name, orgName } = await loadOrgForManualAlimtalk(orgId);

        if (!phone) {
            console.warn(`[ManualRejection] 전화번호 없음: ${orgName} (${orgId})`);
            return { success: false, message: "신청자 전화번호가 없습니다." };
        }

        // 신청 일자 (createdAt → KST 'YYYY-MM-DD')
        const createdAt = org.createdAt?.toDate ? org.createdAt.toDate() : new Date();
        const applicationDate = getKSTDateString(createdAt);

        console.log(`[ManualRejection] 반려 알림톡 발송 시작: ${orgName} (${orgId})`);
        const result = await sendRejectionAlimtalk(
            phone,
            name,
            orgName,
            applicationDate,
            reason || "자세한 사유는 안내 이메일을 확인해 주세요.",
        );

        return {
            success: result.success,
            message: result.message,
        };
    }),
);
