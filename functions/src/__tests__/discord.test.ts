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
});
