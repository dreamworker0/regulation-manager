/**
 * lawChanges.test.ts — 법령 개정 확인(2026-12-02)
 *   - 규정마다 본문 인용을 모아 법령은 이름마다, 조문은 법령·조마다 한 번만 법제처에 묻는다
 *   - 승인일 뒤 개정·삭제·찾지 못함·확인 못 함을 가르고, 살펴볼 것이 있는 규정·연결을 먼저
 *   - 조문 조회 상한을 넘으면 나머지는 '확인하지 못함'(partial), 인증키 오류는 결과 대신 오류
 */
jest.mock("firebase-functions/v2/https", () => ({ HttpsError: class extends Error {}, onCall: (_o: unknown, h: unknown) => h }));
jest.mock("../core/firebase", () => ({ db: {} }));
jest.mock("../core/appCheck", () => ({ ENFORCE_APP_CHECK: false }));
jest.mock("../core/params", () => ({ LAW_OC: { value: () => "" }, GEMINI_API_KEY: {}, ANTHROPIC_API_KEY: {} }));
jest.mock("../core/gemini", () => ({ generateAiContent: jest.fn() }));
jest.mock("../utils/rateLimit", () => ({}));
jest.mock("../utils/helpers", () => ({ log: jest.fn(), wrapCallableHandler: (_n: string, _o: unknown, h: unknown) => h }));
jest.mock("../regulation/access", () => ({}));
jest.mock("../regulation/store", () => ({}));
jest.mock("../law/lawCache", () => ({ cached: jest.fn() }));

import { checkChanges, type LawChangeRegInput } from "../law/lawChanges";
import { LawApiError, parseArticleJson, type LawArticle, type LawHit } from "../law/lawApi";
import type { Article } from "../../../shared/regulation";

const art = (id: string, number: string, title: string, body: string): Article => ({ id, order: 10, type: "조", number, title, body, note: "", parent: "" });
const reg = (regId: string, regName: string, approved: string, rows: Article[]): LawChangeRegInput => ({ regId, regName, version: "v1.0", approved, effective: "2026-01-01", pending: false, rows });

const HIT = (name: string, mst: string): LawHit => ({ name, shortName: "", lawId: "1", mst, effective: "20260101", promulgated: "20251201", status: "현행", kind: "법률" });
const ART = (label: string, text: string): LawArticle => ({ label, text, lawName: "", effective: "20260101", promulgated: "20251201" });

const LAWS: Record<string, LawHit> = { 근로기준법: HIT("근로기준법", "100"), 사회복지사업법: HIT("사회복지사업법", "200") };
const ARTICLES: Record<string, LawArticle> = {
    "100:60:0": ART("제60조(연차 유급휴가)", "① 사용자는 … <개정 2012. 2. 1., 2025. 10. 14.>"),
    "100:54:0": ART("제54조(휴게)", "① 사용자는 … <개정 2012. 2. 1.>"),
    "200:7:0": ART("제7조", "삭제 <2020. 5. 26.>"),
};

function deps() {
    const search = jest.fn(async (name: string) => LAWS[name] ?? null);
    const article = jest.fn(async (mst: string, jo: number, branch: number) => ARTICLES[`${mst}:${jo}:${branch}`] ?? null);
    return { search, article };
}

const REGS = [
    reg("r1", "복무규정", "2025-03-01", [
        art("a1", "제1조", "목적", "이 규정은 직원 복무를 정한다."),
        art("a5", "제5조", "연차", "연차휴가는 「근로기준법」 제60조에 따른다."),
        art("a6", "제6조", "휴게", "휴게는 「근로기준법」 제54조에 따른다."),
    ]),
    reg("r2", "운영규정", "2024-01-01", [
        art("b2", "제2조", "인사", "「사회복지사업법」 제7조 및 「없는법」 제3조, 근로기준법 제60조에 따른다."),
    ]),
    reg("r3", "회계규정", "2024-01-01", [art("c1", "제1조", "목적", "회계를 정한다.")]),
];

describe("checkChanges", () => {
    it("규정마다 인용 조문의 상태를 가르고 살펴볼 것부터", async () => {
        const d = deps();
        const r = await checkChanges(REGS, d);
        expect(r.regsChecked).toBe(3);
        // 인용 없는 회계규정은 목록에 없다
        expect(r.regs.map((x) => x.regName)).toEqual(["운영규정", "복무규정"]);
        const [ops, duty] = r.regs;
        expect(ops!.links.map((l) => [l.law, l.article, l.status, l.changedOn])).toEqual([
            ["사회복지사업법", "제7조", "deleted", "2020-05-26"],
            ["근로기준법", "제60조(연차 유급휴가)", "changed", "2025-10-14"],
            ["없는법", "제3조", "notFound", undefined],
        ]);
        expect(duty!.links.map((l) => [l.article, l.status])).toEqual([
            ["제60조(연차 유급휴가)", "changed"],
            ["제54조(휴게)", "ok"],
        ]);
        expect(duty!.links[0]!.places).toEqual([{ articleId: "a5", label: "제5조(연차)" }]);
        expect(r.counts).toEqual({ deleted: 1, changed: 2, lawChanged: 0, notFound: 1, unavailable: 0, ok: 1 });
        // 같은 법령은 한 번, 같은 조문은 두 규정이 인용해도 한 번
        expect(d.search).toHaveBeenCalledTimes(3);
        expect(d.article).toHaveBeenCalledTimes(3);
        expect(r.partial).toBe(false);
    });

    it("조문 조회 상한을 넘으면 나머지는 확인하지 못함", async () => {
        const r = await checkChanges(REGS, deps(), 1);
        expect(r.partial).toBe(true);
        expect(r.articlesChecked).toBe(1);
        expect(r.counts.unavailable).toBe(2);
    });

    it("법제처 응답 오류는 그 연결만 확인하지 못함, 인증키 오류는 전체 오류", async () => {
        const d = deps();
        d.search.mockImplementation(async (name: string) => {
            if (name === "사회복지사업법") throw new LawApiError("법제처에서 답을 받지 못했습니다(HTTP 503).");
            return LAWS[name] ?? null;
        });
        const r = await checkChanges(REGS, d);
        const ops = r.regs.find((x) => x.regId === "r2")!;
        expect(ops.links.find((l) => l.law === "사회복지사업법")!.status).toBe("unavailable");
        // 오류가 난 법령만 — 같은 규정의 다른 인용은 그대로 판단한다
        expect(ops.links.find((l) => l.law === "근로기준법")!.status).toBe("changed");

        d.search.mockImplementation(async () => {
            throw new LawApiError("법제처 OPEN API 인증키(OC)를 확인해 주세요.");
        });
        await expect(checkChanges(REGS, d)).rejects.toThrow("인증키");
    });
});

describe("parseArticleJson — 조문변경여부", () => {
    const json = (flag?: string) =>
        JSON.stringify({ 법령: { 기본정보: { 시행일자: "20260101" }, 조문: { 조문단위: { 조문여부: "조문", 조문번호: "60", 조문내용: "제60조(연차 유급휴가) ① …", ...(flag ? { 조문변경여부: flag } : {}) } } } });
    it("Y면 changedInCurrent, 없으면 키 자체가 없다", () => {
        expect(parseArticleJson(json("Y"), 60)!.changedInCurrent).toBe(true);
        expect(parseArticleJson(json("N"), 60)).not.toHaveProperty("changedInCurrent");
        expect(parseArticleJson(json(), 60)).not.toHaveProperty("changedInCurrent");
    });
});
