/**
 * 증빙서류 파일 처리 — 이미지 축소(캔버스)와 base64 변환.
 *
 * 차량운행일지는 browser-image-compression을 동적 로드했다. 여기서는 의존성을 늘리지 않고
 * 캔버스로 긴 변 1600px·JPEG로 줄인다. 서버(submitOrgApplication) 상한은 5MB이고,
 * 판별(Gemini)에는 이 정도 해상도면 충분하다. 축소에 실패하면 원본을 그대로 쓴다.
 */

const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.85;

function loadImage(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('이미지를 읽지 못했습니다.'));
        };
        img.src = url;
    });
}

/** 이미지를 축소해 JPEG Blob으로 돌려준다. 실패하면 null */
export async function compressImage(file: File): Promise<Blob | null> {
    try {
        const img = await loadImage(file);
        const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        // PNG 투명 배경이 검게 나오지 않도록 흰 바탕을 깐다
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    } catch {
        return null;
    }
}

/** Blob → base64 (data: 접두어 없이) */
export function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = reader.result;
            if (typeof result !== 'string') {
                reject(new Error('파일을 읽지 못했습니다.'));
                return;
            }
            resolve(result.replace(/^data:[^;]+;base64,/, ''));
        };
        reader.onerror = () => reject(reader.error ?? new Error('파일을 읽지 못했습니다.'));
        reader.readAsDataURL(blob);
    });
}

/** 전화번호 표기 (010-0000-0000) */
export function formatPhoneNumber(value: string) {
    const nums = value.replace(/[^0-9]/g, '').slice(0, 11);
    if (nums.length <= 3) return nums;
    if (nums.length <= 7) return `${nums.slice(0, 3)}-${nums.slice(3)}`;
    return `${nums.slice(0, 3)}-${nums.slice(3, 7)}-${nums.slice(7)}`;
}
