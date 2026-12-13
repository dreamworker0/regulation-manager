/**
 * autoVerifyDocument — 기관 신청 자동 검증 (OCR + AI 분석 + 이메일·알림톡)
 *
 * 차량운행일지에서 이식. Tmap 주소 폴백·지오코딩(lat/lng 저장)은 차량 경로 계산용이라 제거했다 —
 * 주소는 OCR이 읽은 값만 저장한다.
 */
import { onDocumentWritten } from "firebase-functions/firestore";
import { generateAiContent } from "../../core/gemini";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { sendApprovalAlimtalk } from "../../services/alimtalk/sendAlimtalk";
import { sanitizePromptValue } from "../../utils/helpers";
import { generateInviteCode } from "../../utils/inviteCode";
import { GEMINI_API_KEY, GMAIL_APP_PASSWORD, ALIMTALK_PROXY_TOKEN } from "../../core/params";
import {
    downloadFileAsBase64,
    sendApprovalEmailServer, sendRejectionEmail,
} from "../../services/orgVerification/verifyHelpers";
import {
    ScreenResult, isAutoApprovable, normalizeStoredScreen, parseScreenResponse, buildOcrPrompt, SCREEN_AI_CONFIG,
} from "../../services/orgVerification/documentScreen";
import { checkGlobalBudget, checkRateLimitBySubject } from "../../utils/rateLimit";
import { sendDiscordAlert } from "../../core/discord";

/**
 * 아직 심사 대기(pending)이고 판독 결과가 없을 때만 결과를 저장한다(트랜잭션) — 저장했으면 true.
 * 판독하는 사이 시스템관리자가 직접 승인·반려했거나 같은 트리거가 겹쳐 돌았으면 덮어쓰지 않고,
 * 메일·알림톡도 보내지 않는다(2026-11-15).
 */
async function saveIfPending(db: Firestore, orgId: string, data: Record<string, unknown>): Promise<boolean> {
    const ref = db.doc(`organizations/${orgId}`);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const cur = snap.exists ? snap.data() : undefined;
        if (!cur || cur.status !== "pending" || cur.aiVerifyDetail) return false;
        tx.update(ref, data);
        return true;
    });
}

/** 자동 반려 메일 상한 — 같은 주소에 하루 1통, 서비스 전체 하루 20통(2026-12-13 보안 점검) */
export const AUTO_REJECT_MAIL_LIMITS = { perAddressDay: 1, globalDay: 20 } as const;

/**
 * 자동 반려 메일을 보내도 되는가. 신청은 로그인 없이 받고 이메일 주소도 확인하지 않으므로,
 * 남의 주소를 적어 반복 신청하면 서비스 주소로 반려 메일을 계속 보내 메일 계정의 하루 발송 한도를 다 쓸 수 있었다.
 * 한도를 넘으면 반려 처리는 그대로 하고 메일만 생략한다(운영자는 심사 화면에서 본다). 확인 실패도 보내지 않는 쪽.
 */
export async function canSendAutoRejectMail(email: string): Promise<boolean> {
    const to = email.trim().toLowerCase();
    if (await checkRateLimitBySubject("autoRejectMailTo", to, AUTO_REJECT_MAIL_LIMITS.perAddressDay, 86400, "closed")) return false;
    if (await checkGlobalBudget("autoRejectMail", AUTO_REJECT_MAIL_LIMITS.globalDay, 86400)) return false;
    return true;
}

async function sendAutoRejectMail(email: string, orgName: string, reason: string): Promise<void> {
    if (!(await canSendAutoRejectMail(email))) {
        console.warn(`[AutoVerify] 자동 반려 메일 한도 — 메일 생략: ${orgName}`);
        return;
    }
    await sendRejectionEmail(email, orgName, reason);
}

/** 다른 기관(상태 무관)과 겹치지 않는 초대 코드 — regenerateInviteCode와 같은 기준 */
async function uniqueInviteCode(db: Firestore): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = generateInviteCode();
        const dup = await db.collection("organizations").where("inviteCode", "==", candidate).limit(1).get();
        if (dup.empty) return candidate;
    }
    throw new Error("겹치지 않는 초대 코드를 만들지 못했습니다.");
}

// 화이트리스트 자동 승인은 테스트 프로젝트 전용 (ALLOW_TEST_WHITELIST=true).
// 프로덕션은 기본적으로 정식 AI 검증 경로를 타야 하며, 화이트리스트가 승인 절차를
// 우회하는 백도어가 되지 않도록 한다 (2026-07-10 감사 #2).
// defineString 파라미터는 기본값이 있어도 (구버전 firebase-tools에서) 비대화형 배포 시 값을
// 요구해 배포를 막으므로, params 매니페스트를 거치지 않는 런타임 process.env로 직접 읽는다.
// 프로덕션은 .env에 미지정 → undefined → 비활성. 테스트 프로젝트만 .env에 "true"로 지정.

// ── 화이트리스트 / 블랙리스트 상수 ──

const WHITELIST = [
    { name: "소셜프리즘", uniqueNumber: "614-04-75763" },
];

const BLOCKED_CATEGORIES = [
    { category: "종교단체", keywords: ["교회", "사찰", "성당", "수도원", "선교"] },
    { category: "학교", keywords: ["학교", "초등학교", "중학교", "고등학교", "대학교", "유치원", "어린이집"] },
    { category: "병원", keywords: ["병원", "의원", "한의원", "치과", "클리닉"] },
];

// OCR 프롬프트·문서 유형 판정은 services/orgVerification/documentScreen.ts가 단일 원본이다
// (접수 프리스크린과 동일 규칙을 써야 "접수는 됐는데 트리거가 거절"하는 모순이 생기지 않는다).

/**
 * Firestore Trigger — organization 문서에 uniqueNumberImageUrl이 추가되거나 문서가 생성될 때 자동 OCR 실행
 */
export const autoVerifyDocument = onDocumentWritten(
    {
        document: "organizations/{orgId}",
        region: "asia-northeast3",
        timeoutSeconds: 120,
        memory: "512MiB",
        secrets: [GEMINI_API_KEY, GMAIL_APP_PASSWORD, ALIMTALK_PROXY_TOKEN],
    },
    async (event) => {
        const before = event.data?.before?.data();
        const after = event.data?.after?.data();
        const orgId = event.params.orgId;

        // 문서 삭제된 경우 중단
        if (!after) return;
        
        // 이미지가 존재하지 않으면 중단. 신규 문서는 경로(uniqueNumberImagePath),
        // 레거시 문서는 토큰 URL(uniqueNumberImageUrl)을 쓴다. (2026-07-18 보안 재검증 P0-3)
        const imagePath = (after.uniqueNumberImagePath || after.uniqueNumberImageUrl) as string | undefined;
        if (!imagePath) return;

        // 문서가 변경(update)된 경우라면 이미지가 새로 등록(또는 변경)된 건지 확인
        const beforePath = before ? (before.uniqueNumberImagePath || before.uniqueNumberImageUrl) : undefined;
        if (before && beforePath === imagePath) return;
        if (after.aiVerifyDetail) return;

        // 사용자 입력 기관명은 프롬프트에 보간되므로 위생 처리한다 (따옴표·개행 제거 + 60자 절단).
        // 화이트/블랙리스트 매칭·사업자번호 보정에도 동일하게 위생값을 사용한다.
        const orgName = sanitizePromptValue(after.name, 60);
        const applicantEmail = after.applicantEmail as string | undefined;
        const applicantName = after.applicantName as string | undefined;
        const applicantPhone = after.applicantPhone as string | undefined;

        // ── 화이트리스트 예외 처리 (테스트용) ──
        const whitelistMatch = process.env.ALLOW_TEST_WHITELIST === "true"
            ? WHITELIST.find((w) => orgName.includes(w.name))
            : undefined;
        if (whitelistMatch) {
            console.log(`[AutoVerify] ✅ 화이트리스트 기관 감지: ${orgName} (${orgId})`);
            const db = getFirestore();
            const inviteCode = await uniqueInviteCode(db);
            const saved = await saveIfPending(db, orgId, {
                aiVerified: true,
                aiVerifyDetail: {
                    documentType: "고유번호증",
                    uniqueNumber: whitelistMatch.uniqueNumber,
                    extractedName: orgName,
                    nameMatch: true,
                    address: null,
                    bizScore: 100,
                    whitelisted: true,
                },
                uniqueNumber: whitelistMatch.uniqueNumber,
                status: "approved",
                approvedAt: new Date(),
                inviteCode,
            });
            if (!saved) {
                console.log(`[AutoVerify] 이미 처리된 신청이라 건너뜀: ${orgId}`);
                return;
            }

            // 초대코드는 재사용 가능한 민감정보이므로 로그에는 마스킹하여 남긴다
            console.log(`[AutoVerify] 화이트리스트 자동 승인: ${orgName} (${orgId}), 초대코드: ${inviteCode.slice(0, 2)}****`);

            if (applicantEmail) {
                await sendApprovalEmailServer(applicantEmail, orgName, inviteCode, applicantName);
            }
            if (applicantPhone) {
                await sendApprovalAlimtalk(applicantPhone, applicantName || orgName, orgName, inviteCode);
            }
            return;
        }

        // ── 종교단체·학교·병원 자동 거절 ──
        const blockedMatch = BLOCKED_CATEGORIES.find((cat) =>
            cat.keywords.some((kw) => orgName.includes(kw))
        );
        if (blockedMatch) {
            const reason = `${blockedMatch.category}는 현재 서비스 대상이 아닙니다.`;
            console.log(`[AutoVerify] 🚫 ${blockedMatch.category} 감지 → 자동 거절: ${orgName} (${orgId})`);
            const db = getFirestore();
            const saved = await saveIfPending(db, orgId, {
                aiVerified: false,
                aiVerifyDetail: { rejected: true, reason },
                status: "rejected",
                rejectedAt: new Date(),
            });

            if (saved && applicantEmail) {
                await sendAutoRejectMail(applicantEmail, orgName, reason);
            }
            return;
        }

        console.log(`[AutoVerify] 기관 ${orgName} (${orgId}) AI 분석 시작`);

        try {

            // 접수 단계(submitOrgApplication)에서 이미 판별했으면 그 결과를 그대로 쓴다.
            // 같은 서류를 두 번 판별할 이유가 없다 — Gemini 호출은 신청 1건당 1회로 유지한다.
            const stored = normalizeStoredScreen(after.ocrPrescreen);
            let result: ScreenResult;

            if (stored) {
                result = stored;
                console.log(`[AutoVerify] 접수 단계 판별 결과 재사용: ${result.documentType} (${orgId})`);
            } else {
                // 반드시 현재 기관 경로의 증빙서류만 다운로드 (교차 테넌트 OCR 차단, 감사 #3)
                const fileInfo = await downloadFileAsBase64(imagePath, `organizations/${orgId}/`);

                const text = await generateAiContent(
                    buildOcrPrompt(orgName),
                    {
                        mimeType: fileInfo.mimeType,
                        data: fileInfo.base64,
                    },
                    undefined,
                    { ...SCREEN_AI_CONFIG }
                );

                result = parseScreenResponse(text);
            }

            // 사업자번호·기관명 점수에 의한 유형 보정은 파싱 단계(parseScreenResponse)에서 끝난다.
            const finalDocType = result.documentType;
            const bizScore = result.bizScore;

            const isForProfit = finalDocType === "사업자등록증(영리)";
            // 자동 승인은 비영리 증빙 + 번호 형식 + 기관명 일치일 때만(2026-11-15). "판독불가"·"기타"·이름 불일치는
            // 수동 심사로 남는다.
            const aiVerified = isAutoApprovable(result);

            const db = getFirestore();
            const detail: Record<string, unknown> = {
                documentType: finalDocType,
                uniqueNumber: result.uniqueNumber,
                extractedName: result.extractedName,
                nameMatch: result.nameMatch,
                address: result.address,
                bizScore,
            };
            const updateData: Record<string, unknown> = {
                aiVerified,
                aiVerifyDetail: detail,
                uniqueNumber: result.uniqueNumber || "",
                address: result.address || "",
            };
            /** 저장이 끝난 뒤에 보낼 알림 — 상태를 먼저 확정하고 보낸다 */
            let notify: (() => Promise<unknown>) | null = null;

            // 영리 사업자등록증이면 자동 거부
            if (isForProfit) {
                const reason = "영리 목적의 사업자등록증이 제출되었습니다. 본 서비스는 비영리단체 전용입니다.";
                updateData.status = "rejected";
                updateData.rejectedAt = new Date();
                detail.rejected = true;
                detail.reason = reason;
                if (applicantEmail) notify = () => sendAutoRejectMail(applicantEmail, orgName, reason);
            }

            // 고유번호 중복 체크 — 겹치면 자동 반려하지 않고 직접 심사로 남긴다(2026-12-13 보안 점검).
            // 고유번호증은 누리집 등에 공개돼 있어, 남이 먼저 신청해 자동 승인을 받으면 진짜 기관이 자동 반려되고
            // 그 반려 메일이 아무 주소로나 나갈 수 있었다. 어느 쪽이 진짜인지는 사람이 가린다.
            let duplicate = false;
            if (result.uniqueNumber && !isForProfit) {
                const duplicateSnapshot = await db.collection("organizations")
                    .where("uniqueNumber", "==", result.uniqueNumber)
                    .where("status", "in", ["pending", "approved"])
                    .get();

                const realDuplicates = duplicateSnapshot.docs.filter((d) => d.id !== orgId);
                if (realDuplicates.length > 0) {
                    const existingOrg = realDuplicates[0].data();
                    const existingStatus = existingOrg.status === "approved" ? "승인된" : "대기 중인";
                    // 운영자가 반려를 고르면 이 문구가 사유 칸에 미리 채워진다.
                    // 신청자에게 가는 사유에는 다른 기관 신청자의 이름·이메일을 넣지 않는다(2026-11-15)
                    const reason = `동일한 고유번호(${result.uniqueNumber})로 이미 ${existingStatus} 기관이 있습니다. 기관 내 담당자에게 확인하시거나 운영자에게 문의해 주세요.`;
                    duplicate = true;
                    updateData.aiVerified = false;
                    detail.reason = reason;
                    detail.duplicateOfOrgId = realDuplicates[0].id;

                    console.log(
                        `[AutoVerify] 기관 ${orgName} (${orgId}) 중복 고유번호 → 직접 심사: ${result.uniqueNumber} (기존 기관: ${realDuplicates[0].id})`
                    );
                    notify = () => sendDiscordAlert({
                        title: "⚠️ 같은 고유번호 신청 — 직접 심사 필요",
                        description: `새 신청과 ${existingStatus} 기관이 같은 고유번호를 냈습니다. 어느 쪽이 진짜 기관인지 확인해 주세요.`,
                        color: 0xf59e0b,
                        fields: [
                            { name: "새 신청", value: orgId, inline: true },
                            { name: "이미 있는 기관", value: realDuplicates[0].id, inline: true },
                        ],
                    }).catch((e) => console.error("Discord alert error:", e));
                }
            }

            // AI 검증 통과 시 자동 승인 — 고유번호가 겹치면 사람이 본다
            let inviteCode: string | null = null;
            if (aiVerified && !duplicate && updateData.status !== "rejected") {
                inviteCode = await uniqueInviteCode(db);
                updateData.status = "approved";
                updateData.approvedAt = new Date();
                updateData.inviteCode = inviteCode;
                const code = inviteCode;
                notify = async () => {
                    if (applicantEmail) {
                        await sendApprovalEmailServer(applicantEmail, orgName, code, applicantName);
                    } else {
                        console.warn(`[AutoVerify] 신청자 이메일 없음, 이메일 발송 스킵`);
                    }
                    if (applicantPhone) {
                        await sendApprovalAlimtalk(applicantPhone, applicantName || orgName, orgName, code);
                    }
                };
            }

            // 아직 대기 중일 때만 저장 — 그 사이 사람이 처리했으면 결과도 알림도 버린다
            const saved = await saveIfPending(db, orgId, updateData);
            if (!saved) {
                console.log(`[AutoVerify] 기관 ${orgId} 판독 중 상태가 바뀌어 결과를 저장하지 않음`);
                return;
            }
            if (inviteCode) console.log(`[AutoVerify] 기관 ${orgName} (${orgId}) AI 자동 승인! 초대코드: ${inviteCode.slice(0, 2)}****`);
            if (notify) await notify();

            console.log(
                `[AutoVerify] 기관 ${orgName} (${orgId}) AI 분석 완료:`,
                aiVerified ? "승인 추천" : "거절 추천"
            );
        } catch (error: unknown) {
            console.error(`[AutoVerify] 기관 ${orgName} (${orgId}) AI 분석 실패:`, error);
        }
    }
);
