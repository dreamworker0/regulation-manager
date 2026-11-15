/**
 * 묶음 저장 — 새 형식(itemsJson 문자열)으로 쓰고, 이전 형식(items 배열)도 읽는다.
 */
import { createHash } from "crypto";
import { ChunkCorruptedError, decodeChunks, encodeChunks, MAX_CHUNK_BYTES, type ChunkDoc } from "../regulation/chunks";

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

describe("chunks", () => {
    it("새 묶음은 itemsJson 문자열로 저장하고 해시는 그 문자열 그대로다", () => {
        const [c] = encodeChunks([{ id: "a", text: "가" }]);
        expect(c!.items).toBeUndefined();
        expect(c!.itemsJson).toBe('[{"id":"a","text":"가"}]');
        expect(c!.hash).toBe(sha(c!.itemsJson!));
        expect(MAX_CHUNK_BYTES).toBeLessThanOrEqual(800_000);
    });

    it("한도를 넘으면 여러 묶음으로 나누고 다시 이으면 원래와 같다", () => {
        const rows = Array.from({ length: 50 }, (_, i) => ({ id: `r${i}`, text: "가".repeat(100) }));
        const chunks = encodeChunks(rows, 2_000);
        expect(chunks.length).toBeGreaterThan(1);
        expect(decodeChunks(chunks, chunks.length, "시험")).toEqual(rows);
    });

    it("새 형식은 객체 키 순서와 상관없이 문자열 해시로 확인한다", () => {
        const chunks = encodeChunks([{ b: 1, a: 2 }]);
        expect(decodeChunks(chunks, 1, "시험")).toEqual([{ b: 1, a: 2 }]);
    });

    it("이전 형식(items 배열) 묶음도 읽는다", () => {
        const items = [{ id: "old" }];
        const legacy: ChunkDoc<{ id: string }> = { index: 0, items, byteSize: 12, hash: sha(JSON.stringify(items)) };
        expect(decodeChunks([legacy], 1, "시험")).toEqual(items);
    });

    it("해시가 다르거나 내용이 깨지면 손상으로 알린다", () => {
        const [c] = encodeChunks([{ id: "a" }]);
        expect(() => decodeChunks([{ ...c!, itemsJson: '[{"id":"b"}]' }], 1, "시험")).toThrow(ChunkCorruptedError);
        const bad = "{깨짐";
        expect(() => decodeChunks([{ index: 0, itemsJson: bad, byteSize: 1, hash: sha(bad) }], 1, "시험")).toThrow(ChunkCorruptedError);
        expect(() => decodeChunks([{ index: 0, items: [{ id: "x" }], byteSize: 1, hash: "틀림" }], 1, "시험")).toThrow(ChunkCorruptedError);
        expect(() => decodeChunks([{ index: 0, byteSize: 1, hash: "x" }], 1, "시험")).toThrow(ChunkCorruptedError);
    });
});
