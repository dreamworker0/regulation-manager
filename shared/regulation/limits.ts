/**
 * 제한값 (명세 01 §4.2·§6.3, 설계 04 D-9).
 *
 * 문자 수는 JavaScript `string.length`(UTF-16 코드 단위)로 센다 — 명세 HASH-01 주석.
 * 오류 메시지는 이 상수에서 만들어 "메시지와 실제 제한이 다른" 원본 버그(1,500 vs 3,000)를 막는다.
 */
export const LIMITS = {
    maxArticles: 3_000,
    maxBodyChars: 45_000,
    maxNoteChars: 45_000,
    /** 설계 04 D-9 — 초안 직렬화(UTF-8) 크기 상한 */
    maxContentBytes: 20 * 1024 * 1024,

    // 리치 비고(별지 표) — 명세 01 §6.3 TABLE-01
    maxTables: 30,
    maxTableRows: 200,
    maxTableCols: 40,
    maxCellsPerNote: 3_000,
    maxCellChars: 10_000,
    maxRowspan: 100,
    maxColspan: 40,
    maxOriginalHistory: 100,
} as const;

export const fmt = (n: number) => n.toLocaleString('en-US');
