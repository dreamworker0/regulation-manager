/**
 * recordExport — 규정 파일 저장(HWPX·DOCX·TXT·HTML·MD·Google 문서)을 접속기록에 남긴다
 *
 * 파일은 브라우저에서 만들어지므로 서버가 직접 볼 수 없다. 화면이 저장을 시작할 때 이 함수를 부른다
 * (기록에 실패해도 저장은 막지 않는다). 남기는 것은 규정·형식·화면(규정 보기/신구대비)뿐이고 내용은 남기지 않는다.
 *
 * 한계: recordSession과 같다 — 화면을 거치지 않으면 기록되지 않는다. 다만 규정 본문은 Rules가 같은 기관
 * 사용자에게만 읽기를 허용하므로, 기록이 빠지는 경우도 그 기관 안의 사람으로 좁혀진다.
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { getFirestore } from "firebase-admin/firestore";
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { checkRateLimitByUid } from "../../utils/rateLimit";
import { writeAuditEntry } from "../../services/audit/writeAuditEntry";
import { actorOf, canViewSync, requireActiveMember } from "../../regulation/access";
import type { RegulationDoc } from "../../regulation/types";

export const EXPORT_FORMATS = ["hwpx", "docx", "gdoc", "txt", "html", "md"] as const;
export const EXPORT_DATASETS = ["view", "compare"] as const;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

interface Payload {
    orgId?: unknown;
    regId?: unknown;
    format?: unknown;
    dataset?: unknown;
}

export const recordExport = onCall(
    { region: "asia-northeast3", enforceAppCheck: ENFORCE_APP_CHECK },
    async (request: CallableRequest<Payload>) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const uid = request.auth.uid;
        const { orgId, regId, format, dataset } = request.data ?? {};
        if (typeof orgId !== "string" || !ID.test(orgId) || typeof regId !== "string" || !ID.test(regId)) {
            throw new HttpsError("invalid-argument", "규정을 찾을 수 없습니다.");
        }
        if (!EXPORT_FORMATS.includes(format as never) || !EXPORT_DATASETS.includes(dataset as never)) {
            throw new HttpsError("invalid-argument", "저장 형식이 올바르지 않습니다.");
        }
        // 같은 기관 사람만 — 클레임은 서버가 정하므로 위조할 수 없다
        if (request.auth.token.orgId !== orgId) throw new HttpsError("permission-denied", "이 기관의 규정이 아닙니다.");

        await checkRateLimitByUid("recordExport", uid, 120, 3600);
        // 비활성화·강등 직후의 옛 토큰은 믿지 않는다 — 최신 역할로 공개 범위를 본다(2026-11-15)
        const actor = actorOf(request as CallableRequest<unknown>);
        await requireActiveMember(actor, orgId);

        const reg = await getFirestore().doc(`organizations/${orgId}/regulations/${regId}`).get();
        if (!reg.exists) throw new HttpsError("not-found", "규정을 찾을 수 없습니다.");
        if (!canViewSync(actor, orgId, (reg.data() ?? {}) as RegulationDoc)) throw new HttpsError("permission-denied", "공개 범위에 포함되지 않은 규정입니다.");

        await writeAuditEntry({
            docId: `export_${uid}_${regId}_${Date.now()}`,
            organizationId: orgId,
            action: "export",
            targetType: "export",
            targetId: regId,
            targetName: String(reg.get("name") ?? ""),
            actorUid: uid,
            subjectUids: [],
            exportFormat: format as string,
            exportDataset: dataset as string,
            ...(reg.get("practice") === true ? { practice: true } : {}),
        });
        return { success: true };
    },
);
