/**
 * 가져오기 파일 한도·압축 폭탄 방어 — 본문 XML만 풀고, 푼 크기 합계가 넘으면 멈춘다(2026-11-15)
 */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { ArchiveLimitError, fileSizeProblem, MAX_ARCHIVE_BYTES, MAX_TEXT_FILE_BYTES, unzipSelected } from '../zipLimits';
import { readDocx, DocxReadError } from '../importDocx';
import { readHwpx, HwpxReadError } from '../importHwpx';

describe('fileSizeProblem', () => {
    it('HWPX·DOCX 20MB, TXT 5MB', () => {
        expect(fileSizeProblem('a.hwpx', MAX_ARCHIVE_BYTES)).toBeNull();
        expect(fileSizeProblem('a.docx', MAX_ARCHIVE_BYTES + 1)).toContain('너무 큽니다');
        expect(fileSizeProblem('a.txt', MAX_TEXT_FILE_BYTES + 1)).toContain('너무 큽니다');
        expect(fileSizeProblem('a.hwp', 100 * 1024 * 1024)).toBeNull(); // .hwp는 서버 한도(7MB)를 화면이 따로 본다
    });
});

describe('unzipSelected', () => {
    it('고른 파일만 풀고 그림은 풀지 않는다', () => {
        const zip = zipSync({ 'word/document.xml': strToU8('<a/>'), 'word/media/image1.png': new Uint8Array(1000) });
        const files = unzipSelected(zip, (n) => n === 'word/document.xml');
        expect(Object.keys(files)).toEqual(['word/document.xml']);
    });

    it('푼 크기 합계가 한도를 넘으면 멈춘다(압축 폭탄)', () => {
        // 0으로 채운 2MB는 몇 KB로 압축된다
        const zip = zipSync({ 'Contents/section0.xml': new Uint8Array(2 * 1024 * 1024) }, { level: 9 });
        expect(zip.byteLength).toBeLessThan(100 * 1024);
        expect(() => unzipSelected(zip, () => true, 1024 * 1024)).toThrow(ArchiveLimitError);
    });

    it('읽기 함수도 한도 초과를 안내 문구로 바꾼다', () => {
        const big = new Uint8Array(MAX_ARCHIVE_BYTES + 1);
        expect(() => readDocx(big)).toThrow(DocxReadError);
        expect(() => readHwpx(big)).toThrow(HwpxReadError);
        expect(() => readDocx(big)).toThrow(/너무 큽니다/);
    });
});
