// @vitest-environment jsdom
/**
 * 가져오기 파일 읽기(ImportTab에서 뗀 것) — 형식별 분기·크기 한도·안내 문구
 */
import { describe, expect, it, vi } from 'vitest';

const callFn = vi.fn();
vi.mock('../callables', () => ({ callFn: (...a: unknown[]) => callFn(...a), errorMessage: (e: unknown) => (e as Error).message }));

import { readImportFile, MAX_HWP_BYTES } from '../importFile';

const file = (name: string, content: string | Uint8Array, size?: number) => {
    const f = new File([content as BlobPart], name);
    if (size !== undefined) Object.defineProperty(f, 'size', { value: size });
    return f;
};

describe('readImportFile', () => {
    it('TXT는 글 그대로, 표·그림 없음', async () => {
        await expect(readImportFile(file('a.txt', '제1조(목적) 본문'))).resolves.toEqual({ ok: true, text: '제1조(목적) 본문', tables: [], images: [] });
    });
    it('옛 워드(.doc)·너무 큰 파일은 안내', async () => {
        await expect(readImportFile(file('a.doc', 'x'))).resolves.toMatchObject({ ok: false, tone: 'warning' });
        await expect(readImportFile(file('a.txt', 'x', 6 * 1024 * 1024))).resolves.toMatchObject({ ok: false, message: expect.stringContaining('너무 큽니다') });
        await expect(readImportFile(file('a.hwp', 'x', MAX_HWP_BYTES + 1))).resolves.toMatchObject({ ok: false, message: expect.stringContaining('7MB') });
    });
    it('HWP는 서버에서 읽고 읽는 동안 바쁨 표시', async () => {
        callFn.mockResolvedValueOnce({ items: [{ text: '제1조(목적) 본문' }] });
        const busy: boolean[] = [];
        const r = await readImportFile(file('a.hwp', 'x'), (b) => busy.push(b));
        expect(r).toMatchObject({ ok: true, text: '제1조(목적) 본문' });
        expect(busy).toEqual([true, false]);
        expect(callFn).toHaveBeenCalledWith('readHwpFile', expect.objectContaining({ file: expect.any(String) }));
    });
    it('깨진 HWPX는 안내 문구로', async () => {
        await expect(readImportFile(file('a.hwpx', new Uint8Array([1, 2, 3])))).resolves.toMatchObject({ ok: false, tone: 'error' });
    });
});
