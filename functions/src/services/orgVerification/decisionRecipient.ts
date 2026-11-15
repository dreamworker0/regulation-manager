/**
 * 수동 승인·반려 메일의 받는 사람·기관명 — 기관 문서를 기준으로 정한다(2026-11-15).
 *
 * 예전에는 화면이 보낸 문자열(받는 주소·기관명·초대 코드)을 그대로 써서, 콜러블을 직접 부르면 아무 주소로나
 * 시스템 메일을 보낼 수 있었다. orgId가 오면 기관 문서에서 읽고, 화면이 보낸 값은 무시한다.
 * orgId가 없는 옛 화면(배포 직후 열려 있던 탭) 호출은 예전처럼 받되, 기관 문서가 있으면 그쪽이 이긴다.
 */
import { getFirestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

export interface DecisionRecipient {
    recipientEmail: string;
    orgName: string;
    applicantName: string;
    inviteCode: string;
}

/** 메일 제목·본문에 들어갈 한 줄 — 줄바꿈을 지운다(머리글 주입·제목 깨짐 방지) */
export const oneLine = (s: unknown) => String(s ?? "").replace(/[\r\n]+/g, " ").trim();

export async function resolveDecisionRecipient(data: Record<string, unknown> | undefined): Promise<DecisionRecipient> {
    const d = data ?? {};
    if (typeof d.orgId === "string" && d.orgId) {
        const snap = await getFirestore().doc(`organizations/${d.orgId}`).get();
        if (!snap.exists) throw new HttpsError("not-found", "기관을 찾을 수 없습니다.");
        const org = snap.data() ?? {};
        return {
            recipientEmail: oneLine(org.applicantEmail),
            orgName: oneLine(org.name),
            applicantName: oneLine(org.applicantName),
            inviteCode: oneLine(org.inviteCode),
        };
    }
    return {
        recipientEmail: oneLine(d.recipientEmail),
        orgName: oneLine(d.orgName),
        applicantName: oneLine(d.applicantName),
        inviteCode: oneLine(d.inviteCode),
    };
}
