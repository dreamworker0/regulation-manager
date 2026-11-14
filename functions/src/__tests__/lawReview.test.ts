/**
 * lawReview.test.ts — 법령 대조 점검 (2026-11-14)
 *   - 본문 인용 + AI가 고른 후보를 합치고, 법제처에 없는 것은 버린다(본문 인용만 알림)
 *   - AI 결과는 보낸 규정 조문·받은 법령 열쇠만 인정하고, 어긋남을 먼저
 */
jest.mock("firebase-functions/v2/https", () => ({ HttpsError: class extends Error {}, onCall: (_o: unknown, h: unknown) => h }));
jest.mock("../core/firebase", () => ({ db: {} }));
jest.mock("../core/appCheck", () => ({ ENFORCE_APP_CHECK: false }));
jest.mock("../core/params", () => ({ LAW_OC: { value: () => "" }, GEMINI_API_KEY: {} }));
jest.mock("../core/gemini", () => ({ generateAiContent: jest.fn() }));
jest.mock("../utils/rateLimit", () => ({}));
jest.mock("../utils/helpers", () => ({ log: jest.fn(), wrapCallableHandler: (_n: string, _o: unknown, h: unknown) => h }));
jest.mock("../regulation/access", () => ({}));
jest.mock("../regulation/store", () => ({}));
jest.mock("../law/lawCache", () => ({ cached: jest.fn() }));

import { buildReviewPrompt, buildSuggestPrompt, citedRefs, parseReview, parseSuggestions, REVIEW_MODEL, reviewAi, reviewItems, reviewLaws, reviewLogSummary, type FetchedLaw } from "../law/lawReview";
import { LawApiError, type LawHit } from "../law/lawApi";
import type { Article } from "../../../shared/regulation";

const art = (id: string, type: Article["type"], number: string, title: string, body: string, parent = ""): Article => ({ id, order: 10, type, number, title, body, note: "", parent });
const ROWS = [
    art("a1", "조", "제1조", "목적", "이 규정은 직원의 복무에 관한 사항을 정한다."),
    art("a3", "조", "제3조", "근무시간", "직원의 근무시간은 1일 8시간, 1주 40시간으로 한다."),
    art("a5", "조", "제5조", "연차", "연차휴가는 「근로기준법」 제60조에 따라 1년에 10일을 준다."),
];
const HIT: LawHit = { name: "근로기준법", shortName: "", lawId: "001872", mst: "265959", effective: "20261008", promulgated: "20260401", status: "현행", kind: "법률" };
const ARTICLE = (jo: number) => ({ label: `제${jo}조(조문)`, text: `제${jo}조 본문`, lawName: "근로기준법", effective: "20261008", promulgated: "20260401" });

describe("규정 조문 고르기와 본문 인용", () => {
    it("조문에 [#n]을 붙이고, 본문의 「법령」 제N조를 그 조문 열쇠와 묶는다", () => {
        const { items, partial } = reviewItems(ROWS);
        expect(partial).toBe(false);
        expect(items.map((it) => [it.key, it.label])).toEqual([
            ["#1", "제1조(목적)"],
            ["#2", "제3조(근무시간)"],
            ["#3", "제5조(연차)"],
        ]);
        expect(citedRefs(ROWS, items)).toEqual([{ law: "근로기준법", jo: 60, branch: 0, items: ["#3"], cited: true }]);
    });

    it("너무 길면 앞에서부터만(partial)", () => {
        const r = reviewItems(ROWS, 60);
        expect(r.partial).toBe(true);
        expect(r.items.length).toBeLessThan(3);
    });
});

describe("AI 후보 읽기", () => {
    const { items } = reviewItems(ROWS);
    it("이름 꼴·조 번호·있는 규정 조문만 받고, 같은 조는 합친다", () => {
        const text = JSON.stringify({
            refs: [
                { law: "근로기준법", article: "제50조", items: ["#2"] },
                { law: "「근로기준법」", article: "제 50 조", items: [2, "#9"] },
                { law: "근로기준법 시행령", article: "제30조의2", items: ["#3"] },
                { law: "무슨 지침", article: "제1조", items: ["#1"] },
                { law: "근로기준법", article: "50", items: ["#2"] },
                { law: "근로기준법", article: "제51조", items: ["#99"] },
            ],
        });
        expect(parseSuggestions(text, items)).toEqual([
            { law: "근로기준법", jo: 50, branch: 0, items: ["#2"], cited: false },
            { law: "근로기준법 시행령", jo: 30, branch: 2, items: ["#3"], cited: false },
        ]);
        expect(parseSuggestions("```json\n{}\n```", items)).toEqual([]);
        expect(parseSuggestions("말뿐인 답", items)).toEqual([]);
    });

    it("후보 고르기 요청에 이미 적힌 인용을 다시 넣지 말라고 적는다", () => {
        const p = buildSuggestPrompt(items, citedRefs(ROWS, items));
        expect(p).toContain("근로기준법 제60조");
        expect(p).toContain("[#2] 제3조(근무시간) 직원의 근무시간은");
    });
});

describe("AI 비교 결과 읽기", () => {
    const { items } = reviewItems(ROWS);
    const laws: FetchedLaw[] = [{ key: "L1", name: "근로기준법", label: "제60조(연차 유급휴가)", text: "15일의 유급휴가", effective: "2026-10-08", url: "u", items: ["#3"], cited: true, changedAfterReg: false }];
    it("받은 법령·보낸 조문만 인정하고 어긋남을 먼저 둔다", () => {
        const text = JSON.stringify({
            findings: [
                { level: "check", items: ["#3"], law: "L1", regulation: "a", lawRule: "b", reason: "확인 필요" },
                { level: "conflict", items: ["#3", "#3"], law: "[L1]", regulation: "**10일**", lawRule: "15일", reason: "법보다 적다" },
                { level: "conflict", items: ["#3"], law: "L9", regulation: "", lawRule: "", reason: "없는 법령" },
                { level: "conflict", items: ["#77"], law: "L1", regulation: "", lawRule: "", reason: "없는 조문" },
                { level: "conflict", items: ["#3"], law: "L1", regulation: "", lawRule: "" },
            ],
        });
        const r = parseReview(text, items, laws);
        expect(r.map((f) => [f.level, f.reason, f.items.map((i) => i.label), f.law.label])).toEqual([
            ["conflict", "법보다 적다", ["제5조(연차)"], "제60조(연차 유급휴가)"],
            ["check", "확인 필요", ["제5조(연차)"], "제60조(연차 유급휴가)"],
        ]);
        expect(r[0]!.regulation).toBe("10일");
        expect(buildReviewPrompt(items, laws)).toContain("[L1] 근로기준법 제60조(연차 유급휴가) (비교할 규정: #3)\n15일의 유급휴가");
    });
});

describe("reviewLaws", () => {
    it("인용·AI 후보를 법제처에서 확인하고, 없는 AI 후보는 조용히 버리며, 본문 인용이 없으면 알린다", async () => {
        const prompts: string[] = [];
        const ai = jest
            .fn()
            .mockResolvedValueOnce(JSON.stringify({ refs: [{ law: "근로기준법", article: "제50조", items: ["#2"] }, { law: "없는법", article: "제1조", items: ["#1"] }, { law: "근로기준법", article: "제60조", items: ["#3"] }] }))
            .mockResolvedValueOnce(JSON.stringify({ findings: [{ level: "conflict", items: ["#3"], law: "L1", regulation: "10일", lawRule: "15일", reason: "법보다 적다" }] }));
        const r = await reviewLaws(
            ROWS,
            {
                ai: (p) => (prompts.push(p), ai(p)),
                search: async (name) => (name === "근로기준법" ? HIT : null),
                article: async (_mst, jo) => (jo === 50 || jo === 60 ? ARTICLE(jo) : null),
            },
            "2026-01-01",
        );
        expect(r.checked.map((c) => [c.key, c.label, c.cited, c.items.map((i) => i.label)])).toEqual([
            ["L1", "제60조(조문)", true, ["제5조(연차)"]],
            ["L2", "제50조(조문)", false, ["제3조(근무시간)"]],
        ]);
        expect(r.notFound).toEqual([]);
        expect(r.findings).toHaveLength(1);
        expect(prompts[1]).toContain("[L2] 근로기준법 제50조(조문)");
        expect(r.checked[0]!.effective).toBe("2026-10-08");
        // 법령 시행일(2026-10-08)이 규정 승인일(2026-01-01)보다 뒤 — 규정을 만든 뒤 법이 바뀌었다
        expect(r.checked.map((c) => c.changedAfterReg)).toEqual([true, true]);
    });

    it("본문 인용이 법제처에 없으면 알리고, 비교할 법령이 없으면 비교를 부르지 않는다", async () => {
        const ai = jest.fn().mockResolvedValueOnce(JSON.stringify({ refs: [] }));
        const r = await reviewLaws(ROWS, { ai, search: async () => null, article: async () => null });
        expect(r.notFound).toEqual(["근로기준법 제60조"]);
        expect(r.checked).toEqual([]);
        expect(r.findings).toEqual([]);
        expect(ai).toHaveBeenCalledTimes(1);
    });

    it("법제처 응답 오류는 '찾지 못함'과 구분해 unavailable로 알린다", async () => {
        const ai = jest.fn().mockResolvedValueOnce(JSON.stringify({ refs: [{ law: "근로기준법", article: "제50조", items: ["#2"] }] }));
        const r = await reviewLaws(ROWS, {
            ai,
            search: async () => {
                throw new LawApiError("법제처 응답이 잠시 불안정합니다.");
            },
            article: async () => null,
        });
        expect(r.notFound).toEqual([]);
        expect(r.unavailable).toEqual(["근로기준법 제60조", "근로기준법 제50조"]);
        expect(r.checked).toEqual([]);
    });

    it("인증키 오류는 위로 올린다", async () => {
        const ai = jest.fn().mockResolvedValueOnce(JSON.stringify({ refs: [] }));
        await expect(
            reviewLaws(ROWS, {
                ai,
                search: async () => {
                    throw new LawApiError("법제처 OPEN API 인증키가 올바르지 않습니다.");
                },
                article: async () => null,
            }),
        ).rejects.toThrow("인증키");
    });
});

describe("reviewAi — 점검 모델", () => {
    it("gemini-4-hydrogen을 생각 수준 낮음으로 부른다", async () => {
        const gen = jest.fn().mockResolvedValue("{}");
        await expect(reviewAi("p", gen)).resolves.toBe("{}");
        expect(REVIEW_MODEL).toBe("gemini-4-hydrogen");
        expect(gen).toHaveBeenCalledWith("p", undefined, "gemini-4-hydrogen", { responseMimeType: "application/json", temperature: 0.1, thinkingConfig: { thinkingLevel: "LOW" } });
    });

    it("점검 모델이 실패하면 기본 모델로 한 번 더 시도한다", async () => {
        const gen = jest.fn().mockRejectedValueOnce(new Error("404 model not found")).mockResolvedValueOnce("{\"refs\":[]}");
        await expect(reviewAi("p", gen)).resolves.toBe("{\"refs\":[]}");
        expect(gen).toHaveBeenLastCalledWith("p", undefined, undefined, { responseMimeType: "application/json", temperature: 0.1 });
    });
});

describe("서버 기록 요약", () => {
    it("실제로 답한 모델을 적는다 — 실패해 기본 모델로 넘어가면 그것도", async () => {
        const used: string[] = [];
        await reviewAi("p", jest.fn().mockResolvedValue("{}"), used);
        await reviewAi("p", jest.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce("{}"), used);
        expect(used).toEqual(["gemini-4-hydrogen", "default"]);
    });

    it("수준·조문 번호·법령 조문·모델만 남기고 규정 문장과 AI 설명은 넣지 않는다", async () => {
        const ai = jest
            .fn()
            .mockResolvedValueOnce(JSON.stringify({ refs: [] }))
            .mockResolvedValueOnce(JSON.stringify({ findings: [{ level: "conflict", items: ["#3"], law: "L1", regulation: "1년에 10일을 준다", lawRule: "15일", reason: "법보다 적다" }] }));
        const r = await reviewLaws(ROWS, { ai, search: async () => HIT, article: async (_m, jo) => ARTICLE(jo) }, "2027-01-01");
        const sum = reviewLogSummary(r, ["gemini-4-hydrogen", "gemini-4-hydrogen"]);
        expect(sum).toEqual({
            models: ["gemini-4-hydrogen"],
            fallback: false,
            checked: 1,
            findings: 1,
            notFound: 0,
            unavailable: 0,
            partial: false,
            changedAfterReg: 0,
            laws: ["근로기준법 제60조(조문) (인용)"],
            marks: [{ level: "conflict", at: ["제5조(연차)"], law: "근로기준법 제60조(조문)" }],
        });
        const text = JSON.stringify(sum);
        for (const secret of ["10일", "법보다 적다", "15일", "연차휴가는"]) expect(text).not.toContain(secret);
    });
});
