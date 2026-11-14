/**
 * 의견 보내기 — 기관 사용자가 시스템관리자에게 의견을 보낸다 (차량운행일지 FeedbackForm에서 이식)
 * 답변은 로그인한 Google 계정 이메일로 받는다. 사진은 3장까지 붙일 수 있다(고르는 즉시 줄여 미리보기).
 * 직원은 왼쪽 메뉴, 기관관리자는 설정 › 앱 정보에서 연다.
 */
import { useEffect, useRef, useState } from 'react';
import { FEEDBACK_IMAGES_MAX, FEEDBACK_MAX, shrinkImage, submitFeedback } from '../../lib/feedback';
import { Modal, Notice, BusySpinner } from './ui';

interface Picked {
    blob: Blob;
    url: string;
    name: string;
}

export function FeedbackDialog({
    onClose,
    who,
}: {
    onClose: () => void;
    who: { uid: string; email: string; name: string; orgId: string; orgName: string };
}) {
    const [message, setMessage] = useState('');
    const [images, setImages] = useState<Picked[]>([]);
    const [preparing, setPreparing] = useState(false);
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState('');
    const fileInput = useRef<HTMLInputElement>(null);
    const imagesRef = useRef(images);
    imagesRef.current = images;

    // 닫을 때 미리보기 주소를 정리한다
    useEffect(() => () => imagesRef.current.forEach((i) => URL.revokeObjectURL(i.url)), []);

    async function pick(files: FileList | null) {
        if (!files?.length) return;
        const room = FEEDBACK_IMAGES_MAX - images.length;
        const chosen = Array.from(files).slice(0, room);
        setError(files.length > room ? `사진은 ${FEEDBACK_IMAGES_MAX}장까지 붙일 수 있어 앞의 ${chosen.length}장만 넣었습니다.` : '');
        setPreparing(true);
        try {
            const added: Picked[] = [];
            for (const f of chosen) {
                const blob = await shrinkImage(f);
                added.push({ blob, url: URL.createObjectURL(blob), name: f.name });
            }
            setImages((prev) => [...prev, ...added].slice(0, FEEDBACK_IMAGES_MAX));
        } catch (err) {
            setError(err instanceof Error ? err.message : '사진을 넣지 못했습니다.');
        } finally {
            setPreparing(false);
            if (fileInput.current) fileInput.current.value = '';
        }
    }

    function remove(i: number) {
        setImages((prev) => {
            URL.revokeObjectURL(prev[i]!.url);
            return prev.filter((_, j) => j !== i);
        });
    }

    async function send(e: React.FormEvent) {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await submitFeedback({ message, ...who, images: images.map((i) => i.blob) });
            setDone(true);
        } catch (err) {
            setError(err instanceof Error ? err.message : '보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <Modal labelledBy="fb-title" onClose={onClose}>
            <div className="p-5">
                <h2 id="fb-title" className="text-lg font-semibold">의견 보내기</h2>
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
                        <label className="label" htmlFor="fb-message">의견</label>
                        <textarea
                            id="fb-message"
                            className="input min-h-[160px]"
                            maxLength={FEEDBACK_MAX}
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            placeholder="예: 개정 비교표를 한글 파일로도 받고 싶어요."
                        />

                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                {/* 파일 칸은 숨기고(hidden — 포커스도 안 감) 진짜 버튼이 연다: 키보드 포커스가 보이는 곳에 머물게 */}
                                <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => void pick(e.target.files)} />
                                <button
                                    type="button"
                                    className="btn-secondary btn-sm"
                                    disabled={images.length >= FEEDBACK_IMAGES_MAX || preparing || busy}
                                    onClick={() => fileInput.current?.click()}
                                >
                                    <BusySpinner on={preparing} />{preparing ? '사진 준비 중…' : '사진 붙이기'}
                                </button>
                                <span className="text-xs text-surface-500 dark:text-surface-400">
                                    {images.length} / {FEEDBACK_IMAGES_MAX}장 · 화면 캡처 등 오류를 보여 주는 사진
                                </span>
                            </div>
                            {images.length > 0 && (
                                <ul className="mt-2 flex flex-wrap gap-2" aria-label="붙인 사진">
                                    {images.map((img, i) => (
                                        <li key={img.url} className="relative">
                                            <img src={img.url} alt={`붙인 사진 ${i + 1}: ${img.name}`} className="h-20 w-20 rounded-lg object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" />
                                            <button
                                                type="button"
                                                className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-surface-800 text-xs text-white shadow"
                                                aria-label={`사진 ${i + 1} 빼기`}
                                                onClick={() => remove(i)}
                                                disabled={busy}
                                            >
                                                ✕
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        {error && <Notice tone="error">{error}</Notice>}
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-surface-500 dark:text-surface-400">{message.length} / {FEEDBACK_MAX}자</span>
                            <div className="flex gap-2">
                                <button type="button" className="btn-secondary" onClick={onClose}>취소</button>
                                <button type="submit" className="btn-primary" disabled={busy || preparing || !message.trim()}><BusySpinner on={busy} />{busy ? '보내는 중…' : '보내기'}</button>
                            </div>
                        </div>
                    </form>
                )}
            </div>
        </Modal>
    );
}
