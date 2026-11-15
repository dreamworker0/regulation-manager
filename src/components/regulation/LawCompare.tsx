/**
 * 법령 대조 점검 — 법령 조문과 비교한 규정 조문을 그 자리에서 나란히 보여 준다(2026-11-15).
 * 목록 줄 오른쪽의 조번호 버튼(예: 제3조)을 누르면 그 줄 바로 아래에 비교 창이 열린다.
 * 마우스를 올리면 뜨는 툴팁은 휴대폰·키보드·화면 읽기 프로그램으로 쓰기 어렵고 긴 글을 담지 못해, 눌러서 펼치는 방식으로 했다.
 * 법령과 규정은 문장이 달라 글자 단위로 다른 곳을 칠하지 않고, 두 글을 나란히만 놓는다.
 */
import { useId, useState, type ReactNode } from 'react';
import type { Article } from '../../../shared/regulation';
import { articleExcerpt } from '../../lib/lawCompare';

export interface ComparePlace {
    articleId: string;
    label: string;
}
export interface CompareLaw {
    name: string;
    label: string;
    url: string;
    /** 법령 조문 원문(서버가 법제처에서 받아 온 현행 조문) */
    text?: string;
    effective?: string;
}
type Row = Pick<Article, 'id' | 'type' | 'number' | 'title' | 'body' | 'parent'> & { deleted?: boolean };

const muted = 'text-surface-500 dark:text-surface-400';

/** 한 줄(법령 1개)의 열림 상태 — 어느 규정 조문과 비교 중인지 */
export function useCompare() {
    const baseId = useId();
    const [openId, setOpenId] = useState<string | null>(null);
    const panelId = `${baseId}-cmp`;
    const buttonId = (articleId: string) => `${baseId}-b-${articleId}`;
    const toggle = (articleId: string) => setOpenId((o) => (o === articleId ? null : articleId));
    const close = () => {
        const back = openId;
        setOpenId(null);
        // 닫으면 누른 버튼으로 초점을 돌려준다(Esc·닫기 버튼)
        if (back) requestAnimationFrame(() => document.getElementById(buttonId(back))?.focus());
    };
    return { openId, panelId, buttonId, toggle, close };
}

export function CompareChips({ places, cmp }: { places: ComparePlace[]; cmp: ReturnType<typeof useCompare> }) {
    if (places.length === 0) return null;
    return (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="법령과 나란히 비교할 규정 조문">
            <span className={`text-xs ${muted}`} aria-hidden="true">
                규정과 비교
            </span>
            {places.map((p) => {
                const open = cmp.openId === p.articleId;
                const label = p.label || '해당 조문';
                return (
                    <button
                        key={p.articleId}
                        id={cmp.buttonId(p.articleId)}
                        type="button"
                        aria-expanded={open}
                        aria-controls={cmp.panelId}
                        aria-label={`${label} 나란히 비교`}
                        onClick={() => cmp.toggle(p.articleId)}
                        onKeyDown={(e) => {
                            // 누른 직후 초점은 버튼에 있다 — 여기서도 Esc로 닫는다
                            if (e.key === 'Escape' && open) {
                                e.stopPropagation();
                                cmp.close();
                            }
                        }}
                        className={`inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 ${
                            open
                                ? 'border-primary-600 bg-primary-600 text-white dark:border-primary-400 dark:bg-primary-500 dark:text-surface-950'
                                : 'border-primary-200 bg-primary-50 text-primary-700 hover:bg-primary-100 dark:border-primary-800 dark:bg-primary-900/30 dark:text-primary-300 dark:hover:bg-primary-900/50'
                        }`}
                    >
                        {/* 열림·닫힘을 색만이 아니라 기호로도 구분한다 */}
                        <span aria-hidden="true">{open ? '▴' : '⇄'}</span>
                        {label}
                    </button>
                );
            })}
        </div>
    );
}

function Column({ title, name, children, footer }: { title: string; name: ReactNode; children: ReactNode; footer: ReactNode }) {
    return (
        <div className="min-w-0">
            <p className={`text-xs font-semibold ${muted}`}>{title}</p>
            <p className="mt-0.5 text-sm font-semibold break-keep">{name}</p>
            <div className="mt-1.5 max-h-72 overflow-y-auto rounded-lg bg-surface-50 p-2.5 text-sm leading-relaxed break-keep dark:bg-surface-950" tabIndex={0} aria-label={`${title} 내용`}>
                {children}
            </div>
            <p className="mt-1 text-xs">{footer}</p>
        </div>
    );
}

export function ComparePanel({ cmp, places, law, rows }: { cmp: ReturnType<typeof useCompare>; places: ComparePlace[]; law: CompareLaw; rows?: readonly Row[] }) {
    const place = places.find((p) => p.articleId === cmp.openId);
    if (!place) return null;
    const ex = rows ? articleExcerpt(rows, place.articleId) : null;
    const label = place.label || '해당 조문';
    // 항·호면 소속 조 제목을 붙인다 — '제3조 ②' → '제3조(근무시간) ②'(조번호를 두 번 쓰지 않게)
    const ctxNum = ex?.context?.replace(/\(.*$/, '') ?? '';
    const fullLabel = ex?.context ? (ctxNum && label.startsWith(ctxNum) ? `${ex.context}${label.slice(ctxNum.length)}` : `${ex.context} · ${label}`) : label;
    return (
        <div
            id={cmp.panelId}
            role="region"
            aria-label={`${label}와 ${law.name} ${law.label} 나란히 비교`}
            className="mt-2 rounded-xl border border-primary-200 bg-white p-3 dark:border-primary-800 dark:bg-surface-900"
            onKeyDown={(e) => {
                if (e.key === 'Escape') {
                    e.stopPropagation();
                    cmp.close();
                }
            }}
        >
            <div className="grid gap-3 md:grid-cols-2">
                <Column
                    title="우리 규정"
                    name={fullLabel}
                    footer={
                        <a className="underline underline-offset-2" href={`#a-${place.articleId}`}>
                            본문에서 보기
                        </a>
                    }
                >
                    {ex && ex.lines.length > 0 ? (
                        <div className="space-y-1">
                            {ex.lines.map((l) => (
                                <p key={l.id} style={{ paddingLeft: `${l.depth * 0.9}rem` }}>
                                    {l.head && <span className="font-medium">{l.head}</span>} {l.body}
                                </p>
                            ))}
                        </div>
                    ) : (
                        <p className={muted}>이 화면에서 조문을 찾지 못했습니다. [본문에서 보기]로 이동해 확인해 주세요.</p>
                    )}
                </Column>
                <Column
                    title={`법령 (현행${law.effective ? ` · 시행 ${law.effective}` : ''})`}
                    name={`${law.name} ${law.label}`}
                    footer={
                        <a className="underline underline-offset-2" href={law.url} target="_blank" rel="noopener noreferrer">
                            조문 원문 (새 창)
                        </a>
                    }
                >
                    {law.text ? <p className="whitespace-pre-wrap">{law.text}</p> : <p className={muted}>이 결과에 조문 원문이 없습니다. [조문 원문]에서 확인해 주세요.</p>}
                </Column>
            </div>
            <div className="mt-2 flex justify-end">
                <button type="button" className="btn-ghost btn-sm" onClick={cmp.close}>
                    닫기
                </button>
            </div>
        </div>
    );
}
