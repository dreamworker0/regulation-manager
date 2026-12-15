/**
 * sendDiscordAlert — 다른 서비스와 같은 채널을 쓰므로 어느 서비스 알림인지 밝혀 보낸다(2026-11-17)
 */
jest.mock("firebase-functions/params", () => ({
    defineString: () => ({ value: () => "https://discord.test/webhook" }),
}));

import { sendDiscordAlert } from "../core/discord";
import { SERVICE_NAME } from "../org/constants";

describe("sendDiscordAlert", () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 204 });
    beforeEach(() => {
        fetchMock.mockClear();
        (global as unknown as { fetch: unknown }).fetch = fetchMock;
    });

    it("보낸 이름과 꼬리말에 서비스명을 넣는다", async () => {
        await sendDiscordAlert({ title: "🏢 🆕 새 기관 신청 접수", description: "테스트" });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.username).toBe(SERVICE_NAME);
        expect(body.embeds[0].footer).toEqual({ text: SERVICE_NAME });
        expect(body.embeds[0].title).toBe("🏢 🆕 새 기관 신청 접수");
    });

    it("남이 쓴 글의 가린 링크는 누를 수 없게 끊고, 호출(@everyone)은 울리지 않는다 (2026-12-13)", async () => {
        await sendDiscordAlert({
            title: "새 신청",
            description: "**[관리자 확인](https://evil.example)** @everyone",
            fields: [{ name: "기관", value: "[여기](https://evil.example)" }],
        });
        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.allowed_mentions).toEqual({ parse: [] });
        expect(body.embeds[0].description).not.toContain("](");
        expect(body.embeds[0].description).toContain("관리자 확인");
        expect(body.embeds[0].fields[0].value).not.toContain("](");
    });

    it("디스코드 한도를 넘는 칸은 잘라서 알림이 실패하지 않게 한다", async () => {
        await sendDiscordAlert({
            title: "가".repeat(300),
            description: "본문",
            fields: [{ name: "이름", value: "가".repeat(2000), inline: true }, { name: "빈 칸", value: "" }],
        });
        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body.embeds[0].title.length).toBeLessThanOrEqual(256);
        expect(body.embeds[0].fields[0].value.length).toBeLessThanOrEqual(1024);
        expect(body.embeds[0].fields[0].inline).toBe(true);
        expect(body.embeds[0].fields[1].value).toBe("-");
    });
});
