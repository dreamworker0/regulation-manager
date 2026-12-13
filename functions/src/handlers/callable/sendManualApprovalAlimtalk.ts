/**
 * sendManualApprovalAlimtalk — 수동 승인 시 알림톡 발송 (Callable Cloud Function)
 *
 * 프론트엔드에서 관리자가 수동 승인 버튼을 누를 때 호출됩니다.
 * 서버 환경변수(ALIMTALK_PROXY_URL/TOKEN)를 사용하여 알림톡을 발송합니다.
 */
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { onCall, type CallableRequest } from "firebase-functions/v2/https";
import { sendApprovalAlimtalk } from "../../services/alimtalk/sendAlimtalk";
import { loadOrgForManualAlimtalk } from "../../services/alimtalk/manualSendHelpers";
import { requireSuperAdmin, requireSuperAdminDoc, wrapHandler } from "../../utils/helpers";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { ALIMTALK_PROXY_TOKEN } from "../../core/params";

export const sendManualApprovalAlimtalk = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK, secrets: [ALIMTALK_PROXY_TOKEN] },
    wrapHandler("sendManualApprovalAlimtalk", async (request: CallableRequest) => {
        requireSuperAdmin(request);
        await requireSuperAdminDoc(request.auth.uid);
        // 수동 발송도 시간당 상한(2026-11-15) — 비용이 드는 외부 발송이라 실수로 반복 눌러도 쏟아지지 않게
        await checkRateLimitByUid("sendManualApprovalAlimtalk", request.auth.uid, 30, 3600);

        const { orgId } = request.data as { orgId: string };
        const { org, phone, name, orgName: centerName } = await loadOrgForManualAlimtalk(orgId);
        const inviteCode = org.inviteCode;

        if (!phone) {
            console.warn(`[ManualApproval] 전화번호 없음: ${centerName} (${orgId})`);
            return { success: false, message: "신청자 전화번호가 없습니다." };
        }

        if (!inviteCode) {
            console.warn(`[ManualApproval] 초대코드 없음: ${centerName} (${orgId})`);
            return { success: false, message: "초대코드가 없습니다." };
        }

        console.log(`[ManualApproval] 알림톡 발송 시작: ${centerName} (${orgId})`);
        const result = await sendApprovalAlimtalk(phone, name, centerName, inviteCode);

        return {
            success: result.success,
            message: result.message,
        };
    }),
);
