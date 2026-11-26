/**
 * 조문 비고 편집 — 일반 비고는 글 칸, 리치 비고(별지 표·원문 연혁·그림)는 표 보기·일반 비고 편집·표 비우기.
 * 표 칸 자체는 고칠 수 없고, 원문 연혁은 그대로 둔다. 2026-11-15 EditTab에서 뗐다(동작 그대로).
 *
 * 그림(2026-11-26): 가져온 그림을 보고, 설명을 달고, 지우고, PNG·JPG 파일로 새로 넣을 수 있다.
 * 가져오기가 "형식 때문에 넣지 못한 그림은 PNG·JPG로 저장해 규정 편집에서 넣으세요"라고 안내하는 곳이 여기다.
 * 넣는 그림도 가져오기와 같이 줄여(imageShrink) 그림당·조문당 한도 안에 둔다.
 */
import { useRef, useState } from 'react';
import { isRichNote, LIMITS, parseRichNote, serializeRichNote, type RichImage, type RichNote } from '../../../shared/regulation';
import { RichImageView, RichTableView } from './articleView';
import { BusySpinner, Notice } from '../common/ui';
import { confirmDialog } from '../common/ConfirmDialog';

const EMPTY: RichNote = { version: 1, tables: [], plainNote: '', originalHistory: [] };

export function NoteEditor({ note, onChange }: { note: string; onChange: (note: string) => void }) {
    const rich = isRichNote(note) ? parseRichNote(note) : null;
    if (rich && !rich.ok) {
        return <Notice tone="warning" title="비고 데이터 형식이 올바르지 않습니다">저장이 거부될 수 있습니다. 비고를 비우려면 관리자에게 알려 주세요.</Notice>;
    }
    // 일반 비고도 같은 모양으로 다뤄 그림을 더할 수 있게 한다 — 그림·표·연혁이 없으면 저장은 예전처럼 일반 글
    const v: RichNote = rich?.ok ? rich.value : { ...EMPTY, plainNote: note };
    const images = v.images ?? [];
    /** 리치 비고의 일반 비고·표·그림을 바꾼다(원문 연혁은 그대로) */
    const setRich = (patch: { plainNote?: string; clearTables?: boolean; images?: RichImage[] }) =>
        onChange(serializeRichNote({ ...v, plainNote: patch.plainNote ?? v.plainNote, tables: patch.clearTables ? [] : v.tables, images: patch.images ?? images }));
    const isRich = v.tables.length > 0 || v.originalHistory.length > 0 || images.length > 0;
    return (
        <div className="space-y-2">
            {isRich && (
                <Notice tone="info" title="별지 표·원문 연혁·그림이 있는 비고">
                    표 {v.tables.length}개, 그림 {images.length}개, 원문 연혁 {v.originalHistory.length}개가 연결되어 있습니다. 표 칸은 이 화면에서 고칠 수 없으며, 저장해도 그대로 유지됩니다.
                </Notice>
            )}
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
                            if (await confirmDialog({ title: '첨부 표를 모두 비울까요?', body: '저장해야 반영됩니다. 원문 연혁·그림·일반 비고는 남습니다.', confirmLabel: '표 비우기', danger: true })) setRich({ clearTables: true });
                        }}
                    >
                        첨부 표 비우기
                    </button>
                </details>
            )}
            <ImagesEditor images={images} onChange={(next) => setRich({ images: next })} />
            <div>
                <label className="label" htmlFor={isRich ? 'f-plain-note' : 'f-note'}>{isRich ? '일반 비고' : '비고'}</label>
                <textarea id={isRich ? 'f-plain-note' : 'f-note'} className="input min-h-16" value={v.plainNote} onChange={(e) => setRich({ plainNote: e.target.value })} />
            </div>
        </div>
    );
}

/** 그림 목록 — 보기·설명·지우기·추가 */
function ImagesEditor({ images, onChange }: { images: RichImage[]; onChange: (images: RichImage[]) => void }) {
    const fileRef = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<string | null>(null);
    const total = images.reduce((n, g) => n + g.data.length, 0);
    const full = images.length >= LIMITS.maxImagesPerNote;

    async function add(f: File) {
        setMsg(null);
        if (!/^image\/(png|jpeg|gif|bmp|webp)$/.test(f.type)) {
            setMsg('PNG·JPG·GIF·BMP·WebP 그림 파일만 넣을 수 있습니다.');
            return;
        }
        setBusy(true);
        try {
            const { shrinkImage } = await import('../../lib/imageShrink');
            const { bytesToBase64 } = await import('../../../shared/regulation');
            const img = await shrinkImage({ mime: f.type, data: bytesToBase64(new Uint8Array(await f.arrayBuffer())) });
            if (!img) {
                setMsg('그림을 열지 못했거나 줄여도 너무 큽니다. 다른 파일로 해 보세요.');
                return;
            }
            if (total + img.data.length > LIMITS.maxNoteImageChars) {
                setMsg(`한 조문의 그림은 모두 합쳐 약 ${Math.floor((LIMITS.maxNoteImageChars * 3) / 4 / 1024)}KB까지입니다. 다른 그림을 지우거나 조문을 나누세요.`);
                return;
            }
            onChange([...images, { ...img, caption: f.name.replace(/\.[^.]+$/, '').slice(0, LIMITS.maxImageCaptionChars) }]);
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="rounded-xl border border-surface-200 p-2 dark:border-surface-700">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">그림 {images.length}개</span>
                <button type="button" className="btn-secondary btn-sm" disabled={busy || full} onClick={() => fileRef.current?.click()}>
                    <BusySpinner on={busy} />
                    {busy ? '줄이는 중…' : '그림 넣기'}
                </button>
                <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/bmp,image/webp"
                    hidden
                    onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void add(f);
                    }}
                />
                <span className="text-xs text-surface-500 dark:text-surface-400">
                    조직도·서식 그림 — 줄여서 넣습니다(한 조문 {LIMITS.maxImagesPerNote}개까지). 저장해야 반영됩니다.
                </span>
            </div>
            {msg && <p className="mt-1 text-sm text-red-700 dark:text-red-300" role="alert">{msg}</p>}
            {images.length > 0 && (
                <ul className="mt-2 space-y-3">
                    {images.map((g, i) => (
                        <li key={i} className="space-y-1">
                            <RichImageView image={g} index={i} />
                            <div className="flex flex-wrap items-center gap-2">
                                <label className="sr-only" htmlFor={`img-cap-${i}`}>그림 {i + 1} 설명</label>
                                <input
                                    id={`img-cap-${i}`}
                                    className="input w-64 max-w-full"
                                    placeholder={`그림 ${i + 1} 설명(예: 조직도)`}
                                    maxLength={LIMITS.maxImageCaptionChars}
                                    value={g.caption}
                                    onChange={(e) => onChange(images.map((x, k) => (k === i ? { ...x, caption: e.target.value } : x)))}
                                />
                                <button
                                    type="button"
                                    className="btn-soft-red btn-sm"
                                    onClick={async () => {
                                        if (await confirmDialog({ title: `그림 ${i + 1}을(를) 뺄까요?`, body: '저장해야 반영됩니다. 확정본에 있던 그림은 이전 판에 그대로 남습니다.', confirmLabel: '빼기', danger: true }))
                                            onChange(images.filter((_, k) => k !== i));
                                    }}
                                >
                                    그림 빼기
                                </button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
