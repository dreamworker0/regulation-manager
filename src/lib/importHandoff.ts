/**
 * 가져오기 원문 넘겨주기(2026-11-26) — 규정집을 나눠 새 규정을 만들 때, 오류가 있어 바로 반영하지 못한 규정의 원문을
 * 그 규정의 가져오기 화면으로 넘긴다. 같은 탭의 sessionStorage에만 두고, 화면이 한 번 꺼내면 지운다(서버에 저장하지 않음).
 * 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)에서는 넘기지 못한다 — 화면이 "원문을 다시 넣으세요"라고 안내한다.
 */
import type { ParseOptions, RichImage, RichTable } from '../../shared/regulation';

const key = (regId: string) => `import-handoff:${regId}`;

export interface ImportHandoff {
    text: string;
    tables: RichTable[];
    /** 그림(2026-11-26) — 크면 탭 저장소 한도(약 5MB)를 넘어 넘기지 못할 수 있다(saveImportHandoff가 false) */
    images: (RichImage | null)[];
    /** 첫 조문 앞 내용 처리(2026-12-03) — 나누기에서 센 오류 수와 넘겨받은 화면의 오류 수가 같게 같은 방식을 넘긴다 */
    preamble?: 'exclude' | 'keep';
}

export function saveImportHandoff(regId: string, data: ImportHandoff): boolean {
    try {
        sessionStorage.setItem(key(regId), JSON.stringify(data));
        return true;
    } catch {
        return false;
    }
}

export function takeImportHandoff(regId: string): ImportHandoff | null {
    try {
        const raw = sessionStorage.getItem(key(regId));
        if (!raw) return null;
        sessionStorage.removeItem(key(regId));
        const v = JSON.parse(raw) as Partial<ImportHandoff>;
        if (typeof v.text !== 'string' || !Array.isArray(v.tables)) return null;
        const preamble: ParseOptions['preamble'] = v.preamble === 'exclude' || v.preamble === 'keep' ? v.preamble : undefined;
        return { text: v.text, tables: v.tables, images: Array.isArray(v.images) ? v.images : [], ...(preamble ? { preamble } : {}) };
    } catch {
        return null;
    }
}
