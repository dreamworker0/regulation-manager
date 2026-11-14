/**
 * readHwpFile — 옛 한글 형식(.hwp, HWP 5·3) 파일을 읽어 가져오기 입력(문단 줄·표)으로 돌려준다(2026-11-14).
 *
 * 브라우저는 .hwp(OLE 바이너리)를 읽을 수 없어 서버에서 kordoc(github.com/chrisryugj/kordoc, MIT)으로 읽는다.
 * - 파일은 저장하지 않는다(요청 안에서 읽고 버림). 7MB까지.
 * - 기관에 가입한 사람(또는 시스템관리자)만. 이 묶음은 Firestore를 쓰지 않는다 — 결과는 올린 사람에게만 돌아가고 데이터에 손대지 않는다.
 * - 인스턴스 수를 묶어 비용이 번지지 않게 한다(maxInstances).
 * 기본 함수 묶음(functions/)과 의존성을 나눈 별도 묶음(codebase: doc)이다 — kordoc의 무게가 다른 함수에 번지지 않게.
 */
// "firebase-functions/v2" 전체가 아니라 필요한 부분만 — 전체를 불러오면 Firestore 트리거 쪽이 @google-cloud/firestore를
// 찾는데, 이 묶음은 선택 의존성을 빼고 설치해(.npmrc) 그 부품이 없다(배포 분석 오류, 2026-11-14)
import { setGlobalOptions } from "firebase-functions/v2/options";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { kordocItems, type KordocBlock } from "../../shared/regulation/kordocBlocks";

setGlobalOptions({ region: "asia-northeast3", maxInstances: 5 });

export const MAX_BYTES = 7 * 1024 * 1024;
const ENFORCE_APP_CHECK = process.env.FUNCTIONS_EMULATOR !== "true";

// kordoc은 ESM이 기본이지만 require 진입점도 있다 — 처음 부를 때만 불러온다(차가운 시작을 줄이려고)
let kordoc: { parse: (buf: ArrayBuffer) => Promise<{ success: boolean; fileType?: string; blocks?: KordocBlock[]; error?: string }> } | null = null;
const load = async () => (kordoc ??= (await import("kordoc")) as unknown as NonNullable<typeof kordoc>);

/** OLE(옛 오피스·한글) 파일 머리 D0 CF 11 E0 */
const isOle = (b: Buffer) => b.length > 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

export const readHwpFile = onCall({ memory: "1GiB", timeoutSeconds: 60, enforceAppCheck: ENFORCE_APP_CHECK }, async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
    const token = request.auth.token as { orgId?: unknown; role?: unknown };
    if (!(typeof token.orgId === "string" && token.orgId) && token.role !== "superAdmin") {
        throw new HttpsError("permission-denied", "기관에 가입한 뒤 사용할 수 있습니다.");
    }
    const data = (request.data ?? {}) as { file?: unknown };
    if (typeof data.file !== "string" || !data.file) throw new HttpsError("invalid-argument", "읽을 파일이 없습니다.");
    const buf = Buffer.from(data.file, "base64");
    if (buf.length > MAX_BYTES) throw new HttpsError("invalid-argument", "파일이 너무 큽니다(7MB까지). 한글에서 HWPX로 저장해 여세요.");
    if (!isOle(buf)) throw new HttpsError("invalid-argument", "한글 문서(.hwp) 형식이 아닙니다. HWPX·DOCX는 그대로 열면 됩니다.");

    const k = await load();
    let r;
    try {
        r = await k.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    } catch (err) {
        console.error("[readHwpFile] 읽기 실패", (err as Error).message);
        throw new HttpsError("internal", "HWP를 읽지 못했습니다. 한글에서 HWPX로 저장해 여세요.");
    }
    if (!r.success || r.fileType !== "hwp") {
        const pw = /password|암호/i.test(r.error ?? "");
        throw new HttpsError("invalid-argument", pw ? "암호가 걸린 HWP는 읽을 수 없습니다. 한글에서 암호를 풀고 다시 저장해 여세요." : "HWP를 읽지 못했습니다. 한글에서 HWPX로 저장해 여세요.");
    }
    const items = kordocItems(r.blocks ?? []);
    console.log("[readHwpFile]", JSON.stringify({ bytes: buf.length, blocks: r.blocks?.length ?? 0, items: items.length, tables: items.filter((i) => "table" in i).length }));
    return { items };
});
