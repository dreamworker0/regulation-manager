/**
 * 묶음 이어 붙이기 — 새 형식(itemsJson)과 2026-11-15 전 형식(items 배열)을 모두 읽는다.
 */
import { describe, expect, it } from 'vitest';
import { DataCorruptedError, joinChunks } from '../chunkJoin';

describe('joinChunks', () => {
    it('새 형식(itemsJson)을 순번대로 잇는다', () => {
        const docs = [
            { index: 1, itemsJson: JSON.stringify([{ id: 'c' }]) },
            { index: 0, itemsJson: JSON.stringify([{ id: 'a' }, { id: 'b' }]) },
        ];
        expect(joinChunks(docs, 2).map((r) => (r as { id: string }).id)).toEqual(['a', 'b', 'c']);
    });

    it('이전 형식(items 배열)과 섞여 있어도 읽는다', () => {
        const docs = [{ index: 0, items: [{ id: 'a' }] }, { index: 1, itemsJson: '[{"id":"b"}]' }];
        expect(joinChunks(docs, 2)).toEqual([{ id: 'a' }, { id: 'b' }]);
    });

    it('개수·순번이 맞지 않거나 내용이 깨지면 손상으로 알린다', () => {
        expect(() => joinChunks([{ index: 0, items: [] }], 2)).toThrow(DataCorruptedError);
        expect(() => joinChunks([{ index: 1, items: [] }], 1)).toThrow(DataCorruptedError);
        expect(() => joinChunks([{ index: 0, itemsJson: '{깨짐' }], 1)).toThrow(DataCorruptedError);
        expect(() => joinChunks([{ index: 0, itemsJson: '{"a":1}' }], 1)).toThrow(DataCorruptedError);
        expect(() => joinChunks([{ index: 0 }], 1)).toThrow(DataCorruptedError);
    });
});
