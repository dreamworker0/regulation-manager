/**
 * 조문 비고 편집 — 일반 비고는 글 칸, 리치 비고(별지 표·원문 연혁)는 표 보기·일반 비고 편집·표 비우기.
 * 표 칸 자체는 고칠 수 없고, 원문 연혁은 그대로 둔다. 2026-11-15 EditTab에서 뗐다(동작 그대로).
 */
import { isRichNote, parseRichNote, serializeRichNote } from '../../../shared/regulation';
import { RichTableView } from './articleView';
import { Notice } from '../common/ui';
import { confirmDialog } from '../common/ConfirmDialog';

export function NoteEditor({ note, onChange }: { note: string; onChange: (note: string) => void }) {
    const rich = isRichNote(note) ? parseRichNote(note) : null;
    if (!rich) {
        return (
            <div>
                <label className="label" htmlFor="f-note">비고</label>
                <textarea id="f-note" className="input min-h-16" value={note} onChange={(e) => onChange(e.target.value)} />
            </div>
        );
    }
    if (!rich.ok) {
        return <Notice tone="warning" title="비고 데이터 형식이 올바르지 않습니다">저장이 거부될 수 있습니다. 비고를 비우려면 관리자에게 알려 주세요.</Notice>;
    }
    const v = rich.value;
    /** 리치 비고의 일반 비고·표를 바꾼다(원문 연혁은 그대로) */
    const setRich = (patch: { plainNote?: string; clearTables?: boolean }) =>
        onChange(serializeRichNote({ ...v, plainNote: patch.plainNote ?? v.plainNote, tables: patch.clearTables ? [] : v.tables }));
    return (
        <div className="space-y-2">
            <Notice tone="info" title="별지 표·원문 연혁이 있는 비고">
                표 {v.tables.length}개, 원문 연혁 {v.originalHistory.length}개가 연결되어 있습니다. 표 칸은 이 화면에서 고칠 수 없으며, 저장해도 그대로 유지됩니다.
            </Notice>
            {v.tables.length > 0 && (
                <details className="rounded-xl border border-surface-200 p-2 dark:border-surface-700">
                    <summary className="cursor-pointer text-sm font-medium">첨부 표 보기 ({v.tables.length}개)</summary>
                    <div className="mt-2 space-y-3 overflow-x-auto">
                        {v.tables.map((t, i) => (
                            <div key={i}>
                                <p className="mb-1 text-xs font-semibold">[표 {i + 1}{t.caption ? ` ${t.caption}` : ''}]</p>
                                <RichTableView table={t} />
                            </div>
                        ))}
                    </div>
                    <button
                        type="button"
                        className="btn-soft-red mt-2 text-sm"
                        onClick={async () => {
                            if (await confirmDialog({ title: '첨부 표를 모두 비울까요?', body: '저장해야 반영됩니다. 원문 연혁과 일반 비고는 남습니다.', confirmLabel: '표 비우기', danger: true })) setRich({ clearTables: true });
                        }}
                    >
                        첨부 표 비우기
                    </button>
                </details>
            )}
            <div>
                <label className="label" htmlFor="f-plain-note">일반 비고</label>
                <textarea id="f-plain-note" className="input min-h-16" value={v.plainNote} onChange={(e) => setRich({ plainNote: e.target.value })} />
            </div>
        </div>
    );
}
