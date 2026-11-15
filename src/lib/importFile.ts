/**
 * 가져오기 파일 읽기 — TXT·HWPX·DOCX는 브라우저에서, 옛 한글(.hwp)은 서버(readHwpFile)에서 읽어 같은 모양(글 + 표)으로 돌려준다.
 * 2026-11-15 ImportTab에서 뗐다(동작 그대로). 화면은 결과만 받아 원문 칸·표·안내를 채운다.
 *  - 파일 크기 한도를 먼저 본다(HWPX·DOCX 20MB, TXT 5MB, HWP 7MB)
 *  - HWPX·DOCX 읽기 모듈은 파일을 열 때만 내려받는다(첫 화면 묶음을 가볍게)
 */
import { assembleImport, type RichTable } from '../../shared/regulation';
import { callFn, errorMessage } from './callables';
import { fileSizeProblem } from './zipLimits';

export type ImportFileResult =
    | { ok: true; text: string; tables: RichTable[] }
    | { ok: false; tone: 'warning' | 'error'; message: string };

/** 서버가 읽는 옛 한글 파일 한도 */
export const MAX_HWP_BYTES = 7 * 1024 * 1024;

/** 파일을 읽어 가져오기 입력으로. 서버를 부르는 동안(HWP·HWPX·DOCX) onBusy(true/false)를 알린다 */
export async function readImportFile(f: File, onBusy: (busy: boolean) => void = () => undefined): Promise<ImportFileResult> {
    const name = f.name.toLowerCase();
    const tooBig = fileSizeProblem(name, f.size);
    if (tooBig) return { ok: false, tone: 'warning', message: tooBig };

    if (name.endsWith('.hwp')) {
        // 옛 한글 형식은 서버에서 읽는다(7MB까지) — 결과는 HWPX·DOCX와 같은 줄·표 모양
        if (f.size > MAX_HWP_BYTES) {
            return { ok: false, tone: 'warning', message: 'HWP 파일이 너무 큽니다(7MB까지). 한글에서 [파일 › 다른 이름으로 저장]으로 HWPX로 저장해 여세요.' };
        }
        onBusy(true);
        try {
            const file = await new Promise<string>((resolve, reject) => {
                const r = new FileReader();
                r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
                r.onerror = () => reject(r.error ?? new Error('파일을 읽지 못했습니다.'));
                r.readAsDataURL(f);
            });
            const res = await callFn<{ file: string }, { items: Parameters<typeof assembleImport>[0] }>('readHwpFile', { file });
            return { ok: true, ...assembleImport(res.items) };
        } catch (e) {
            return { ok: false, tone: 'error', message: errorMessage(e) };
        } finally {
            onBusy(false);
        }
    }

    if (name.endsWith('.hwpx') || name.endsWith('.docx')) {
        const isDocx = name.endsWith('.docx');
        onBusy(true);
        try {
            const [{ HwpxReadError, readHwpx }, { DocxReadError, readDocx }] = await Promise.all([import('./importHwpx'), import('./importDocx')]);
            try {
                const bytes = new Uint8Array(await f.arrayBuffer());
                return { ok: true, ...(isDocx ? readDocx(bytes) : readHwpx(bytes)) };
            } catch (e) {
                const known = e instanceof HwpxReadError || e instanceof DocxReadError;
                return { ok: false, tone: 'error', message: known ? (e as Error).message : `${isDocx ? 'DOCX' : 'HWPX'}를 읽지 못했습니다. (${errorMessage(e)})` };
            }
        } catch (e) {
            return { ok: false, tone: 'error', message: `파일 읽기 기능을 불러오지 못했습니다. 새로고침 후 다시 시도하세요. (${errorMessage(e)})` };
        } finally {
            onBusy(false);
        }
    }

    if (name.endsWith('.doc')) {
        return { ok: false, tone: 'warning', message: '옛 워드 형식(.doc)은 읽을 수 없습니다. 워드에서 [다른 이름으로 저장]을 눌러 Word 문서(.docx)로 저장한 뒤 그 파일을 여세요.' };
    }
    return { ok: true, text: await f.text(), tables: [] };
}
