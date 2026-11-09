/**
 * 기관 승인 안내 메일 — 시스템관리자 수동 승인(sendApprovalEmail)과 AI 자동 승인(autoVerifyDocument)이 같은 본문을 쓴다.
 * Gmail SMTP(core/mailer)로 직접 발송한다. (차량운행일지는 자동 승인 메일만 EmailJS를 썼는데, 운영규정 관리는
 * 외부 메일 서비스를 하나 줄이려고 Gmail로 통일했다 — 개인정보 처리 위탁·국외 이전 대상도 함께 줄어든다.)
 */
import { escapeHtml } from "../../utils/helpers";
import { systemMailFrom } from "../../core/mailer";
import { SERVICE_NAME, buildInviteLink } from "../../org/constants";

export function buildApprovalMail(recipientEmail: string, orgName: string, inviteCode: string, applicantName?: string) {
    const displayName = applicantName || orgName;
    const serviceUrl = buildInviteLink(inviteCode);
    return {
        from: systemMailFrom(),
        to: recipientEmail,
        subject: `[${SERVICE_NAME}] ${orgName} 기관 승인 완료`,
        html: `
                <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                    <div style="background: linear-gradient(135deg, #3B82F6, #2563EB); color: white; padding: 24px; border-radius: 12px 12px 0 0;">
                        <h2 style="margin: 0; font-size: 20px;">✅ 기관 승인이 완료되었습니다</h2>
                    </div>
                    <div style="background: #F8FAFC; padding: 24px; border: 1px solid #E2E8F0; border-top: none; border-radius: 0 0 12px 12px;">
                        <p style="color: #1E293B; font-size: 16px;">안녕하세요, <strong>${escapeHtml(displayName)}</strong>님!</p>
                        <p style="color: #475569;"><strong>${escapeHtml(orgName)}</strong> 기관의 신청이 승인되었습니다.</p>
                        <div style="background: white; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; margin: 16px 0; text-align: center;">
                            <p style="color: #64748B; font-size: 14px; margin: 0 0 8px;">초대 코드</p>
                            <p style="color: #1E293B; font-size: 24px; font-weight: 700; margin: 0; letter-spacing: 2px;">${escapeHtml(inviteCode)}</p>
                        </div>
                        <p style="color: #475569; font-size: 14px;">위 초대 코드를 직원들에게 공유하여 기관에 가입하도록 안내해 주세요.</p>
                        <div style="margin-top: 20px; text-align: center;">
                            <a href="${escapeHtml(serviceUrl)}"
                               style="display: inline-block; background: #3B82F6; color: white; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                                서비스 바로가기
                            </a>
                        </div>
                    </div>
                    <p style="text-align: center; color: #94A3B8; font-size: 12px; margin-top: 16px;">
                        이 메일은 ${SERVICE_NAME} 시스템에서 자동 발송되었습니다.
                    </p>
                </div>
            `,
    };
}
