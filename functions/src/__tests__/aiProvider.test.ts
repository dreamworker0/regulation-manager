/**
 * aiProvider.test.ts — 기능별 AI 공급자 설정(2026-12-01)
 *   - 설정 값 정리·검사(shared/ai/providers)
 *   - Claude를 고른 기능: Claude 먼저 → 실패하면 Gemini(hydrogen) 한 번 — 세 번 시도하지 않는다(함수 시간)
 *   - Gemini(기본): 지금처럼 hydrogen → 실패하면 기본 모델
 *   - 법령 점검은 지시문 종류(법령 고르기·비교)에 맞는 답 모양을 고른다
 *   - 설정 읽기: 1분 기억, 문서가 없으면 모두 Claude(기본), 읽기 실패면 모두 Gemini
 *   - setAiSettings: 시스템관리자만, 값 검사, 바꾼 기록 남김
 */
const mockSettingsGet = jest.fn();
const mockTx = { get: jest.fn(), set: jest.fn() };
const mockRequireSuperAdmin = jest.fn();
jest.mock("firebase-functions/v2/https", () => {
    class HttpsError extends Error {
        constructor(public code: string, message: string) {
            super(message);
        }
    }
    return { HttpsError, onCall: (_o: unknown, h: unknown) => h };
});
jest.mock("firebase-admin/firestore", () => ({ FieldValue: { serverTimestamp: () => "SERVER_TS" }, Timestamp: { now: () => "NOW" } }));
jest.mock("../core/firebase", () => ({
    db: {
        collection: () => ({ doc: () => ({ get: (...a: unknown[]) => mockSettingsGet(...a) }) }),
        runTransaction: async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx),
    },
}));
jest.mock("../core/appCheck", () => ({ ENFORCE_APP_CHECK: false }));
jest.mock("../core/params", () => ({ GEMINI_API_KEY: {}, ANTHROPIC_API_KEY: { value: () => "" }, LAW_OC: { value: () => "" } }));
jest.mock("../core/gemini", () => ({ generateAiContent: jest.fn() }));
jest.mock("../utils/rateLimit", () => ({ checkRateLimitByUid: jest.fn().mockResolvedValue(undefined), checkGlobalBudget: jest.fn().mockResolvedValue(false), checkOrgDailyAi: (...a: unknown[]) => mockOrgDaily(...a) }));
const mockOrgDaily = jest.fn().mockResolvedValue(undefined);
jest.mock("../utils/helpers", () => ({
    log: jest.fn(),
    wrapCallableHandler: (_n: string, _o: unknown, h: unknown) => h,
    wrapHandler: (_n: string, h: unknown) => h,
    requireSuperAdmin: (...a: unknown[]) => mockRequireSuperAdmin(...a),
    requireSuperAdminDoc: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../regulation/access", () => ({}));
jest.mock("../regulation/store", () => ({}));

import { aiProvidersProblem, normalizeAiProviders, DEFAULT_AI_PROVIDERS, SAFE_AI_PROVIDERS } from "../../../shared/ai/providers";
import { summaryAi, SUMMARY_CLAUDE, SUMMARY_MODEL } from "../regulation/aiSummary";
import { consultAi, CONSULT_CLAUDE, CONSULT_MODEL } from "../regulation/aiConsult";
import { reviewAi, LAW_REVIEW_CLAUDE, LAW_SUGGEST_CLAUDE, REVIEW_MODEL } from "../law/lawReview";
import { clearAiSettingsCache, getAiProvider, getAiProviders } from "../core/aiSettings";
import { generateClaudeContent } from "../core/claude";
import { setAiSettings } from "../handlers/callable/setAiSettings";

const fail = (msg: string) => jest.fn().mockRejectedValue(new Error(msg));

describe("설정 값 정리·검사", () => {
    it("빠지거나 틀린 값은 기본(Claude)으로 채운다", () => {
        expect(normalizeAiProviders(undefined)).toEqual({ consult: "claude", summary: "claude", lawReview: "claude" });
        expect(normalizeAiProviders({ consult: "gemini", summary: "openai", other: "gemini" })).toEqual({ consult: "gemini", summary: "claude", lawReview: "claude" });
    });
    it("요청은 세 기능 모두 gemini·claude 중 하나여야 한다", () => {
        expect(aiProvidersProblem({ consult: "claude", summary: "gemini", lawReview: "claude" })).toBeNull();
        expect(aiProvidersProblem({ consult: "claude", summary: "gemini" })).toMatch(/법령 대조 점검/);
        expect(aiProvidersProblem({ consult: "claude", summary: "gemini", lawReview: "claude", qa: "claude" })).toMatch(/알 수 없는 기능/);
        expect(aiProvidersProblem(["claude"])).toMatch(/올바르지/);
    });
});

describe("Claude를 고른 기능 — Claude 먼저, 실패하면 hydrogen 한 번", () => {
    it.each([
        ["개정 요약", summaryAi, SUMMARY_CLAUDE, SUMMARY_MODEL],
        ["AI와 상의", consultAi, CONSULT_CLAUDE, CONSULT_MODEL],
    ] as const)("%s: Claude가 답하면 Gemini를 부르지 않는다", async (_n, fn, claudeCall, _g) => {
        const gen = jest.fn();
        const claude = jest.fn().mockResolvedValue('{"ok":1}');
        const used: string[] = [];
        await expect(fn("p", gen as never, used, "claude", claude as never)).resolves.toBe('{"ok":1}');
        expect(gen).not.toHaveBeenCalled();
        expect(claude).toHaveBeenCalledWith("p", claudeCall);
        expect(used).toEqual([claudeCall.model]);
    });

    it.each([
        ["개정 요약", summaryAi, SUMMARY_MODEL],
        ["AI와 상의", consultAi, CONSULT_MODEL],
    ] as const)("%s: Claude가 실패하면 hydrogen으로 답한다", async (_n, fn, geminiModel) => {
        const gen = jest.fn().mockResolvedValue("{}");
        const used: string[] = [];
        await expect(fn("p", gen as never, used, "claude", fail("credit balance is too low") as never)).resolves.toBe("{}");
        expect(gen).toHaveBeenCalledTimes(1);
        expect(gen.mock.calls[0]![2]).toBe(geminiModel);
        expect(used).toEqual([geminiModel]);
    });

    it.each([
        ["개정 요약", summaryAi],
        ["AI와 상의", consultAi],
    ] as const)("%s: Claude·hydrogen 둘 다 실패하면 기본 모델까지 가지 않고 실패한다", async (_n, fn) => {
        const gen = fail("hydrogen down");
        await expect(fn("p", gen as never, [], "claude", fail("claude down") as never)).rejects.toThrow("hydrogen down");
        expect(gen).toHaveBeenCalledTimes(1);
    });

    it("Gemini(기본)는 지금처럼 hydrogen → 기본 모델이고 Claude를 부르지 않는다", async () => {
        const gen = jest.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce("{}");
        const claude = jest.fn();
        const used: string[] = [];
        await expect(consultAi("p", gen as never, used, "gemini", claude as never)).resolves.toBe("{}");
        expect(claude).not.toHaveBeenCalled();
        expect(gen).toHaveBeenCalledTimes(2);
        expect(used).toEqual(["default"]);
    });
});

describe("법령 대조 점검의 Claude 답 모양", () => {
    it("비교 지시문(findings)과 법령 고르기 지시문(refs)에 맞는 스키마를 쓴다", async () => {
        const claude = jest.fn().mockResolvedValue("{}");
        await reviewAi('출력은 JSON 하나: {"findings": []}', jest.fn() as never, [], "claude", claude as never);
        await reviewAi('출력은 JSON 하나: {"refs": []}', jest.fn() as never, [], "claude", claude as never);
        expect(claude.mock.calls[0]![1]).toBe(LAW_REVIEW_CLAUDE);
        expect(claude.mock.calls[1]![1]).toBe(LAW_SUGGEST_CLAUDE);
        expect(LAW_REVIEW_CLAUDE.model).toBe("claude-opus-5-5");
    });
    it("Claude가 실패하면 hydrogen으로", async () => {
        const gen = jest.fn().mockResolvedValue("{}");
        const used: string[] = [];
        await reviewAi('{"findings": []}', gen as never, used, "claude", fail("timeout") as never);
        expect(used).toEqual([REVIEW_MODEL]);
    });
});

describe("Claude 답 모양(스키마)", () => {
    const walk = (s: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] => {
        if (s && typeof s === "object") {
            const o = s as Record<string, unknown>;
            if (o.type === "object") out.push(o);
            Object.values(o).forEach((v) => (Array.isArray(v) ? v.forEach((x) => walk(x, out)) : walk(v, out)));
        }
        return out;
    };
    it.each([SUMMARY_CLAUDE, CONSULT_CLAUDE, LAW_SUGGEST_CLAUDE, LAW_REVIEW_CLAUDE])("모든 객체가 칸을 모두 필수로, 다른 칸은 금지", (c) => {
        const objs = walk(c.schema);
        expect(objs.length).toBeGreaterThan(0);
        for (const o of objs) {
            expect(o.additionalProperties).toBe(false);
            expect(o.required).toEqual(Object.keys(o.properties as object));
        }
    });
    it("키가 없으면 Claude를 부르지 않고 실패한다(→ Gemini로 넘어감)", async () => {
        await expect(generateClaudeContent("p", SUMMARY_CLAUDE)).rejects.toThrow(/ANTHROPIC_API_KEY/);
    });
});

describe("설정 읽기", () => {
    beforeEach(() => {
        clearAiSettingsCache();
        mockSettingsGet.mockReset();
    });
    it("저장된 값을 읽고 1분 동안 다시 읽지 않는다", async () => {
        mockSettingsGet.mockResolvedValue({ get: () => ({ consult: "gemini" }) });
        expect(await getAiProvider("consult")).toBe("gemini");
        expect(await getAiProvider("lawReview")).toBe("claude"); // 빠진 값은 기본(Claude)
        expect(mockSettingsGet).toHaveBeenCalledTimes(1);
    });
    it("문서가 없으면 모두 Claude", async () => {
        mockSettingsGet.mockResolvedValue({ get: () => undefined });
        expect(await getAiProviders()).toEqual(DEFAULT_AI_PROVIDERS);
    });
    it("읽기에 실패하면 모두 Gemini(검증된 흐름)", async () => {
        mockSettingsGet.mockRejectedValue(new Error("unavailable"));
        expect(await getAiProviders()).toEqual(SAFE_AI_PROVIDERS);
    });
});

describe("setAiSettings", () => {
    const call = (data: unknown) => (setAiSettings as unknown as (r: unknown) => Promise<{ providers: unknown }>)({ auth: { uid: "s1" }, data });
    beforeEach(() => {
        mockRequireSuperAdmin.mockReset();
        mockTx.get.mockReset();
        mockTx.set.mockReset();
    });
    it("시스템관리자가 아니면 거부한다", async () => {
        mockRequireSuperAdmin.mockImplementation(() => {
            throw new Error("permission-denied");
        });
        await expect(call({ providers: { consult: "claude", summary: "gemini", lawReview: "gemini" } })).rejects.toThrow("permission-denied");
        expect(mockTx.set).not.toHaveBeenCalled();
    });
    it("값이 틀리면 거부한다", async () => {
        await expect(call({ providers: { consult: "gpt" } })).rejects.toMatchObject({ code: "invalid-argument" });
    });
    it("저장하고 바꾼 기록을 앞에 붙인다(최근 20건)", async () => {
        const old = Array.from({ length: 20 }, (_, i) => ({ at: i }));
        mockTx.get.mockResolvedValue({ get: (k: string) => (k === "providers" ? undefined : old) });
        const providers = { consult: "claude", summary: "gemini", lawReview: "claude" };
        await expect(call({ providers })).resolves.toEqual({ providers });
        const written = mockTx.set.mock.calls[0]![1];
        expect(written.providers).toEqual(providers);
        expect(written.updatedBy).toBe("s1");
        expect(written.history).toHaveLength(20);
        expect(written.history[0]).toEqual({ at: "NOW", by: "s1", before: DEFAULT_AI_PROVIDERS, after: providers });
    });
});
