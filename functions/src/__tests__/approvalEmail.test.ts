/**
 * 승인 안내 메일 본문 — 수동·자동 승인이 같은 본문을 쓴다(Gmail 직접 발송).
 */
import { buildApprovalMail } from "../services/orgVerification/approvalEmail";

describe("buildApprovalMail", () => {
    beforeAll(() => {
        process.env.GMAIL_USER = "sender@test.local";
    });

    it("받는 사람·제목·초대 코드·초대 링크를 담는다", () => {
        const m = buildApprovalMail("a@test.local", "가온복지관", "ABC123", "홍길동");
        expect(m.to).toBe("a@test.local");
        expect(m.subject).toBe("[운영규정 관리] 가온복지관 기관 승인 완료");
        expect(m.html).toContain("ABC123");
        expect(m.html).toContain("https://regulation.socialprism.co.kr?code=ABC123");
        expect(m.html).toContain("홍길동");
    });

    it("기관명·이름의 HTML은 이스케이프한다", () => {
        const m = buildApprovalMail("a@test.local", "<b>기관</b>", "ABC123", "<script>x</script>");
        expect(m.html).not.toContain("<script>");
        expect(m.html).toContain("&lt;b&gt;기관&lt;/b&gt;");
    });

    it("신청자 이름이 없으면 기관명으로 부른다", () => {
        expect(buildApprovalMail("a@test.local", "가온복지관", "ABC123").html).toContain("<strong>가온복지관</strong>님");
    });
});
