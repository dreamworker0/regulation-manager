/**
 * 압축 해제 합계 한도 (2026-12-15 보안 점검) — 그림 압축 폭탄으로 함수 메모리가 넘치지 않게
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as zlib from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { withInflateBudget, MAX_INFLATE_TOTAL } from '../inflateBudget';
import { handleReadHwp } from '../index';

const MB = 1024 * 1024;
// 0으로 채운 10MB를 압축하면 10KB 남짓 — 풀면 10MB가 된다
const bomb10 = zlib.deflateRawSync(Buffer.alloc(10 * MB));

describe('withInflateBudget', () => {
    it('한도 안에서는 그대로 풀고 푼 크기를 센다', async () => {
        const r = await withInflateBudget(async () => zlib.inflateRawSync(bomb10).length, 25 * MB);
        expect(r.value).toBe(10 * MB);
        expect(r.used).toBe(10 * MB);
        expect(r.exceeded).toBe(false);
    });

    it('합계가 한도를 넘으면 그 풀기는 실패하고 넘었다고 알린다 — 오류를 삼켜도 표시는 남는다', async () => {
        const r = await withInflateBudget(async () => {
            let ok = 0;
            for (let i = 0; i < 5; i++) {
                try {
                    zlib.inflateRawSync(bomb10);
                    ok++;
                } catch {
                    // kordoc처럼 오류를 삼키고 계속하는 코드
                }
            }
            return ok;
        }, 25 * MB);
        expect(r.value).toBe(2);
        expect(r.exceeded).toBe(true);
        expect(r.used).toBeLessThanOrEqual(25 * MB);
    });

    it('부른 쪽의 원래 상한(maxOutputLength)으로 실패한 것은 우리 한도 초과로 보지 않는다', async () => {
        const r = await withInflateBudget(async () => {
            try {
                zlib.inflateRawSync(bomb10, { maxOutputLength: MB });
            } catch {
                /* 원래 상한 */
            }
            return true;
        }, 25 * MB);
        expect(r.exceeded).toBe(false);
    });

    it('요청 밖의 zlib 호출은 한도와 상관없다', async () => {
        await withInflateBudget(async () => 0, 1);
        expect(zlib.inflateRawSync(bomb10).length).toBe(10 * MB);
    });

    it('실제 kordoc의 HWP 풀기(본문·그림)가 이 한도를 거친다 — kordoc이 풀기 부품을 바꾸면 여기서 걸린다', async () => {
        const kordoc = (await import('kordoc')) as unknown as { parse: (b: ArrayBuffer, o: object) => Promise<unknown> };
        const buf = readFileSync(resolve(__dirname, 'fixtures', 'image-sample.hwp'));
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
        const full = await withInflateBudget(() => kordoc.parse(ab, { images: true }));
        expect(full.used).toBeGreaterThan(0);
        expect(full.exceeded).toBe(false);
        const tiny = await withInflateBudget(() => kordoc.parse(ab, { images: true }), 64);
        expect(tiny.exceeded).toBe(true);
    }, 60000);

    it('readHwpFile: 풀면 너무 큰 파일은 읽은 결과를 버리고 안내한다', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const OLE = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(64)]);
        const n = Math.ceil(MAX_INFLATE_TOTAL / (10 * MB)) + 1;
        const parse = vi.fn(async () => {
            for (let i = 0; i < n; i++) {
                try {
                    zlib.inflateRawSync(bomb10);
                } catch {
                    /* 삼킴 */
                }
            }
            return { success: true, fileType: 'hwp', blocks: [] } as never;
        });
        await expect(
            handleReadHwp({ uid: 'u1', token: { orgId: 'org1' } }, { file: OLE.toString('base64') }, { checkLimits: vi.fn().mockResolvedValue(undefined), parse }),
        ).rejects.toMatchObject({ code: 'invalid-argument', message: expect.stringContaining('압축을 풀면 너무 커서') });
    }, 60000);
});
