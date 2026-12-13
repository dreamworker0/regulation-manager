/**
 * aiSummary.test.ts — AI 개정 요약 초안 (2026-11-14)
 *   - 비교 묶음을 지시문 글로(길면 바뀐 줄만·묶음 자르기), 응답 해석(마크다운·번호 제거, 길이 제한)
 *   - 기능 토글이 꺼져 있으면 Gemini를 부르지 않고 거부, 바뀐 것이 없으면 거부, 켜져 있으면 초안을 돌려준다
 */
const mockGenerate = jest.fn();
const mockOrgGet = jest.fn();
const mockRequireEditor = jest.fn().mockResolvedValue(undefined);
const mockLoadState = jest.fn();
jest.mock("firebase-functions/v2/https", () => {
    class HttpsError extends Error {
        constructor(public code: string, message: string) {
            super(message);
        }
    }
    return { HttpsError, onCall: (_o: unknown, h: unknown) => h };
});
jest.mock("../core/firebase", () => ({ db: { doc: () => ({ get: mockOrgGet }) } }));
jest.mock("../core/appCheck", () => ({ ENFORCE_APP_CHECK: false }));
jest.mock("../core/params", () => ({ GEMINI_API_KEY: {} }));
jest.mock("../core/gemini", () => ({ generateAiContent: (...a: unknown[]) => mockGenerate(...a) }));
jest.mock("../utils/rateLimit", () => ({ checkRateLimitByUid: jest.fn().mockResolvedValue(undefined), checkGlobalBudget: jest.fn().mockResolvedValue(false), checkOrgDailyAi: (...a: unknown[]) => mockOrgDaily(...a) }));
const mockOrgDaily = jest.fn().mockResolvedValue(undefined);
jest.mock("../utils/helpers", () => ({ log: jest.fn(), wrapCallableHandler: (_n: string, _o: unknown, h: unknown) => h }));
jest.mock("../regulation/access", () => ({ actorOf: () => ({ uid: "u1", role: "employee", orgId: "org1" }), requireEditor: (...a: unknown[]) => mockRequireEditor(...a) }));
jest.mock("../regulation/store", () => ({ getRegulation: async () => ({ ref: {}, reg: { name: "복무규정" } }), loadState: (...a: unknown[]) => mockLoadState(...a) }));

import { buildSummaryPrompt, describeChanges, draftRevisionSummary, parseSummary, POINTS_MAX, SUMMARY_MODEL, summaryAi } from "../regulation/aiSummary";
import type { Article, CompareGroup } from "../../../shared/regulation";

const art = (id: string, type: Article["type"], number: string, title: string, body: string, parent = "", order = 10): Article => ({ id, order, type, number, title, body, note: "", parent });
const BEFORE = [art("a3", "조", "제3조", "근무시간", ""), art("p2", "항", "②", "", "근무시간은 오전 9시부터 오후 6시까지로 한다.", "a3", 20)];
const AFTER = [art("a3", "조", "제3조", "근무시간", ""), art("p2", "항", "②", "", "근무시간은 오전 8시 30분부터 오후 5시 30분까지로 한다.", "a3", 20)];
const state = (draft: Article[]) => ({ regulationId: "r1", draft, commits: [{ id: "C1", sequence: 1, version: "v1.0", approved: "2026-11-01", effective: "2026-11-01", snapshot: BEFORE, changes: [] }], corrections: [] });

const call = (data: Record<string, unknown> = { orgId: "org1", regId: "r1" }) =>
    (draftRevisionSummary as unknown as (r: unknown) => Promise<{ reason: string; points: string[]; groups: number; omitted: number }>)({ auth: { uid: "u1" }, data });

describe("describeChanges·buildSummaryPrompt", () => {
    const group = (i: number, filler = ""): CompareGroup => ({
        rootId: `a${i}`,
        label: `제${i}조(항목)`,
        summary: "수정: ①(본문)",
        before: [{ text: `제${i}조(항목) ${filler}`, indent: 0, articleId: `a${i}`, changed: false }, { text: "① 예전", indent: 1, articleId: "x", changed: true }],
        after: [{ text: `제${i}조(항목) ${filler}`, indent: 0, articleId: `a${i}`, changed: false }, { text: "① 새것", indent: 1, articleId: "x", changed: true }],
        changes: [],
    });

    it("묶음마다 번호·이름·요약과 현행·개정안 줄을 쓴다", () => {
        const { text, used } = describeChanges([group(3)]);
        expect(used).toBe(1);
        expect(text).toBe("[1] 제3조(항목) — 수정: ①(본문)\n현행:\n  제3조(항목) \n    ① 예전\n개정안:\n  제3조(항목) \n    ① 새것");
    });

    it("길면 바뀐 줄만 남기고, 그래도 길면 묶음을 줄인다", () => {
        const long = "가".repeat(400);
        const { text, used } = describeChanges(Array.from({ length: 40 }, (_, i) => group(i + 1, long)));
        expect(text).not.toContain(long); // 바뀌지 않은 긴 제목 줄은 빠짐
        expect(text).toContain("① 새것");
        expect(used).toBe(40);
        expect(text.length).toBeLessThanOrEqual(16_000);
    });

    it("지시문에 규정 이름·빠진 묶음 수·자료 경계를 넣는다", () => {
        const p = buildSummaryPrompt("복무규정", "[1] …", 3);
        expect(p).toContain("규정 이름: 복무규정");
        expect(p).toContain("빠진 묶음 3개");
        expect(p).toMatch(/<변경>\n\[1\] …\n<\/변경>$/);
        expect(buildSummaryPrompt("복무규정", "x", 0)).not.toContain("빠진 묶음");
    });
});

describe("parseSummary", () => {
    it("JSON에서 사유와 항목을 꺼내고 마크다운·앞 번호·줄바꿈을 정리한다", () => {
        const r = parseSummary('```json\n{"reason":" **근무시간을** 조정함\\n", "points":["1. 제3조제2항: 변경함","- 제4조: 신설함", 7, ""]}\n```');
        expect(r).toEqual({ reason: "근무시간을 조정함", points: ["제3조제2항: 변경함", "제4조: 신설함"] });
    });
    it("항목 수·길이를 자르고, JSON이 아니면 글을 사유로", () => {
        const r = parseSummary(JSON.stringify({ reason: "가".repeat(900), points: Array.from({ length: 50 }, () => "나".repeat(500)) }));
        expect(r.reason).toHaveLength(500);
        expect(r.points).toHaveLength(POINTS_MAX);
        expect(r.points[0]).toHaveLength(300);
        expect(parseSummary("그냥 글")).toEqual({ reason: "그냥 글", points: [] });
    });
});

describe("draftRevisionSummary", () => {
    beforeEach(() => {
        mockGenerate.mockReset();
        mockOrgGet.mockReset();
        mockLoadState.mockReset();
    });

    it("기능 토글이 꺼져 있으면 Gemini를 부르지 않고 거부한다", async () => {
        mockOrgGet.mockResolvedValue({ get: () => undefined });
        await expect(call()).rejects.toMatchObject({ code: "failed-precondition" });
        expect(mockGenerate).not.toHaveBeenCalled();
        expect(mockRequireEditor).toHaveBeenCalled(); // 편집 권한부터 본다
    });

    it("초안이 최신 확정본과 같으면 거부한다", async () => {
        mockOrgGet.mockResolvedValue({ get: (k: string) => k === "features.aiRevisionSummary" });
        mockLoadState.mockResolvedValue(state(BEFORE));
        await expect(call()).rejects.toMatchObject({ code: "failed-precondition", message: expect.stringContaining("변경이 없습니다") });
        expect(mockGenerate).not.toHaveBeenCalled();
    });

    it("켜져 있고 바뀐 조문이 있으면 비교 결과를 보내 초안을 돌려준다", async () => {
        mockOrgGet.mockResolvedValue({ get: (k: string) => k === "features.aiRevisionSummary" });
        mockLoadState.mockResolvedValue(state(AFTER));
        mockGenerate.mockResolvedValue('{"reason":"근무시간을 조정함","points":["제3조제2항: 근무시간을 변경함"]}');
        await expect(call()).resolves.toEqual({ reason: "근무시간을 조정함", points: ["제3조제2항: 근무시간을 변경함"], groups: 1, omitted: 0 });
        const prompt = mockGenerate.mock.calls[0][0] as string;
        // 2026-11-16 평가로 고른 요약 모델로 부른다
        expect(mockGenerate.mock.calls[0][2]).toBe(SUMMARY_MODEL);
        expect(prompt).toContain("오전 9시부터 오후 6시까지");
        expect(prompt).toContain("오전 8시 30분부터 오후 5시 30분까지");
    });

    it("규정 ID가 없으면 거부한다", async () => {
        await expect(call({ orgId: "org1" })).rejects.toMatchObject({ code: "invalid-argument" });
    });
});

describe("summaryAi", () => {
    it("요약 모델(생각 수준 낮음)로 부르고, 실패하면 기본 모델로 한 번 더 — 실제로 답한 모델을 적는다", async () => {
        const gen = jest.fn().mockRejectedValueOnce(new Error("모델 중단")).mockResolvedValueOnce("{}");
        const models: string[] = [];
        await expect(summaryAi("p", gen as never, models)).resolves.toBe("{}");
        expect(gen.mock.calls[0]![2]).toBe(SUMMARY_MODEL);
        expect(gen.mock.calls[0]![3]).toMatchObject({ thinkingConfig: { thinkingLevel: "LOW" } });
        expect(gen.mock.calls[1]![2]).toBeUndefined();
        expect(models).toEqual(["default"]);
    });
});
