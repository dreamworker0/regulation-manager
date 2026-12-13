/**
 * ocrDocument — 비영리 증빙 서류 OCR (Gemini API)
 *
 * 시스템 관리자 신청 관리의 [AI 재분석]이 부른다. 판별은 접수 프리스크린·자동 검증 트리거와
 * **같은 프롬프트·같은 판정**(services/orgVerification/documentScreen)을 쓴다.
 *
 * 2026-10-16 — 예전에는 이 함수만 별도 프롬프트로 `{orgName, bizNumber, isNonProfit, …}`를 돌려줬는데
 * 화면은 `{documentType, uniqueNumber, extractedName, nameMatch, address, aiVerified}`를 기대해
 * 그 값(undefined)을 기관 문서에 쓰다 Firestore가 거부했다 — [AI 재분석]은 Gemini 비용만 쓰고
 * 늘 "분석에 실패했습니다"로 끝났다. 별도 사업자번호 판정(80~89를 모두 비영리로 본다 — 81·85·86
 * 영리법인 포함)도 트리거 쪽과 갈라져 있었다.
 *
 * 2026-11-14 — **시스템관리자 전용**으로 좁혔다. 예전에는 같은 기관 직원이 자기 기관 증빙서류를 OCR로 읽어
 * storage.rules(서류는 시스템관리자만 읽음)와 열람 기록을 우회할 수 있었고, 로그인만 한 계정도 imageBase64로
 * Gemini를 부를 수 있었다. 이제 서류를 읽으면 접속기록(read·orgDocument)을 남기고, 서비스 전체 하루 한도를 둔다.
 */
import { ENFORCE_APP_CHECK } from "../../core/appCheck";
import { GEMINI_API_KEY } from "../../core/params";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getStorage } from "firebase-admin/storage";
import { generateAiContent } from "../../core/gemini";
import { wrapCallableHandler, sanitizePromptValue, requireSuperAdminDoc } from "../../utils/helpers";
import { MAX_BASE64_SIZE, getRateLimits } from "../../utils/constants";
import { checkDailyOcrQuota, checkGlobalBudget } from "../../utils/rateLimit";
import { writeAuditEntry } from "../../services/audit/writeAuditEntry";
import { buildOcrPrompt, parseScreenResponse, isAutoApprovable, SCREEN_AI_CONFIG, type ScreenResult } from "../../services/orgVerification/documentScreen";

/** 화면(OrgApplicationList [AI 재분석])이 기관 문서의 aiVerifyDetail로 저장하는 모양 */
interface OcrResult extends ScreenResult {
    /** 비영리 증빙 + 고유번호를 읽었을 때만 true — autoVerifyDocument의 자동 승인 조건과 같다 */
    aiVerified: boolean;
    raw: string;
}

/**
 * Storage 파일을 base64로 다운로드
 */
async function downloadFileAsBase64(filePath: string): Promise<{ base64: string; mimeType: string }> {
    const bucket = getStorage().bucket();
    const file = bucket.file(filePath);

    const [buffer] = await file.download();
    const base64 = buffer.toString("base64");

    // 확장자에서 MIME 타입 추출
    const ext = filePath.split(".").pop()?.toLowerCase() || "jpeg";
    const mimeMap: Record<string, string> = {
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        png: "image/png",
        gif: "image/gif",
        webp: "image/webp",
        pdf: "application/pdf",
    };
    const mimeType = mimeMap[ext] || "image/jpeg";

    return { base64, mimeType };
}

export const ocrDocument = onCall(
    {
        region: "asia-northeast3",
        secrets: [GEMINI_API_KEY],
        timeoutSeconds: 120,
        memory: "512MiB",
        enforceAppCheck: ENFORCE_APP_CHECK,
    },
    wrapCallableHandler("ocrDocument", { rateLimitKey: "ocrDocument", rateLimitFailMode: "closed" }, async (request) => {
        const { storagePath, imageBase64, mimeType, orgName } = request.data as { storagePath?: string; imageBase64?: string; mimeType?: string; orgName?: string };

        // 시스템관리자 심사 화면([AI 재분석])만 부른다
        if (!request.auth || request.auth.token.role !== "superAdmin") {
            throw new HttpsError("permission-denied", "시스템관리자만 사용할 수 있습니다.");
        }
        await requireSuperAdminDoc(request.auth.uid);
        if (!storagePath && !imageBase64) {
            throw new HttpsError("invalid-argument", "storagePath 또는 imageBase64가 필요합니다.");
        }

        // storagePath 경로 조작 방지: 호출자의 기관 폴더만 접근 허용
        // (차량운행일지의 의견 첨부 폴더(feedbacks/) 허용은 이 서비스에 의견 기능이 없어 제거했다)
        if (storagePath) {
            // 상대경로·역슬래시·선행 슬래시가 섞인 경로는 prefix 검사 우회 시도로 간주하고 거부
            if (storagePath.includes("..") || storagePath.includes("\\") || storagePath.startsWith("/")) {
                throw new HttpsError("invalid-argument", "유효하지 않은 파일 경로입니다.");
            }
            // 기관 증빙서류 폴더(organizations/{기관}/파일)만
            if (!/^organizations\/[^/]+\/[^/]+$/.test(storagePath)) {
                throw new HttpsError("permission-denied", "접근 권한이 없는 파일입니다.");
            }
        }

        // imageBase64 크기 제한 (~5MB 원본 = ~6.67MB base64)
        if (imageBase64 && imageBase64.length > MAX_BASE64_SIZE) {
            throw new HttpsError("invalid-argument", "이미지 크기가 너무 큽니다 (최대 5MB).");
        }

        // 일일 누적 한도(사용자/조직) — 분 단위 제한과 별개의 비용 증폭 방어 (ocr-cost-security §1.1).
        // 입력·경로 검증 **뒤에** 센다 — 앞에 두면 Gemini를 부르지 않는 잘못된 요청(경로 조작·
        // 남의 기관 파일 포함)도 하루 한도를 깎았다(2026-10-16, ocrDashboard와 같은 순서).
        const [dailyUser, dailyOrg] = await Promise.all([getRateLimits("ocrDailyUser"), getRateLimits("ocrDailyOrg")]);
        await checkDailyOcrQuota(request.auth!.uid, request.auth!.token.orgId as string | undefined, dailyUser, dailyOrg);
        if (await checkGlobalBudget("ocrDocument", 300, 86400)) {
            throw new HttpsError("resource-exhausted", "오늘 서류 분석 한도를 넘었습니다. 내일 다시 시도해 주세요.");
        }

        let base64Data: string;
        let fileMimeType: string;

        if (imageBase64) {
            base64Data = imageBase64;
            fileMimeType = mimeType || "image/jpeg";
        } else {
            const downloaded = await downloadFileAsBase64(storagePath!);
            base64Data = downloaded.base64;
            fileMimeType = downloaded.mimeType;
            // 서류를 연 사실은 서류 보기(getOrgDocumentUrl)와 같은 모양으로 남긴다(분 단위로 묶어 중복을 줄인다)
            const orgId = storagePath!.split("/")[1]!;
            const minuteBucket = new Date().toISOString().slice(0, 16).replace(/[:-]/g, "");
            await writeAuditEntry({
                docId: `orgdoc_ocr_${request.auth!.uid}_${orgId}_${minuteBucket}`,
                organizationId: orgId,
                action: "read",
                targetType: "orgDocument",
                targetId: orgId,
                actorUid: request.auth!.uid,
                subjectUids: [],
            }).catch((err) => console.error("[ocrDocument] 열람 기록 실패", (err as Error).message));
        }



        // 신청 기관명은 이름 일치 판단에만 쓰이고 프롬프트에 보간되므로 위생 처리한다(트리거와 같다)
        const text = await generateAiContent(
            buildOcrPrompt(sanitizePromptValue(orgName, 60)),
            {
                mimeType: fileMimeType,
                data: base64Data,
            },
            undefined,
            { ...SCREEN_AI_CONFIG }
        );

        const screen = parseScreenResponse(text);
        const result: OcrResult = {
            ...screen,
            aiVerified: isAutoApprovable(screen),
            raw: text,
        };

        console.log(`OCR 완료: ${result.documentType} (자동 승인 조건: ${result.aiVerified})`);

        return result;
    })
);

