/**
 * OrgDocumentViewer — 기관 증빙서류 표시 (시스템 관리자 심사 화면 전용)
 *
 * 증빙서류는 영구 URL 없이 Storage 경로만 저장되므로, 표시 시점에 getOrgDocumentUrl 콜러블로
 * 5분짜리 서명 URL을 받아 보여준다. URL은 저장하지 않는다.
 */
import { useEffect, useState } from 'react';
import { callFn, errorMessage } from '../../lib/callables';

function isPdfUrl(url: string, path?: string): boolean {
    if (path && /\.pdf$/i.test(path)) return true;
    return /\.pdf($|\?)/i.test(url) || /\.pdf/i.test(decodeURIComponent(url.split('?')[0] ?? ''));
}

export function OrgDocumentViewer({ orgId, storagePath }: { orgId: string; storagePath?: string }) {
    const [url, setUrl] = useState<string | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        setUrl(null);
        setError('');
        callFn<{ orgId: string }, { url: string }>('getOrgDocumentUrl', { orgId })
            .then((r) => active && setUrl(r.url))
            .catch((e) => active && setError(errorMessage(e)));
        return () => {
            active = false;
        };
    }, [orgId]);

    if (error) {
        return (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">
                증빙서류를 불러오지 못했습니다: {error}
            </p>
        );
    }
    if (!url) {
        return (
            <p className="mt-2 text-xs text-surface-500 dark:text-surface-400" role="status">
                증빙서류 불러오는 중…
            </p>
        );
    }
    if (isPdfUrl(url, storagePath)) {
        return (
            <a href={url} target="_blank" rel="noopener noreferrer" className="btn-soft-primary btn-sm mt-2 inline-flex">
                PDF 증빙서류 보기 (새 창)
            </a>
        );
    }
    return (
        <a href={url} target="_blank" rel="noopener noreferrer" className="mt-2 block" aria-label="증빙서류 원본 크기로 보기 (새 창)">
            <img src={url} alt="기관 증빙서류" className="block max-h-[480px] w-full max-w-md rounded-lg border border-surface-200 dark:border-surface-700 object-contain" />
        </a>
    );
}
