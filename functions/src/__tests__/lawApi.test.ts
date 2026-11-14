/**
 * lawApi.test.ts — 법제처 OPEN API 호출·해석 (2026-11-14, 상위 법령 연동)
 * 실제 키 없이 가짜 응답으로: 봇 차단 따라가기, HTML·빈 응답 재시도, 인증 실패, 검색 고르기, 조문 JSON 함정
 */
import { cleanHtml, drfGet, flattenContent, joCode, lawKey, LawApiError, parseAntibotUrl, parseArticleJson, parseSearchXml, pickLaw } from "../law/lawApi";

const res = (status: number, body: string) => ({ status, text: async () => body });

describe("drfGet", () => {
    it("Referer·브라우저 User-Agent를 붙여 OC와 함께 부른다", async () => {
        const calls: { url: string; headers: Record<string, string> }[] = [];
        const body = await drfGet("lawSearch.do", { target: "law", query: "근로기준법" }, "KEY", async (url, init) => {
            calls.push({ url, headers: init.headers });
            return res(200, "<LawSearch></LawSearch>");
        });
        expect(body).toBe("<LawSearch></LawSearch>");
        expect(calls[0]!.url).toContain("https://www.law.go.kr/DRF/lawSearch.do?OC=KEY&target=law&query=");
        expect(calls[0]!.headers.Referer).toBe("https://www.law.go.kr/");
        expect(calls[0]!.headers["User-Agent"]).toContain("Mozilla/5.0");
    });

    it("봇 차단 페이지면 경로를 복원해 같은 호스트로 다시 부른다", async () => {
        const urls: string[] = [];
        const body = await drfGet("lawService.do", { MST: "1" }, "K", async (url) => {
            urls.push(url);
            return urls.length === 1 ? res(200, "<html><script>var x={t:'/DRF/',h:'lawService.do',o:'?tok=1'};location.assign(x)</script>") : res(200, '{"법령":{}}');
        });
        expect(body).toBe('{"법령":{}}');
        expect(urls[1]).toBe("https://www.law.go.kr/DRF/lawService.do?tok=1");
    });

    it("HTML·빈 응답은 다시 시도하고, 계속이면 오류", async () => {
        let n = 0;
        await expect(drfGet("lawSearch.do", {}, "K", async () => (n++, res(200, "<!DOCTYPE html><p>점검</p>")))).rejects.toThrow(LawApiError);
        expect(n).toBe(3);
        let m = 0;
        await expect(drfGet("lawSearch.do", {}, "K", async () => (m++ === 0 ? res(503, "") : res(200, "<ok/>")))).resolves.toBe("<ok/>");
    });

    it("인증 실패 응답은 바로 알아듣게", async () => {
        await expect(drfGet("lawSearch.do", {}, "K", async () => res(200, "<result>사용자 정보 검증에 실패하였습니다</result>"))).rejects.toThrow("인증키(OC)");
    });

    it("두 가지 봇 차단 경로 꼴을 모두 복원한다", () => {
        expect(parseAntibotUrl("{t:'/a',h:'/b'} o:'?c'")).toBe("/a/b?c");
        expect(parseAntibotUrl("{o:'/DRF/XXXXlaw.do',c:5},z=4")).toBe("/DRF/law.do");
        expect(parseAntibotUrl("아무것도 없음")).toBeNull();
    });
});

describe("검색 해석·고르기", () => {
    const xml = `<LawSearch><totalCnt>3</totalCnt>
<law id="1"><법령명한글><![CDATA[난민법]]></법령명한글><법령ID>011111</법령ID><법령일련번호>100</법령일련번호><시행일자>20240101</시행일자><현행연혁코드>현행</현행연혁코드></law>
<law id="2"><법령명한글><![CDATA[근로기준법 시행령]]></법령명한글><법령ID>003788</법령ID><법령일련번호>200</법령일련번호><시행일자>20250101</시행일자><현행연혁코드>현행</현행연혁코드></law>
<law id="3"><법령명한글><![CDATA[근로기준법]]></법령명한글><법령약칭명><![CDATA[]]></법령약칭명><법령ID>001872</법령ID><법령일련번호>265959</법령일련번호><시행일자>20251023</시행일자><공포일자>20250422</공포일자><현행연혁코드>현행</현행연혁코드><법령구분명>법률</법령구분명></law>
</LawSearch>`;
    it("이름이 정확히 같은 현행 법령을 고른다(시행령·비슷한 이름 제외)", () => {
        const hit = pickLaw(parseSearchXml(xml), "근로 기준법");
        expect(hit).toMatchObject({ name: "근로기준법", lawId: "001872", mst: "265959", effective: "20251023", status: "현행", kind: "법률" });
        expect(pickLaw(parseSearchXml(xml), "민법")).toBeNull();
    });
    it("이름 키는 공백·가운뎃점을 무시한다", () => {
        expect(lawKey("남녀고용평등과 일·가정 양립")).toBe(lawKey("남녀고용평등과일ㆍ가정양립"));
    });
});

describe("조문 해석", () => {
    it("제50조의2 → 005002", () => {
        expect(joCode(50)).toBe("005000");
        expect(joCode(50, 2)).toBe("005002");
    });

    it("단일 객체·항 형제로 온 목·꺾쇠 연혁 표기를 처리하고, 전문이 와도 번호로 거른다", () => {
        const json = JSON.stringify({
            법령: {
                기본정보: { 법령명_한글: "근로기준법", 시행일자: "20251023", 공포일자: "20250422" },
                조문: {
                    조문단위: [
                        { 조문여부: "전문", 조문내용: "제4장 근로시간과 휴식" },
                        { 조문여부: "조문", 조문번호: "50", 조문제목: "근로시간", 조문내용: "제50조(근로시간)", 항: [{ 항번호: "①", 항내용: "① 1주 간의 근로시간은 휴게시간을 제외하고 40시간을 초과할 수 없다." }, { 항번호: "②", 항내용: "② 1일의 근로시간은 8시간을 초과할 수 없다. <개정 2012.2.1.>" }] },
                        {
                            조문여부: "조문",
                            조문번호: "50",
                            조문가지번호: "2",
                            조문제목: "예시",
                            조문내용: ["제50조의2(예시) 본문<img src='x'>", ["이어지는 줄"]],
                            항: { 항내용: "① 다음 각 호와 같다.", 호: [{ 호내용: "1. 첫째" }, { 호내용: "2. 둘째" }], 목: [{ 목번호: "가.", 목내용: "가. 1-가" }, { 목번호: "가.", 목내용: "가. 2-가" }, { 목번호: "나.", 목내용: "나. 2-나" }] },
                        },
                    ],
                },
            },
        });
        expect(parseArticleJson(json, 50)).toEqual({
            label: "제50조(근로시간)",
            text: "① 1주 간의 근로시간은 휴게시간을 제외하고 40시간을 초과할 수 없다.\n② 1일의 근로시간은 8시간을 초과할 수 없다. <개정 2012.2.1.>",
            lawName: "근로기준법",
            effective: "20251023",
            promulgated: "20250422",
        });
        expect(parseArticleJson(json, 50, 2)!.text).toBe("본문\n이어지는 줄\n① 다음 각 호와 같다.\n1. 첫째\n가. 1-가\n2. 둘째\n가. 2-가\n나. 2-나");
        expect(parseArticleJson(json, 51)).toBeNull();
        expect(parseArticleJson("{}", 50)).toBeNull();
    });

    it("내용 펼치기·HTML 정리", () => {
        expect(flattenContent(["a", ["b", "<img x>"], 3])).toBe("a\nb");
        expect(cleanHtml("<p>가 &amp; 나</p> <신설 2005.12.29>")).toBe("가 & 나 <신설 2005.12.29>");
    });
});
