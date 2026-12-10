/**
 * 의견 답변 메일 본문 — 순수 함수 (테스트 대상)
 *
 * 답변과 인용한 원래 의견은 마크다운으로 그린다(2026-12-10). 운영자 화면과 같은 해석기
 * (shared/feedback/miniMarkdown.ts)를 쓰고, 그 함수가 글자를 모두 이스케이프한다.
 * 평문(text) 부분은 원문을 그대로 둔다 — 기호를 걷는 markdownToPlainText는 링크 주소를 버리기 때문이다.
 */
import { escapeHtml } from "../../utils/helpers";
import { renderMarkdownEmailHtml } from "../../../../shared/feedback/miniMarkdown";
import { SERVICE_NAME, SERVICE_URL } from "../../org/constants";

export const FEEDBACK_REPLY_MAX = 3000;

export function buildFeedbackReplyMail(params: { to: string; userName: string; original: string; reply: string; from: string }) {
    const name = params.userName.trim() || "사용자";
    const quote = params.original.length > 1000 ? `${params.original.slice(0, 1000)}…` : params.original;
    const html = `
<div style="font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;max-width:560px;margin:0 auto;color:#1f2937;line-height:1.7">
  <h2 style="font-size:18px;margin:0 0 16px">${escapeHtml(SERVICE_NAME)} 의견에 답변드립니다</h2>
  <p>${escapeHtml(name)}님, 보내 주신 의견 감사합니다.</p>
  <div style="margin:16px 0;padding:16px 16px 6px;border-radius:12px;background:#eff6ff">${renderMarkdownEmailHtml(params.reply)}</div>
  <p style="font-size:13px;color:#6b7280;margin-top:24px">보내 주신 의견</p>
  <div style="font-size:13px;color:#6b7280;padding:12px 12px 2px;border-left:3px solid #e5e7eb">${renderMarkdownEmailHtml(quote)}</div>
  <p style="font-size:12px;color:#9ca3af;margin-top:24px"><a href="${SERVICE_URL}" style="color:#2563eb">${escapeHtml(SERVICE_NAME)}</a> · 이 메일은 발신 전용입니다.</p>
</div>`;
    return {
        from: params.from,
        to: params.to,
        subject: `[${SERVICE_NAME}] 보내 주신 의견에 답변드립니다`,
        text: `${name}님, 보내 주신 의견 감사합니다.\n\n${params.reply}\n\n---\n보내 주신 의견:\n${quote}`,
        html,
    };
}
