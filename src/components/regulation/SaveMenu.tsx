/**
 * 확정본 파일 저장 — 기본은 [HWPX 저장], ▾ 메뉴에서 DOCX·Google 문서·TXT·HTML·MD를 고른다.
 * 모든 형식이 같은 내용(제목·버전·사유·조문·연혁·별지)이고, 설정의 출력 로고와 기관명이 머리에 들어간다.
 * Google 문서는 운영 준비가 끝나 VITE_GOOGLE_DOCS_EXPORT=true 이고(lib/exportGoogleDocs), 기관이 설정 › 기능 사용에서 켰을 때만 보인다.
 */
import type { CommitMeta } from '../../lib/regulationData';
import type { DisplayArticle } from './articleView';
import type { Branding } from '../../lib/exportDocx';
import { regulationFileName } from '../../../shared/regulation';
// 정적 import — 권한 창이 클릭 직후 열려야 팝업 차단에 걸리지 않는다(동적 import를 기다리면 클릭의 효력이 끝난다)
import { isGoogleDocsExportEnabled, uploadAsGoogleDoc } from '../../lib/exportGoogleDocs';
import { FormatMenu, type FormatItem } from './FormatMenu';

const BOM = '﻿';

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
    onSaved,
    googleDocs,
    onPrint,
}: {
    regulationName: string;
    commit: CommitMeta | null;
    rows: DisplayArticle[];
    branding: Branding;
    disabled?: boolean;
    onError: (message: string) => void;
    onSaved?: (key: string) => void;
    /** 기관 설정 › 기능 사용 › Google 문서로 열기 (features.googleDocsExport, 기본 꺼짐) */
    googleDocs?: boolean;
    /** 있으면 맨 위에 '인쇄·PDF'를 넣고 [저장·인쇄 ▾] 버튼 하나로 보여 준다(2026-11-15 규정 보기 화면 정리) */
    onPrint?: () => Promise<void> | void;
}) {
    const items: FormatItem[] = commit
        ? [
              ...(onPrint ? [{ key: 'print', label: '인쇄·PDF', hint: '인쇄하거나 PDF로 저장', run: async () => void (await onPrint()) }] : []),
              {
                  key: 'hwpx',
                  label: 'HWPX',
                  hint: '한글 문서',
                  run: async () => (await import('../../lib/exportHwpx')).downloadRegulationHwpx(regulationName, commit, rows, branding),
              },
              {
                  key: 'docx',
                  label: 'DOCX',
                  hint: '워드 문서',
                  run: async () => (await import('../../lib/exportDocx')).downloadRegulationDocx(regulationName, commit, rows, branding),
              },
              ...(isGoogleDocsExportEnabled() && googleDocs
                  ? [
                        {
                            key: 'gdoc',
                            label: 'Google 문서로 열기',
                            hint: '내 드라이브에 만들기',
                            run: () => uploadAsGoogleDoc(async () => (await import('../../lib/exportDocx')).buildRegulationDocx(regulationName, commit, rows, branding)),
                        },
                    ]
                  : []),
              ...(['txt', 'html', 'md'] as const).map((f) => ({
                  key: f,
                  label: f.toUpperCase(),
                  hint: f === 'txt' ? '메모장용 글' : f === 'html' ? '웹 브라우저로 열기' : '마크다운',
                  run: async () => {
                      const t = await import('../../lib/exportText');
                      const base = regulationFileName(regulationName, commit.version, commit.effective);
                      if (f === 'txt') download(BOM + t.regulationTxt(regulationName, commit, rows, branding), 'text/plain;charset=utf-8', `${base}.txt`);
                      if (f === 'html') download(t.regulationHtml(regulationName, commit, rows, branding), 'text/html;charset=utf-8', `${base}.html`);
                      if (f === 'md') download(t.regulationMd(regulationName, commit, rows, branding), 'text/markdown;charset=utf-8', `${base}.md`);
                  },
              })),
          ]
        : [];
    return <FormatMenu items={items} primaryLabel="HWPX 저장" menuLabel={onPrint ? '저장·인쇄' : undefined} disabled={disabled} onError={onError} onSaved={onSaved} />;
}
