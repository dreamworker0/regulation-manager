/**
 * 의견 보내기 — 기관 사용자가 시스템관리자에게 의견을 보낸다 (차량운행일지 FeedbackForm에서 이식)
 * 답변은 로그인한 Google 계정 이메일로 받는다.
 */
import { useEffect, useRef, useState } from 'react';
import { FEEDBACK_MAX, submitFeedback } from '../../lib/feedback';
import { Notice } from './ui';

export function FeedbackDialog({
    onClose,
    who,
}: {
    onClose: () => void;
    who: { uid: string; email: string; name: string; orgId: string; orgName: string };
}) {
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState('');
    const ref = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        ref.current?.focus();
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    async function send(e: React.FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await submitFeedback({ message, ...who });
            setDone(true);
        } catch (err) {
            setError(err instanceof Error ? err.message : '보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-4 sm:items-center" role="presentation" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="fb-title"
                className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl dark:bg-surface-900"
                onClick={(e) => e.stopPropagation()}
            >
                <h2 id="fb-title" className="text-lg font-semibold text-surface-900 dark:text-surface-100">의견 보내기</h2>
                {done ? (
                    <div className="mt-4 space-y-4">
                        <Notice tone="success" title="의견을 보냈습니다">답변은 {who.email}로 보내 드립니다. 감사합니다.</Notice>
                        <div className="flex justify-end">
                            <button type="button" className="btn-primary" onClick={onClose}>닫기</button>
                        </div>
                    </div>
                ) : (
                    <form onSubmit={send} className="mt-3 space-y-3">
                        <p className="text-sm text-surface-500 dark:text-surface-400">불편한 점, 바라는 기능, 오류를 알려 주세요. 답변은 {who.email}로 받습니다.</p>
                        <label className="sr-only" htmlFor="fb-message">의견</label>
                        <textarea
                            id="fb-message"
                            ref={ref}
                            className="input min-h-[160px]"
                            maxLength={FEEDBACK_MAX}
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            placeholder="예: 개정 비교표를 한글 파일로도 받고 싶어요."
                        />
                        {error && <Notice tone="error">{error}</Notice>}
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-surface-500 dark:text-surface-400">{message.length} / {FEEDBACK_MAX}자</span>
                            <div className="flex gap-2">
                                <button type="button" className="btn-secondary" onClick={onClose}>취소</button>
                                <button type="submit" className="btn-primary" disabled={busy || !message.trim()}>{busy ? '보내는 중…' : '보내기'}</button>
                            </div>
                        </div>
                    </form>
                )}
            </div>
        </div>
    );
}
