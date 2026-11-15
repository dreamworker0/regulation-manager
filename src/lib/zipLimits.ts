/**
 * 가져오기 파일 크기 한도와 압축 폭탄 방어(2026-11-15).
 *
 * HWPX·DOCX는 ZIP이라 작은 파일이 풀면서 수백 MB가 될 수 있다(압축 폭탄). 브라우저 탭이 멈추지 않게
 * - 파일 자체 크기를 먼저 보고,
 * - 본문·번호 XML만 골라 풀고(그림·글꼴 같은 바이너리는 풀지 않음),
 * - 푼 크기 합계(ZIP 머리에 적힌 원래 크기)가 한도를 넘으면 풀기 전에 멈춘다.
 */
import { unzipSync } from 'fflate';

export const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024; // HWPX·DOCX 파일
export const MAX_TEXT_FILE_BYTES = 5 * 1024 * 1024; // TXT 파일
export const MAX_UNZIPPED_BYTES = 25 * 1024 * 1024; // 골라 푼 XML 합계

export class ArchiveLimitError extends Error {}

const mb = (n: number) => `${Math.round(n / 1024 / 1024)}MB`;

/** 파일 크기 한도 안내 — 넘으면 문구, 아니면 null */
export function fileSizeProblem(name: string, size: number): string | null {
    const lower = name.toLowerCase();
    if (lower.endsWith('.hwpx') || lower.endsWith('.docx')) {
        return size > MAX_ARCHIVE_BYTES ? `파일이 너무 큽니다(${mb(MAX_ARCHIVE_BYTES)}까지). 그림을 빼거나 규정을 나누어 저장한 뒤 여세요.` : null;
    }
    if (lower.endsWith('.txt') || !lower.includes('.')) {
        return size > MAX_TEXT_FILE_BYTES ? `텍스트 파일이 너무 큽니다(${mb(MAX_TEXT_FILE_BYTES)}까지). 규정을 나누어 여세요.` : null;
    }
    return null;
}

/**
 * keep이 참인 파일만 푼다. 푼 크기 합계가 한도를 넘으면 ArchiveLimitError.
 * ZIP 자체가 깨졌으면 fflate 오류를 그대로 던진다(호출한 쪽이 형식 오류로 바꾼다).
 */
export function unzipSelected(bytes: Uint8Array, keep: (name: string) => boolean, maxTotal = MAX_UNZIPPED_BYTES): Record<string, Uint8Array> {
    if (bytes.byteLength > MAX_ARCHIVE_BYTES) {
        throw new ArchiveLimitError(`파일이 너무 큽니다(${mb(MAX_ARCHIVE_BYTES)}까지). 그림을 빼거나 규정을 나누어 저장한 뒤 여세요.`);
    }
    let total = 0;
    let over = false;
    const files = unzipSync(bytes, {
        filter: (f) => {
            if (over || !keep(f.name)) return false;
            total += f.originalSize;
            if (total > maxTotal) {
                over = true;
                return false;
            }
            return true;
        },
    });
    if (over) throw new ArchiveLimitError(`풀어 보니 본문이 너무 큽니다(${mb(maxTotal)} 넘음). 손상되었거나 지나치게 큰 파일입니다. 규정을 나누어 저장한 뒤 여세요.`);
    return files;
}
