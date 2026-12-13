/**
 * aiImport.test.ts — AI 원문 정리 (2026-11-14)
 *   - 글자가 그대로인 묶음만 받아들이고, 글자가 바뀌거나 실패한 묶음은 원문을 쓴다
 *   - 토글이 꺼져 있으면 거부, 너무 긴 원문은 거부
 */
const mockGenerate = jest.fn();
const mockFeature = jest.fn();
jest.mock("firebase-functions/v2/https", () => {
    class HttpsError extends Error {
        constructor(public code: string, message: string) {
            super(message);
        }
    }
    return { HttpsError, onCall: (_o: unknown, h: unknown) => h };
});
jest.mock("../core/firebase", () => ({ db: { doc: () => ({ get: async () => ({ get: (k: string) => mockFeature(k) }) }) } }));
jest.mock("../core/appCheck", () => ({ ENFORCE_APP_CHECK: false }));
jest.mock("../core/params", () => ({ GEMINI_API_KEY: {} }));
jest.mock("../core/gemini", () => ({ generateAiContent: (...a: unknown[]) => mockGenerate(...a) }));
jest.mock("../utils/rateLimit", () => ({ checkRateLimitByUid: jest.fn().mockResolvedValue(undefined), checkGlobalBudget: jest.fn().mockResolvedValue(false), checkOrgDailyAi: (...a: unknown[]) => mockOrgDaily(...a) }));
const mockOrgDaily = jest.fn().mockResolvedValue(undefined);
jest.mock("../utils/helpers", () => ({ log: jest.fn(), wrapCallableHandler: (_n: string, _o: unknown, h: unknown) => h }));
jest.mock("../regulation/access", () => ({ actorOf: () => ({ uid: "u1", role: "admin", orgId: "org1" }), requireEditor: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../regulation/store", () => ({ getRegulation: async () => ({ ref: {}, reg: { name: "복무규정" } }) }));

import { buildCleanPrompt, cleanChunks, cleanImportText, CLEAN_MAX } from "../regulation/aiImport";

describe("cleanChunks", () => {
    it("글자가 그대로면 정리본을, 바뀌었거나 실패하면 원문을 쓴다", async () => {
        const chunks = ["제1조(목적) 이 규정은\n복무를 정한다.", "출장비는 1만원\n으로 한다.", "제3조(근무) 근무는\n8시간이다."];
        const answers = ["```\n제1조(목적) 이 규정은 복무를 정한다.\n```", "출장비는 2만원으로 한다.", new Error("시간 초과")];
        let i = 0;
        const r = await cleanChunks(chunks, async () => {
            const a = answers[i++]!;
            if (a instanceof Error) throw a;
            return a;
        });
        expect(r).toEqual({ text: "제1조(목적) 이 규정은 복무를 정한다.\n출장비는 1만원\n으로 한다.\n제3조(근무) 근무는\n8시간이다.", cleaned: 1, kept: 1, failed: 1 });
    });

    it("지시문에 글자를 바꾸지 말라는 규칙과 원문을 넣는다", () => {
        const p = buildCleanPrompt("제1조 …");
        expect(p).toContain("글자·숫자·문장부호를 바꾸거나 빼거나 더하지 않는다");
        expect(p.endsWith("<원문>\n제1조 …\n</원문>")).toBe(true);
    });
});

describe("cleanImportText", () => {
    const call = (text: string) =>
        (cleanImportText as unknown as (r: unknown) => Promise<{ text: string; cleaned: number; chunks: number }>)({ auth: { uid: "u1" }, data: { orgId: "org1", regId: "r1", text } });
    beforeEach(() => {
        mockGenerate.mockReset();
        mockFeature.mockReset();
    });

    it("토글이 꺼져 있으면 Gemini를 부르지 않고 거부한다", async () => {
        mockFeature.mockReturnValue(undefined);
        await expect(call("제1조 목적")).rejects.toMatchObject({ code: "failed-precondition" });
        expect(mockGenerate).not.toHaveBeenCalled();
    });

    it("너무 긴 원문·빈 원문은 거부한다", async () => {
        await expect(call("가".repeat(CLEAN_MAX + 1))).rejects.toMatchObject({ code: "invalid-argument" });
        await expect(call("  ")).rejects.toMatchObject({ code: "invalid-argument" });
    });

    it("켜져 있으면 정리본을 돌려준다", async () => {
        mockFeature.mockImplementation((k: string) => k === "features.aiImportCleanup");
        mockGenerate.mockResolvedValue("제1조(목적) 이 규정은 복무를 정한다.");
        await expect(call("제1조(목적) 이 규정은\n복무를 정한다.")).resolves.toMatchObject({ text: "제1조(목적) 이 규정은 복무를 정한다.", cleaned: 1, chunks: 1 });
    });

    it("모든 묶음이 실패하면 오류", async () => {
        mockFeature.mockImplementation((k: string) => k === "features.aiImportCleanup");
        mockGenerate.mockRejectedValue(new Error("down"));
        await expect(call("제1조 목적")).rejects.toMatchObject({ code: "internal" });
    });
});
