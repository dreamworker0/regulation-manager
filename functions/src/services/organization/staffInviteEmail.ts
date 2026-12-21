/**
 * 직원 초대 메일 — 기관관리자가 직원 관리에서 사전 등록한 직원에게 초대 링크·코드를 보낸다(2026-12-21, 기관 의견
 * "초대하려는 직원에게 이메일 발송이 바로 되면 좋겠음"). 전에는 관리자가 링크를 복사해 따로 보내야 했다.
 * 기관 승인 메일과 같은 Gmail SMTP(core/mailer)로 보낸다 — 새 외부 서비스 없음.
 */
import { escapeHtml } from "../../utils/helpers";
import { systemMailFrom } from "../../core/mailer";
import { SERVICE_NAME, buildInviteLink } from "../../org/constants";

export function buildStaffInviteMail(to: string, staffName: string, orgName: string, inviteCode: string, inviterName?: string) {
    const link = buildInviteLink(inviteCode);
    const who = inviterName ? `${escapeHtml(inviterName)}님(${escapeHtml(orgName)})이` : `${escapeHtml(orgName)}에서`;
    return {
        from: systemMailFrom(),
        to,
        subject: `[${SERVICE_NAME}] ${orgName}에서 초대했습니다`,
        text: [
            `${staffName}님, 안녕하세요.`,
            `${inviterName ? `${inviterName}님(${orgName})이` : `${orgName}에서`} ${SERVICE_NAME}에 초대했습니다.`,
            "",
            `1. 아래 링크를 열고 이 메일을 받은 주소(${to})의 Google 계정으로 로그인하세요.`,
            `2. 초대 코드가 미리 채워져 있으면 그대로 [가입], 비어 있으면 초대 코드 ${inviteCode}를 넣으세요.`,
            "",
            link,
            "",
            `이 메일은 ${SERVICE_NAME} 시스템에서 자동 발송되었습니다. 초대받을 일이 없으면 이 메일을 지우세요.`,
        ].join("\n"),
        html: `
                <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                    <div style="background: linear-gradient(135deg, #3B82F6, #2563EB); color: white; padding: 24px; border-radius: 12px 12px 0 0;">
                        <h2 style="margin: 0; font-size: 20px;">📩 ${escapeHtml(orgName)}에서 초대했습니다</h2>
                    </div>
                    <div style="background: #F8FAFC; padding: 24px; border: 1px solid #E2E8F0; border-top: none; border-radius: 0 0 12px 12px;">
                        <p style="color: #1E293B; font-size: 16px;">안녕하세요, <strong>${escapeHtml(staffName)}</strong>님!</p>
                        <p style="color: #475569;">${who} <strong>${SERVICE_NAME}</strong>에 초대했습니다. 기관의 운영규정을 언제든 찾아볼 수 있습니다.</p>
                        <ol style="color: #475569; font-size: 14px; padding-left: 20px;">
                            <li>아래 단추를 누르고 <strong>이 메일을 받은 주소(${escapeHtml(to)})</strong>의 Google 계정으로 로그인하세요.</li>
                            <li>초대 코드가 미리 채워져 있으면 그대로 가입하고, 비어 있으면 아래 코드를 넣으세요.</li>
                        </ol>
                        <div style="background: white; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; margin: 16px 0; text-align: center;">
                            <p style="color: #64748B; font-size: 14px; margin: 0 0 8px;">초대 코드</p>
                            <p style="color: #1E293B; font-size: 24px; font-weight: 700; margin: 0; letter-spacing: 2px;">${escapeHtml(inviteCode)}</p>
                        </div>
                        <div style="margin-top: 20px; text-align: center;">
                            <a href="${escapeHtml(link)}"
                               style="display: inline-block; background: #3B82F6; color: white; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                                초대 받기
                            </a>
                        </div>
                    </div>
                    <p style="text-align: center; color: #94A3B8; font-size: 12px; margin-top: 16px;">
                        이 메일은 ${SERVICE_NAME} 시스템에서 자동 발송되었습니다. 초대받을 일이 없으면 이 메일을 지우세요.
                    </p>
                </div>
            `,
    };
}
