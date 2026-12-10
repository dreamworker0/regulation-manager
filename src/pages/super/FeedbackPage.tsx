/**
 * 의견 관리 — 기관 사용자가 보낸 의견 확인·답변 (차량운행일지 FeedbackManagement에서 이식)
 *
 * 필터(미확인·처리완료·전체), 보기(사람별·시간순), 검색. 답변은 sendFeedbackReply 콜러블이 메일로 보내고
 * 처리완료로 바꾼다. 상태 전환·삭제는 시스템관리자 Rules 범위 안에서 화면이 직접 한다.
 *
 * 질문·답변은 마크다운으로 보여 주고, 답변 칸에는 서식 단추가 있다(2026-12-10).
 * 메일도 같은 해석기(shared/feedback/miniMarkdown.ts)로 그려 화면과 메일이 어긋나지 않는다.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, startAfter, updateDoc, type QueryDocumentSnapshot } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callFn, errorMessage } from '../../lib/callables';
import { copyText, formatDateTime } from '../../lib/orgTypes';
import { deleteFeedbackImages, feedbackImageUrls, isResolved, safeImagePaths, type Feedback } from '../../lib/feedback';
import { EmptyState, Notice, PageHeader, SegmentTabs, Spinner, TrashButton, BusySpinner } from '../../components/common/ui';
import { confirmDialog } from '../../components/common/ConfirmDialog';
import { MarkdownText } from '../../components/common/MarkdownText';
import { MarkdownEditor } from '../../components/common/MarkdownEditor';

type Filter = 'unread' | 'resolved' | 'all';
type View = 'person' | 'time';
type Flash = { tone: 'success' | 'error'; text: string } | null;

/** 한 번에 읽는 의견 수 — 나머지는 [더 보기]로 이어 읽는다(예전에는 300건 고정, 2026-11-15) */
const PAGE_SIZE = 100;
const REPLY_MAX = 3000;

/** 첨부 사진 — 경로를 볼 수 있는 주소로 바꿔 작은 그림으로 보이고, 누르면 새 탭에서 원본 크기로 */
function FeedbackImages({ paths }: { paths: string[] }) {
    const [urls, setUrls] = useState<(string | null)[] | null>(null);
    const [failed, setFailed] = useState(false);
    // 주소는 받았지만 그림으로 열리지 않은 사진 (지워졌거나 깨진 파일)
    const [broken, setBroken] = useState<Set<number>>(new Set());
    useEffect(() => {
        let alive = true;
        setBroken(new Set());
        feedbackImageUrls(paths)
            .then((u) => alive && setUrls(u))
            .catch(() => alive && setFailed(true));
        return () => {
            alive = false;
        };
        // 부모가 다시 그려도 같은 경로면 다시 받지 않는다
    }, [paths.join('|')]);
    if (failed) return <p className="mt-2 text-xs text-red-600 dark:text-red-400">첨부 사진 {paths.length}장을 불러오지 못했습니다. [새로고침]으로 다시 시도해 주세요.</p>;
    return (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label={`첨부 사진 ${paths.length}장`}>
            {paths.map((p, i) => {
                const url = urls?.[i];
                return (
                    <li key={p}>
                        {!urls ? (
                            <span className="block h-24 w-24 animate-pulse rounded-lg bg-surface-100 dark:bg-surface-800" aria-hidden />
                        ) : url && !broken.has(i) ? (
                            <a href={url} target="_blank" rel="noopener noreferrer" className="block rounded-lg" aria-label={`첨부 사진 ${i + 1} 크게 보기 (새 탭)`}>
                                <img
                                    src={url}
                                    alt=""
                                    className="h-24 w-24 rounded-lg object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
                                    onError={() => setBroken((b) => new Set(b).add(i))}
                                />
                            </a>
                        ) : (
                            <span className="flex h-24 w-24 items-center justify-center rounded-lg border border-dashed border-surface-300 p-2 text-center text-xs text-surface-500 dark:border-surface-600 dark:text-surface-400">
                                사진 {i + 1}을 열 수 없습니다
                            </span>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

function FeedbackItem({ f, onChanged, setFlash }: { f: Feedback; onChanged: (next: Feedback | null) => void; setFlash: (x: Flash) => void }) {
    const [open, setOpen] = useState(false);
    const [reply, setReply] = useState('');
    const [busy, setBusy] = useState<string | null>(null);
    const resolved = isResolved(f);

    async function run(key: string, fn: () => Promise<void>, ok: string) {
        setBusy(key);
        try {
            await fn();
            setFlash({ tone: 'success', text: ok });
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(null);
        }
    }

    return (
        <li className="rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-900">
            <div className="flex flex-wrap items-center gap-2 text-sm">
                {!resolved && <span className="h-2 w-2 rounded-full bg-red-500" aria-label="미확인" />}
                <span className="font-semibold text-surface-900 dark:text-surface-100">{f.userName || '이름 없음'}</span>
                <span className="text-surface-500 dark:text-surface-400">{f.userEmail}</span>
                {f.organizationName && <span className="badge-neutral">{f.organizationName}</span>}
                <span className={resolved ? 'badge-success' : 'badge-warning'}>{resolved ? '처리완료' : '미확인'}</span>
                <span className="ml-auto text-xs text-surface-500 dark:text-surface-400">{formatDateTime(f.createdAt)}</span>
            </div>

            <MarkdownText text={f.message} className="mt-3 text-surface-800 dark:text-surface-200" />
            {safeImagePaths(f).length > 0 && <FeedbackImages paths={safeImagePaths(f)} />}

            {f.reply && (
                <div className="mt-3 rounded-xl bg-primary-50 p-3 text-sm dark:bg-primary-900/20">
                    <p className="mb-1 text-xs font-semibold text-primary-700 dark:text-primary-300">보낸 답변 · {formatDateTime(f.repliedAt)}</p>
                    <MarkdownText text={f.reply} className="text-surface-700 dark:text-surface-200" />
                </div>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    className="btn-secondary btn-sm"
                    disabled={busy !== null}
                    onClick={() =>
                        void run('status', async () => {
                            const status = resolved ? 'unread' : 'resolved';
                            await updateDoc(doc(db, 'feedbacks', f.id), { status });
                            onChanged({ ...f, status });
                        }, resolved ? '미확인으로 돌렸습니다.' : '처리완료로 바꿨습니다.')
                    }
                >
                    {resolved ? '미확인으로' : '처리완료'}
                </button>
                <button type="button" className="btn-secondary btn-sm" onClick={() => void copyText(f.message).then((ok) => setFlash(ok ? { tone: 'success', text: '내용을 복사했습니다.' } : { tone: 'error', text: '복사하지 못했습니다.' }))}>
                    내용 복사
                </button>
                {f.userEmail && (
                    <button type="button" className="btn-secondary btn-sm" onClick={() => void copyText(f.userEmail!).then((ok) => setFlash(ok ? { tone: 'success', text: '이메일을 복사했습니다.' } : { tone: 'error', text: '복사하지 못했습니다.' }))}>
                        이메일 복사
                    </button>
                )}
                {!f.reply && (
                    <button type="button" className="btn-soft-primary btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
                        {open ? '답변 닫기' : '답변하기'}
                    </button>
                )}
                <span className="ml-auto">
                    <TrashButton
                        label="의견 삭제"
                        disabled={busy !== null}
                        onClick={async () => {
                            if (!await confirmDialog({ title: '이 의견을 삭제할까요?', body: '되돌릴 수 없습니다.', confirmLabel: '삭제', danger: true })) return;
                            void run('delete', async () => {
                                await deleteDoc(doc(db, 'feedbacks', f.id));
                                await deleteFeedbackImages(safeImagePaths(f)); // 사진도 지운다(실패해도 의견 삭제는 끝난 것으로)
                                onChanged(null);
                            }, '의견을 삭제했습니다.');
                        }}
                    />
                </span>
            </div>

            {open && !f.reply && (
                <div className="mt-3 space-y-2">
                    <label className="sr-only" htmlFor={`reply-${f.id}`}>답변</label>
                    <MarkdownEditor
                        id={`reply-${f.id}`}
                        maxLength={REPLY_MAX}
                        placeholder={`${f.userEmail ?? '보낸 사람'}에게 메일로 보낼 답변`}
                        value={reply}
                        onChange={setReply}
                        describedBy={`reply-count-${f.id}`}
                    />
                    <div className="flex items-center justify-between gap-2">
                        <span id={`reply-count-${f.id}`} className="text-xs text-surface-500 dark:text-surface-400">{reply.length} / {REPLY_MAX}자 · 보내면 처리완료로 바뀝니다</span>
                        <button
                            type="button"
                            className="btn-primary btn-sm"
                            disabled={busy !== null || !reply.trim()}
                            onClick={() =>
                                void run('reply', async () => {
                                    await callFn('sendFeedbackReply', { feedbackId: f.id, replyText: reply.trim() });
                                    onChanged({ ...f, reply: reply.trim(), status: 'resolved' });
                                    setOpen(false);
                                }, '답변 메일을 보냈습니다.')
                            }
                        >
                            <BusySpinner on={busy === 'reply'} />{busy === 'reply' ? '보내는 중…' : '답변 발송'}
                        </button>
                    </div>
                </div>
            )}
        </li>
    );
}

export default function FeedbackPage() {
    const [list, setList] = useState<Feedback[] | null>(null);
    const [error, setError] = useState('');
    const [filter, setFilter] = useState<Filter>('unread');
    const [view, setView] = useState<View>('person');
    const [q, setQ] = useState('');
    const [flash, setFlash] = useState<Flash>(null);

    // 커서(마지막으로 읽은 문서) — 있으면 [더 보기]로 그다음부터 읽는다
    const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const load = useCallback(async (after?: QueryDocumentSnapshot | null) => {
        setError('');
        try {
            const base = [collection(db, 'feedbacks'), orderBy('createdAt', 'desc')] as const;
            const s = await getDocs(after ? query(base[0], base[1], startAfter(after), limit(PAGE_SIZE)) : query(base[0], base[1], limit(PAGE_SIZE)));
            const rows = s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Feedback, 'id'>) }));
            setList((prev) => (after ? [...(prev ?? []), ...rows.filter((r) => !(prev ?? []).some((p) => p.id === r.id))] : rows));
            setCursor(s.docs.at(-1) ?? after ?? null);
            setHasMore(s.docs.length === PAGE_SIZE);
        } catch (e) {
            setError(errorMessage(e));
            if (!after) setList([]);
        }
    }, []);
    const loadMore = async () => {
        setLoadingMore(true);
        await load(cursor);
        setLoadingMore(false);
    };

    useEffect(() => {
        void load();
    }, [load]);

    const counts = useMemo(() => {
        const all = list ?? [];
        const resolved = all.filter(isResolved).length;
        return { unread: all.length - resolved, resolved, all: all.length };
    }, [list]);

    const shown = useMemo(() => {
        const needle = q.trim().toLowerCase();
        return (list ?? []).filter((f) => {
            if (filter === 'unread' && isResolved(f)) return false;
            if (filter === 'resolved' && !isResolved(f)) return false;
            if (!needle) return true;
            return [f.userName, f.userEmail, f.message, f.organizationName].some((v) => v?.toLowerCase().includes(needle));
        });
    }, [list, filter, q]);

    const groups = useMemo(() => {
        const m = new Map<string, Feedback[]>();
        for (const f of shown) {
            const k = f.userEmail || f.authorUid || '알 수 없음';
            m.set(k, [...(m.get(k) ?? []), f]);
        }
        return [...m.entries()];
    }, [shown]);

    const change = (id: string) => (next: Feedback | null) =>
        setList((prev) => (prev ?? []).flatMap((x) => (x.id !== id ? [x] : next ? [next] : [])));

    const renderItems = (items: Feedback[]) => (
        <ul className="space-y-3">
            {items.map((f) => (
                <FeedbackItem key={f.id} f={f} onChanged={change(f.id)} setFlash={setFlash} />
            ))}
        </ul>
    );

    return (
        <div>
            <PageHeader
                title="의견 관리"
                subtitle="기관 사용자가 화면의 '의견 보내기'로 보낸 의견입니다. 답변은 보낸 사람에게 메일로 갑니다."
                actions={
                    <button type="button" className="btn-secondary" onClick={() => void load()}>
                        새로고침
                    </button>
                }
            />
            <SegmentTabs
                filter
                label="의견 상태"
                value={filter}
                onChange={setFilter}
                tabs={[
                    { key: 'unread', label: `미확인 (${counts.unread})` },
                    { key: 'resolved', label: `처리완료 (${counts.resolved})` },
                    { key: 'all', label: `전체 (${counts.all})` },
                ]}
            />
            <div className="mb-4 flex flex-col gap-2 sm:flex-row">
                <label className="sr-only" htmlFor="fb-q">의견 검색</label>
                <input id="fb-q" className="input flex-1" placeholder="이름, 이메일, 기관, 내용 검색" value={q} onChange={(e) => setQ(e.target.value)} />
                <div className="flex gap-1 rounded-xl bg-surface-100 p-1 dark:bg-surface-800" role="group" aria-label="보기 방식">
                    {(['person', 'time'] as const).map((v) => (
                        <button
                            key={v}
                            type="button"
                            aria-pressed={view === v}
                            onClick={() => setView(v)}
                            className={`min-h-[40px] rounded-lg px-3 text-sm font-medium ${view === v ? 'bg-white shadow-sm dark:bg-surface-700 dark:text-white' : 'text-surface-500 dark:text-surface-400'}`}
                        >
                            {v === 'person' ? '사람별' : '시간순'}
                        </button>
                    ))}
                </div>
            </div>

            {flash && <div className="mb-3"><Notice tone={flash.tone}>{flash.text}</Notice></div>}
            {error && <div className="mb-3"><Notice tone="error" title="의견을 불러오지 못했습니다">{error}</Notice></div>}

            {!list ? (
                <Spinner />
            ) : shown.length === 0 ? (
                <EmptyState title={q.trim() ? '검색 결과가 없습니다' : filter === 'unread' ? '확인할 의견이 없습니다' : '의견이 없습니다'} />
            ) : view === 'time' ? (
                renderItems(shown)
            ) : (
                <div className="space-y-5">
                    {groups.map(([key, items]) => (
                        <section key={key}>
                            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-surface-700 dark:text-surface-300">
                                {items.some((f) => !isResolved(f)) && <span className="h-2 w-2 rounded-full bg-red-500" aria-hidden />}
                                {items[0]?.userName || key} <span className="font-normal text-surface-500">{key} · {items.length}건</span>
                            </h2>
                            {renderItems(items)}
                        </section>
                    ))}
                </div>
            )}
            {list && hasMore && (
                <div className="mt-4 text-center">
                    <p className="mb-2 text-xs text-surface-500">지금까지 {list.length}건을 불러왔습니다. 개수와 검색은 불러온 의견 기준입니다.</p>
                    <button type="button" className="btn-secondary" disabled={loadingMore} onClick={() => void loadMore()}>
                        {loadingMore ? '불러오는 중…' : '더 보기'}
                    </button>
                </div>
            )}
        </div>
    );
}
