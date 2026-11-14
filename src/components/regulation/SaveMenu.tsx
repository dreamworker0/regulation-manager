/**
 * 확정본 파일 저장 — 기본은 [HWPX 저장], ▾ 메뉴에서 DOCX·Google 문서·TXT·HTML·MD를 고른다.
 * 모든 형식이 같은 내용(제목·버전·사유·조문·연혁·별지)이고, 설정의 출력 로고와 기관명이 머리에 들어간다.
 * Google 문서는 운영 준비가 끝나 VITE_GOOGLE_DOCS_EXPORT=true 일 때만 보인다(lib/exportGoogleDocs).
 */
import { useEffect, useRef, useState } from 'react';
import type { CommitMeta } from '../../lib/regulationData';
import type { DisplayArticle } from './articleView';
import type { Branding } from '../../lib/exportDocx';
import { regulationFileName } from '../../../shared/regulation';
// 정적 import — 권한 창이 클릭 직후 열려야 팝업 차단에 걸리지 않는다(동적 import를 기다리면 클릭의 효력이 끝난다)
import { isGoogleDocsExportEnabled, uploadAsGoogleDoc } from '../../lib/exportGoogleDocs';
import { errorMessage } from '../../lib/callables';

type Format = 'hwpx' | 'docx' | 'gdoc' | 'txt' | 'html' | 'md';

const ITEMS: { key: Format; label: string; hint: string }[] = [
    { key: 'hwpx', label: 'HWPX', hint: '한글 문서' },
    { key: 'docx', label: 'DOCX', hint: '워드 문서' },
    { key: 'gdoc', label: 'Google 문서로 열기', hint: '내 드라이브에 만들기' },
    { key: 'txt', label: 'TXT', hint: '메모장용 글' },
    { key: 'html', label: 'HTML', hint: '웹 브라우저로 열기' },
    { key: 'md', label: 'MD', hint: '마크다운' },
];

function download(content: BlobPart, type: string, fileName: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SaveMenu({
    regulationName,
    commit,
    rows,
    branding,
    disabled,
    onError,
}: {
    regulationName: string;
    commit: CommitMeta | null;
    rows: DisplayArticle[];
    branding: Branding;
    disabled?: boolean;
    onError: (message: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState<Format | null>(null);
    const [gdocUrl, setGdocUrl] = useState<string | null>(null);
    const box = useRef<HTMLDivElement>(null);
    const items = ITEMS.filter((i) => i.key !== 'gdoc' || isGoogleDocsExportEnabled());

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        document.addEventListener('mousedown', onDown);
        window.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDown);
            window.removeEventListener('keydown', onKey);
        };
    }, [open]);

    async function save(f: Format) {
        if (!commit) return;
        setOpen(false);
        setGdocUrl(null);
        setBusy(f);
        try {
            const base = regulationFileName(regulationName, commit.version, commit.effective);
            if (f === 'hwpx') {
                const { downloadRegulationHwpx } = await import('../../lib/exportHwpx');
                await downloadRegulationHwpx(regulationName, commit, rows, branding);
            } else if (f === 'docx') {
                const { downloadRegulationDocx } = await import('../../lib/exportDocx');
                await downloadRegulationDocx(regulationName, commit, rows, branding);
            } else if (f === 'gdoc') {
                setGdocUrl(await uploadAsGoogleDoc(async () => (await import('../../lib/exportDocx')).buildRegulationDocx(regulationName, commit, rows, branding)));
            } else {
                const t = await import('../../lib/exportText');
                if (f === 'txt') download(['﻿', t.regulationTxt(regulationName, commit, rows, branding)].join(''), 'text/plain;charset=utf-8', `${base}.txt`);
                if (f === 'html') download(t.regulationHtml(regulationName, commit, rows, branding), 'text/html;charset=utf-8', `${base}.html`);
                if (f === 'md') download(t.regulationMd(regulationName, commit, rows, branding), 'text/markdown;charset=utf-8', `${base}.md`);
            }
        } catch (e) {
            onError(errorMessage(e));
        } finally {
            setBusy(null);
        }
    }

    const off = disabled || !commit || busy !== null;
    return (
        <div ref={box} className="relative inline-flex">
            <button type="button" className="btn-secondary rounded-r-none" disabled={off} onClick={() => void save('hwpx')}>
                {busy ? '만드는 중…' : 'HWPX 저장'}
            </button>
            <button
                type="button"
                className="btn-secondary rounded-l-none border-l border-surface-300 px-2.5 dark:border-surface-600"
                disabled={off}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label="다른 형식으로 저장"
                onClick={() => setOpen(!open)}
            >
                ▾
            </button>
            {gdocUrl && (
                <div role="status" className="absolute right-0 top-full z-30 mt-1 flex w-64 items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm dark:border-emerald-800 dark:bg-emerald-900/30">
                    <span className="text-emerald-800 dark:text-emerald-200">Google 문서를 만들었습니다</span>
                    <a href={gdocUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-700 underline dark:text-emerald-300" onClick={() => setTimeout(() => setGdocUrl(null), 0)}>
                        열기
                    </a>
                </div>
            )}
            {open && (
                <ul role="menu" className="absolute right-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-xl border border-surface-200 bg-white py-1 shadow-lg dark:border-surface-700 dark:bg-surface-900">
                    {items.map((i) => (
                        <li key={i.key} role="none">
                            <button
                                type="button"
                                role="menuitem"
                                className="flex w-full items-baseline justify-between gap-3 px-4 py-2 text-left text-sm hover:bg-surface-50 dark:hover:bg-surface-800"
                                onClick={() => void save(i.key)}
                            >
                                <span className="font-medium text-surface-900 dark:text-surface-100">{i.label}</span>
                                <span className="text-xs text-surface-500 dark:text-surface-400">{i.hint}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
