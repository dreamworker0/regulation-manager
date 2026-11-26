/**
 * 조문 표시 — 현행·과거 버전 조회, 초안 목록, 미리보기에서 함께 쓴다.
 * 들여쓰기: 항 1단계, 호 2단계, 목 3단계. 연혁은 본문 끝(<신설> <개정>)과 별도 줄([전문개정] [제목개정]).
 */
import type { Article, RichImage, RichTable } from '../../../shared/regulation';
import { imageDataUrl, noteToLines, parseRichNote } from '../../../shared/regulation';
import { termsPattern } from '../../lib/regulationSearch';

export const INDENT: Record<string, string> = { 항: 'pl-4', 호: 'pl-8', 목: 'pl-12' };

export function articleHead(a: Pick<Article, 'type' | 'number' | 'title'>): string {
    if (a.type === '조') return `${a.number}${a.title ? `(${a.title})` : ''}`;
    return [a.number, a.title].filter(Boolean).join(' ');
}

/** 전후 비교용 글 — 머리(번호·제목)와 본문. 조문이 없으면 빈 글 */
export function articleText(a: Pick<Article, 'type' | 'number' | 'title' | 'body'> | null | undefined): string {
    if (!a) return '';
    return [articleHead(a), a.body].filter(Boolean).join(' ');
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
            <div id={`a-${a.id}`} className={`article-block ${indent} scroll-mt-24`}>
                <p className="leading-7 text-surface-500 dark:text-surface-400">
                    <span className="font-semibold">{head}</span>
                    {a.body && <span aria-hidden> …</span>}
                </p>
            </div>
        );
    }
    return (
        <div id={`a-${a.id}`} className={`article-block ${indent} ${a.deleted ? 'text-surface-500 dark:text-surface-400' : ''} scroll-mt-24`}>
            <p className={`whitespace-pre-wrap leading-7 ${isHeading ? 'mt-4 font-bold text-surface-900 dark:text-surface-100' : ''}`}>
                {head && <span className={a.type === '조' ? 'font-semibold' : ''}>{mark(head, highlight)} </span>}
                {mark(a.body, highlight)}
                {a.inlineHistory && <span className="ml-1 text-sm text-primary-700 dark:text-primary-300">{a.inlineHistory}</span>}
            </p>
            {a.blockHistory && <p className="text-sm text-primary-700 dark:text-primary-300">{a.blockHistory}</p>}
            <NoteView note={a.note} fallback={note} />
        </div>
    );
}

/**
 * 비고 — 일반 글은 글로, 별표·별지의 표(리치 비고)는 실제 표로 그린다(2026-11-14, TABLE-01).
 * 예전에는 표도 '셀 | 셀' 글줄로 보였다. 원문 연혁은 본문 끝 연혁 표기로 이미 보이므로 여기서는 쓰지 않는다.
 * 깨진 리치 비고는 숨기지 않고 원문 글줄(fallback)로 보여 준다.
 */
function NoteView({ note, fallback }: { note: string; fallback: string[] }) {
    const r = parseRichNote(note);
    if (!r.ok) return fallback.length ? <PlainNote lines={fallback} /> : null;
    const plain = r.value.plainNote ? r.value.plainNote.split('\n') : [];
    const images = r.value.images ?? [];
    if (plain.length === 0 && r.value.tables.length === 0 && images.length === 0) return null;
    return (
        <>
            {plain.length > 0 && <PlainNote lines={plain} />}
            {r.value.tables.map((t, i) => (
                <RichTableView key={i} table={t} />
            ))}
            {images.map((g, i) => (
                <RichImageView key={i} image={g} index={i} />
            ))}
        </>
    );
}

/**
 * 비고 속 그림(2026-11-26) — 조직도·서식 같은 가져온 그림. data: 주소로 그린다(CSP img-src에 data: 허용).
 * 화면 폭에 맞춰 줄고, 인쇄에서도 한 쪽 안에 들게 한다. 다크 모드에서도 원본 색(흰 바탕) 그대로 보이게 바탕을 흰색으로 둔다.
 */
export function RichImageView({ image, index }: { image: RichImage; index: number }) {
    const alt = image.caption || `그림 ${index + 1}`;
    return (
        <figure className="my-3 print:break-inside-avoid">
            <img
                src={imageDataUrl(image)}
                alt={alt}
                width={image.width}
                height={image.height}
                loading="lazy"
                className="h-auto max-w-full rounded border border-surface-200 bg-white dark:border-surface-700 print:max-h-[24cm]"
            />
            {image.caption && <figcaption className="mt-1 text-sm text-surface-600 dark:text-surface-300">{image.caption}</figcaption>}
        </figure>
    );
}

function PlainNote({ lines }: { lines: string[] }) {
    return (
        <div className="my-2 rounded-lg bg-surface-50 dark:bg-surface-950 px-3 py-2 text-sm text-surface-600 dark:text-surface-300">
            {lines.map((l, i) => (
                <p key={i} className="whitespace-pre-wrap">
                    {l}
                </p>
            ))}
        </div>
    );
}

export function RichTableView({ table }: { table: RichTable }) {
    return (
        <figure className="my-3">
            {table.caption && <figcaption className="mb-1 text-sm font-semibold">{table.caption}</figcaption>}
            {/* 넓은 표는 이 상자 안에서만 가로로 밀린다(화면 전체가 밀리지 않게). 인쇄할 때는 다 보이게 */}
            <div className="overflow-x-auto print:overflow-visible">
                <table className="min-w-full border-collapse text-sm print:text-xs">
                    <tbody>
                        {table.rows.map((row, ri) => (
                            <tr key={ri} className="align-top">
                                {row.map((c, ci) => {
                                    const Cell = c.header ? 'th' : 'td';
                                    return (
                                        <Cell
                                            key={ci}
                                            rowSpan={c.rowspan > 1 ? c.rowspan : undefined}
                                            colSpan={c.colspan > 1 ? c.colspan : undefined}
                                            scope={c.header ? 'col' : undefined}
                                            className={`whitespace-pre-wrap break-keep border border-surface-300 px-2 py-1.5 text-left dark:border-surface-600 ${c.header ? 'bg-surface-100 font-semibold dark:bg-surface-800' : ''}`}
                                        >
                                            {c.text}
                                        </Cell>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </figure>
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
