/**
 * notifyNewFeedback — 새 의견이 들어오면 Discord로 알린다 (차량운행일지에서 이식)
 *
 * 의견은 로그인 사용자가 화면에서 직접 쓴다(Rules가 작성자·길이를 검사).
 * 한 사람이 연달아 보내 알림 채널을 덮지 않도록 작성자별·전역 일일 상한을 둔다(넘으면 알림만 생략, 의견은 남는다).
 */
import { onDocumentCreated } from "firebase-functions/firestore";
import { sendDiscordAlert } from "../../core/discord";
import { checkRateLimitBySubject } from "../../utils/rateLimit";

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

        // 디스코드는 외부 서비스라 의견 본문과 보낸 사람 이름은 보내지 않는다(2026-12-13 보안 점검).
        // 내용은 시스템관리자 › 의견에서 본다. 남이 쓴 본문이 알림에 그대로 뜨면 피싱 링크도 실을 수 있었다.
        await sendDiscordAlert({
            title: "💬 새 의견 1건",
            description: "시스템관리자 › 의견에서 내용을 확인해 주세요.",
            color: 0x3b82f6,
            fields: [
                { name: "기관", value: String(data.organizationName ?? "").slice(0, 100) || "-", inline: true },
                ...(Array.isArray(data.imagePaths) && data.imagePaths.length ? [{ name: "사진", value: `${data.imagePaths.length}장`, inline: true }] : []),
            ],
        });
    },
);
