/**
 * [규정집 내려받기 ▾](2026-12-21) — 규정 목록에서 볼 수 있는 현행 규정을 한 파일(HWPX·DOCX)로 받는다.
 * 규정마다 본문을 읽느라 시간이 걸려 "읽는 중 n/전체"를 알린다. 만드는 일은 lib/exportBook.
 */
import { useState } from 'react';
import { FormatMenu, type FormatItem } from './FormatMenu';
import { todayKST } from '../../../shared/regulation';
import type { RegulationMeta } from '../../lib/regulationData';
import { useBranding } from '../../lib/orgLogo';
import { recordExport } from '../../lib/accessLog';

/** 알림(오류·빠진 규정)은 목록 화면이 머리 아래에 넓게 보여 준다 — 머리 단추 줄은 좁다 */
export type BookNotice = { tone: 'error' | 'info'; text: string } | null;

export function BookDownload({ orgId, regs, onNotice }: { orgId: string; regs: RegulationMeta[]; onNotice: (n: BookNotice) => void }) {
    const branding = useBranding(orgId);
    const [progress, setProgress] = useState('');

    const make = (format: 'hwpx' | 'docx') => async () => {
        onNotice(null);
        const { loadBook, downloadBook } = await import('../../lib/exportBook');
        const today = todayKST();
        try {
            const book = await loadBook(orgId, regs, today, (done, total) => setProgress(`본문 읽는 중 ${done}/${total}`));
            if (book.parts.length === 0) throw new Error('내려받을 현행 규정이 없습니다. 기준본을 등록했고 시행일이 지난 규정만 들어갑니다.');
            setProgress('파일 만드는 중…');
            await downloadBook(format, branding.orgName, today, book, branding);
            // 접속기록은 규정 하나 내려받기와 같게 규정마다 남긴다
            for (const p of book.parts) recordExport(orgId, p.regId, format, 'view');
            onNotice({
                tone: 'info',
                text:
                    `규정 ${book.parts.length}개를 한 파일로 내려받았습니다(${today} 기준 현행).` +
                    (book.skipped.length ? ` 넣지 않은 규정: ${book.skipped.map((s) => `${s.name}(${s.reason})`).join(', ')}` : ''),
            });
        } finally {
            setProgress('');
        }
    };

    const items: FormatItem[] = [
        { key: 'hwpx', label: '한글(HWPX)', hint: '한컴오피스 한글', run: make('hwpx') },
        { key: 'docx', label: '워드(DOCX)', hint: 'MS 워드·Google 문서', run: make('docx') },
    ];
    return (
        <div className="flex items-center gap-2">
            <span role="status" className="text-xs text-surface-500 dark:text-surface-400">
                {progress}
            </span>
            <FormatMenu items={items} primaryLabel="규정집 내려받기" menuLabel="규정집 내려받기" disabled={regs.length === 0} alignStartOnPhone onError={(m) => onNotice({ tone: 'error', text: m })} />
        </div>
    );
}
