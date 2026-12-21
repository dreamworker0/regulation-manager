/**
 * 승인 공문 보관함(2026-12-21) — 화면 쪽. 서버 흐름은 functions/src/regulation/approvalDocs.ts 머리말.
 * 파일은 본인 임시 폴더에 올린 뒤 서버가 확인해 옮기고, 볼 때는 서버가 주는 5분짜리 주소로 연다.
 */
import { useEffect, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from './firebase';
import { callFn } from './callables';
import { loadStorage } from './storageClient';
import type { ApprovalMetaInput } from '../../shared/regulation';

export interface ApprovalDoc {
    id: string;
    issuer: string;
    docNumber: string;
    approvedOn: string;
    commitId: string;
    version: { version: string; effective: string } | null;
    memo: string;
    fileName: string;
    contentType: string;
    size: number;
    uploadedBy: { uid: string; name: string };
    createdAt: Date | null;
}

/** 규정 하나의 공문 목록(최근 올린 것 먼저). enabled가 거짓이면 읽지 않는다(권한 없는 사람은 규칙이 막는다) */
export function useApprovalDocs(orgId: string, regId: string, enabled: boolean): { docs: ApprovalDoc[] | null; error: string } {
    const [docs, setDocs] = useState<ApprovalDoc[] | null>(null);
    const [error, setError] = useState('');
    useEffect(() => {
        if (!enabled) return;
        return onSnapshot(
            query(collection(db, `organizations/${orgId}/regulations/${regId}/approvalDocs`), orderBy('createdAt', 'desc')),
            (snap) => {
                setError('');
                setDocs(
                    snap.docs.map((d) => {
                        const x = d.data();
                        return {
                            id: d.id,
                            issuer: String(x.issuer ?? ''),
                            docNumber: String(x.docNumber ?? ''),
                            approvedOn: String(x.approvedOn ?? ''),
                            commitId: String(x.commitId ?? ''),
                            version: (x.version as ApprovalDoc['version']) ?? null,
                            memo: String(x.memo ?? ''),
                            fileName: String(x.fileName ?? ''),
                            contentType: String(x.contentType ?? ''),
                            size: Number(x.size ?? 0),
                            uploadedBy: { uid: String(x.uploadedBy?.uid ?? ''), name: String(x.uploadedBy?.name ?? '') },
                            createdAt: (x.createdAt as { toDate?: () => Date } | undefined)?.toDate?.() ?? null,
                        };
                    }),
                );
            },
            (e) => setError(e.message),
        );
    }, [orgId, regId, enabled]);
    return { docs, error };
}

/** 올리기 — 임시 폴더에 올린 뒤 서버가 확인·등록. 실패하면 임시 파일을 지운다 */
export async function uploadApprovalDoc(orgId: string, regId: string, uid: string, file: File, meta: Omit<ApprovalMetaInput, 'fileName'>, onProgress?: (ratio: number) => void): Promise<string> {
    const s = await loadStorage();
    const uploadId = crypto.randomUUID().replace(/-/g, '');
    const r = s.ref(s.storage, `approvalUploads/${uid}/${uploadId}`);
    // 형식 값이 비어 오는 브라우저가 있어 확장자로 채운다 — 진짜 형식은 서버가 파일 앞부분으로 다시 본다
    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    const contentType = file.type || (ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg');
    await new Promise<void>((resolve, reject) => {
        const task = s.uploadBytesResumable(r, file, { contentType });
        task.on('state_changed', (snap) => onProgress?.(snap.totalBytes ? snap.bytesTransferred / snap.totalBytes : 0), reject, () => resolve());
    });
    try {
        const { docId } = await callFn<unknown, { docId: string }>('registerApprovalDoc', { orgId, regId, uploadId, meta: { ...meta, fileName: file.name } });
        return docId;
    } catch (e) {
        await s.deleteObject(r).catch(() => undefined);
        throw e;
    }
}

/**
 * 보기(새 탭)·내려받기 — 새 탭은 누른 순간에 열어 둔다(서버 응답을 기다린 뒤 열면 팝업 차단에 걸린다).
 */
export async function openApprovalDoc(orgId: string, regId: string, docId: string, download: boolean): Promise<void> {
    const w = download ? null : window.open('about:blank', '_blank');
    try {
        const { url } = await callFn<unknown, { url: string }>('getApprovalDocUrl', { orgId, regId, docId, download });
        if (w) {
            w.opener = null;
            w.location.href = url;
        } else {
            // 내려받기 주소는 attachment로 와서 지금 화면을 떠나지 않는다
            const a = document.createElement('a');
            a.href = url;
            a.rel = 'noopener';
            a.click();
        }
    } catch (e) {
        w?.close();
        throw e;
    }
}

export async function removeApprovalDoc(orgId: string, regId: string, docId: string): Promise<void> {
    await callFn('deleteApprovalDoc', { orgId, regId, docId });
}
