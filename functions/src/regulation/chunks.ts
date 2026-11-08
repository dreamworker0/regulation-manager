/**
 * 묶음(chunk) 저장 — 설계 04 D-3.
 *
 * 조문·변경 목록을 직렬화 900,000바이트 이하 묶음으로 나눈다(Firestore 문서 한도 1MiB, 한글 3바이트).
 * 묶음마다 해시를 붙여, 읽을 때 손상·누락을 감지한다(TX-04). 손상된 데이터는 공식 결과로 쓰지 않는다.
 */
import { createHash } from "crypto";

export const MAX_CHUNK_BYTES = 900_000;

export interface ChunkDoc<T> {
    index: number;
    items: T[];
    byteSize: number;
    hash: string;
}

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

export function encodeChunks<T>(items: readonly T[], maxBytes = MAX_CHUNK_BYTES): ChunkDoc<T>[] {
    const out: ChunkDoc<T>[] = [];
    let cur: T[] = [];
    let curBytes = 2; // "[]"
    const flush = () => {
        const json = JSON.stringify(cur);
        out.push({ index: out.length, items: cur, byteSize: Buffer.byteLength(json, "utf8"), hash: sha256(json) });
        cur = [];
        curBytes = 2;
    };
    for (const item of items) {
        const size = Buffer.byteLength(JSON.stringify(item), "utf8") + 1;
        if (size + 2 > maxBytes) {
            throw new Error(`한 항목이 묶음 한도(${maxBytes}바이트)를 넘습니다.`);
        }
        if (cur.length && curBytes + size > maxBytes) flush();
        cur.push(item);
        curBytes += size;
    }
    if (cur.length || out.length === 0) flush();
    return out;
}

export class ChunkCorruptedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ChunkCorruptedError";
    }
}

/** 묶음들을 순서대로 이어 붙인다. 개수·순번·해시가 맞지 않으면 예외 */
export function decodeChunks<T>(docs: readonly ChunkDoc<T>[], expectedCount: number, label: string): T[] {
    const sorted = [...docs].sort((a, b) => a.index - b.index);
    if (sorted.length !== expectedCount) {
        throw new ChunkCorruptedError(`${label}: 묶음 개수가 맞지 않습니다 (기대 ${expectedCount}, 실제 ${sorted.length}).`);
    }
    const out: T[] = [];
    sorted.forEach((d, i) => {
        if (d.index !== i) throw new ChunkCorruptedError(`${label}: 묶음 ${i}이(가) 없습니다.`);
        if (sha256(JSON.stringify(d.items)) !== d.hash) throw new ChunkCorruptedError(`${label}: 묶음 ${i}의 해시가 맞지 않습니다.`);
        out.push(...d.items);
    });
    return out;
}
