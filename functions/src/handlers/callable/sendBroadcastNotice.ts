/**
 * sendBroadcastNotice — 전체 공지 (차량운행일지에서 이식)
 *
 * dryRun이면 받을 인원만 세어 돌려준다. 실제 발송은 broadcasts/{noticeId}에 공지를 남기고,
 * 기관 사용자 화면이 가장 최근 공지를 배너로 보여 준다(BroadcastBanner).
 * 차량운행일지는 사용자마다 알림 문서를 만들고 푸시를 보냈지만, 이 서비스에는 알림함·푸시가 없다.
 * noticeId를 화면이 정하므로 같은 공지를 두 번 눌러도 문서 하나로 끝난다.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { db } from "../../core/firebase";
import { requireSuperAdmin, requireSuperAdminDoc, wrapHandler } from "../../utils/helpers";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { RATE_LIMITS } from "../../utils/constants";
import { countRecipients, parseBroadcastInput } from "../../services/superAdmin/broadcast";

export const sendBroadcastNotice = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK },
    wrapHandler("sendBroadcastNotice", async (request: CallableRequest) => {
        requireSuperAdmin(request);
        await requireSuperAdminDoc(request.auth.uid);
        await checkRateLimitByUid("sendBroadcastNotice", request.auth.uid, RATE_LIMITS.sendBroadcastNotice.max, RATE_LIMITS.sendBroadcastNotice.windowSec);

        const parsed = parseBroadcastInput(request.data);
        if (!parsed.ok) throw new HttpsError("invalid-argument", parsed.error);
        const { title, message, noticeId, dryRun } = parsed.value;

        const [orgs, users] = await Promise.all([
            db.collection("organizations").where("status", "==", "approved").select().get(),
            db.collection("users").select("organizationId", "status").get(),
        ]);
        const recipientCount = countRecipients(users.docs.map((d) => d.data()), new Set(orgs.docs.map((d) => d.id)));
        if (dryRun) return { recipientCount };

        const ref = db.collection("broadcasts").doc(noticeId);
        const created = await db.runTransaction(async (tx) => {
            if ((await tx.get(ref)).exists) return false;
            tx.set(ref, {
                title,
                message,
                actorUid: request.auth.uid,
                recipientCount,
                status: "sent",
                sentAt: FieldValue.serverTimestamp(),
                endedAt: null,
            });
            return true;
        });
        if (!created) throw new HttpsError("already-exists", "이미 발송한 공지입니다.");
        return { recipientCount };
    }),
);
