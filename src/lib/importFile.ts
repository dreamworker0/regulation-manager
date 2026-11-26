/**
 * 가져오기 파일 읽기 — TXT·HWPX·DOCX는 브라우저에서, 옛 한글(.hwp)·PDF는 서버(readHwpFile, kordoc)에서 읽어 같은 모양(글 + 표)으로 돌려준다.
 * 2026-11-15 ImportTab에서 뗐다(동작 그대로). 화면은 결과만 받아 원문 칸·표·안내를 채운다.
 *  - 파일 크기 한도를 먼저 본다(HWPX·DOCX 20MB, TXT 5MB, HWP·PDF 7MB)
 *  - HWPX·DOCX 읽기 모듈은 파일을 열 때만 내려받는다(첫 화면 묶음을 가볍게)
 *  - PDF(2026-11-26): 처음엔 브라우저 pdf.js로 글자만 꺼냈으나 띄어쓰기가 빠지고 표가 줄글로 섞여, 같은 PDF에서 띄어쓰기·표를
 *    맞게 읽은 서버 kordoc으로 바꿨다. 그래도 원본 파일보다 어긋날 수 있어 읽은 뒤 늘 경고(notice)를 띄운다.
 */
import { assembleImport, IMAGE_MARK, reflowPdfText, type RichTable } from '../../shared/regulation';
import { callFn, errorMessage } from './callables';
import { fileSizeProblem } from './zipLimits';

export type ImportFileResult =
    // notice: 읽기는 했지만 알려야 할 것(PDF는 줄바꿈·띄어쓰기·표가 원본과 다를 수 있음)
    | { ok: true; text: string; tables: RichTable[]; notice?: string }
    | { ok: false; tone: 'warning' | 'error'; message: string };

/** PDF를 읽은 뒤 늘 보이는 경고 */
export const PDF_NOTICE =
    'PDF는 글자를 놓은 위치만 담고 있어 원본 파일보다 덜 정확합니다. 줄바꿈·띄어쓰기나 표의 칸 나눔이 원본과 다를 수 있으니 아래 분석 결과와 원본을 꼭 대조하세요. 원본 한글(HWP·HWPX)·워드(DOCX) 파일이 있으면 그 파일이 더 정확합니다.';

/**
 * 읽은 글에 그림 자리 줄("[그림 n]")이 있으면 알린다(2026-11-26) — 그림은 옮기지 않으므로, 무엇이 빠졌는지 알게.
 * 분석 결과에도 그림마다 줄 번호와 함께 경고가 나온다(parser IMAGE_NOT_IMPORTED).
 */
export function withNotices(r: { text: string; tables: RichTable[] }, isPdf = false): Extract<ImportFileResult, { ok: true }> {
    const images = r.text.split(/\n/).filter((l) => IMAGE_MARK.test(l)).length;
    const notes = [
        isPdf ? PDF_NOTICE : '',
        images ? `그림 ${images}개는 가져오지 않았습니다(원문 칸의 [그림 n] 줄 자리). 조직도·서식처럼 꼭 필요한 그림이면 확정한 뒤 규정 편집에서 보완하세요.` : '',
    ].filter(Boolean);
    return { ok: true, text: r.text, tables: r.tables, ...(notes.length ? { notice: notes.join(' ') } : {}) };
}

/** 서버가 읽는 옛 한글·PDF 파일 한도(서버 readHwpFile과 같다) */
export const MAX_HWP_BYTES = 7 * 1024 * 1024;

/** 파일을 읽어 가져오기 입력으로. 서버를 부르는 동안(HWP·PDF·HWPX·DOCX) onBusy(true/false)를 알린다 */
export async function readImportFile(f: File, onBusy: (busy: boolean) => void = () => undefined): Promise<ImportFileResult> {
    const name = f.name.toLowerCase();
    const tooBig = fileSizeProblem(name, f.size);
    if (tooBig) return { ok: false, tone: 'warning', message: tooBig };

    const isPdf = name.endsWith('.pdf');
    if (name.endsWith('.hwp') || isPdf) {
        // 옛 한글 형식·PDF는 서버에서 읽는다(7MB까지, 저장하지 않음) — 결과는 HWPX·DOCX와 같은 줄·표 모양
        if (f.size > MAX_HWP_BYTES) {
            return {
                ok: false,
                tone: 'warning',
                message: isPdf
                    ? 'PDF가 너무 큽니다(7MB까지). 원본 한글 파일을 HWPX로 저장해 열거나, 규정을 나누어 PDF로 저장한 뒤 여세요.'
                    : 'HWP 파일이 너무 큽니다(7MB까지). 한글에서 [파일 › 다른 이름으로 저장]으로 HWPX로 저장해 여세요.',
            };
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
            const r = assembleImport(res.items);
            // PDF는 앞 문단에 붙어 버린 부칙·조 머리를 다시 줄로 나눈다(2026-11-26, shared/regulation/pdfReflow)
            return withNotices(isPdf ? { ...r, text: reflowPdfText(r.text) } : r, isPdf);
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
                return withNotices(isDocx ? readDocx(bytes) : readHwpx(bytes));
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
