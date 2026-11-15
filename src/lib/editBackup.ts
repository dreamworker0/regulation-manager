/**
 * 편집 중 저장하지 않은 입력 임시 보관 — (기관, 규정, 조문) 단위로 sessionStorage에(탭을 닫으면 사라진다).
 * 2026-11-15 EditTab에서 뗐다. 저장소를 못 쓰는 환경(사생활 보호 창 등)에서는 조용히 보관 없이 계속한다.
 */
import type { ArticleType } from '../../shared/regulation';

export interface ArticleFields {
    type: ArticleType;
    number: string;
    title: string;
    body: string;
    note: string;
    parent: string;
}

export const backupKey = (orgId: string, regId: string, articleId: string | undefined) => `editBackup:${orgId}:${regId}:${articleId ?? 'new'}`;

/** 입력 칸 값만 뽑아 비교·보관한다 */
export const fieldsKey = (f: ArticleFields) => JSON.stringify([f.type, f.number, f.title, f.body, f.note, f.parent]);

export function readBackup(key: string): ArticleFields | null {
    try {
        const v = JSON.parse(sessionStorage.getItem(key) ?? 'null') as unknown;
        return v && typeof v === 'object' && typeof (v as ArticleFields).body === 'string' ? (v as ArticleFields) : null;
    } catch {
        return null;
    }
}

export function writeBackup(key: string, f: ArticleFields | null) {
    try {
        if (f) sessionStorage.setItem(key, JSON.stringify({ type: f.type, number: f.number, title: f.title, body: f.body, note: f.note, parent: f.parent }));
        else sessionStorage.removeItem(key);
    } catch {
        // 저장소를 못 쓰는 환경 — 보관 없이 계속
    }
}
