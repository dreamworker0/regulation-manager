/**
 * 규정 보기 본문의 법령 대조 표시(2026-11-15) — 점검한 뒤 AI가 법령과 비교한 조문에 옅은 바탕·왼쪽 줄과
 * [⚖ 확인 필요 · 근로기준법 제54조 ⋯] 버튼을 붙인다. 누르면 그 조문 바로 아래에 짚은 내용과 법령 원문이 펼쳐진다.
 *  - 단계(어긋날 수 있음·확인 필요·법령 비교)는 색과 함께 버튼 글로도 알린다(색만으로 구분하지 않음)
 *  - 마우스를 올리면 한 줄 요약(title)만, 자세한 내용은 눌러서 — 휴대폰·키보드에서도 같게 쓰려고
 *  - 인쇄·파일에는 나오지 않는다(print:hidden, 바탕·줄도 인쇄에서 뺌)
 */
import { useId, useRef, useState, type ReactNode } from 'react';
import { ICON, Icon } from '../common/icons';
import { MARK_LABEL, type LawMark as Mark, type MarkLevel } from '../../lib/lawMarks';

/**
 * 2026-11-15 강조를 올렸다 — 예전 옅은 바탕·테두리 버튼은 라이트·다크 모두 본문에 묻혀 잘 안 보였다.
 * 줄은 밝고 굵게, 바탕은 한 단계 진하게, 버튼은 색을 채운 버튼(흰 글씨·짙은 글씨로 대비 확보).
 */
const TONE: Record<MarkLevel, { box: string; chip: string }> = {
    conflict: {
        box: 'border-red-500 bg-red-50 dark:border-red-400 dark:bg-red-900/30',
        chip: 'bg-red-600 text-white hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-400',
    },
    check: {
        box: 'border-amber-500 bg-amber-50 dark:border-amber-400 dark:bg-amber-900/30',
        chip: 'bg-amber-400 text-amber-950 hover:bg-amber-300 dark:bg-amber-400 dark:text-amber-950 dark:hover:bg-amber-300',
    },
    compared: {
        box: 'border-primary-500 bg-primary-50 dark:border-primary-400 dark:bg-primary-900/35',
        chip: 'bg-primary-600 text-white hover:bg-primary-700 dark:bg-primary-500 dark:hover:bg-primary-400',
    },
};

/** 목차 ⚖ 색 — 본문 표시와 같은 단계 색 */
export const TOC_TONE: Record<MarkLevel, string> = {
    conflict: 'text-red-600 dark:text-red-400',
    check: 'text-amber-600 dark:text-amber-400',
    compared: 'text-primary-600 dark:text-primary-400',
};

const muted = 'text-surface-500 dark:text-surface-400';

export function LawMarkedArticle({ mark, children }: { mark: Mark; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    const panelId = useId();
    const button = useRef<HTMLButtonElement>(null);
    const tone = TONE[mark.level];
    const first = mark.laws[0];
    const lawText = first ? `${first.name} ${first.label}${mark.laws.length > 1 ? ` 외 ${mark.laws.length - 1}` : ''}` : '';
    const summary = [`${MARK_LABEL[mark.level]}: ${mark.laws.map((l) => `${l.name} ${l.label}`).join(', ')}`, ...mark.findings.map((f) => f.reason)].join(' — ');
    const close = () => {
        setOpen(false);
        button.current?.focus();
    };
    return (
        <div className={`my-1.5 rounded-r-lg border-l-[5px] py-1 pl-2.5 print:my-0 print:border-0 print:bg-transparent print:pl-0 ${tone.box}`}>
            {children}
            <div className="mb-1 mt-0.5 flex print:hidden">
                <button
                    ref={button}
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    title={summary}
                    onClick={() => setOpen((v) => !v)}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape' && open) {
                            e.stopPropagation();
                            close();
                        }
                    }}
                    className={`inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-2xl px-3 py-1 text-left text-sm font-semibold shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 ${tone.chip}`}
                >
                    <Icon d={ICON.scale} className="h-4 w-4" />
                    {/* 좁은 화면에서 '…'로 자르지 않고 줄을 바꿔 법령 이름을 다 보인다 */}
                    <span className="min-w-0 break-keep">
                        {MARK_LABEL[mark.level]} · {lawText}
                    </span>
                    <span aria-hidden="true">{open ? '▴' : '⋯'}</span>
                    <span className="sr-only">{open ? '자세히 닫기' : '자세히 보기'}</span>
                </button>
            </div>
            {open && (
                <div
                    id={panelId}
                    role="region"
                    aria-label={`법령 대조 — ${lawText}`}
                    className="mb-2 mr-1 space-y-3 rounded-xl border border-surface-200 bg-white p-3 text-sm dark:border-surface-700 dark:bg-surface-900 print:hidden"
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                            e.stopPropagation();
                            close();
                        }
                    }}
                >
                    {mark.findings.map((f, i) => (
                        <div key={i}>
                            <p className="flex flex-wrap items-center gap-2">
                                <span className={f.level === 'conflict' ? 'badge-danger' : 'badge-warning'}>{MARK_LABEL[f.level]}</span>
                                <span className={`text-xs ${muted}`}>
                                    {f.law.name} {f.law.label}
                                </span>
                            </p>
                            <dl className="mt-1 grid gap-x-3 gap-y-0.5 sm:grid-cols-[auto_minmax(0,1fr)]">
                                {f.regulation && (
                                    <>
                                        <dt className={muted}>규정</dt>
                                        <dd className="break-keep">{f.regulation}</dd>
                                    </>
                                )}
                                {f.lawRule && (
                                    <>
                                        <dt className={muted}>법 기준</dt>
                                        <dd className="break-keep">{f.lawRule}</dd>
                                    </>
                                )}
                                <dt className={muted}>이유</dt>
                                <dd className="break-keep">{f.reason}</dd>
                            </dl>
                        </div>
                    ))}
                    {mark.laws.map((l) => (
                        <div key={l.key}>
                            <p className="font-semibold break-keep">
                                {l.name} {l.label}
                                <span className={`ml-2 text-xs font-normal ${muted}`}>현행{l.effective ? ` · 시행 ${l.effective}` : ''}</span>
                            </p>
                            {l.text ? (
                                <p className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-lg bg-surface-50 p-2.5 leading-relaxed break-keep dark:bg-surface-950" tabIndex={0} aria-label={`${l.name} ${l.label} 원문`}>
                                    {l.text}
                                </p>
                            ) : (
                                <p className={muted}>이 결과에 조문 원문이 없습니다.</p>
                            )}
                            <a className="mt-1 inline-block text-xs underline underline-offset-2" href={l.url} target="_blank" rel="noopener noreferrer">
                                조문 원문 (새 창)
                            </a>
                        </div>
                    ))}
                    <div className="flex items-center justify-between gap-2">
                        <p className={`text-xs ${muted}`}>AI가 비교한 참고 결과입니다. 판단은 법령 원문과 담당자 검토로 하세요.</p>
                        <button type="button" className="btn-ghost btn-sm shrink-0 whitespace-nowrap" onClick={close}>
                            닫기
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
