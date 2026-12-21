/**
 * sendStaffInvite — 사전 등록한 직원에게 초대 메일 보내기 (기관관리자·superAdmin, 2026-12-21)
 *
 * 받는 사람은 요청에서 받지 않고 서버가 `organizations/{orgId}/preRegistered/{id}` 문서의 이메일을 쓴다 —
 * 아무 주소로나 보내는 메일 발송기로 쓰이지 않게. 초대 코드·기관명도 기관 문서에서 읽는다.
 * 남용(같은 사람에게 반복·대량 발송)은 관리자별·기관별·받는 주소별 한도로 막는다. 사전 등록 문서는 관리자가 쓸 수 있어
 * 그 안의 횟수는 믿지 않고 `_rateLimits`(서버만 씀)로 센다. 문서의 lastInvitedAt·inviteCount는 화면 표시용이다.
 */
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { wrapCallableHandler } from "../../utils/helpers";
import { checkRateLimitBySubject } from "../../utils/rateLimit";
import { actorOf, requireOrgAdmin } from "../../regulation/access";
import { createGmailTransporter, isGmailConfigured } from "../../core/mailer";
import { GMAIL_APP_PASSWORD } from "../../core/params";
import { maskEmail } from "../../utils/mask";
import { buildStaffInviteMail } from "../../services/organization/staffInviteEmail";

/** 기관 하나가 하루에 보내는 초대 메일 — 큰 기관이 한 번에 사전 등록해도 넉넉하게 */
export const ORG_DAILY_INVITES = 100;
/** 같은 주소로 하루에 — 처음 한 번 + 못 받았다는 말에 다시 보내기 두어 번 */
export const RECIPIENT_DAILY_INVITES = 3;

interface Req {
    organizationId?: unknown;
    preRegisteredId?: unknown;
}

const oneLine = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\r\n]+/g, " ").trim().slice(0, max) : "");

export const sendStaffInvite = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK, secrets: [GMAIL_APP_PASSWORD] },
    wrapCallableHandler<Req, { sentAt: string }>("sendStaffInvite", { rateLimitKey: "sendStaffInvite" }, async (request) => {
        const { organizationId, preRegisteredId } = request.data ?? {};
        if (typeof organizationId !== "string" || !organizationId || typeof preRegisteredId !== "string" || !preRegisteredId) {
            throw new HttpsError("invalid-argument", "organizationId와 preRegisteredId가 필요합니다.");
        }
        const token = request.auth!.token as { role?: unknown; orgId?: unknown };
        const isSuperAdmin = token.role === "superAdmin";
        const isOrgAdmin = token.role === "admin" && token.orgId === organizationId;
        if (!isSuperAdmin && !isOrgAdmin) throw new HttpsError("permission-denied", "해당 기관의 관리자만 초대 메일을 보낼 수 있습니다.");
        // 클레임만 믿지 않는다 — 직원으로 바뀌거나 사용 중지된 직후의 옛 토큰을 막는다
        if (!isSuperAdmin) await requireOrgAdmin(actorOf(request), organizationId);

        const db = getFirestore();
        const orgRef = db.collection("organizations").doc(organizationId);
        const preRef = orgRef.collection("preRegistered").doc(preRegisteredId);
        const [orgSnap, preSnap] = await Promise.all([orgRef.get(), preRef.get()]);
        if (!orgSnap.exists || orgSnap.data()?.status !== "approved") throw new HttpsError("failed-precondition", "승인된 기관만 초대 메일을 보낼 수 있습니다.");
        if (!preSnap.exists) throw new HttpsError("not-found", "사전 등록된 직원을 찾을 수 없습니다. 목록을 새로 고쳐 주세요.");
        const inviteCode = oneLine(orgSnap.data()?.inviteCode, 20);
        const orgName = oneLine(orgSnap.data()?.name, 100);
        const email = oneLine(preSnap.data()?.email, 200).toLowerCase();
        const staffName = oneLine(preSnap.data()?.name, 50) || email;
        if (!inviteCode) throw new HttpsError("failed-precondition", "초대 코드가 없습니다. 초대 코드를 재발급한 뒤 보내 주세요.");
        if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) throw new HttpsError("failed-precondition", "사전 등록된 이메일 주소가 올바르지 않습니다. 등록을 취소하고 다시 등록해 주세요.");

        // 한도는 주소가 확인된 뒤에 센다 — 잘못된 요청이 한도를 깎지 않게
        if (await checkRateLimitBySubject("sendStaffInvite:org", organizationId, ORG_DAILY_INVITES, 86400)) {
            throw new HttpsError("resource-exhausted", `오늘 이 기관에서 보낼 수 있는 초대 메일(${ORG_DAILY_INVITES}통)을 다 보냈습니다. 내일 다시 보내거나 초대 링크를 복사해 전해 주세요.`);
        }
        if (await checkRateLimitBySubject("sendStaffInvite:to", email, RECIPIENT_DAILY_INVITES, 86400)) {
            throw new HttpsError("resource-exhausted", `같은 주소로는 하루 ${RECIPIENT_DAILY_INVITES}번까지 보낼 수 있습니다. 받은편지함의 스팸함도 확인해 보라고 전해 주세요.`);
        }
        if (!isGmailConfigured()) {
            console.error("[sendStaffInvite] GMAIL 설정 없음");
            throw new HttpsError("internal", "이메일 발송 설정이 완료되지 않았습니다.");
        }

        const actorDoc = await db.collection("users").doc(request.auth!.uid).get();
        const inviterName = isSuperAdmin ? undefined : oneLine(actorDoc.data()?.name, 50) || undefined;
        try {
            await createGmailTransporter().sendMail(buildStaffInviteMail(email, staffName, orgName, inviteCode, inviterName));
        } catch (err) {
            console.error("[sendStaffInvite] 발송 실패", (err as Error).message);
            throw new HttpsError("internal", "초대 메일을 보내지 못했습니다. 잠시 뒤 다시 시도하거나 초대 링크를 복사해 전해 주세요.");
        }
        await preRef.set({ lastInvitedAt: FieldValue.serverTimestamp(), inviteCount: FieldValue.increment(1) }, { merge: true });
        console.log("[sendStaffInvite] 보냄", JSON.stringify({ org: organizationId, to: maskEmail(email) }));
        return { sentAt: new Date().toISOString() };
    }),
);
