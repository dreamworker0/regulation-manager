/**
 * 기관 출력 로고 — 설정에서 올리면 인쇄·PDF와 DOCX·HWPX 머리에 기관명과 함께 들어간다.
 *
 * 저장: organizations/{orgId}/branding/logo { dataUrl, width, height, updatedAt, updatedBy }
 * 화면에서 가로세로 600px 이하로 줄여 PNG(투명 배경 유지)로 저장하고, 너무 크면 JPEG로 다시 줄인다.
 * Storage가 아니라 DB에 두는 이유는 firestore.rules의 branding 주석 참고.
 */
import { useEffect, useState } from 'react';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { useOrgPublic } from './orgPublic';

export interface OrgLogo {
    dataUrl: string;
    width: number;
    height: number;
}

export const LOGO_MAX_SIDE = 600;
export const LOGO_MAX_CHARS = 400_000;
export const LOGO_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

/** 가로세로 비율을 지키며 가장 긴 변을 max 이하로 */
export function fitSize(w: number, h: number, max = LOGO_MAX_SIDE): { width: number; height: number } {
    if (w <= max && h <= max) return { width: Math.round(w), height: Math.round(h) };
    const r = max / Math.max(w, h);
    return { width: Math.max(1, Math.round(w * r)), height: Math.max(1, Math.round(h * r)) };
}

/** 출력물 머리에 넣을 크기 — 높이를 맞추고 너무 넓으면 너비로 줄인다 (px) */
/** 로고 크기가 쓸 수 있는 값인가 — 유한한 양수(저장값이 깨졌으면 0·NaN으로 나누지 않게) */
export const validLogoSize = (l: Pick<OrgLogo, 'width' | 'height'>) =>
    typeof l.width === 'number' && typeof l.height === 'number' && Number.isFinite(l.width) && Number.isFinite(l.height) && l.width > 0 && l.height > 0;

/** 그림을 상자 안에 — 작은 그림은 키우지 않는다(로고용 printSize는 최대 크기까지 키운다). 조문 비고 그림 내보내기(2026-11-26) */
export function fitBox(g: { width: number; height: number }, maxW: number, maxH: number): { width: number; height: number } {
    const k = Math.min(1, maxW / g.width, maxH / g.height);
    return { width: Math.max(1, Math.round(g.width * k)), height: Math.max(1, Math.round(g.height * k)) };
}

export function printSize(logo: Pick<OrgLogo, 'width' | 'height'>, maxHeight = 48, maxWidth = 180): { width: number; height: number } {
    // 크기가 깨진 로고는 정사각형으로 본다(나눗셈 오류 대신 작은 정사각형)
    if (!validLogoSize(logo)) return { width: maxHeight, height: maxHeight };
    let h = maxHeight;
    let w = (logo.width / logo.height) * h;
    if (w > maxWidth) {
        w = maxWidth;
        h = (logo.height / logo.width) * w;
    }
    return { width: Math.round(w), height: Math.round(h) };
}

/** 고른 이미지 파일을 줄여 data URL로 */
export async function prepareLogo(file: File): Promise<OrgLogo> {
    if (!/^image\/(png|jpeg)$/.test(file.type)) throw new Error('PNG 또는 JPG 이미지만 올릴 수 있습니다.');
    if (file.size > LOGO_UPLOAD_MAX_BYTES) throw new Error('5MB 이하 이미지를 골라 주세요.');
    const url = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error('이미지를 읽지 못했습니다. 다른 파일로 시도해 주세요.'));
            i.src = url;
        });
        for (const max of [LOGO_MAX_SIDE, 400, 300]) {
            const { width, height } = fitSize(img.naturalWidth, img.naturalHeight, max);
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
            for (const type of ['image/png', 'image/jpeg'] as const) {
                if (type === 'image/jpeg') {
                    // JPEG는 투명 배경이 검게 되므로 흰 바탕을 깐다
                    const ctx = canvas.getContext('2d')!;
                    ctx.globalCompositeOperation = 'destination-over';
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, width, height);
                }
                const dataUrl = canvas.toDataURL(type, 0.9);
                if (dataUrl.length <= LOGO_MAX_CHARS) return { dataUrl, width, height };
            }
        }
        throw new Error('이미지가 너무 복잡해 줄이지 못했습니다. 더 단순한 로고 이미지를 골라 주세요.');
    } finally {
        URL.revokeObjectURL(url);
    }
}

const ref = (orgId: string) => doc(db, 'organizations', orgId, 'branding', 'logo');
const cache = new Map<string, OrgLogo | null>();
const listeners = new Set<() => void>();

/** 로그아웃·계정 전환 때 로고 캐시를 비운다 — 다음 계정이 이전 기관 로고를 보지 않게 */
export function clearOrgLogoCache() {
    cache.clear();
}

export async function loadOrgLogo(orgId: string): Promise<OrgLogo | null> {
    if (cache.has(orgId)) return cache.get(orgId)!;
    const s = await getDoc(ref(orgId));
    const d = s.data();
    // 크기가 유한한 양수이고 그림 data URL일 때만 로고로 쓴다(깨진 저장값으로 출력이 망가지지 않게)
    const cand = d && typeof d.dataUrl === 'string' ? { dataUrl: d.dataUrl as string, width: Number(d.width), height: Number(d.height) } : null;
    const logo = cand && validLogoSize(cand) && /^data:image\/(?:png|jpeg);base64,/.test(cand.dataUrl) ? cand : null;
    cache.set(orgId, logo);
    return logo;
}

export async function saveOrgLogo(orgId: string, uid: string, logo: OrgLogo) {
    await setDoc(ref(orgId), { ...logo, updatedAt: serverTimestamp(), updatedBy: uid });
    cache.set(orgId, logo);
    listeners.forEach((f) => f());
}

export async function removeOrgLogo(orgId: string) {
    await deleteDoc(ref(orgId));
    cache.set(orgId, null);
    listeners.forEach((f) => f());
}

/** 로고 (없으면 null, 불러오는 중이면 undefined) — 설정에서 바꾸면 열린 화면에도 바로 반영 */
export function useOrgLogo(orgId: string | null): OrgLogo | null | undefined {
    const [logo, setLogo] = useState<OrgLogo | null | undefined>(() => (orgId && cache.has(orgId) ? cache.get(orgId) : undefined));
    useEffect(() => {
        if (!orgId) return setLogo(null);
        let alive = true;
        const read = () =>
            loadOrgLogo(orgId)
                .then((l) => alive && setLogo(l))
                .catch(() => alive && setLogo(null)); // 로고를 못 읽어도 출력은 로고 없이 된다
        void read();
        listeners.add(read);
        return () => {
            alive = false;
            listeners.delete(read);
        };
    }, [orgId]);
    return logo;
}

/** data URL → 바이트 (DOCX·HWPX에 넣을 때) */
export function dataUrlBytes(dataUrl: string): { bytes: Uint8Array; type: 'png' | 'jpg' } {
    const [head, b64] = dataUrl.split(',', 2);
    const bin = atob(b64 ?? '');
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, type: head?.includes('image/png') ? 'png' : 'jpg' };
}

/**
 * 출력 머리에 쓸 기관명·로고 (DOCX·HWPX 버튼에서 쓴다) — 불러오는 중이면 기관명이 빈 문자열.
 * 같은 기관 문서에서 '기능 사용' 설정(features)도 함께 읽는다 — 저장 메뉴의 Google 문서 항목이 쓴다.
 */
export function useBranding(orgId: string | null): { orgName: string; logo: OrgLogo | null; googleDocs: boolean } {
    const logo = useOrgLogo(orgId);
    // 직원용 공개 정보(이름·기능 토글, 공유 구독) — 설정에서 토글을 바꾸면 저장 메뉴에도 바로 반영된다
    const pub = useOrgPublic(orgId);
    return { orgName: pub.info?.name ?? '', logo: logo ?? null, googleDocs: pub.info?.features?.googleDocsExport === true };
}
