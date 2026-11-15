/**
 * 규정 묶음(chunk) 이어 붙이기 — Firebase 없이 시험할 수 있게 regulationData에서 뗐다.
 * 서버 functions/src/regulation/chunks.ts decodeChunks와 같은 두 형식을 읽는다.
 */
export class DataCorruptedError extends Error {}

/** 묶음 문서 — 새 형식은 직렬화 문자열(itemsJson), 2026-11-15 전 묶음은 배열(items) */
export interface StoredChunk<T> {
    index: number;
    itemsJson?: string;
    items?: T[];
}

/** 묶음들을 순서대로 이어 붙인다(새·이전 형식 모두). 전체 해시는 호출한 쪽에서 HASH-01로 다시 대조한다 */
export function joinChunks<T>(docs: readonly StoredChunk<T>[], count: number): T[] {
    const sorted = [...docs].sort((a, b) => a.index - b.index);
    if (sorted.length !== count || sorted.some((d, i) => d.index !== i)) {
        throw new DataCorruptedError('저장된 데이터의 묶음 개수가 맞지 않습니다. 관리자에게 백업 복구를 요청하세요.');
    }
    return sorted.flatMap((d) => {
        if (typeof d.itemsJson === 'string') {
            try {
                const v: unknown = JSON.parse(d.itemsJson);
                if (Array.isArray(v)) return v as T[];
            } catch {
                /* 아래에서 손상으로 알린다 */
            }
            throw new DataCorruptedError('저장된 데이터 묶음을 읽을 수 없습니다. 관리자에게 백업 복구를 요청하세요.');
        }
        if (Array.isArray(d.items)) return d.items;
        throw new DataCorruptedError('저장된 데이터 묶음에 내용이 없습니다. 관리자에게 백업 복구를 요청하세요.');
    });
}
