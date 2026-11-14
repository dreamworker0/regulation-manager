/**
 * 조문 표시 — 현행·과거 버전 조회, 초안 목록, 미리보기에서 함께 쓴다.
 * 들여쓰기: 항 1단계, 호 2단계, 목 3단계. 연혁은 본문 끝(<신설> <개정>)과 별도 줄([전문개정] [제목개정]).
 */
import type { Article } from '../../../shared/regulation';
import { noteToLines } from '../../../shared/regulation';
import { termsPattern } from '../../lib/regulationSearch';

export const INDENT: Record<string, string> = { 항: 'pl-4', 호: 'pl-8', 목: 'pl-12' };

export function articleHead(a: Pick<Article, 'type' | 'number' | 'title'>): string {
    if (a.type === '조') return `${a.number}${a.title ? `(${a.title})` : ''}`;
    return [a.number, a.title].filter(Boolean).join(' ');
}

export interface DisplayArticle extends Article {
    inlineHistory?: string;
    blockHistory?: string;
    deleted?: boolean;
}

/**
 * @param headOnly 검색 결과의 문맥 줄 — 하위 항목만 일치했을 때 소속 조를 알리려고 제목 줄만 흐리게 보인다
 */
export function ArticleBlock({ a, highlight, headOnly }: { a: DisplayArticle; highlight?: string; headOnly?: boolean }) {
    const indent = INDENT[a.type] ?? '';
    const isHeading = a.type === '장' || a.type === '절' || a.type === '부칙' || a.type === '별표';
    const note = noteToLines(a.note);
    const head = articleHead(a);
    if (headOnly) {
        return (
            <div id={`a-${a.id}`} className={`${indent} scroll-mt-24`}>
                <p className="leading-7 text-surface-500 dark:text-surface-400">
                    <span className="font-semibold">{head}</span>
                    {a.body && <span aria-hidden> …</span>}
                </p>
            </div>
        );
    }
    return (
        <div id={`a-${a.id}`} className={`${indent} ${a.deleted ? 'text-surface-400 dark:text-surface-500' : ''} scroll-mt-24`}>
            <p className={`whitespace-pre-wrap leading-7 ${isHeading ? 'mt-4 font-bold text-surface-900 dark:text-surface-100' : ''}`}>
                {head && <span className={a.type === '조' ? 'font-semibold' : ''}>{mark(head, highlight)} </span>}
                {mark(a.body, highlight)}
                {a.inlineHistory && <span className="ml-1 text-sm text-primary-700 dark:text-primary-300">{a.inlineHistory}</span>}
            </p>
            {a.blockHistory && <p className="text-sm text-primary-700 dark:text-primary-300">{a.blockHistory}</p>}
            {note.length > 0 && (
                <div className="my-2 rounded-lg bg-surface-50 dark:bg-surface-950 px-3 py-2 text-sm text-surface-600 dark:text-surface-300">
                    {note.map((l, i) => (
                        <p key={i} className="whitespace-pre-wrap">
                            {l}
                        </p>
                    ))}
                </div>
            )}
        </div>
    );
}

/** 검색어 강조 — 여러 단어면 단어마다, 나오는 곳마다 표시한다 (규정 전체 검색과 같은 기준) */
function mark(text: string, q?: string) {
    const re = q ? termsPattern(q) : null;
    if (!re || !text) return text;
    return (
        <>
            {text.split(re).map((part, i) =>
                i % 2 === 1 ? (
                    <mark key={i} className="rounded bg-amber-200 dark:bg-amber-700/60 px-0.5">
                        {part}
                    </mark>
                ) : (
                    part
                ),
            )}
        </>
    );
}

export const KIND_BADGE: Record<string, string> = {
    신설: 'badge-success',
    수정: 'badge-primary',
    삭제: 'badge-danger',
    이동: 'badge-warning',
    동일: 'badge-neutral',
    '기준본 이관': 'badge-neutral',
};

export const FIELD_LABEL: Record<string, string> = {
    type: '구분',
    number: '번호',
    title: '제목',
    body: '본문',
    note: '비고',
    parent: '상위 항목',
};
