/**
 * 평가 스크립트용 Claude 호출 — eval-ai.mjs·eval-consult.mjs가 함께 쓴다 (2026-12-01)
 *
 * Gemini를 Claude로 바꿀지 정하기 전에 같은 문제로 비교하려고 만들었다. 지금은 운영도 기능마다 둘 중 하나를 쓴다(shared/ai/providers.ts).
 * 모델 표기: claude-sonnet-5-5:low 처럼 ':' 뒤에 effort(low|medium|high|xhigh|max)를 붙인다.
 * - temperature는 보내지 않는다 — 최신 Claude 모델은 기본값이 아닌 값을 거부한다.
 * - JSON 응답은 Gemini의 responseMimeType 대신 짧은 시스템 지시로 요청한다(운영 파서가 ``` 표시를 벗겨 준다).
 * - 생각(thinking)은 모델 기본(adaptive)대로 두고 effort로만 조절한다(Opus·Sonnet 5.5는 끌 수 없다).
 * 키: ANTHROPIC_API_KEY 환경변수(화면에 내지 않는다).
 */
import Anthropic from '@anthropic-ai/sdk';

/** 100만 토큰당 달러(입력, 출력) — 2026-11 기준 표. Haiku 5.5는 프롬프트 10만 토큰 이하 값 */
const PRICE = {
    'claude-opus-5-5': [4, 20],
    'claude-sonnet-5-5': [2, 10],
    'claude-haiku-5-5': [0.1, 0.5],
};

export const isClaude = (spec) => spec.startsWith('claude-');

/**
 * 답 모양 고정(structured outputs) — Gemini의 responseMimeType처럼 깨진 JSON이 나오지 않게 한다.
 * 첫 시험(2026-12-01)에서 스키마 없이 Sonnet이 JSON 안에 \' 를 써서 서버가 답을 읽지 못했다.
 * 모양은 운영 파서(parseSummary·parseConsult·parseQa)가 읽는 키와 같다.
 */
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const S = { type: 'string' };
export const SCHEMAS = {
    summary: obj({ reason: S, points: { type: 'array', items: S } }),
    qa: obj({ answer: S, cites: { type: 'array', items: S } }),
    consult: obj({
        answer: S,
        cites: { type: 'array', items: S },
        // 지시문(buildConsultPrompt 규칙 3)의 두 모양을 칸까지 그대로 — 칸을 '선택'으로 두었더니 Claude가
        // {"action":"add","parent":"#4","reason":"x"}처럼 번호·본문을 빼서 서버 검사에서 다 버려졌다(2026-12-01 첫 평가)
        suggestions: {
            type: 'array',
            items: {
                anyOf: [
                    obj({ action: { type: 'string', const: 'modify' }, target: S, title: S, body: S, reason: S }),
                    obj({
                        action: { type: 'string', const: 'add' },
                        parent: S,
                        type: { type: 'string', enum: ['장', '절', '조', '항', '호', '목'] },
                        number: S,
                        title: S,
                        body: S,
                        reason: S,
                    }),
                ],
            },
        },
        law: { type: 'boolean' },
    }),
    // 법령 대조 점검 두 단계(buildSuggestPrompt·buildReviewPrompt의 출력 모양) — eval-law.mjs
    lawSuggest: obj({ refs: { type: 'array', items: obj({ law: S, article: S, items: { type: 'array', items: S } }) } }),
    lawReview: obj({
        findings: {
            type: 'array',
            items: obj({
                level: { type: 'string', enum: ['conflict', 'check'] },
                items: { type: 'array', items: S },
                law: S,
                regulation: S,
                lawRule: S,
                reason: S,
            }),
        },
    }),
};

/** 모델 표기별 사용량 합계 — 평가 끝에 비용을 보여 준다 */
export const claudeUsage = {};

let client = null;

/** schema: SCHEMAS의 이름 — 주면 답 모양을 고정한다. json만 주면 짧은 지시로 JSON을 요청한다 */
export async function generateClaude(spec, prompt, { json = false, schema: schemaName, timeoutMs = 90_000 } = {}) {
    // 세 번째 칸 noschema: 스키마 없이 지시문만으로 JSON을 받는다(비교용) — 예: claude-sonnet-5-5:low:noschema
    const [model, effort, mode] = spec.split(':');
    const schema = mode === 'noschema' ? undefined : schemaName;
    json = json || Boolean(schemaName);
    if (!client) client = new Anthropic({ maxRetries: 2 });
    const outputConfig = {
        ...(effort ? { effort } : {}),
        ...(schema ? { format: { type: 'json_schema', schema: SCHEMAS[schema] } } : {}),
    };
    const res = await client.messages.create(
        {
            model,
            max_tokens: 16000,
            ...(json && !schema ? { system: '답은 JSON 하나만 출력한다. 앞뒤에 설명이나 코드 블록 표시를 붙이지 않는다.' } : {}),
            ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
            messages: [{ role: 'user', content: prompt }],
        },
        { timeout: timeoutMs },
    );
    const u = (claudeUsage[spec] ??= { calls: 0, input: 0, output: 0, thinking: 0, usd: 0 });
    const price = PRICE[model] ?? [0, 0];
    u.calls += 1;
    u.input += res.usage.input_tokens;
    u.output += res.usage.output_tokens;
    u.thinking += res.usage.output_tokens_details?.thinking_tokens ?? 0;
    u.usd += (res.usage.input_tokens * price[0] + res.usage.output_tokens * price[1]) / 1e6;
    if (res.stop_reason === 'refusal') throw new Error(`Claude가 거절함(${res.stop_details?.category ?? '분류 없음'})`);
    if (res.stop_reason === 'max_tokens') {
        const t = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
        throw new Error(`max_tokens에 걸려 답이 잘림 — 앞: ${t.slice(0, 300)} … 끝: ${t.slice(-300)}`);
    }
    return res.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('')
        .trim();
}

/** 평가 끝에 찍는 Claude 사용량·비용 줄들 (없으면 빈 배열) */
export function claudeUsageLines() {
    return Object.entries(claudeUsage).map(
        ([spec, u]) =>
            `  ${spec.padEnd(24)} 호출 ${u.calls} · 입력 ${u.input.toLocaleString()} · 출력 ${u.output.toLocaleString()}(생각 ${u.thinking.toLocaleString()}) 토큰 · 약 $${u.usd.toFixed(3)} (한 번 평균 $${(u.usd / u.calls).toFixed(4)})`,
    );
}

/** 쓰려는 모델에 맞는 키가 있는지 — 없으면 이유를 돌려준다 */
export function missingKeys(models) {
    const out = [];
    if (models.some((m) => !isClaude(m)) && !process.env.GEMINI_API_KEY) out.push('GEMINI_API_KEY');
    if (models.some(isClaude) && !process.env.ANTHROPIC_API_KEY) out.push('ANTHROPIC_API_KEY');
    return out;
}
