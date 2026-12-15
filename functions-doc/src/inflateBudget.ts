/**
 * 압축 해제 합계 한도 — 한 파일을 읽는 동안 푼 크기를 모두 더해 상한을 넘지 못하게 한다(2026-12-15 보안 점검).
 *
 * 왜: kordoc은 본문 구역은 합계 100MB로 막지만, 그림(BinData)은 하나당 100MB만 막고 합계는 보지 않는다.
 * 7MB 파일에 아주 잘 압축되는 그림 수십 개를 넣으면 풀면서 함수 메모리(1GiB)를 넘겨 인스턴스가 죽는다
 * (같은 인스턴스에서 함께 읽던 다른 사람 요청도 실패한다).
 *
 * 어떻게: kordoc이 쓰는 zlib의 inflateSync·inflateRawSync를 감싸, 지금 읽는 요청(AsyncLocalStorage)의 남은 한도까지만
 * 풀게 한다. 본문·그림·암호(배포용) 문서 등 kordoc 안의 모든 풀기 경로가 한 번에 묶인다.
 * - 한도를 넘으면 그 풀기는 실패하고(kordoc이 일부 오류를 삼키므로) 표시만 남긴다 — 읽기가 끝난 뒤 호출부가 표시를 보고 거절한다.
 *   메모리는 풀기마다 남은 한도까지만 쓰므로 표시가 늦게 확인돼도 넘치지 않는다.
 * - 요청 밖(다른 코드)의 zlib 호출은 그대로다.
 * - kordoc이 zlib 대신 다른 풀기 부품을 쓰게 바뀌면 이 장치가 조용히 빠진다 — 실제 HWP로 한도가 걸리는지 테스트가 지킨다.
 */
import * as zlibNs from "node:zlib";
import { syncBuiltinESMExports } from "node:module";
import { AsyncLocalStorage } from "node:async_hooks";

/** 한 파일에서 풀어도 되는 합계 — 본문(kordoc이 100MB까지 허용) + 그림 여유. 실제 규정 파일은 수십 MB를 넘지 않는다 */
export const MAX_INFLATE_TOTAL = 160 * 1024 * 1024;

interface Budget {
    used: number;
    max: number;
    exceeded: boolean;
}

// 바꿔 끼울 수 있는 진짜 zlib 모듈 객체 — `import * as`는 ESM에서 고칠 수 없는 이름표 묶음이고, CJS 빌드에서는 복사본이라
// 둘 다 .default가 원래 모듈이다(kordoc의 require('zlib')가 보는 그 객체)
const zlib = ((zlibNs as unknown as { default?: typeof zlibNs }).default ?? zlibNs) as typeof zlibNs;

const store = new AsyncLocalStorage<Budget>();
let installed = false;

type InflateFn = (buf: zlibNs.InputType, opts?: zlibNs.ZlibOptions) => Buffer;

function wrap(orig: InflateFn): InflateFn {
    return function budgeted(buf, opts) {
        const b = store.getStore();
        if (!b) return orig.call(zlib, buf, opts);
        const remaining = b.max - b.used;
        if (remaining <= 0) {
            b.exceeded = true;
            throw new RangeError("압축 해제 합계 한도 초과");
        }
        const callerMax = opts?.maxOutputLength ?? Number.POSITIVE_INFINITY;
        const cap = Math.min(callerMax, remaining);
        let out: Buffer;
        try {
            out = orig.call(zlib, buf, { ...opts, maxOutputLength: cap });
        } catch (err) {
            // 우리 한도 때문에 잘린 경우만 표시한다(원래 상한·손상 데이터로 실패한 것은 그대로 넘긴다)
            if ((err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" && cap < callerMax) b.exceeded = true;
            throw err;
        }
        b.used += out.length;
        return out;
    };
}

/** zlib을 한 번만 감싼다. ESM으로 불러온 kordoc(테스트)도 같은 함수를 보도록 내장 모듈 내보내기를 맞춘다 */
export function installInflateBudget(): void {
    if (installed) return;
    installed = true;
    const z = zlib as unknown as { inflateSync: InflateFn; inflateRawSync: InflateFn };
    z.inflateSync = wrap(z.inflateSync);
    z.inflateRawSync = wrap(z.inflateRawSync);
    syncBuiltinESMExports();
}

/** fn을 합계 한도 안에서 돌린다. 결과와 함께 한도를 넘었는지 돌려준다 */
export async function withInflateBudget<T>(fn: () => Promise<T>, max = MAX_INFLATE_TOTAL): Promise<{ value: T | undefined; exceeded: boolean; used: number; error?: unknown }> {
    installInflateBudget();
    const b: Budget = { used: 0, max, exceeded: false };
    return store.run(b, async () => {
        try {
            const value = await fn();
            return { value, exceeded: b.exceeded, used: b.used };
        } catch (error) {
            return { value: undefined, exceeded: b.exceeded, used: b.used, error };
        }
    });
}
