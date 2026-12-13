/**
 * aiConsult.test.ts — AI와 상의 (2026-11-15)
 *   - 보낸 조문만 근거·고칠 대상으로 인정하고, 모양이 틀린 제안·바뀐 게 없는 제안은 버린다
 *   - 새 조문은 상위 구분 규칙(ALLOWED_PARENTS)을 지켜야 한다
 *   - 토글이 꺼져 있으면 Gemini를 부르지 않고 거부한다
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

import type { Article } from "../../../shared/regulation";

const row = (id: string, type: Article["type"], number: string, title: string, body: string, parent = "", order = 0): Article => ({ id, order, type, number, title, body, note: "", parent });
const ROWS: Article[] = [
    row("c1", "장", "제1장", "총칙", "", "", 10),
    row("a1", "조", "제1조", "목적", "이 규정은 직원의 복무를 정한다.", "c1", 20),
    row("a2", "조", "제2조", "출장", "", "c1", 30),
    row("p1", "항", "①", "", "출장은 필요시 등 기관장 승인을 받는다.", "a2", 40),
];
jest.mock("../regulation/store", () => ({ getRegulation: async () => ({ ref: {}, reg: { name: "복무규정", headCommitId: null } }), loadDraft: async () => ROWS }));

import { buildConsultPrompt, consultAi, consultDraft, CONSULT_MODEL, parseConsult } from "../regulation/aiConsult";
import { buildCorpus } from "../regulation/aiQa";

const corpus = buildCorpus([{ regId: "r1", regName: "복무규정", version: "", effective: "", rows: ROWS }]);
const keyOf = (id: string) => corpus.find((c) => c.articleId === id)!.key;

describe("parseConsult", () => {
    it("근거는 보낸 조문만, 고치기는 바뀐 것만, 새 조는 상위 규칙을 지킨 것만 받는다", () => {
        const text = JSON.stringify({
            answer: "징계 조항이 없습니다 [#2].\n출장 조항의 '필요시 등'은 모호합니다.",
            cites: [keyOf("p1"), "#99", keyOf("p1")],
            suggestions: [
                { action: "modify", target: keyOf("p1"), body: "출장은 업무상 필요한 경우 기관장 승인을 받는다.", reason: "모호한 표현" },
                { action: "modify", target: keyOf("a1"), body: "이 규정은 직원의 복무를 정한다.", reason: "그대로" },
                { action: "add", parent: keyOf("c1"), type: "조", number: "제3조", title: "징계", body: "직원이 이 규정을 위반하면 ○○위원회 의결로 징계할 수 있다.", reason: "징계 절차 없음" },
                { action: "add", parent: keyOf("c1"), type: "항", number: "①", body: "장 아래 항은 안 된다", reason: "" },
                { action: "add", parent: "#99", type: "조", number: "제9조", title: "없는 상위", body: "", reason: "" },
            ],
            law: false,
        });
        const r = parseConsult(text, corpus, ROWS, false);
        expect(r.answer).toBe("징계 조항이 없습니다.\n출장 조항의 '필요시 등'은 모호합니다.");
        expect(r.citations).toEqual([{ articleId: "p1", label: "제2조 ①" }]);
        expect(r.suggestions).toEqual([
            {
                action: "modify",
                articleId: "p1",
                label: "제2조 ①",
                type: "항",
                before: { title: "", body: "출장은 필요시 등 기관장 승인을 받는다." },
                after: { title: "", body: "출장은 업무상 필요한 경우 기관장 승인을 받는다." },
                reason: "모호한 표현",
            },
            { action: "add", type: "조", number: "제3조", title: "징계", body: "직원이 이 규정을 위반하면 ○○위원회 의결로 징계할 수 있다.", parent: "c1", parentLabel: "제1장 총칙", reason: "징계 절차 없음" },
        ]);
        expect(r.law).toBe(false);
    });

    it("조 제목 없는 새 조·본문 없는 항 고치기는 조문 규칙에 맞지 않아 버린다, 제안은 5개까지", () => {
        const many = Array.from({ length: 7 }, (_, i) => ({ action: "add", parent: "", type: "조", number: `제${10 + i}조`, title: `제목${i}`, body: "본문", reason: "" }));
        const text = JSON.stringify({
            answer: "답",
            suggestions: [{ action: "add", parent: "", type: "조", number: "제9조", title: "", body: "제목 없음" }, { action: "modify", target: keyOf("p1"), body: "" }, ...many],
        });
        const r = parseConsult(text, corpus, ROWS, false);
        expect(r.suggestions.map((s) => (s.action === "add" ? s.number : s.label))).toEqual(["제10조", "제11조", "제12조", "제13조", "제14조"]);
    });

    // 2026-11-15 빈 초안에서 새 장과 그 아래 조를 한 번에 — "new:N"이 같은 답의 N번째 제안을 가리킨다
    it("같은 답의 새 장 아래 조는 parentRef로 잇고, 앞에 없는 제안·맞지 않는 구분을 가리키면 버린다", () => {
        const text = JSON.stringify({
            answer: "총칙부터 만드세요.",
            suggestions: [
                { action: "add", parent: "", type: "조", number: "제1조", title: "", body: "제목 없어 버려짐" },
                { action: "add", parent: "", type: "장", number: "제1장", title: "총칙", body: "" },
                { action: "add", parent: "new:2", type: "조", number: "제1조", title: "목적", body: "이 규정은 인사를 정한다." },
                { action: "add", parent: "new:1", type: "조", number: "제2조", title: "버려진 제안 아래", body: "본문" },
                { action: "add", parent: "new:3", type: "항", number: "①", body: "새 조 아래 항" },
                { action: "add", parent: "new:9", type: "조", number: "제3조", title: "없는 제안 아래", body: "본문" },
                { action: "add", parent: "new:2", type: "항", number: "①", body: "장 아래 항은 안 된다" },
            ],
        });
        const r = parseConsult(text, buildCorpus([{ regId: "r1", regName: "인사규정", version: "", effective: "", rows: [] }]), [], false);
        expect(r.suggestions).toEqual([
            { action: "add", type: "장", number: "제1장", title: "총칙", body: "", parent: "", parentLabel: "", reason: "" },
            { action: "add", type: "조", number: "제1조", title: "목적", body: "이 규정은 인사를 정한다.", parent: "", parentLabel: "제1장 총칙", parentRef: 0, reason: "" },
            { action: "add", type: "항", number: "①", title: "", body: "새 조 아래 항", parent: "", parentLabel: "제1조 목적", parentRef: 1, reason: "" },
        ]);
    });

    it("장·절은 제목이 없으면 버린다, 방식별 상한(max)까지 받는다", () => {
        const chapters = Array.from({ length: 8 }, (_, i) => ({ action: "add", parent: "", type: "장", number: `제${i + 1}장`, title: i === 0 ? "" : `장${i}`, body: "" }));
        const r = parseConsult(JSON.stringify({ answer: "목차", suggestions: chapters }), corpus, ROWS, false, 40);
        expect(r.suggestions.map((s) => (s.action === "add" ? s.number : ""))).toEqual(["제2장", "제3장", "제4장", "제5장", "제6장", "제7장", "제8장"]);
    });

    it("법령 질문 표시를 옮기고, JSON이 아니면 글만 답으로 쓴다", () => {
        expect(parseConsult(JSON.stringify({ answer: "근로기준법과 관련 있습니다.", law: true }), corpus, ROWS, true)).toMatchObject({ law: true, partial: true, suggestions: [] });
        expect(parseConsult("그냥 글 [#1] 답", corpus, ROWS, false)).toMatchObject({ answer: "그냥 글 답", suggestions: [], law: false });
    });
});

describe("consultAi", () => {
    it("상의 모델(생각 수준 낮음)로 부르고, 실패하면 기본 모델로 한 번 더 — 실제로 답한 모델을 적는다", async () => {
        const gen = jest.fn().mockRejectedValueOnce(new Error("모델 중단")).mockResolvedValueOnce("{}");
        const used: string[] = [];
        await expect(consultAi("p", gen as never, used)).resolves.toBe("{}");
        expect(gen.mock.calls[0]![2]).toBe(CONSULT_MODEL);
        expect(gen.mock.calls[0]![3]).toMatchObject({ thinkingConfig: { thinkingLevel: "LOW" } });
        expect(gen.mock.calls[1]![2]).toBeUndefined();
        expect(used).toEqual(["default"]);
    });
});

describe("buildConsultPrompt", () => {
    it("처음 만드는 규정·초안 조문·법령은 기억으로 단정하지 말라는 규칙을 넣는다", () => {
        const p = buildConsultPrompt({ orgName: "테스트복지관", regName: "복무규정", hasCommit: false, corpus, question: "빠진 조항이 있나요?", history: [], partial: false });
        expect(p).toContain("'복무규정' 초안(처음 만드는 규정)");
        expect(p).toContain(`[${keyOf("p1")}] 제2조 ① 출장은 필요시 등 기관장 승인을 받는다.`);
        expect(p).toContain("법령 조문 내용을 기억으로 단정하지 말고");
        expect(p.endsWith("<질문>\n빠진 조항이 있나요?\n</질문>")).toBe(true);
    });

    it("조문이 없으면 비어 있다고 알린다", () => {
        expect(buildConsultPrompt({ orgName: "", regName: "복무규정", hasCommit: true, corpus: [], question: "무엇을 넣을까요?", history: [], partial: false })).toContain("(아직 조문이 없다)");
    });
});

describe("consultDraft", () => {
    const call = (data: Record<string, unknown>) => (consultDraft as unknown as (r: unknown) => Promise<{ answer: string; suggestions: unknown[] }>)({ auth: { uid: "u1" }, data: { orgId: "org1", regId: "r1", ...data } });
    beforeEach(() => {
        mockGenerate.mockReset();
        mockFeature.mockReset();
    });

    it("토글이 꺼져 있으면 Gemini를 부르지 않고 거부한다", async () => {
        mockFeature.mockReturnValue(undefined);
        await expect(call({ question: "빠진 조항?" })).rejects.toMatchObject({ code: "failed-precondition" });
        expect(mockGenerate).not.toHaveBeenCalled();
    });

    it("빈 질문·너무 긴 질문은 거부한다", async () => {
        mockFeature.mockImplementation((k: string) => k === "features.aiDraftConsult");
        await expect(call({ question: " " })).rejects.toMatchObject({ code: "invalid-argument" });
        await expect(call({ question: "가".repeat(501) })).rejects.toMatchObject({ code: "invalid-argument" });
    });

    it("방식(mode)은 consult·outline·fill만 받고, outline이면 목차 지시문을 보낸다", async () => {
        mockFeature.mockImplementation((k: string) => k === "features.aiDraftConsult");
        await expect(call({ question: "목차", mode: "whatever" })).rejects.toMatchObject({ code: "invalid-argument" });
        mockGenerate.mockResolvedValue(JSON.stringify({ answer: "목차입니다.", suggestions: [] }));
        await call({ question: "목차를 만들어 주세요", mode: "outline" });
        expect(String(mockGenerate.mock.calls[0]![0])).toContain("규정 전체의 틀(목차)");
        expect(String(mockGenerate.mock.calls[0]![0])).toContain("suggestions에 40개까지");
    });

    it("켜져 있으면 초안을 보내고 검사한 제안을 돌려준다", async () => {
        mockFeature.mockImplementation((k: string) => k === "features.aiDraftConsult");
        mockGenerate.mockResolvedValue(JSON.stringify({ answer: "징계 조항을 넣어 보세요.", suggestions: [{ action: "add", parent: "", type: "조", number: "제3조", title: "징계", body: "본문" }] }));
        const r = await call({ question: "빠진 조항이 있나요?" });
        expect(r.answer).toBe("징계 조항을 넣어 보세요.");
        expect(r.suggestions).toHaveLength(1);
        expect(String(mockGenerate.mock.calls[0]![0])).toContain("출장은 필요시 등");
        expect(mockGenerate.mock.calls[0]![2]).toBe(CONSULT_MODEL);
    });
});
