/**
 * readHwpFile — 옛 한글 형식(.hwp, HWP 5·3) 파일을 읽어 가져오기 입력(문단 줄·표)으로 돌려준다(2026-11-14).
 *
 * 브라우저는 .hwp(OLE 바이너리)를 읽을 수 없어 서버에서 kordoc(github.com/chrisryugj/kordoc, MIT)으로 읽는다.
 * PDF도 같은 함수로 읽는다(2026-11-26) — 브라우저 pdf.js로 글자만 꺼내 보니 띄어쓰기가 빠지고 표가 줄글로 섞였는데,
 * kordoc은 같은 PDF에서 띄어쓰기·표(병합 칸 포함)를 맞게 읽었다. 함수 이름·입출력({file} → {items})은 그대로(배포된 화면과 묶여 있다).
 * kordoc의 PDF 부품 pdfjs-dist(4.10.38, kordoc이 요구하는 판)만 직접 의존성으로 넣었다 — pdfium(수식·그림)·OCR은 빼서 스캔본은 읽지 못한다.
 * - 파일은 저장하지 않는다(요청 안에서 읽고 버림). 7MB까지. 문서 본문은 기록에 남기지 않는다(크기·개수만).
 * - 기관에 가입한 사람(또는 시스템관리자)만, App Check 필수.
 * - 비용 방어(2026-11-15): 입력 길이·Base64·OLE 머리를 먼저 거르고, 사람(시간)·기관(하루)·전체(하루) 한도를 센 뒤에만 파싱한다.
 *   한도를 확인할 수 없으면 파싱하지 않는다(fail-closed). 인스턴스 수도 묶는다(maxInstances).
 * 기본 함수 묶음(functions/)과 의존성을 나눈 별도 묶음(codebase: doc)이다 — kordoc의 무게가 다른 함수에 번지지 않게.
 * 선택 의존성은 빼고 설치하므로(.npmrc) 한도용 Firestore 부품(@google-cloud/firestore)은 직접 의존성으로 넣었다.
 */
// "firebase-functions/v2" 전체가 아니라 필요한 부분만 — 전체를 불러오면 Firestore 트리거 쪽 부품까지 찾는다(2026-11-14)
import { setGlobalOptions } from "firebase-functions/v2/options";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { kordocItems, type ImportItem, type KordocBlock, type KordocExtractedImage } from "../../shared/regulation/kordocBlocks";
import { checkHwpInput, hwpLimitPlan, MAX_BYTES } from "./validate";
import { checkActiveMember, checkLimits, LimitError } from "./limits";
import { withInflateBudget } from "./inflateBudget";

setGlobalOptions({ region: "asia-northeast3", maxInstances: 5 });

export { MAX_BYTES };
const ENFORCE_APP_CHECK = process.env.FUNCTIONS_EMULATOR !== "true";

type KordocResult = { success: boolean; fileType?: string; blocks?: KordocBlock[]; images?: KordocExtractedImage[]; error?: string; code?: string; isImageBased?: boolean };
// kordoc은 ESM이 기본이지만 require 진입점도 있다 — 처음 부를 때만 불러온다(차가운 시작을 줄이려고)
let kordoc: { parse: (buf: ArrayBuffer, opts?: { images?: boolean }) => Promise<KordocResult> } | null = null;
const load = async () => (kordoc ??= (await import("kordoc")) as unknown as NonNullable<typeof kordoc>);

/** 응답에 싣는 그림 합계 상한(Base64 글자) — 넘는 그림은 자리만 남긴다(null). 응답 크기·화면 메모리 보호(2026-11-26) */
export const MAX_RESPONSE_IMAGE_CHARS = 12 * 1024 * 1024;

export function capImages(items: ImportItem[], max = MAX_RESPONSE_IMAGE_CHARS): ImportItem[] {
    let total = 0;
    return items.map((it) => {
        if (!("image" in it) || !it.image) return it;
        total += it.image.data.length;
        return total > max ? { image: null } : it;
    });
}

export interface HwpDeps {
    checkLimits: typeof checkLimits;
    /** 사용자·기관 활성 확인 — 없으면 건너뛴다(단위 테스트용) */
    checkMember?: typeof checkActiveMember;
    parse: (buf: ArrayBuffer) => Promise<KordocResult>;
}

/** 요청 처리 — 순서: 로그인 → 입력 길이·형식 → 한도 → 파싱. 테스트에서 한도·파서를 바꿔 끼운다 */
export async function handleReadHwp(auth: { uid: string; token: Record<string, unknown> } | undefined, data: unknown, deps: HwpDeps) {
    if (!auth) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
    const token = auth.token as { orgId?: unknown; role?: unknown };
    const orgId = typeof token.orgId === "string" && token.orgId ? token.orgId : null;
    if (!orgId && token.role !== "superAdmin") throw new HttpsError("permission-denied", "기관에 가입한 뒤 사용할 수 있습니다.");

    const input = checkHwpInput((data as { file?: unknown } | null | undefined)?.file);
    if (!input.ok) throw new HttpsError("invalid-argument", input.message);

    // 비활성화된 직원·삭제된 기관은 옛 토큰으로도 쓰지 못하게(2026-11-15). 시스템관리자(기관 없음)는 건너뛴다
    if (orgId && deps.checkMember) {
        let state: Awaited<ReturnType<typeof checkActiveMember>>;
        try {
            state = await deps.checkMember(auth.uid, orgId);
        } catch (err) {
            console.error("[readHwpFile] 사용자 확인 실패", (err as Error).message);
            throw new HttpsError("unavailable", "지금은 파일(HWP·PDF)을 읽을 수 없습니다. 잠시 후 다시 시도해 주세요.");
        }
        if (state === "inactive") throw new HttpsError("permission-denied", "이 기관에서 사용할 수 있는 상태가 아닙니다.");
        if (state === "orgDeleted") throw new HttpsError("failed-precondition", "삭제된 기관입니다. 운영자에게 문의하세요.");
    }

    try {
        await deps.checkLimits(hwpLimitPlan(auth.uid, orgId));
    } catch (err) {
        if (err instanceof LimitError) throw new HttpsError(err.kind === "exceeded" ? "resource-exhausted" : "unavailable", err.message);
        throw err;
    }

    const { buf, kind } = input;
    const label = kind === "pdf" ? "PDF" : "HWP";
    const broken = kind === "pdf" ? "PDF를 읽지 못했습니다. 파일이 손상되었을 수 있습니다. 원본 한글·워드 파일이 있으면 그 파일을 여세요." : "HWP를 읽지 못했습니다. 파일이 손상되었을 수 있습니다. 한글에서 HWPX로 저장해 여세요.";
    // 압축을 푼 합계가 한도를 넘으면 읽은 결과를 버린다 — 그림 압축 폭탄으로 메모리가 넘치지 않게(2026-12-15)
    const run = await withInflateBudget(() => deps.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer));
    if (run.exceeded) {
        console.warn("[readHwpFile] 압축 해제 합계 한도 초과", JSON.stringify({ kind, bytes: buf.length, usedMB: Math.round(run.used / 1048576) }));
        throw new HttpsError("invalid-argument", `${label} 안의 그림·본문이 압축을 풀면 너무 커서 읽지 않았습니다. 큰 그림을 줄이거나 빼고 다시 저장해 여세요.`);
    }
    if (run.error !== undefined || !run.value) {
        console.error("[readHwpFile] 읽기 실패", kind, (run.error as Error | undefined)?.message);
        throw new HttpsError("invalid-argument", broken);
    }
    const r: KordocResult = run.value;
    if (!r.success || r.fileType !== kind) {
        // 스캔한 PDF — OCR 부품(약 294MB)은 설치하지 않아 글자 없는 PDF는 읽지 못한다
        if (kind === "pdf" && r.isImageBased) throw new HttpsError("invalid-argument", "이 PDF에는 글자가 없습니다(스캔한 문서로 보입니다). 그림으로 된 PDF는 읽을 수 없으니 원본 한글·워드 파일을 여세요.");
        const pw = /password|암호|encrypt/i.test(`${r.error ?? ""} ${r.code ?? ""}`);
        throw new HttpsError("invalid-argument", pw ? `암호가 걸린 ${label}는 읽을 수 없습니다. 암호를 풀고 다시 저장해 여세요.` : broken);
    }
    const items = capImages(kordocItems(r.blocks ?? [], r.images ?? []));
    // 본문·그림은 남기지 않는다 — 크기·개수만
    const imgs = items.filter((i): i is { image: { mime: string; data: string } | null } => "image" in i);
    console.log("[readHwpFile]", JSON.stringify({ kind, bytes: buf.length, blocks: r.blocks?.length ?? 0, items: items.length, tables: items.filter((i) => "table" in i).length, images: imgs.length, imagesKept: imgs.filter((i) => i.image).length }));
    return { items };
}

// concurrency 2 — 7MB HWP 압축 해제가 한 인스턴스(1GiB)에 여러 개 몰려 메모리가 넘치지 않게(2026-11-15).
// 더 몰리면 새 인스턴스가 뜨고(maxInstances 5), 그 위는 대기·거절된다.
export const readHwpFile = onCall({ memory: "1GiB", cpu: 1, concurrency: 2, timeoutSeconds: 60, enforceAppCheck: ENFORCE_APP_CHECK }, (request) =>
    handleReadHwp(request.auth ? { uid: request.auth.uid, token: request.auth.token as Record<string, unknown> } : undefined, request.data, {
        checkLimits,
        checkMember: checkActiveMember,
        // 그림 바이트도 받는다(2026-11-26) — 화면이 줄여 조문 비고에 넣는다. 응답 크기는 capImages가 묶는다
        parse: async (buf) => (await load()).parse(buf, { images: true }),
    }),
);
