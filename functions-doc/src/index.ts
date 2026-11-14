/**
 * readHwpFile — 옛 한글 형식(.hwp, HWP 5·3) 파일을 읽어 가져오기 입력(문단 줄·표)으로 돌려준다(2026-11-14).
 *
 * 브라우저는 .hwp(OLE 바이너리)를 읽을 수 없어 서버에서 kordoc(github.com/chrisryugj/kordoc, MIT)으로 읽는다.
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
import { kordocItems, type KordocBlock } from "../../shared/regulation/kordocBlocks";
import { checkHwpInput, hwpLimitPlan, MAX_BYTES } from "./validate";
import { checkLimits, LimitError } from "./limits";

setGlobalOptions({ region: "asia-northeast3", maxInstances: 5 });

export { MAX_BYTES };
const ENFORCE_APP_CHECK = process.env.FUNCTIONS_EMULATOR !== "true";

type KordocResult = { success: boolean; fileType?: string; blocks?: KordocBlock[]; error?: string };
// kordoc은 ESM이 기본이지만 require 진입점도 있다 — 처음 부를 때만 불러온다(차가운 시작을 줄이려고)
let kordoc: { parse: (buf: ArrayBuffer) => Promise<KordocResult> } | null = null;
const load = async () => (kordoc ??= (await import("kordoc")) as unknown as NonNullable<typeof kordoc>);

export interface HwpDeps {
    checkLimits: typeof checkLimits;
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

    try {
        await deps.checkLimits(hwpLimitPlan(auth.uid, orgId));
    } catch (err) {
        if (err instanceof LimitError) throw new HttpsError(err.kind === "exceeded" ? "resource-exhausted" : "unavailable", err.message);
        throw err;
    }

    const buf = input.buf;
    let r: KordocResult;
    try {
        r = await deps.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    } catch (err) {
        console.error("[readHwpFile] 읽기 실패", (err as Error).message);
        throw new HttpsError("invalid-argument", "HWP를 읽지 못했습니다. 파일이 손상되었을 수 있습니다. 한글에서 HWPX로 저장해 여세요.");
    }
    if (!r.success || r.fileType !== "hwp") {
        const pw = /password|암호/i.test(r.error ?? "");
        throw new HttpsError("invalid-argument", pw ? "암호가 걸린 HWP는 읽을 수 없습니다. 한글에서 암호를 풀고 다시 저장해 여세요." : "HWP를 읽지 못했습니다. 파일이 손상되었을 수 있습니다. 한글에서 HWPX로 저장해 여세요.");
    }
    const items = kordocItems(r.blocks ?? []);
    // 본문은 남기지 않는다 — 크기·개수만
    console.log("[readHwpFile]", JSON.stringify({ bytes: buf.length, blocks: r.blocks?.length ?? 0, items: items.length, tables: items.filter((i) => "table" in i).length }));
    return { items };
}

export const readHwpFile = onCall({ memory: "1GiB", timeoutSeconds: 60, enforceAppCheck: ENFORCE_APP_CHECK }, (request) =>
    handleReadHwp(request.auth ? { uid: request.auth.uid, token: request.auth.token as Record<string, unknown> } : undefined, request.data, {
        checkLimits,
        parse: async (buf) => (await load()).parse(buf),
    }),
);
