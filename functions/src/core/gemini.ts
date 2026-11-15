import { GEMINI_API_KEY } from "./params";
import { GoogleGenAI } from "@google/genai";

// Secret Manager(defineSecret) — 이 값을 쓰는 함수는 옵션에 `secrets: [GEMINI_API_KEY]`를 선언해야 한다.
const geminiApiKey = GEMINI_API_KEY;

let aiInstance: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
    if (!aiInstance) {
        aiInstance = new GoogleGenAI({ apiKey: geminiApiKey.value() });
    }
    return aiInstance;
}

/** 기본 요청 제한 시간 — 60초 함수 안에서 먼저 끊어 오류를 정상 처리할 수 있게 한다(2026-11-15) */
export const GEMINI_TIMEOUT_MS = 55_000;

export async function generateAiContent(
    prompt: string,
    image?: { mimeType: string; data: string } | Array<{ mimeType: string; data: string }>,
    model = "gemini-3.1-flash-lite",
    config?: Parameters<GoogleGenAI["models"]["generateContent"]>[0]["config"],
    timeoutMs = GEMINI_TIMEOUT_MS
): Promise<string> {
    const ai = getGeminiClient();
    const contents: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [];
    
    if (image) {
        if (Array.isArray(image)) {
            image.forEach(img => {
                contents.push({
                    inlineData: {
                        mimeType: img.mimeType,
                        data: img.data,
                    }
                });
            });
        } else {
            contents.push({
                inlineData: {
                    mimeType: image.mimeType,
                    data: image.data,
                }
            });
        }
    }
    
    contents.push({ text: prompt });
    
    const response = await ai.models.generateContent({
        model,
        contents,
        // 호출한 쪽이 abortSignal을 주지 않았으면 제한 시간을 건다 — 응답 없는 요청이 함수 시간을 다 쓰지 않게
        config: { ...config, abortSignal: config?.abortSignal ?? AbortSignal.timeout(timeoutMs) },
    });
    
    return response.text?.trim() || "";
}
