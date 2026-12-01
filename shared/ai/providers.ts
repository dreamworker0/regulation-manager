/**
 * AI 공급자 설정 — 시스템관리자가 기능마다 Google Gemini 또는 Anthropic Claude를 고른다(2026-12-01).
 *
 * - 저장: Firestore system/aiSettings(읽기 시스템관리자, 쓰기 서버 setAiSettings만).
 * - 기본은 모두 Claude(2026-12-01 사용자 결정 — 처음에는 Gemini였다). Claude를 쓰는 기능은 Claude를 먼저 부르고, 실패하면(크레딧 소진·장애·시간 초과·거절)
 *   그 자리에서 Gemini로 다시 시도한다 — 사용자는 차이를 모른다. Claude는 회사 계정의 API 크레딧으로 쓰므로, 크레딧이 떨어져도 기능이 멈추지 않게 한다.
 * - 고를 수 있는 기능은 2026-12-01에 두 회사 모델로 같은 문제를 풀어 비교한 세 가지뿐이다(scripts/eval-*.mjs).
 *   기능마다 쓸 Claude 모델도 그 평가로 정했다 — 법령 대조 점검은 Sonnet이 괜한 지적을 해서 Opus를 쓴다.
 * 웹(시스템관리자 화면)과 서버(functions)가 함께 쓴다 — Firebase 의존 없음.
 */

export type AiProvider = 'gemini' | 'claude';
export type AiFeature = 'consult' | 'summary' | 'lawReview';

export interface AiFeatureInfo {
    key: AiFeature;
    /** 화면 이름 — 기관 설정 › 기능 사용의 이름과 같게 */
    label: string;
    /** 이 기능에 쓰는 모델(화면 안내용) */
    gemini: string;
    claude: string;
}

export const AI_FEATURES: readonly AiFeatureInfo[] = [
    { key: 'consult', label: 'AI와 상의', gemini: 'Gemini 4 Hydrogen', claude: 'Claude Sonnet 5.5' },
    { key: 'summary', label: 'AI 개정 요약 초안', gemini: 'Gemini 4 Hydrogen', claude: 'Claude Sonnet 5.5' },
    { key: 'lawReview', label: '법령 대조 점검', gemini: 'Gemini 4 Hydrogen', claude: 'Claude Opus 5.5' },
];

export type AiProviders = Record<AiFeature, AiProvider>;

/** 설정 문서가 없거나 값이 빠졌을 때 — 모두 Claude(실패하면 Gemini로 넘어간다) */
export const DEFAULT_AI_PROVIDERS: AiProviders = { consult: 'claude', summary: 'claude', lawReview: 'claude' };

/** 설정을 읽지 못했을 때(Firestore 오류) — 검증된 Gemini 흐름으로 */
export const SAFE_AI_PROVIDERS: AiProviders = { consult: 'gemini', summary: 'gemini', lawReview: 'gemini' };

const isProvider = (v: unknown): v is AiProvider => v === 'gemini' || v === 'claude';

/** 저장된 값(또는 요청 값) → 빠진·틀린 값은 기본(Claude)으로 채운 설정 */
export function normalizeAiProviders(raw: unknown): AiProviders {
    const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const out = { ...DEFAULT_AI_PROVIDERS };
    for (const f of AI_FEATURES) if (isProvider(o[f.key])) out[f.key] = o[f.key] as AiProvider;
    return out;
}

/** 요청 값 검사 — 모든 기능에 gemini·claude 중 하나가 있어야 한다. 문제가 있으면 사용자에게 보일 문구 */
export function aiProvidersProblem(raw: unknown): string | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'AI 설정 값이 올바르지 않습니다.';
    const o = raw as Record<string, unknown>;
    const known = new Set<string>(AI_FEATURES.map((f) => f.key));
    if (Object.keys(o).some((k) => !known.has(k))) return '알 수 없는 기능이 들어 있습니다.';
    for (const f of AI_FEATURES) if (!isProvider(o[f.key])) return `'${f.label}'의 AI를 골라 주세요.`;
    return null;
}

export const PROVIDER_LABEL: Record<AiProvider, string> = { gemini: 'Google Gemini', claude: 'Anthropic Claude' };
