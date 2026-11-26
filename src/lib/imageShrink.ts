/**
 * 가져온 그림 줄이기(2026-11-26) — 파일에서 꺼낸 그림을 비고에 담을 크기(PNG·JPEG, 한도 안)로 바꾼다.
 * 비고 속 그림은 확정본마다 통째로 복사되므로 작게 둔다(shared/regulation/limits — 그림당·조문당·규정당).
 *
 * - 원본이 PNG·JPEG이고 크기·한도 안이면 다시 인코딩하지 않는다(화질 그대로).
 * - 아니면 긴 변 MAX_SIDE 이하로 줄여 흰 바탕에 그린 뒤 PNG·JPEG(0.85) 중 작은 쪽을 고른다. 넘으면 더 줄인다.
 * - 브라우저가 열지 못하는 형식(EMF·WMF·TIFF 등)이나 끝내 한도를 못 맞춘 그림은 null — 화면이 자리만 알린다.
 * 브라우저(캔버스) 전용이다. 서버로 보내지 않고 이 브라우저에서만 처리한다.
 */
import { LIMITS, type RawImage, type RichImage } from '../../shared/regulation';

export const MAX_SIDE = 1600;
/** 그림 하나의 목표(한도보다 조금 작게) */
const TARGET_CHARS = Math.floor(LIMITS.maxImageChars * 0.95);

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
    const bin = atob(b64);
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
        r.onerror = () => reject(r.error ?? new Error('그림을 읽지 못했습니다.'));
        r.readAsDataURL(blob);
    });
}

const toBlob = (c: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((resolve) => c.toBlob(resolve, type, quality));

export async function shrinkImage(raw: RawImage): Promise<RichImage | null> {
    let bitmap: ImageBitmap;
    try {
        bitmap = await createImageBitmap(new Blob([base64ToBytes(raw.data)], { type: raw.mime }));
    } catch {
        return null; // 열 수 없는 형식·깨진 그림
    }
    try {
        const { width, height } = bitmap;
        if (!width || !height) return null;
        const mime = raw.mime.toLowerCase();
        // 그대로 써도 되는 그림
        if ((mime === 'image/png' || mime === 'image/jpeg') && Math.max(width, height) <= MAX_SIDE && raw.data.length <= TARGET_CHARS) {
            return { mime, data: raw.data, width, height, caption: '' };
        }
        let scale = Math.min(1, MAX_SIDE / Math.max(width, height));
        for (let tries = 0; tries < 6; tries++) {
            const w = Math.max(1, Math.round(width * scale));
            const h = Math.max(1, Math.round(height * scale));
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d');
            if (!ctx) return null;
            ctx.fillStyle = '#ffffff'; // 투명 바탕이 JPEG에서 검게 되지 않게
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(bitmap, 0, 0, w, h);
            const [png, jpg] = await Promise.all([toBlob(c, 'image/png'), toBlob(c, 'image/jpeg', 0.85)]);
            const best = [png, jpg].filter((b): b is Blob => !!b).sort((a, b) => a.size - b.size)[0];
            if (!best) return null;
            const data = await blobToBase64(best);
            if (data.length <= TARGET_CHARS) return { mime: best.type === 'image/png' ? 'image/png' : 'image/jpeg', data, width: w, height: h, caption: '' };
            scale *= 0.75;
        }
        return null;
    } finally {
        bitmap.close();
    }
}

/**
 * 여러 그림을 차례로 줄인다. 규정 하나의 그림 합계 한도를 넘는 뒤쪽 그림은 null(자리만).
 * 결과 순서는 입력("[그림 n]" 번호)과 같다.
 */
export async function shrinkImages(list: readonly (RawImage | null)[]): Promise<(RichImage | null)[]> {
    const out: (RichImage | null)[] = [];
    let total = 0;
    for (const raw of list) {
        const img = raw ? await shrinkImage(raw) : null;
        if (img && total + img.data.length <= LIMITS.maxRegulationImageChars) {
            total += img.data.length;
            out.push(img);
        } else out.push(null);
    }
    return out;
}
