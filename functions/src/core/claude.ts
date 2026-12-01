/**
 * Anthropic Claude 호출 — 상의·개정 요약·법령 점검의 기본 AI(2026-12-01, 시스템관리자가 AI 설정에서 기능마다 Gemini로 바꿀 수 있다).
 *
 * - 답 모양은 JSON 스키마로 고정한다(structured outputs). 2026-12-01 평가에서 스키마 없이 받으면 JSON이 깨지는 일이 있었고,
 *   칸을 '선택'으로 둔 스키마에서는 Claude가 칸을 빼서 서버 검사에서 모두 버려졌다 — 기능마다 칸을 모두 필수로 적는다.
 * - temperature는 보내지 않는다(최신 Claude 모델은 기본값이 아닌 값을 거부한다). 생각 깊이는 effort로만 정한다.
 * - 재시도는 하지 않는다(maxRetries 0) — 실패하면 부르는 쪽이 곧바로 Gemini로 넘어가야 함수 제한 시간 안에 끝난다.
 * - 거절(refusal)·길이 초과·빈 답도 실패로 본다(Gemini로 넘어감).
 */
import Anthropic from "@anthropic-ai/sdk";
import { ANTHROPIC_API_KEY } from "./params";
import { log } from "../utils/helpers";

export interface ClaudeCall {
    model: string;
    effort: "low" | "medium" | "high";
    /** 답 JSON 스키마 — 모든 객체에 additionalProperties: false, 칸은 모두 required */
    schema: Record<string, unknown>;
    timeoutMs: number;
    maxTokens?: number;
}

let client: Anthropic | null = null;

function getClient(): Anthropic {
    const apiKey = ANTHROPIC_API_KEY.value();
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY가 설정되지 않았습니다");
    if (!client) client = new Anthropic({ apiKey, maxRetries: 0 });
    return client;
}

export async function generateClaudeContent(prompt: string, c: ClaudeCall): Promise<string> {
    const res = await getClient().messages.create(
        {
            model: c.model,
            max_tokens: c.maxTokens ?? 8000,
            output_config: { effort: c.effort, format: { type: "json_schema", schema: c.schema } },
            messages: [{ role: "user", content: prompt }],
        },
        { timeout: c.timeoutMs },
    );
    if (res.stop_reason === "refusal") throw new Error(`Claude가 답을 거절함(${res.stop_details?.category ?? "분류 없음"})`);
    if (res.stop_reason === "max_tokens") throw new Error("Claude 답이 길이 한도에 걸려 잘림");
    const text = res.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("")
        .trim();
    if (!text) throw new Error("Claude 답이 비어 있음");
    return text;
}

/**
 * Claude를 먼저 부른다 — 답하면 그 글, 실패하면 null(부르는 쪽이 Gemini로 넘어간다).
 * 실패는 서버 기록에 남긴다(내용 없이 모델·오류 문구만). used에는 실제로 답한 모델을 적는다.
 */
export async function tryClaude(
    fn: string,
    prompt: string,
    c: ClaudeCall,
    used?: string[],
    claude: typeof generateClaudeContent = generateClaudeContent,
): Promise<string | null> {
    try {
        const text = await claude(prompt, c);
        used?.push(c.model);
        return text;
    } catch (err) {
        log("WARNING", fn, "Claude 실패 — Gemini로 다시 시도", { model: c.model, error: (err as Error).message.slice(0, 300) });
        return null;
    }
}

/** 스키마 조립 도우미 — 객체는 모든 칸 필수·다른 칸 금지 */
export const objSchema = (properties: Record<string, unknown>) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
});
export const STR = { type: "string" } as const;
export const STR_LIST = { type: "array", items: STR } as const;
