/**
 * setSuperAdmin — 시스템관리자 지정·해제 (관리자 관리 화면)
 *
 * 차량운행일지는 화면이 users 문서를 직접 고치고 "마지막 1명은 해제 불가" 검사도 화면에만 있었다.
 * 그 검사는 콘솔·스크립트로 우회되므로 여기서는 서버가 판단한다.
 *
 * - 지정: 이메일로 찾은 계정의 role을 superAdmin으로. 대상은 한 번이라도 Google 로그인해 users 문서가 있어야 한다.
 *   기관 소속 계정은 거부한다 — joinOrganization이 시스템관리자의 기관 합류를 막는 것과 같은 이유
 *   (한 계정이 기관 역할과 시스템관리자 역할을 겸하면 둘 중 하나가 덮여 사라진다).
 * - 해제: role을 employee로, 기관 없음. 자기 자신과 마지막 남은 시스템관리자는 해제할 수 없다.
 * Claims는 setCustomClaims 트리거가 맞춘다. 지정은 보안 이벤트라 Discord로 알린다.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { FieldValue } from "firebase-admin/firestore";
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { db } from "../../core/firebase";
import { sendDiscordAlert } from "../../core/discord";
import { requireSuperAdmin, wrapHandler } from "../../utils/helpers";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { RATE_LIMITS } from "../../utils/constants";
import { maskEmail } from "../../utils/mask";

interface Req {
    action: "grant" | "revoke";
    /** grant: 대상 이메일 */
    email?: string;
    /** revoke: 대상 uid */
    uid?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const setSuperAdmin = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK },
    wrapHandler("setSuperAdmin", async (request: CallableRequest) => {
        requireSuperAdmin(request);
        const actorUid = request.auth.uid;
        await checkRateLimitByUid("setSuperAdmin", actorUid, RATE_LIMITS.setSuperAdmin.max, RATE_LIMITS.setSuperAdmin.windowSec);

        const data = (request.data ?? {}) as Req;
        if (data.action === "grant") {
            const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
            if (!EMAIL_PATTERN.test(email)) throw new HttpsError("invalid-argument", "이메일 형식이 올바르지 않습니다.");

            const snap = await db.collection("users").where("email", "==", email).limit(1).get();
            if (snap.empty) {
                throw new HttpsError("not-found", "이 이메일로 로그인한 계정이 없습니다. 먼저 Google 로그인을 한 번 해 달라고 안내해 주세요.");
            }
            const target = snap.docs[0];
            const u = target.data();
            if (u.role === "superAdmin") throw new HttpsError("already-exists", "이미 시스템관리자입니다.");
            if (u.organizationId) {
                throw new HttpsError("failed-precondition", "기관에 소속된 계정은 시스템관리자로 지정할 수 없습니다. 기관에 쓰지 않는 Google 계정을 사용해 주세요.");
            }
            if (u.status === "disabled") throw new HttpsError("failed-precondition", "사용이 중지된 계정입니다.");

            await target.ref.update({
                role: "superAdmin",
                organizationId: null,
                promotedAt: FieldValue.serverTimestamp(),
                promotedBy: actorUid,
                lastEditedByUid: actorUid,
                lastEditedAt: FieldValue.serverTimestamp(),
            });
            await sendDiscordAlert({
                title: "🔐 시스템관리자 지정",
                description: `${maskEmail(email)} 계정이 시스템관리자가 되었습니다.`,
                color: 0xf59e0b,
                fields: [{ name: "지정한 사람", value: maskEmail(String(request.auth.token.email ?? actorUid)) }],
            });
            return { uid: target.id, email, name: (u.name as string) ?? "" };
        }

        if (data.action === "revoke") {
            const uid = typeof data.uid === "string" ? data.uid : "";
            if (!uid) throw new HttpsError("invalid-argument", "해제할 계정을 고르세요.");
            if (uid === actorUid) throw new HttpsError("failed-precondition", "자기 자신은 해제할 수 없습니다. 다른 시스템관리자에게 요청하세요.");

            await db.runTransaction(async (tx) => {
                const ref = db.collection("users").doc(uid);
                const [doc, admins] = await Promise.all([
                    tx.get(ref),
                    tx.get(db.collection("users").where("role", "==", "superAdmin")),
                ]);
                if (!doc.exists || doc.data()?.role !== "superAdmin") {
                    throw new HttpsError("not-found", "시스템관리자가 아닌 계정입니다.");
                }
                if (admins.size <= 1) throw new HttpsError("failed-precondition", "마지막 시스템관리자는 해제할 수 없습니다.");
                tx.update(ref, { role: "employee", organizationId: null, lastEditedByUid: actorUid, lastEditedAt: FieldValue.serverTimestamp() });
            });
            return { uid };
        }

        throw new HttpsError("invalid-argument", "action은 grant 또는 revoke여야 합니다.");
    }),
);
