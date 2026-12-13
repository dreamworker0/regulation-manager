/**
 * aiQa.test.ts — 규정 질문 답변 (2026-11-14)
 *   - 조문을 번호 붙인 줄로(항·호는 속한 조 번호부터), 질문 낱말 뽑기, 길면 관련 묶음부터 고르기
 *   - 응답에서 실제로 보낸 조문 번호만 근거로 인정
 *   - 토글이 꺼져 있으면 거부, 볼 수 없는 규정·연습·보관·확정 전 규정은 보내지 않음
 */
const mockGenerate = jest.fn();
const mockFeature = jest.fn();
const mockRegs = jest.fn();
const mockCommitMetas = jest.fn();
const mockChunks = jest.fn();
jest.mock("firebase-functions/v2/https", () => {
    class HttpsError extends Error {
        constructor(public code: string, message: string) {
            super(message);
        }
    }
    return { HttpsError, onCall: (_o: unknown, h: unknown) => h };
});
jest.mock("../core/firebase", () => {
    const regRef = (regId: string) => ({
        collection: (name: string) => {
            if (name === "commits") {
                return {
                    where: () => ({ get: async () => ({ docs: mockCommitMetas(regId).map((m: unknown) => ({ data: () => m })) }) }),
                    doc: (id: string) => ({ collection: () => ({ get: async () => ({ docs: mockChunks(regId, id).map((c: unknown) => ({ data: () => c })) }) }) }),
                };
            }
            return { where: () => ({ get: async () => ({ docs: [] }) }) }; // corrections 없음
        },
    });
    return {
        db: {
            doc: (p: string) => (p.startsWith("organizations/org1/regulations/") ? regRef(p.split("/").pop()!) : { get: async () => ({ get: (k: string) => (k === "name" ? "행복복지관" : mockFeature(k)) }) }),
            collection: () => ({ where: () => ({ get: async () => ({ docs: mockRegs().map(([id, d]: [string, unknown]) => ({ id, data: () => d })) }) }) }),
        },
    };
});
jest.mock("../core/appCheck", () => ({ ENFORCE_APP_CHECK: false }));
jest.mock("../core/params", () => ({ GEMINI_API_KEY: {} }));
jest.mock("../core/gemini", () => ({ generateAiContent: (...a: unknown[]) => mockGenerate(...a) }));
jest.mock("../utils/rateLimit", () => ({ checkRateLimitByUid: jest.fn().mockResolvedValue(undefined), checkGlobalBudget: jest.fn().mockResolvedValue(false), checkOrgDailyAi: (...a: unknown[]) => mockOrgDaily(...a) }));
const mockOrgDaily = jest.fn().mockResolvedValue(undefined);
jest.mock("../utils/helpers", () => ({ log: jest.fn(), wrapCallableHandler: (_n: string, _o: unknown, h: unknown) => h }));
jest.mock("../regulation/access", () => ({
    actorOf: () => ({ uid: "emp-1", role: "employee", orgId: "org1" }),
    requireActiveMember: jest.fn().mockResolvedValue(undefined),
    canViewSync: (_a: unknown, _o: string, reg: { visibility?: string; viewerUids?: string[] }) => reg.visibility !== "restricted" || (reg.viewerUids ?? []).includes("emp-1"),
}));

import { askRegulation, buildCorpus, buildQaPrompt, extractTerms, parseQa, pickCommitFor, pickItems, type RegSource } from "../regulation/aiQa";
import { encodeChunks } from "../regulation/chunks";
import type { Article } from "../../../shared/regulation";

const art = (id: string, type: Article["type"], number: string, title: string, body: string, parent = "", order = 10): Article => ({ id, order, type, number, title, body, note: "", parent });
const ROWS: Article[] = [
    art("c2", "장", "제2장", "근무", "", "", 10),
    art("a4", "조", "제4조", "출장", "직원이 출장할 때에는 미리 기관장의 승인을 받아야 한다.", "c2", 20),
    art("a5", "조", "제5조", "휴가", "", "c2", 30),
    art("p1", "항", "①", "", "연차휴가는 다음과 같다.", "a5", 40),
    art("h1", "호", "1.", "", "1년 근무 시 15일", "p1", 50),
];
const SRC: RegSource = { regId: "r1", regName: "복무규정", version: "v1.1", effective: "2026-11-10", rows: ROWS };

describe("buildCorpus", () => {
    it("조문마다 번호를 붙이고, 항·호는 속한 조 번호부터 적는다", () => {
        const c = buildCorpus([SRC]);
        expect(c.map((it) => [it.key, it.label, it.text, it.group])).toEqual([
            ["#1", "제2장 근무", "제2장 근무", "r1/c2"],
            ["#2", "제4조(출장)", "제4조(출장) 직원이 출장할 때에는 미리 기관장의 승인을 받아야 한다.", "r1/a4"],
            ["#3", "제5조(휴가)", "제5조(휴가)", "r1/a5"],
            ["#4", "제5조 ①", "제5조 ① 연차휴가는 다음과 같다.", "r1/a5"],
            ["#5", "제5조 ① 1.", "제5조 ① 1. 1년 근무 시 15일", "r1/a5"],
        ]);
    });
});

describe("extractTerms·pickItems", () => {
    it("조사·어미·물음말을 떼고 두 글자 이상만", () => {
        expect(extractTerms("출장 갈 때 승인은 누구에게 받나요?")).toEqual(["출장", "승인"]);
        expect(extractTerms("연차휴가는 며칠인가요?")).toEqual(["연차휴가", "며칠"]);
    });

    it("전체가 작으면 다 보내고, 크면 낱말이 겹치는 묶음부터 원래 순서로 고른다", () => {
        const c = buildCorpus([SRC]);
        expect(pickItems(c, ["출장"], 10_000)).toEqual({ items: c, partial: false });
        const picked = pickItems(c, ["연차휴가"], 60);
        expect(picked.partial).toBe(true);
        expect(picked.items.map((it) => it.key)).toEqual(["#3", "#4", "#5"]);
    });
});

describe("pickCommitFor", () => {
    const m = (id: string, sequence: number, effective: string) => ({ id, sequence, effective });
    it("오늘 시행 중인 버전이 있으면 그것, 없으면 가장 먼저 시행될 버전(시행 예정)", () => {
        expect(pickCommitFor([m("C1", 1, "2026-11-01"), m("C2", 2, "2026-12-01")], "2026-11-14")).toEqual({ commit: m("C1", 1, "2026-11-01"), pending: false });
        expect(pickCommitFor([m("C1", 1, "2026-12-01"), m("C2", 2, "2027-01-01")], "2026-11-14")).toEqual({ commit: m("C1", 1, "2026-12-01"), pending: true });
        expect(pickCommitFor([], "2026-11-14")).toBeNull();
    });
});

describe("buildQaPrompt·parseQa", () => {
    const corpus = buildCorpus([SRC]);
    it("규정 이름별로 번호 붙은 조문과 질문을 넣는다", () => {
        const p = buildQaPrompt("행복복지관", corpus, "출장 승인은?", [{ role: "user", text: "안녕" }], true);
        expect(p).toContain("'행복복지관' 직원");
        expect(p).toContain("## 복무규정\n[#1] 제2장 근무\n[#2] 제4조(출장)");
        expect(p).toContain("<이전 대화>\n직원: 안녕");
        expect(p).toContain("관련 있어 보이는 조문만");
        expect(p.trim().endsWith("<질문>\n출장 승인은?\n</질문>")).toBe(true);
    });

    it("보낸 조문 번호만 근거로 인정하고, 본문 속 [#n]·마크다운은 지운다", () => {
        const r = parseQa('{"answer":"**기관장** 승인이 필요합니다. [#2]","cites":["#2","#99",2,"#2","3"]}', corpus);
        expect(r.answer).toBe("기관장 승인이 필요합니다.");
        expect(r.citations).toEqual([
            { regId: "r1", regName: "복무규정", articleId: "a4", label: "제4조(출장)" },
            { regId: "r1", regName: "복무규정", articleId: "a5", label: "제5조(휴가)" },
        ]);
        expect(parseQa("그냥 글 [#2]", corpus)).toEqual({ answer: "그냥 글", citations: [] });
    });
});

describe("askRegulation", () => {
    const call = (question = "출장 승인은 누구에게 받나요?") =>
        (askRegulation as unknown as (r: unknown) => Promise<{ answer: string; citations: unknown[]; partial: boolean }>)({ auth: { uid: "emp-1" }, data: { question } });
    const commit = { id: "C1", status: "COMMITTED", sequence: 1, version: "v1.0", effective: "2026-01-01", snapshotChunkCount: 1 };
    beforeEach(() => {
        mockGenerate.mockReset();
        mockFeature.mockReset();
        mockRegs.mockReset();
        mockCommitMetas.mockReset().mockImplementation(() => [commit]);
        mockChunks.mockReset().mockImplementation(() => encodeChunks(ROWS));
    });

    it("기능 토글이 꺼져 있으면 거부한다", async () => {
        mockFeature.mockReturnValue(undefined);
        await expect(call()).rejects.toMatchObject({ code: "failed-precondition" });
        expect(mockGenerate).not.toHaveBeenCalled();
    });

    it("볼 수 없는 규정·연습·확정 전 규정은 보내지 않는다", async () => {
        mockFeature.mockImplementation((k: string) => k === "features.aiRegulationQa");
        mockRegs.mockReturnValue([
            ["r1", { name: "복무규정", headCommitId: "C1", correctionSeq: 0 }],
            ["r2", { name: "비밀규정", headCommitId: "C1", correctionSeq: 0, visibility: "restricted", viewerUids: ["someone"] }],
            ["r3", { name: "연습용 복무규정 (연습)", headCommitId: "C1", correctionSeq: 0, practice: true }],
            ["r4", { name: "인사규정", headCommitId: null, correctionSeq: 0 }],
        ]);
        mockGenerate.mockResolvedValue('{"answer":"기관장의 승인을 받아야 합니다.","cites":["#2"]}');
        const r = await call();
        expect(r.citations).toEqual([{ regId: "r1", regName: "복무규정", articleId: "a4", label: "제4조(출장)" }]);
        const prompt = mockGenerate.mock.calls[0][0] as string;
        expect(prompt).toContain("## 복무규정");
        expect(prompt).not.toContain("비밀규정");
        expect(prompt).not.toContain("연습용");
        expect(prompt).not.toContain("인사규정");
    });

    it("시행일 전 확정본만 있으면 '시행 예정'으로 표시해 답하고, 근거 링크에 그 시행일을 붙인다", async () => {
        mockFeature.mockImplementation((k: string) => k === "features.aiRegulationQa");
        mockRegs.mockReturnValue([["r1", { name: "복무규정", headCommitId: "C1", correctionSeq: 0 }]]);
        mockCommitMetas.mockImplementation(() => [{ ...commit, effective: "2999-01-01" }]);
        mockGenerate.mockResolvedValue('{"answer":"2999년 1월 1일부터 시행 예정인 복무규정 제4조에 따르면 기관장 승인을 받아야 합니다.","cites":["#2"]}');
        const r = await call();
        expect(r.citations).toEqual([{ regId: "r1", regName: "복무규정", articleId: "a4", label: "제4조(출장)", date: "2999-01-01" }]);
        const prompt = mockGenerate.mock.calls[0][0] as string;
        expect(prompt).toContain("## 복무규정 (아직 시행 전 — 2999-01-01 시행 예정)");
        expect(prompt).toContain("시행 예정인 복무규정 제4조에 따르면");
    });

    it("확정본이 하나도 없으면 Gemini를 부르지 않고 안내한다", async () => {
        mockFeature.mockImplementation((k: string) => k === "features.aiRegulationQa");
        mockRegs.mockReturnValue([["r1", { name: "복무규정", headCommitId: null, correctionSeq: 0 }]]);
        const r = await call();
        expect(r.answer).toContain("확정된 규정이 아직 없습니다");
        expect(mockGenerate).not.toHaveBeenCalled();
    });

    it("질문이 비거나 너무 길면 거부한다", async () => {
        await expect(call("  ")).rejects.toMatchObject({ code: "invalid-argument" });
        await expect(call("가".repeat(301))).rejects.toMatchObject({ code: "invalid-argument" });
    });
});

