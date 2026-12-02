/**
 * 법제처 국가법령정보센터 OPEN API(DRF) — 법령 검색·조문 조회(2026-11-14, 상위 법령 연동).
 *
 * 호출 방식과 함정은 korean-law-mcp(github.com/chrisryugj/korean-law-mcp, MIT)의 구현을 참고했다.
 * 봇 차단 경로 복원(parseAntibotUrl)과 조문 펼치기(flattenContent·목 묶기·cleanHtml)는 그 코드를 옮겨 왔다.
 * 저작권 표시와 라이선스 전문: 저장소 뿌리의 THIRD_PARTY_NOTICES.md(Copyright (c) 2025 Chris, MIT).
 *
 * 꼭 지킬 것:
 *  - 브라우저 User-Agent와 Referer(https://www.law.go.kr/)를 붙인다. Referer가 없으면 키가 맞아도
 *    "정확한 서버장비의 IP주소 및 도메인주소를 등록해 주세요"가 와서 IP 문제로 오인하기 쉽다.
 *  - 실패도 HTTP 200으로 온다 — 본문이 HTML(오류·점검)이거나 비어 있으면 실패로 본다.
 *  - 클라우드 IP에서는 location.assign 봇 차단 페이지가 올 수 있다 — 경로를 복원해 같은 호스트로 다시 부른다(최대 3번).
 *  - 조문·항·호·목은 하나뿐이면 배열이 아니라 객체로 온다. 목은 호의 자식이 아니라 항의 형제로 오기도 한다.
 *  - JO를 무시하고 전문이 올 수 있어 받은 조문을 번호로 다시 거른다.
 */
const BASE = "https://www.law.go.kr/DRF";
const HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    Referer: "https://www.law.go.kr/",
    Accept: "application/json, application/xml, text/xml, */*",
};
const RETRY_STATUS = new Set([404, 429, 503, 504]);

export class LawApiError extends Error {}

/** 봇 차단 페이지에서 다시 부를 경로를 복원한다(korean-law-mcp law-antibot.ts에서 옮김) */
export function parseAntibotUrl(html: string): string | null {
    const a = html.match(/t:'([^']*)',h:'([^']*)'/);
    if (a) {
        const o = html.match(/o:'([^']*)'/);
        if (o) return a[1]! + a[2]! + o[1]!;
    }
    const b = html.match(/o:'([^']*)',c:(\d+)},z=(\d+)/);
    if (b) {
        const o = b[1]!;
        const c = Number(b[2]);
        const z = Number(b[3]);
        return o.slice(0, c) + o.slice(c + z);
    }
    return null;
}

const looksHtml = (s: string) => /^\s*(<!doctype html|<html)/i.test(s);

type Fetcher = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ status: number; text: () => Promise<string> }>;

/** DRF 한 번 부르기 — 재시도·봇 차단 따라가기 포함. 성공하면 본문 글을 돌려준다 */
export async function drfGet(path: "lawSearch.do" | "lawService.do", params: Record<string, string>, oc: string, fetcher: Fetcher = fetch as unknown as Fetcher): Promise<string> {
    const url = `${BASE}/${path}?${new URLSearchParams({ OC: oc, ...params })}`;
    let lastErr = "";
    for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 300 * 2 ** (attempt - 1) + Math.random() * 200));
        try {
            let target = url;
            let res = await fetcher(target, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
            let body = await res.text();
            for (let hop = 0; hop < 3 && body.slice(0, 4096).includes("location.assign"); hop++) {
                const next = parseAntibotUrl(body);
                if (!next) break;
                const u = new URL(next, target);
                if (u.hostname !== new URL(url).hostname) break;
                target = u.toString();
                res = await fetcher(target, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
                if (res.status === 404) res = await fetcher(url, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
                body = await res.text();
            }
            if (RETRY_STATUS.has(res.status)) {
                lastErr = `HTTP ${res.status}`;
                continue;
            }
            if (res.status >= 400) throw new LawApiError(`법제처 응답 오류(HTTP ${res.status})`);
            if (!body.trim() || looksHtml(body)) {
                lastErr = "빈 응답 또는 HTML";
                continue;
            }
            if (body.includes("사용자 정보 검증에 실패")) throw new LawApiError("법제처 OPEN API 인증키(OC)를 확인해 주세요.");
            return body;
        } catch (err) {
            if (err instanceof LawApiError) throw err;
            lastErr = (err as Error).message;
        }
    }
    throw new LawApiError(`법제처에서 답을 받지 못했습니다(${lastErr}).`);
}

// ───────── 법령 검색 ─────────

export interface LawHit {
    name: string;
    shortName: string;
    lawId: string;
    mst: string;
    /** YYYYMMDD */
    effective: string;
    promulgated: string;
    /** 현행·연혁·시행예정 */
    status: string;
    kind: string;
}

const tag = (xml: string, name: string) => {
    const m = xml.match(new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`));
    return (m?.[1] ?? "").trim();
};

/** 검색 XML → 법령 목록 */
export function parseSearchXml(xml: string): LawHit[] {
    return [...xml.matchAll(/<law[\s>][\s\S]*?<\/law>/g)].map(([block]) => ({
        name: tag(block, "법령명한글"),
        shortName: tag(block, "법령약칭명"),
        lawId: tag(block, "법령ID"),
        mst: tag(block, "법령일련번호"),
        effective: tag(block, "시행일자"),
        promulgated: tag(block, "공포일자"),
        status: tag(block, "현행연혁코드"),
        kind: tag(block, "법령구분명"),
    }));
}

/** 이름 비교 키 — 공백·가운뎃점(·, ㆍ)을 지우고 소문자로 */
export const lawKey = (s: string) => s.replace(/[\s·ㆍ・]/g, "").toLowerCase();

/** 이름이 정확히 같은 법령(또는 약칭)을 고른다 — 현행 우선 */
export function pickLaw(hits: readonly LawHit[], name: string): LawHit | null {
    const key = lawKey(name);
    const exact = hits.filter((h) => lawKey(h.name) === key || (h.shortName && lawKey(h.shortName) === key));
    if (exact.length === 0) return null;
    return exact.find((h) => h.status === "현행") ?? exact.find((h) => h.status !== "연혁") ?? exact[0]!;
}

// ───────── 조문 ─────────

/** 제50조의2 → "005002" */
export const joCode = (jo: number, branch = 0) => `${String(jo).padStart(4, "0")}${String(branch).padStart(2, "0")}`;

type Json = Record<string, unknown>;
const arr = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : v && typeof v === "object" ? [v as Json] : []);

/** 중첩 배열 내용 펼치기(<img> 조각 제외) — korean-law-mcp article-parser.ts에서 옮김 */
export function flattenContent(value: unknown): string {
    if (typeof value === "string") return value;
    if (!Array.isArray(value)) return "";
    return value
        .map((item) => (typeof item === "string" ? (item.startsWith("<img") || item.startsWith("</img") ? "" : item) : Array.isArray(item) ? flattenContent(item) : ""))
        .filter(Boolean)
        .join("\n");
}

/** 영문 태그·주석·HTML 엔티티만 지운다 — <개정 2012.8.1.> 같은 꺾쇠 표기는 남긴다 */
export function cleanHtml(text: string): string {
    return text
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<\/?[A-Za-z][^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&")
        .trim();
}

function hangText(hangs: unknown): string {
    const lines: string[] = [];
    for (const h of arr(hangs)) {
        const c = flattenContent(h["항내용"]);
        if (c) lines.push(c);
        const hos = arr(h["호"]);
        // 목이 항의 형제로 오면 '가'에서 새 호의 목이 시작한다고 보고 각 호 뒤에 붙인다
        const hangMoks = arr(h["목"]);
        const groups: Json[][] = [];
        for (const m of hangMoks) {
            if (String(m["목번호"] ?? "").trim().startsWith("가") || groups.length === 0) groups.push([]);
            groups[groups.length - 1]!.push(m);
        }
        const aligned = hos.length > 0 && groups.length === hos.length;
        hos.forEach((ho, i) => {
            const t = flattenContent(ho["호내용"]);
            if (t) lines.push(t);
            for (const m of arr(ho["목"])) lines.push(flattenContent(m["목내용"]));
            if (aligned) for (const m of groups[i]!) lines.push(flattenContent(m["목내용"]));
        });
        if (!aligned) for (const m of hangMoks) lines.push(flattenContent(m["목내용"]));
    }
    return lines.filter(Boolean).join("\n");
}

export interface LawArticle {
    /** 예: 제50조의2(근로시간) */
    label: string;
    text: string;
    lawName: string;
    effective: string;
    promulgated: string;
    /** 법제처가 이 조문이 지금 판에서 바뀌었다고 함(조문변경여부 Y, 2026-12-02 법령 개정 확인) — 예전 캐시에는 없다 */
    changedInCurrent?: boolean;
}

/** 본문 JSON → 찾는 조문 하나(없으면 null). JO를 무시하고 전문이 와도 번호로 다시 거른다 */
export function parseArticleJson(json: string, jo: number, branch = 0): LawArticle | null {
    let doc: Json;
    try {
        doc = JSON.parse(json) as Json;
    } catch {
        throw new LawApiError("법제처 조문 응답을 읽지 못했습니다.");
    }
    const law = doc["법령"] as Json | undefined;
    if (!law) return null;
    const info = (law["기본정보"] ?? {}) as Json;
    const units = arr((law["조문"] as Json | undefined)?.["조문단위"]);
    const unit = units.find((u) => u["조문여부"] === "조문" && Number(u["조문번호"]) === jo && Number(u["조문가지번호"] || 0) === branch);
    if (!unit) return null;
    const title = String(unit["조문제목"] ?? "").trim();
    const num = branch ? `제${jo}조의${branch}` : `제${jo}조`;
    let main = flattenContent(unit["조문내용"]);
    const head = main.match(/^(제\d+조(?:의\d+)?\s*(?:\([^)]+\))?)/);
    if (head) main = main.slice(head[1]!.length).trim();
    const text = cleanHtml([main, hangText(unit["항"])].filter(Boolean).join("\n"));
    return {
        label: title ? `${num}(${title})` : num,
        text,
        lawName: String(info["법령명_한글"] ?? info["법령명한글"] ?? "").trim(),
        effective: String(info["시행일자"] ?? "").trim(),
        promulgated: String(info["공포일자"] ?? "").trim(),
        ...(String(unit["조문변경여부"] ?? "").trim().toUpperCase() === "Y" ? { changedInCurrent: true } : {}),
    };
}

// ───────── 고수준 ─────────

export async function searchLaw(name: string, oc: string, fetcher?: Fetcher): Promise<LawHit | null> {
    const xml = await drfGet("lawSearch.do", { target: "law", type: "XML", query: name, display: "100" }, oc, fetcher);
    // 점검·오류 때 법제처는 HTTP 200으로 엉뚱한 XML을 준다 — 정상 검색 결과(<LawSearch>)가 아니면 오류로 본다.
    // 예전에는 '찾지 못함(null)'이 되어 그 결과가 하루 동안 캐시됐다(부정 캐시 오염, 2026-11-15)
    if (!/<LawSearch[\s>]/.test(xml)) throw new LawApiError("법제처 검색 응답 형식이 올바르지 않습니다(점검 중일 수 있습니다).");
    return pickLaw(parseSearchXml(xml), name);
}

export async function getLawArticle(mst: string, jo: number, branch: number, oc: string, fetcher?: Fetcher): Promise<LawArticle | null> {
    const json = await drfGet("lawService.do", { target: "law", type: "JSON", MST: mst, JO: joCode(jo, branch) }, oc, fetcher);
    return parseArticleJson(json, jo, branch);
}

/** 법령(·조문) 원문 보기 주소 — 국가법령정보센터 */
export const lawUrl = (name: string, jo?: number, branch?: number) =>
    `https://www.law.go.kr/법령/${encodeURIComponent(name.replace(/\s+/g, ""))}${jo ? `/${encodeURIComponent(branch ? `제${jo}조의${branch}` : `제${jo}조`)}` : ""}`;
