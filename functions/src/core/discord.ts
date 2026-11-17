import * as logger from "firebase-functions/logger";
import { defineString } from "firebase-functions/params";
import { SERVICE_NAME } from "../org/constants";

/** 헬스 체크도 같은 값을 본다 — 같은 이름의 파라미터를 두 번 정의하지 않도록 여기서 내보낸다 */
export const discordWebhookUrl = defineString("DISCORD_WEBHOOK_URL", { default: "" });

export interface DiscordAlertOptions {
    title: string;
    description: string;
    color?: number; // 디스코드 색상 코드 (기본: 빨간색)
    fields?: { name: string; value: string; inline?: boolean }[];
}

/**
 * Discord Webhook으로 알림 메시지(Embed 형태)를 전송합니다.
 * 환경 변수 DISCORD_WEBHOOK_URL이 설정되어 있어야 동작합니다.
 * @param options 알림 제목, 내용, 색상 및 필드
 */
export async function sendDiscordAlert({
    title,
    description,
    color = 16711680, // Error Red (16진수 FF0000)
    fields = [],
}: DiscordAlertOptions): Promise<void> {
    const url = discordWebhookUrl.value();
    if (!url) {
        console.warn("⚠️ [Discord Alert] DISCORD_WEBHOOK_URL 환경 변수가 누락되어 알림을 발송하지 않습니다. 메시지 요약:", title);
        return;
    }

    try {
        const response = await fetch(url, {
            // 웹훅이 응답하지 않아도 함수가 매달리지 않게(호출부는 flushSentry 등으로 기다린다)
            signal: AbortSignal.timeout(5000),
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                // 차량운행일지 등 다른 서비스와 같은 채널(웹훅)을 쓰므로 어느 서비스 알림인지
                // 보낸 이름·꼬리말에 밝힌다. 전에는 웹훅 기본 이름(Captain Hook)만 보였다(2026-11-17).
                username: SERVICE_NAME,
                embeds: [
                    {
                        title,
                        description: description.substring(0, 4000), // Discord 본문 길이 제한 방어
                        color,
                        timestamp: new Date().toISOString(),
                        fields,
                        footer: { text: SERVICE_NAME },
                    },
                ],
            }),
        });

        if (!response.ok) {
            logger.warn(`[Discord Webhook] Failed with status: ${response.status}`);
        }
    } catch (e) {
        logger.error("[Discord Webhook] Request error", e);
    }
}
