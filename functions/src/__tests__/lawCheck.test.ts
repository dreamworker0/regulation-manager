/**
 * lawCheck.test.ts — 인용 법령 확인 결과 만들기 (2026-11-14)
 *   - 법령별로 묶고 같은 조는 한 번만 묻는다, 인용한 규정 조문을 모은다
 *   - 없는 법령·없는 조문, 규정 승인 뒤 시행된 개정 표시, 인증키 오류는 위로 올린다
 */
jest.mock("firebase-functions/v2/https", () => ({ HttpsError: class extends Error {}, onCall: (_o: unknown, h: unknown) => h }));
jest.mock("../core/firebase", () => ({ db: {} }));
jest.mock("../core/appCheck", () => ({ ENFORCE_APP_CHECK: false }));
jest.mock("../core/params", () => ({ LAW_OC: { value: () => "" } }));
jest.mock("../utils/rateLimit", () => ({}));
jest.mock("../utils/helpers", () => ({ log: jest.fn(), wrapCallableHandler: (_n: string, _o: unknown, h: unknown) => h }));
jest.mock("../regulation/access", () => ({}));
jest.mock("../regulation/store", () => ({}));
jest.mock("../regulation/aiQa", () => ({}));

import { checkCitations } from "../law/lawCheck";
import { LawApiError, type LawHit } from "../law/lawApi";
import { allLawCitations, type Article } from "../../../shared/regulation";

const art = (id: string, type: Article["type"], number: string, title: string, body: string, parent = ""): Article => ({ id, order: 10, type, number, title, body, note: "", parent });
const ROWS = [
    art("a5", "조", "제5조", "근로시간", "근로시간은 「근로기준법」 제50조에 따른다."),
    art("a6", "조", "제6조", "휴가", ""),
    art("p1", "항", "①", "", "연차휴가는 근로기준법 제60조와 근로기준법 제50조에 따른다.", "a6"),
    art("a7", "조", "제7조", "개인정보", "「개인정보 보호법」에 따라 처리한다. 「없는법」 제1조를 따른다."),
];
const HIT: LawHit = { name: "근로기준법", shortName: "", lawId: "001872", mst: "265959", effective: "20251023", promulgated: "20250422", status: "현행", kind: "법률" };

describe("checkCitations", () => {
    it("법령별로 묶고, 같은 조는 한 번만 묻고, 인용한 곳을 모은다", async () => {
        const asked: string[] = [];
        const r = await checkCitations(allLawCitations(ROWS), ROWS, "2025-01-01", {
            search: async (name) => (name === "근로기준법" ? HIT : name === "개인정보 보호법" ? { ...HIT, name: "개인정보 보호법", mst: "1", effective: "20240101" } : null),
            article: async (mst, jo) => (asked.push(`${mst}:${jo}`), jo === 60 ? null : { label: `제${jo}조(근로시간)`, text: "본문", lawName: "근로기준법", effective: "20251023", promulgated: "20250422" }),
        });
        expect(asked).toEqual(["265959:50", "265959:60"]);
        const labor = r.laws[0]!;
        expect(labor).toMatchObject({ cited: "근로기준법", found: true, name: "근로기준법", effective: "2025-10-23", changedAfterReg: true });
        expect(labor.articles.map((a) => [a.jo, a.status, a.citedIn.map((c) => c.label)])).toEqual([
            [50, "ok", ["제5조(근로시간)", "제6조(휴가)"]],
            [60, "missing", ["제6조(휴가)"]],
        ]);
        expect(labor.articles[0]!.url).toBe(`https://www.law.go.kr/법령/${encodeURIComponent("근로기준법")}/${encodeURIComponent("제50조")}`);
        expect(r.laws[1]).toMatchObject({ cited: "개인정보 보호법", found: true, changedAfterReg: false, articles: [], citedIn: [{ articleId: "a7", label: "제7조(개인정보)" }] });
        expect(r.laws[2]).toMatchObject({ cited: "없는법", found: false });
    });

    it("법령 하나의 호출 실패는 그 법령에만 적고, 인증키 오류는 위로 올린다", async () => {
        const r = await checkCitations(allLawCitations(ROWS), ROWS, "", {
            search: async (name) => {
                if (name === "근로기준법") throw new LawApiError("법제처에서 답을 받지 못했습니다(HTTP 503).");
                return null;
            },
            article: async () => null,
        });
        expect(r.laws[0]).toMatchObject({ cited: "근로기준법", error: "법제처에서 답을 받지 못했습니다(HTTP 503)." });
        await expect(
            checkCitations(allLawCitations(ROWS), ROWS, "", {
                search: async () => {
                    throw new LawApiError("법제처 OPEN API 인증키(OC)를 확인해 주세요.");
                },
                article: async () => null,
            }),
        ).rejects.toThrow("인증키");
    });
});
