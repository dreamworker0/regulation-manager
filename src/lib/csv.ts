/**
 * CSV 한 칸 — 쉼표·따옴표·줄바꿈이 있으면 따옴표로 감싼다.
 * 글이 =, +, -, @, 탭, CR로 시작하면 앞에 '를 붙여 엑셀이 수식으로 실행하지 않게 한다(CSV 수식 주입 방어, 2026-11-15).
 * 숫자 값(음수 포함)은 그대로 둔다 — 계산에 쓰는 칸이 글자로 바뀌지 않게.
 */
export function escapeCsvCell(v: unknown): string {
    if (typeof v === 'number' || typeof v === 'bigint') return String(v);
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 표 → CSV 글(엑셀에서 한글이 깨지지 않게 BOM을 붙인다) */
export function toCsv(rows: readonly (readonly unknown[])[]): string {
    return '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}
