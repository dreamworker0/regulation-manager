/**
 * templates — 카카오 알림톡(알리고) 등록 템플릿 정의 (단일 원본)
 *
 * 알림톡은 **등록된 템플릿 본문과 글자 하나까지 같아야** 발송된다(변수 자리만 실제값으로 치환).
 * 그래서 본문·강조 제목·버튼을 발송 코드와 분리해 여기 한 곳에만 둔다. 템플릿을 다시
 * 등록·수정하면 이 파일만 고치고, `__tests__/alimtalkTemplates.test.ts`의 기대 본문도 같이 고친다.
 *
 * 줄바꿈은 LF(`\n`)다. Node.js 문자열의 `\n`은 항상 0x0A라 CRLF 불일치가 생기지 않는다.
 */
import { SERVICE_NAME, SERVICE_URL, buildInviteLink } from "../../org/constants";

/** 알리고 알림톡 본문(message_1) 최대 길이 — 넘으면 알리고가 발송을 거부한다 */
export const ALIGO_MESSAGE_MAX_LENGTH = 1000;

/** 웹링크(WL) 버튼 — 알리고 button_1 JSON의 원소 모양 */
export interface AlimtalkButton {
    name: string;
    linkType: "WL";
    linkM: string;
    linkP: string;
}

/** 승인·리마인드 템플릿 변수 */
export interface InviteVars {
    orgName: string;
    inviteCode: string;
}

/** 반려 템플릿 변수 */
export interface RejectionVars {
    orgName: string;
    /** 신청 일자 (KST 'YYYY-MM-DD') */
    applicationDate: string;
    reason: string;
}

/** 템플릿 키 → 변수 타입 */
export interface AlimtalkTemplateVars {
    APPROVAL: InviteVars;
    REMINDER: InviteVars;
    REJECTION: RejectionVars;
}

export type AlimtalkTemplateKey = keyof AlimtalkTemplateVars;

export interface AlimtalkTemplate<V> {
    /** 알리고 템플릿 코드 (tpl_code) */
    code: string;
    /** 강조 표기형 제목 (emtitle_1) */
    emtitle: string;
    /** 알리고 subject_1 — 알림톡 화면에는 보이지 않고, 대체문자(SMS) 제목·알리고 내역에 쓰인다 */
    subject: string;
    /**
     * 템플릿에 함께 등록된 보조 문구(부제목). **현재 발송 파라미터로 보내지 않는다** — 기록용.
     *
     * TODO(확인): 차량운행일지 코드는 부제목 파라미터를 보낸 적이 없고, 알리고 API 문서에서
     * 부제목에 대응하는 파라미터 이름을 확인하지 못했다. 등록 템플릿에 부제목이 있을 때
     * 알리고가 별도 파라미터를 요구하는지(안 보내면 템플릿 불일치로 거부되는지)를 **운영 발송 전에
     * 알리고 테스트 발송으로 확인**해야 한다. 필요하면 sendAlimtalk.ts의 aligoParams에 추가한다.
     */
    subtitle: string;
    /** 등록 본문에 변수를 치환한 message_1 */
    buildMessage: (name: string, vars: V) => string;
    /** 등록된 버튼. 버튼이 없는 템플릿이면 undefined → button_1을 보내지 않는다 */
    button?: AlimtalkButton;
}

/**
 * 서비스 바로가기 버튼 — 승인·리마인드 공용.
 * 링크는 템플릿에 등록된 **고정 URL**이다. 초대 코드 쿼리를 붙이면 템플릿 불일치로 거부된다
 * (초대 코드 링크는 본문의 #{서비스링크}로 전달한다).
 */
const SERVICE_BUTTON: AlimtalkButton = {
    name: `${SERVICE_NAME} 바로가기`,
    linkType: "WL",
    linkM: SERVICE_URL,
    linkP: SERVICE_URL,
};

/**
 * 반려 사유를 본문 상한(1,000자) 안에 들어가게 자른다.
 *
 * **자르기를 택한 이유**: 반려 알림톡은 이미 반려 처리가 끝난 뒤 나가는 통지라, 사유가 길다고
 * 발송을 거부하면 신청자는 결과를 알림톡으로 전혀 못 받는다. 사유 전문은 함께 나가는 반려
 * 이메일(sendRejectionEmail)에 실리므로, 알림톡은 앞부분만 싣고 이메일 안내 문구로 끝맺는다.
 */
export const REASON_TRUNCATION_SUFFIX = "…(전체 사유는 안내 이메일을 확인해 주세요)";

export function fitRejectionReason(fixedLength: number, reason: string): string {
    const budget = ALIGO_MESSAGE_MAX_LENGTH - fixedLength;
    if (reason.length <= budget) return reason;
    const keep = Math.max(0, budget - REASON_TRUNCATION_SUFFIX.length);
    return reason.slice(0, keep) + REASON_TRUNCATION_SUFFIX;
}

function rejectionLines(name: string, vars: RejectionVars, reason: string): string {
    return [
        `안녕하세요, ${name}님.`,
        `${SERVICE_NAME} 프로그램에 신청하신 기관 등록이 아래와 같은 사유로 반려되었습니다.`,
        "내용을 확인하신 후 정보를 수정하여 다시 신청해 주시기 바랍니다.",
        `■ 신청 기관: ${vars.orgName}`,
        `■ 신청 일자: ${vars.applicationDate}`,
        "■ 반려 사유:",
        reason,
    ].join("\n");
}

export const ALIMTALK_TEMPLATES: { [K in AlimtalkTemplateKey]: AlimtalkTemplate<AlimtalkTemplateVars[K]> } = {
    /** 기관 승인 안내 */
    APPROVAL: {
        code: "UN_4742",
        emtitle: "기관 신청이 승인됐습니다.",
        subject: SERVICE_NAME,
        subtitle: `${SERVICE_NAME} 기관 승인 안내`,
        buildMessage: (name, { orgName, inviteCode }) => [
            `안녕하세요. ${name}님!`,
            `${orgName}에서 신청해주셔서 감사합니다.`,
            "",
            "아래 정보를 사용하여 기관관리자로 등록해주세요.",
            `서비스 링크 : ${buildInviteLink(inviteCode)}`,
            "로그인 방법 : 구글 계정으로 로그인",
            `초대 코드 : ${inviteCode}`,
            "",
            "안내사항",
            "- 이 초대 코드로 처음 등록하는 Google 계정이 기관관리자로 등록됩니다.",
            "- 초대 코드는 안전하게 보관해주세요.",
        ].join("\n"),
        button: SERVICE_BUTTON,
    },

    /** 승인됐지만 관리자 미등록 기관 리마인드 */
    REMINDER: {
        code: "UN_4743",
        emtitle: "기관 관리자 등록해주세요.",
        subject: SERVICE_NAME,
        subtitle: `${SERVICE_NAME} 관리자 등록 안내`,
        buildMessage: (name, { orgName, inviteCode }) => [
            `안녕하세요. ${name}님!`,
            `${orgName}의 관리자로 등록해주세요.`,
            "",
            "승인된 기관이지만 아직 관리자 등록이 완료되지 않았습니다.",
            "아래 정보를 사용하여 등록을 완료해주세요.",
            "",
            `서비스 링크 : ${buildInviteLink(inviteCode)}`,
            "로그인 방법 : 구글 계정으로 로그인",
            `초대 코드 : ${inviteCode}`,
            "",
            "문의사항이 있으시면 언제든 연락주세요.",
        ].join("\n"),
        button: SERVICE_BUTTON,
    },

    /** 기관 신청 반려 안내 — 버튼 없는 템플릿 */
    REJECTION: {
        code: "UN_4744",
        emtitle: "기관 신청 결과 안내",
        subject: SERVICE_NAME,
        subtitle: `${SERVICE_NAME} 기관 신청 결과`,
        buildMessage: (name, vars) => {
            const fixedLength = rejectionLines(name, vars, "").length;
            return rejectionLines(name, vars, fitRejectionReason(fixedLength, vars.reason));
        },
    },
};
