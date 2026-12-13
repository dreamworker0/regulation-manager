/**
 * sendFeedbackReply — 의견에 답변 메일을 보내고 처리완료로 바꾼다 (차량운행일지에서 이식)
 *
 * 차량운행일지는 앱 푸시·앱 내 알림도 보냈지만 이 서비스에는 알림함이 없어 메일만 보낸다.
 * 메일을 먼저 보내고 성공했을 때만 문서를 처리완료로 바꾼다(실패하면 다시 보낼 수 있게).
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { db } from "../../core/firebase";
import { GMAIL_APP_PASSWORD } from "../../core/params";
import { createGmailTransporter, isGmailConfigured, systemMailFrom } from "../../core/mailer";
import { requireSuperAdmin, requireSuperAdminDoc, wrapHandler } from "../../utils/helpers";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { RATE_LIMITS } from "../../utils/constants";
import { maskEmail } from "../../utils/mask";
import { buildFeedbackReplyMail, FEEDBACK_REPLY_MAX } from "../../services/superAdmin/feedbackReplyMail";

/** 답장 자리를 잡은 뒤 이만큼 지나면 멈춘 것으로 보고 다시 잡을 수 있다 */
const REPLY_LOCK_MS = 5 * 60_000;

export const sendFeedbackReply = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK, secrets: [GMAIL_APP_PASSWORD] },
    wrapHandler("sendFeedbackReply", async (request: CallableRequest) => {
        requireSuperAdmin(request);
        await requireSuperAdminDoc(request.auth.uid);
        await checkRateLimitByUid("sendFeedbackReply", request.auth.uid, RATE_LIMITS.sendFeedbackReply.max, RATE_LIMITS.sendFeedbackReply.windowSec);

        const { feedbackId, replyText } = (request.data ?? {}) as { feedbackId?: string; replyText?: string };
        const reply = typeof replyText === "string" ? replyText.trim() : "";
        if (!feedbackId || typeof feedbackId !== "string") throw new HttpsError("invalid-argument", "의견을 고르세요.");
        if (!reply) throw new HttpsError("invalid-argument", "답변 내용을 입력하세요.");
        if (reply.length > FEEDBACK_REPLY_MAX) throw new HttpsError("invalid-argument", `답변은 ${FEEDBACK_REPLY_MAX}자까지 쓸 수 있습니다.`);

        if (!isGmailConfigured()) throw new HttpsError("internal", "이메일 발송 설정이 완료되지 않았습니다.");

        // 답장 자리 잡기(트랜잭션) — 두 화면에서 동시에 [답변 발송]을 눌러도 메일은 한 번만 나간다(2026-11-15).
        // 메일이 실패하면 자리를 풀어 다시 보낼 수 있게 하고, 멈춘 자리는 5분 뒤 다시 잡을 수 있다.
        const ref = db.collection("feedbacks").doc(feedbackId);
        const fb = await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            if (!snap.exists) throw new HttpsError("not-found", "의견을 찾을 수 없습니다.");
            const data = snap.data()!;
            if (data.reply) throw new HttpsError("failed-precondition", "이미 답변을 보낸 의견입니다.");
            const lockAt = (data.replyLockAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
            if (lockAt && Date.now() - lockAt < REPLY_LOCK_MS) throw new HttpsError("aborted", "다른 화면에서 답변을 보내는 중입니다. 잠시 후 새로고침해 보세요.");
            if (!data.userEmail) throw new HttpsError("failed-precondition", "보낸 사람 이메일이 없어 답변할 수 없습니다.");
            tx.update(ref, { replyLockAt: FieldValue.serverTimestamp(), replyLockBy: request.auth!.uid });
            return data;
        });
        const to = String(fb.userEmail ?? "");

        try {
            await createGmailTransporter().sendMail(
                buildFeedbackReplyMail({ to, userName: String(fb.userName ?? ""), original: String(fb.message ?? ""), reply, from: systemMailFrom() }),
            );
        } catch (err) {
            console.error(`의견 답변 메일 실패: to=${maskEmail(to)}`, (err as Error).message);
            await ref.update({ replyLockAt: FieldValue.delete(), replyLockBy: FieldValue.delete() }).catch(() => undefined);
            throw new HttpsError("internal", "답변 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.");
        }

        await ref.update({
            reply,
            repliedAt: FieldValue.serverTimestamp(),
            repliedBy: request.auth.uid,
            status: "resolved",
            replyLockAt: FieldValue.delete(),
            replyLockBy: FieldValue.delete(),
        });
        return { success: true };
    }),
);
