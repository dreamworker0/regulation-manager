/**
 * 규정 보기 — 고른 판에서 바뀐 조문 표시(2026-11-16).
 * 예전엔 바뀐 조문 끝의 `<개정 …>` 글자뿐이라, 무엇이 어떻게 바뀌었는지 보려면 개정이력 탭에서 판을 다시 골라야 했다.
 *
 * - 바뀐 조문에 왼쪽 보라 줄·연한 배경과 [이 판에서 개정/신설/삭제/이동] 단추. 색만으로 구분하지 않게 글자도 함께
 *   (법령 대조 표시는 빨강·노랑·파랑이라 보라로 구분한다).
 * - 누르면 그 조문 바로 아래에 바꾸기 전·후(바뀐 글자 강조), 개정 사유, [개정이력에서 이 판 자세히 보기].
 *   툴팁은 휴대폰에서 누르기 어렵고 긴 조문이 잘려 펼치기로 한다(법령 대조 표시와 같은 방식).
 * - 첫 판(제정·기준본)은 모든 조문이 새것이라 표시하지 않는다(changeMarksFor). 인쇄·파일에는 나오지 않는다.
 */
import { useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { CommitChange, CommitRecord } from '../../../shared/regulation';
import { articleText } from './articleView';
import { BeforeAfter } from './WordDiff';
import { CloseButton } from '../common/icons';

const LABEL: Record<string, string> = { 신설: '이 판에서 신설', 수정: '이 판에서 개정', 삭제: '이 판에서 삭제', 이동: '이 판에서 이동' };

/** 고른 판에서 바뀐 조문 — 첫 판(가장 이른 판·기준본)이면 비워 둔다 */
export function changeMarksFor(commit: Pick<CommitRecord, 'mode' | 'sequence' | 'changes'> | null | undefined, firstSequence: number): Map<string, CommitChange> {
    const out = new Map<string, CommitChange>();
    if (!commit || commit.mode === 'BASELINE' || commit.sequence <= firstSequence) return out;
    for (const c of commit.changes) if (c.kind in LABEL) out.set(c.articleId, c);
    return out;
}

export function ChangeMarkedArticle({
    change,
    version,
    reason,
    historyLink,
    children,
}: {
    change: CommitChange;
    version: string;
    reason: string;
    historyLink: string;
    children: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const panelId = useId();
    const button = useRef<HTMLButtonElement>(null);
    const label = LABEL[change.kind] ?? '이 판에서 바뀜';
    const close = () => {
        setOpen(false);
        button.current?.focus();
    };
    return (
        <div className="my-1.5 rounded-r-lg border-l-[5px] border-violet-500 bg-violet-50 py-1 pl-2.5 dark:border-violet-400 dark:bg-violet-900/25 print:my-0 print:border-0 print:bg-transparent print:pl-0">
            {children}
            <div className="mb-1 mt-0.5 flex print:hidden">
                <button
                    ref={button}
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => setOpen((v) => !v)}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape' && open) {
                            e.stopPropagation();
                            close();
                        }
                    }}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-2xl bg-violet-100 px-3 py-1 text-sm font-semibold text-violet-900 hover:bg-violet-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 dark:bg-violet-800/60 dark:text-violet-100 dark:hover:bg-violet-700/70"
                >
                    {label}
                    <span aria-hidden="true">{open ? '▴' : '▾'}</span>
                    <span className="sr-only">{open ? '바뀐 내용 닫기' : '바뀐 내용 보기'}</span>
                </button>
            </div>
            {open && (
                <div
                    id={panelId}
                    role="region"
                    aria-label={`${version}에서 바뀐 내용`}
                    className="relative mb-2 mr-1 rounded-xl border border-surface-200 bg-white p-3 pr-11 text-sm dark:border-surface-700 dark:bg-surface-900 print:hidden"
                >
                    <CloseButton onClick={close} label="바뀐 내용 닫기" />
                    <p className="font-semibold">
                        {version}에서 {change.kind === '수정' ? '개정' : change.kind}
                        {reason && <span className="font-normal text-surface-600 dark:text-surface-300"> · 사유: {reason}</span>}
                    </p>
                    <BeforeAfter before={articleText(change.before)} after={articleText(change.after)} />
                    <Link to={historyLink} className="mt-2 inline-block text-primary-700 underline dark:text-primary-300">
                        개정이력에서 이 판 자세히 보기
                    </Link>
                </div>
            )}
        </div>
    );
}
