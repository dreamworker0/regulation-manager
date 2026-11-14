/**
 * 전체 공지 — 모든 기관 사용자에게 공지 (차량운행일지 BroadcastNoticePage에서 이식)
 *
 * [대상 확인]으로 받을 인원을 먼저 보고, 그다음에만 [발송]할 수 있다. 문안을 고치면 확인을 다시 해야 한다.
 * 보낸 공지는 기관 사용자 화면 위쪽에 배너로 30일간 보이고, [공지 내리기]로 일찍 내릴 수 있다.
 */
import { useCallback, useEffect, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { callFn, errorMessage } from '../../lib/callables';
import { useAuth } from '../../hooks/useAuth';
import { formatDateTime } from '../../lib/orgTypes';
import { BROADCAST_MESSAGE_MAX, BROADCAST_TITLE_MAX, fetchBroadcasts, isBannerActive, newNoticeId, type Broadcast } from '../../lib/broadcast';
import { Card, EmptyState, Notice, PageHeader, Spinner, BusySpinner } from '../../components/common/ui';
import { confirmDialog } from '../../components/common/ConfirmDialog';

type Flash = { tone: 'success' | 'error'; text: string } | null;

export default function BroadcastPage() {
    const { user } = useAuth();
    const [title, setTitle] = useState('');
    const [message, setMessage] = useState('');
    const [noticeId, setNoticeId] = useState(newNoticeId);
    const [checked, setChecked] = useState<number | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [flash, setFlash] = useState<Flash>(null);
    const [history, setHistory] = useState<Broadcast[] | null>(null);

    const loadHistory = useCallback(async () => {
        try {
            setHistory(await fetchBroadcasts(20));
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
            setHistory([]);
        }
    }, []);

    useEffect(() => {
        void loadHistory();
    }, [loadHistory]);

    const edit = (setter: (v: string) => void) => (v: string) => {
        setter(v);
        setChecked(null); // 문안이 바뀌면 대상 확인을 다시 한다
    };

    async function check() {
        setBusy('check');
        setFlash(null);
        try {
            const r = await callFn<object, { recipientCount: number }>('sendBroadcastNotice', { title, message, noticeId, dryRun: true });
            setChecked(r.recipientCount);
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(null);
        }
    }

    async function send() {
        if (checked === null) return;
        if (!await confirmDialog({ title: `기관 사용자 ${checked}명에게 이 공지를 보낼까요?`, body: '보낸 뒤에는 고칠 수 없고, 내리기만 할 수 있습니다.', confirmLabel: '보내기' })) return;
        setBusy('send');
        setFlash(null);
        try {
            const r = await callFn<object, { recipientCount: number }>('sendBroadcastNotice', { title, message, noticeId, dryRun: false });
            setFlash({ tone: 'success', text: `공지를 보냈습니다. 기관 사용자 ${r.recipientCount}명의 화면 위쪽에 보입니다.` });
            setTitle('');
            setMessage('');
            setChecked(null);
            setNoticeId(newNoticeId());
            await loadHistory();
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(null);
        }
    }

    async function end(b: Broadcast) {
        if (!await confirmDialog({ title: `"${b.title}" 공지를 내릴까요?`, body: '사용자 화면에서 더 이상 보이지 않습니다.', confirmLabel: '내리기' })) return;
        setBusy(b.id);
        try {
            await updateDoc(doc(db, 'broadcasts', b.id), { endedAt: serverTimestamp(), endedBy: user!.uid });
            setFlash({ tone: 'success', text: '공지를 내렸습니다.' });
            await loadHistory();
        } catch (e) {
            setFlash({ tone: 'error', text: errorMessage(e) });
        } finally {
            setBusy(null);
        }
    }

    const ready = title.trim() && message.trim();

    return (
        <div>
            <PageHeader title="전체 공지" subtitle="승인된 모든 기관의 사용자에게 공지를 띄웁니다. 약관 개정, 점검 일정 같은 안내에 씁니다." />

            <Card className="mb-4 space-y-3">
                <div>
                    <label htmlFor="bc-title" className="mb-1 block text-sm font-semibold text-surface-800 dark:text-surface-200">제목</label>
                    <input id="bc-title" className="input" maxLength={BROADCAST_TITLE_MAX} value={title} onChange={(e) => edit(setTitle)(e.target.value)} placeholder="예: 이용약관 개정 안내" />
                </div>
                <div>
                    <label htmlFor="bc-message" className="mb-1 block text-sm font-semibold text-surface-800 dark:text-surface-200">본문</label>
                    <textarea id="bc-message" className="input min-h-[160px]" maxLength={BROADCAST_MESSAGE_MAX} value={message} onChange={(e) => edit(setMessage)(e.target.value)} placeholder="사용자에게 보일 내용을 적어 주세요." />
                    <p className="mt-1 text-right text-xs text-surface-500 dark:text-surface-400">{message.length} / {BROADCAST_MESSAGE_MAX}자</p>
                </div>
                {checked !== null && <Notice tone="info">받는 사람: 승인된 기관의 사용자 <strong>{checked}명</strong></Notice>}
                <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" className="btn-secondary" disabled={!ready || busy !== null} onClick={() => void check()}>
                        <BusySpinner on={busy === 'check'} />{busy === 'check' ? '확인 중…' : '대상 확인'}
                    </button>
                    <button type="button" className="btn-primary" disabled={!ready || checked === null || busy !== null} onClick={() => void send()}>
                        <BusySpinner on={busy === 'send'} />{busy === 'send' ? '보내는 중…' : '발송'}
                    </button>
                </div>
            </Card>

            {flash && <div className="mb-3"><Notice tone={flash.tone}>{flash.text}</Notice></div>}

            <h2 className="mb-2 text-sm font-semibold text-surface-700 dark:text-surface-300">최근 발송 이력</h2>
            {!history ? (
                <Spinner />
            ) : history.length === 0 ? (
                <EmptyState title="보낸 공지가 없습니다" />
            ) : (
                <ul className="space-y-2">
                    {history.map((b) => {
                        const active = isBannerActive(b);
                        return (
                            <li key={b.id} className="rounded-2xl border border-surface-200 bg-white p-4 dark:border-surface-700 dark:bg-surface-900">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-surface-900 dark:text-surface-100">{b.title}</span>
                                    <span className={active ? 'badge-success' : 'badge-neutral'}>{active ? '게시 중' : b.endedAt ? '내림' : '기간 끝남'}</span>
                                    <span className="text-xs text-surface-500 dark:text-surface-400">{formatDateTime(b.sentAt)} · {b.recipientCount ?? 0}명</span>
                                    {active && (
                                        <button type="button" className="btn-secondary btn-sm ml-auto" disabled={busy !== null} onClick={() => void end(b)}>
                                            공지 내리기
                                        </button>
                                    )}
                                </div>
                                <p className="mt-2 whitespace-pre-wrap text-sm text-surface-600 dark:text-surface-300">{b.message}</p>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
