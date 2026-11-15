/**
 * sendAlimtalk — Cafe24 PHP 프록시를 통한 카카오 알림톡 발송 헬퍼
 *
 * Cloud Functions에서 메시지를 구성하고, PHP 프록시는 알리고 API로 패스스루합니다
 * (알리고 인증 정보·발신 프로필 키는 프록시가 붙인다).
 *
 * 차량운행일지에는 승인·리마인드·반려 발송 함수가 거의 같은 코드로 세 벌 있었다. 여기서는
 * 발송을 `sendAlimtalk(templateKey, recipient, vars)` 하나로 모으고, 템플릿별 차이(코드·강조 제목·
 * 본문·버튼)는 templates.ts에만 둔다. 기존 호출부 호환을 위해 같은 시그니처의 래퍼를 유지한다.
 *
 * 환경:
 *   - ALIMTALK_PROXY_URL   (functions/.env — 평문 설정값)
 *   - ALIMTALK_PROXY_TOKEN (Secret Manager — 사용 함수는 secrets: [ALIMTALK_PROXY_TOKEN] 선언 필수)
 */
import { maskPhone, maskName } from "../../utils/mask";
import {
    ALIMTALK_TEMPLATES, ALIGO_MESSAGE_MAX_LENGTH,
    type AlimtalkTemplateKey, type AlimtalkTemplateVars,
} from "./templates";

export interface AlimtalkResult {
    success: boolean;
    code?: number;
    message?: string;
}

export interface AlimtalkRecipient {
    /** 수신 전화번호 (하이픈 허용 — 발송 전에 제거한다) */
    phone: string;
    /** 수신자 표시 이름 (#{이름}) */
    name: string;
}

/**
 * 알리고 발송 파라미터 구성 — 네트워크 없이 검사할 수 있도록 분리했다.
 *
 * 파라미터 집합은 차량운행일지와 같다(tpl_code·receiver_1·recvname_1·subject_1·emtitle_1·
 * message_1·button_1). TODO(확인): 등록 템플릿의 부제목을 별도 파라미터로 보내야 하는지는
 * templates.ts의 `subtitle` 주석 참고 — 확인 전에는 임의 파라미터를 추가하지 않는다.
 */
export function buildAligoParams<K extends AlimtalkTemplateKey>(
    templateKey: K,
    recipient: AlimtalkRecipient,
    vars: AlimtalkTemplateVars[K],
): Record<string, string> {
    const template = ALIMTALK_TEMPLATES[templateKey];
    const params: Record<string, string> = {
        tpl_code: template.code,
        receiver_1: recipient.phone.replace(/-/g, ""),
        recvname_1: recipient.name,
        subject_1: template.subject,
        emtitle_1: template.emtitle,
        message_1: template.buildMessage(recipient.name, vars),
    };
    if (template.button) {
        params.button_1 = JSON.stringify({ button: [template.button] });
    }
    return params;
}

/**
 * 등록 템플릿으로 알림톡 1건을 발송한다.
 *
 * 실패해도 throw하지 않고 `{ success: false, message }`를 돌려준다 — 알림톡은 승인·반려 처리의
 * 부가 통지라서, 발송 실패가 호출부(트리거·콜러블)의 본 처리를 깨면 안 된다.
 */
export async function sendAlimtalk<K extends AlimtalkTemplateKey>(
    templateKey: K,
    recipient: AlimtalkRecipient,
    vars: AlimtalkTemplateVars[K],
): Promise<AlimtalkResult> {
    const proxyUrl = process.env.ALIMTALK_PROXY_URL;
    const proxyToken = process.env.ALIMTALK_PROXY_TOKEN;
    const tag = `[Alimtalk:${templateKey}]`;

    if (!proxyUrl || !proxyToken) {
        console.error(`${tag} ❌ 프록시 환경변수가 설정되지 않았습니다.`);
        return { success: false, message: "프록시 환경변수 미설정" };
    }

    const aligoParams = buildAligoParams(templateKey, recipient, vars);

    // 알리고는 1,000자를 넘는 본문을 거부한다. 반려 사유는 템플릿이 미리 잘라 두지만,
    // 기관명·이름이 비정상적으로 길면 여전히 넘을 수 있어 보내기 전에 막는다.
    if (aligoParams.message_1.length > ALIGO_MESSAGE_MAX_LENGTH) {
        console.error(`${tag} ❌ 본문이 ${ALIGO_MESSAGE_MAX_LENGTH}자를 넘어 발송하지 않습니다: ${aligoParams.message_1.length}자`);
        return { success: false, message: `알림톡 본문이 ${ALIGO_MESSAGE_MAX_LENGTH}자를 넘습니다.` };
    }

    try {
        const response = await fetch(proxyUrl, {
            // 프록시가 답하지 않아도 함수가 매달리지 않게(2026-11-15)
            signal: AbortSignal.timeout(15_000),
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-API-Token": proxyToken,
            },
            body: JSON.stringify({ aligo_params: aligoParams }),
        });

        const result = await response.json() as Record<string, unknown>;
        console.log(`${tag} 프록시 응답: ${JSON.stringify(result)}`);

        if (result.success) {
            console.log(`${tag} ✅ 알림톡 발송 성공: ${maskPhone(recipient.phone)} (${maskName(recipient.name)})`);
        } else {
            console.error(`${tag} ❌ 알림톡 발송 실패: code=${result.code}, message=${result.message}`);
        }

        return result as unknown as AlimtalkResult;
    } catch (err: unknown) {
        console.error(`${tag} ❌ 프록시 호출 중 예외:`, (err as Error).message);
        return { success: false, message: (err as Error).message };
    }
}

// ── 호출부 호환 래퍼 (차량운행일지와 같은 시그니처) ──

/** 기관 승인 알림톡 (UN_4742) */
export function sendApprovalAlimtalk(
    phone: string,
    name: string,
    centerName: string,
    inviteCode: string
): Promise<AlimtalkResult> {
    return sendAlimtalk("APPROVAL", { phone, name }, { orgName: centerName, inviteCode });
}

/** 승인됐지만 관리자 미등록 기관 리마인드 알림톡 (UN_4743) */
export function sendReminderAlimtalk(
    phone: string,
    name: string,
    centerName: string,
    inviteCode: string
): Promise<AlimtalkResult> {
    return sendAlimtalk("REMINDER", { phone, name }, { orgName: centerName, inviteCode });
}

/**
 * 기관 신청 반려 알림톡 (UN_4744, 버튼 없음).
 * 사유가 길면 본문 1,000자 안에 들어가도록 잘린다 (templates.ts fitRejectionReason).
 */
export function sendRejectionAlimtalk(
    phone: string,
    name: string,
    orgName: string,
    applicationDate: string,
    reason: string
): Promise<AlimtalkResult> {
    return sendAlimtalk("REJECTION", { phone, name }, { orgName, applicationDate, reason });
}
