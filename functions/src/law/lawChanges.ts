/**
 * 법령 개정 확인(checkLawChanges) — 기관의 규정 전체(규정마다 가장 최근 확정본, 시행 예정 판 포함 — 2026-12-02)에서 본문에 적힌 법령 인용을 모아,
 * 법제처 현행 조문을 보고 규정 승인일 뒤에 개정·삭제된 조문을 규정별로 알려 준다(2026-12-02).
 *
 * "법이 바뀌었는데 우리 규정 어디를 고쳐야 하나"를 AI 없이 답하기 위한 것이다.
 *  - 연결(법령 조문 ↔ 규정 조문)은 확정본 본문의 인용에서 매번 뽑는다(shared/regulation/lawLinks) — 따로 저장하지 않는다.
 *    법령 이름을 적지 않은 조항은 여기 나오지 않는다(그건 규정마다 하는 법령 대조 점검이 AI로 찾는다).
 *  - 판단 규칙(개정 표기 날짜·삭제·승인일 비교)은 shared/regulation/lawLinks.ts의 lawLinkStatus.
 *  - 법제처에는 법령 이름·조문 번호만 보낸다. 규정 조문은 어디에도 보내지 않고, 결과도 저장하지 않는다.
 * - 기관관리자만(기관 전체 규정을 훑는다). 기능 토글은 법령 대조 점검과 같은 features.lawReview — 같은 법제처 연동이라서.
 * - 법제처 조회는 하루 캐시(lawCache)를 함께 쓴다. 한 번에 조문 MAX_ARTICLE_LOOKUPS개까지 — 넘으면 나머지는 '확인하지 못함'(partial).
 */
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { db } from "../core/firebase";
import { ENFORCE_APP_CHECK } from "../core/appCheck";
import { LAW_OC } from "../core/params";
import { checkGlobalBudget, checkRateLimitByUid, checkOrgDailyAi } from "../utils/rateLimit";
import { log, wrapCallableHandler } from "../utils/helpers";
import { actorOf, requireOrgAdmin } from "../regulation/access";
import { buildCorpus, loadLatestRows } from "../regulation/aiQa";
import type { RegulationDoc } from "../regulation/types";
import {
    LAW_LINK_ORDER,
    isAbolishedAt,
    lawArticleNo,
    lawLinkStatus,
    lawLinks,
    todayKST,
    type Article,
    type LawLinkStatus,
} from "../../../shared/regulation";
import { getLawArticle, LawApiError, lawKey, lawUrl, searchLaw, type LawArticle, type LawHit } from "./lawApi";
import { cached } from "./lawCache";
import { LAW_FETCH_CONCURRENCY, LAW_REVIEW_FEATURE } from "./lawReview";

/** 한 번에 법제처에서 받는 조문 수 상한 — 하루 캐시가 있어 두 번째부터는 빠르다 */
export const MAX_ARTICLE_LOOKUPS = 150;

export interface LawChangeRegInput {
    regId: string;
    regName: string;
    version: string;
    approved: string;
    /** 그 판의 시행일 — 시행 예정 판이면 화면에 함께 적는다 */
    effective: string;
    pending: boolean;
    rows: Article[];
}

export interface LawChangeLink {
    /** 법제처 정식 이름(찾았으면), 아니면 인용에 적힌 이름 */
    law: string;
    /** 제50조(근로시간) — 조 번호 없는 인용이면 빈 글 */
    article: string;
    url: string;
    status: LawLinkStatus;
    /** 바뀐 날(개정 표기의 공포일 또는 법령 시행일) */
    changedOn?: string;
    /** 이 법령 조문을 인용한 규정 조문 */
    places: { articleId: string; label: string }[];
}

export interface LawChangeReg {
    regId: string;
    regName: string;
    version: string;
    approved: string;
    effective: string;
    pending: boolean;
    links: LawChangeLink[];
}

export interface LawChangeDeps {
    search: (name: string) => Promise<LawHit | null>;
    article: (mst: string, jo: number, branch: number) => Promise<LawArticle | null>;
}

type Got<T> = { ok: true; value: T } | { ok: false; err: unknown };

/** 몇 개씩 동시에 — 결과는 원래 순서대로 */
async function mapLimit<A, B>(list: readonly A[], limit: number, fn: (a: A) => Promise<B>): Promise<Got<B>[]> {
    const out: Got<B>[] = new Array(list.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, list.length) }, async () => {
            while (next < list.length) {
                const i = next++;
                try {
                    out[i] = { ok: true, value: await fn(list[i]!) };
                } catch (err) {
                    out[i] = { ok: false, err };
                }
            }
        }),
    );
    return out;
}

/** 인증키 오류는 결과 대신 오류로 알린다(모든 조회가 실패하므로) */
const rethrowAuth = (err: unknown) => {
    if (err instanceof LawApiError && err.message.includes("인증키")) throw err;
};

/** 확인 전체(법제처는 넘겨받은 함수로 — 테스트에서 바꿔 끼운다) */
export async function checkChanges(regs: readonly LawChangeRegInput[], deps: LawChangeDeps, maxLookups = MAX_ARTICLE_LOOKUPS) {
    const perReg = regs.map((r) => {
        const labels = new Map(buildCorpus([{ regId: r.regId, regName: r.regName, version: r.version, effective: "", rows: r.rows }]).map((it) => [it.articleId, it.label]));
        return { reg: r, links: lawLinks(r.rows), labels };
    });

    // 법령 검색 — 이름마다 한 번
    const names = [...new Map(perReg.flatMap((p) => p.links).map((l) => [lawKey(l.law), l.law])).entries()];
    const searched = await mapLimit(names, LAW_FETCH_CONCURRENCY, ([, name]) => deps.search(name));
    const hitOf = new Map<string, Got<LawHit | null>>();
    names.forEach(([key], i) => {
        const g = searched[i]!;
        if (!g.ok) rethrowAuth(g.err);
        hitOf.set(key, g);
    });

    // 조문 — 법령·조마다 한 번, 상한까지
    const artKey = (law: string, jo: number, branch: number) => `${lawKey(law)}:${jo}:${branch}`;
    const wanted = new Map<string, { mst: string; jo: number; branch: number }>();
    for (const l of perReg.flatMap((p) => p.links)) {
        if (l.jo === undefined) continue;
        const g = hitOf.get(lawKey(l.law));
        if (!g?.ok || !g.value) continue;
        wanted.set(artKey(l.law, l.jo, l.branch ?? 0), { mst: g.value.mst, jo: l.jo, branch: l.branch ?? 0 });
    }
    const lookups = [...wanted.entries()];
    const partial = lookups.length > maxLookups;
    const fetched = await mapLimit(lookups.slice(0, maxLookups), LAW_FETCH_CONCURRENCY, ([, a]) => deps.article(a.mst, a.jo, a.branch));
    const artOf = new Map<string, Got<LawArticle | null>>();
    lookups.slice(0, maxLookups).forEach(([key], i) => {
        const g = fetched[i]!;
        if (!g.ok) rethrowAuth(g.err);
        artOf.set(key, g);
    });

    const counts: Record<LawLinkStatus, number> = { deleted: 0, changed: 0, lawChanged: 0, notFound: 0, unavailable: 0, ok: 0 };
    const out: LawChangeReg[] = [];
    for (const { reg, links, labels } of perReg) {
        if (links.length === 0) continue;
        const rows: LawChangeLink[] = links.map((l) => {
            const hitG = hitOf.get(lawKey(l.law));
            const hit = hitG?.ok ? hitG.value : null;
            const branch = l.branch ?? 0;
            const artG = l.jo !== undefined ? artOf.get(artKey(l.law, l.jo, branch)) : undefined;
            const art = artG?.ok ? artG.value : null;
            const unavailable = !hitG || !hitG.ok || (l.jo !== undefined && !!hit && (!artG || !artG.ok));
            const { status, changedOn } = lawLinkStatus({
                approved: reg.approved,
                hasArticle: l.jo !== undefined,
                unavailable,
                lawFound: !!hit,
                lawEffective: hit?.effective,
                ...(art ? { articleText: art.text, articleChangedInCurrent: art.changedInCurrent === true } : {}),
            });
            counts[status]++;
            const name = hit?.name || l.law;
            return {
                law: name,
                article: l.jo === undefined ? "" : art?.label ?? lawArticleNo(l.jo, l.branch),
                url: lawUrl(name, l.jo, l.branch),
                status,
                ...(changedOn ? { changedOn } : {}),
                places: l.articleIds.map((id) => ({ articleId: id, label: labels.get(id) ?? "" })).filter((p) => p.label),
            };
        });
        rows.sort((a, b) => LAW_LINK_ORDER[a.status] - LAW_LINK_ORDER[b.status]);
        out.push({ regId: reg.regId, regName: reg.regName, version: reg.version, approved: reg.approved, effective: reg.effective, pending: reg.pending, links: rows });
    }
    // 살펴볼 것이 있는 규정 먼저, 그다음 이름 차례
    const worst = (r: LawChangeReg) => Math.min(...r.links.map((l) => LAW_LINK_ORDER[l.status]));
    out.sort((a, b) => worst(a) - worst(b) || a.regName.localeCompare(b.regName, "ko"));
    return { regs: out, regsChecked: regs.length, lawsChecked: names.length, articlesChecked: Math.min(lookups.length, maxLookups), partial, counts };
}

export const checkLawChanges = onCall(
    { memory: "512MiB", timeoutSeconds: 300, enforceAppCheck: ENFORCE_APP_CHECK, secrets: [LAW_OC] },
    wrapCallableHandler("checkLawChanges", {}, async (request: CallableRequest<{ orgId?: unknown }>) => {
        const actor = actorOf(request);
        const orgId = typeof request.data?.orgId === "string" ? request.data.orgId : "";
        if (!orgId) throw new HttpsError("invalid-argument", "기관을 찾을 수 없습니다.");
        await requireOrgAdmin(actor, orgId);

        const org = await db.doc(`organizations/${orgId}`).get();
        if (org.get(`features.${LAW_REVIEW_FEATURE}`) !== true) {
            throw new HttpsError("failed-precondition", "기관관리자가 설정 › 기능 사용에서 '법령 대조 점검'을 켜야 쓸 수 있습니다.");
        }
        const oc = LAW_OC.value();
        if (!oc) throw new HttpsError("failed-precondition", "운영자가 법제처 OPEN API 인증키를 아직 등록하지 않았습니다.");
        await checkRateLimitByUid("lawChangesHour", actor.uid, 6, 3600, "closed");
        await checkRateLimitByUid("lawChangesDay", actor.uid, 20, 86400, "closed");
        await checkOrgDailyAi("lawChanges", orgId);
        if (await checkGlobalBudget("lawChanges", 300, 86400)) {
            throw new HttpsError("resource-exhausted", "오늘은 법령 개정 확인 사용량이 많아 잠시 쉬고 있습니다. 내일 다시 시도해 주세요.");
        }

        const today = todayKST();
        const regSnap = await db.collection(`organizations/${orgId}/regulations`).where("status", "==", "active").get();
        const regs: LawChangeRegInput[] = [];
        await Promise.all(
            regSnap.docs.map(async (d) => {
                const reg = d.data() as RegulationDoc;
                // 연습용·확정본 없는 규정·오늘 폐지된 규정은 뺀다(규정 질문 답변과 같은 기준)
                if (reg.practice || !reg.headCommitId || isAbolishedAt(reg.abolition, today)) return;
                // 가장 최근 확정본(시행 예정 판 포함, 2026-12-02) — 오늘 시행 중인 판만 보면 시행 예정 개정에 새로 넣은 인용을 놓친다
                const cur = await loadLatestRows(orgId, d.id, reg, today);
                if (cur && cur.rows.length) regs.push({ regId: d.id, regName: reg.name, version: cur.version, approved: cur.approved, effective: cur.effective, pending: cur.pending, rows: cur.rows });
            }),
        );
        try {
            const r = await checkChanges(regs, {
                search: (name) => cached(`search:${lawKey(name)}`, () => searchLaw(name, oc)),
                article: (mst, jo, branch) => cached(`article:${mst}:${jo}:${branch}`, () => getLawArticle(mst, jo, branch, oc)),
            });
            // 기록에는 건수만(규정 이름·조문은 남기지 않는다)
            log("INFO", "checkLawChanges", "법령 개정 확인", { orgId, regs: r.regsChecked, linkedRegs: r.regs.length, laws: r.lawsChecked, articles: r.articlesChecked, partial: r.partial, ...r.counts });
            return { date: today, ...r };
        } catch (err) {
            log("ERROR", "checkLawChanges", "법령 개정 확인 실패", { orgId, error: (err as Error).message });
            throw new HttpsError(err instanceof LawApiError ? "failed-precondition" : "internal", err instanceof LawApiError ? err.message : "지금 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.");
        }
    }),
);
