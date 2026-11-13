/**
 * notifyNewFeedback — 새 의견이 들어오면 Discord로 알린다 (차량운행일지에서 이식)
 *
 * 의견은 로그인 사용자가 화면에서 직접 쓴다(Rules가 작성자·길이를 검사).
 * 한 사람이 연달아 보내 알림 채널을 덮지 않도록 작성자별·전역 일일 상한을 둔다(넘으면 알림만 생략, 의견은 남는다).
 */
import { onDocumentCreated } from "firebase-functions/firestore";
import { sendDiscordAlert } from "../../core/discord";
import { checkRateLimitBySubject } from "../../utils/rateLimit";
import { maskEmail } from "../../utils/mask";

const PER_AUTHOR_DAILY = 10;
const GLOBAL_DAILY = 200;

export const notifyNewFeedback = onDocumentCreated(
    { document: "feedbacks/{feedbackId}", region: "asia-northeast3", memory: "256MiB" },
    async (event) => {
        const data = event.data?.data();
        if (!data) return;
        const author = String(data.authorUid ?? "unknown");
        if (await checkRateLimitBySubject("feedbackAlertAuthor", author, PER_AUTHOR_DAILY, 86400, "closed")) return;
        if (await checkRateLimitBySubject("feedbackAlertGlobal", "__global__", GLOBAL_DAILY, 86400, "closed")) return;

        const message = String(data.message ?? "");
        await sendDiscordAlert({
            title: "💬 새 의견이 접수되었습니다",
            description: message.length > 500 ? `${message.slice(0, 500)}…` : message,
            color: 0x3b82f6,
            fields: [
                { name: "보낸 사람", value: `${String(data.userName ?? "") || "이름 없음"} (${maskEmail(String(data.userEmail ?? ""))})`, inline: true },
                { name: "기관", value: String(data.organizationName ?? "") || "-", inline: true },
            ],
        });
    },
);
