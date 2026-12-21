/**
 * 조문 텍스트 파서 — 명세 01 §6.2 IMPORT-01 (원본 `_parseLawText_`).
 *
 * 외부 AI·API 없이 줄 단위 정규식으로만 분석한다. 저장하지 않는다(미리보기 전용).
 * 결과 조문의 ID는 임시값(`P-0`, `P-1`…)이며, 가져오기 계획(importPlan)에서 영구 ID로 바뀐다.
 *
 * ## 기존 구현과 다른 점
 * - 첫 조문 앞의 표지·기관명 같은 줄을 버리지 않고 `preamble`로 돌려준다. 처리 방식은 옵션으로 정한다.
 * - 조와 같은 줄의 항 분리는 **본문 맨 앞이 ①로 시작할 때**만, 이어지는 항도 다음 번호(②, ③…)가
 *   공백 뒤에 올 때만 나눈다. "제2조제①항에 따라" 같은 인용을 항으로 잘못 쪼개지 않기 위해서다.
 * - 필수값 누락(조 제목, 항·호·목 본문)은 경고가 아니라 **오류**다. 보완하기 전에는 반영할 수 없다(T20).
 * - 모든 문제에 줄 번호를 붙인다.
 * - "제5조의 개정규정은…", "제5조에 따라…"처럼 번호 뒤에 조사가 붙은 줄은 새 조로 보지 않는다.
 *   부칙 안에서 제목 괄호 없이 "제5조 및 제6조는…"으로 시작하는 줄도 본문으로 본다(부칙의 조문 인용).
 *   그 밖의 제목 없는 조는 조로 인식하고 "조는 번호와 제목이 필요합니다" 오류를 낸다(T20).
 */
import type { Article, ArticleType } from './types';
import { LIMITS, fmt } from './limits';
import { extractTrailingHistory } from './originalHistory';
import { parseRichNote, serializeRichNote, type RichImage, type RichNote, type RichTable } from './richNote';
import { normalizeArticles } from './normalize';
import { duplicateMainArticleNumbers, validateArticles } from './validate';
import { RegulationValidationError } from './errors';
import { buildPaths } from './paths';
import { attachTables, IMAGE_MARK, type AttachIssue } from './importTables';

export const MAX_IMPORT_CHARS = 300_000;

/** 머리줄을 꾸미는 기호 — "*   부   칙   *", "◎ 부칙 ◎" */
const DECOR = '[*※◎■□◆◇●○◈▶▷◀◁\\-─━=~]';
const DECORATED_SUPPLEMENT = new RegExp(`^${DECOR}+\\s*(부\\s*칙)\\s*${DECOR}+$`);

/**
 * 앞뒤를 기호로 꾸민 부칙 머리줄("*   부       칙   *")을 '부칙'으로 읽는다(2026-12-03, 실제 규정집).
 * 부칙만 다룬다 — 다른 꾸민 줄은 원문 그대로 돌려준다.
 */
export function undecorateHeading(line: string): string {
    const m = line.match(DECORATED_SUPPLEMENT);
    return m ? m[1]! : line;
}

/**
 * 목차 줄인지 — "제 1 장  총  칙⇥2", "제3절 복무 ........ 8"처럼 장·절·조 뒤에 쪽 번호가 붙은 줄(2026-12-03).
 * 규정 앞에 목차가 있으면 이 줄이 빈 장·절로 들어가 장이 두 번씩 생겼다. 조는 탭·점선만 본다(본문 끝 숫자와 헷갈리지 않게).
 */
export function isTocEntry(line: string): boolean {
    const l = line.trim();
    if (/^제\s*\d+\s*[장절]/.test(l)) return /(?:\t\s*|[.·…‥ㆍ]{3,}\s*|\S\s{2,})\d{1,4}$/.test(l);
    if (/^제\s*\d+\s*조/.test(l)) return /(?:\t\s*|[.·…‥ㆍ]{3,}\s*)\d{1,4}$/.test(l);
    return false;
}

export type ParseIssueLevel = 'error' | 'warning';

export interface ParseIssue {
    level: ParseIssueLevel;
    code:
        | 'INPUT_TOO_LONG'
        | 'PREAMBLE'
        | 'ORPHAN_SECTION'
        | 'ORPHAN_PARAGRAPH'
        | 'ORPHAN_ITEM'
        | 'ORPHAN_SUBITEM'
        | 'ITEM_UNDER_ARTICLE'
        | 'ARTICLE_TITLE_NO_PARENS'
        | 'SUBITEM_WITHOUT_ITEM'
        | 'TABLE_LIKE_TEXT'
        | 'ANNEX_TABLE_NOT_PRESERVED'
        | 'IMAGE_NOT_IMPORTED'
        | 'DUPLICATE_PATH'
        | 'DUPLICATE_ARTICLE_NUMBER'
        | 'VALIDATION'
        | AttachIssue['code'];
    message: string;
    /** 1부터 시작하는 원문 줄 번호 */
    line?: number;
    articleId?: string;
}

export interface ParseOptions {
    /**
     * 첫 조문 앞의 줄(표지·기관명 등) 처리
     * - `error`(기본): 오류로 표시하고 반영을 막는다. 사용자가 고르게 하기 위해서다
     * - `exclude`: 제외하고 경고로만 남긴다
     * - `keep`: `기타` 항목 하나로 맨 앞에 보존한다
     */
    preamble?: 'error' | 'exclude' | 'keep';
    /**
     * 파일에서 읽은 표 — 원문의 "[표 n]" 줄 자리 조문에 붙인다. 원문 연혁 분리·검증보다 **먼저** 붙여서,
     * 조문 끝이 "…<개정 2023. 5. 1.>\n[표 1]"이어도 표 줄을 뺀 뒤 연혁이 제대로 떨어지게 한다(2026-11-15).
     */
    tables?: readonly RichTable[];
    /**
     * 파일에서 꺼내 줄인 그림(2026-11-26) — 원문의 "[그림 n]" 줄 자리, 바로 앞 조문의 비고에 붙인다.
     * null은 꺼내지 못한 그림(형식·크기) — 자리만 알린다. 없으면(붙여 넣은 글 등) 그림 자리는 경고만.
     */
    images?: readonly (RichImage | null)[];
}

export interface ParseResult {
    rows: Article[];
    issues: ParseIssue[];
    /** 첫 조문 앞의 줄 (원문 그대로) */
    preamble: { line: number; text: string }[];
    /** 조문별 시작 줄 번호 */
    lineOf: Record<string, number>;
    /** 오류가 하나라도 있으면 false — 반영 불가 */
    ok: boolean;
}

const CIRCLED = '[①-⑳㉑-㉟]';
const circledValue = (ch: string) => {
    const c = ch.codePointAt(0)!;
    return c <= 0x2473 ? c - 0x2460 + 1 : c - 0x3251 + 21;
};
const circledChar = (n: number) => String.fromCodePoint(n <= 20 ? 0x2460 + n - 1 : 0x3251 + n - 21);

const RE = {
    chapter: /^제\s*(\d+)\s*장\s*(.*)$/,
    section: /^제\s*(\d+)\s*절\s*(.*)$/,
    supplement: /^부\s*칙(?![가-힣])\s*(.*)$/,
    // 별지 1의2 / 별지 제1호 서식 / 별지 제1호의2 서식(법령식 — '호' 뒤에 '의N') 모두 번호로 잡는다
    form: /^[<\[]?\s*(별지\s*(?:제\s*)?\d+(?:\s*호)?(?:\s*의\s*\d+)?(?:\s*호)?(?:\s*서식)?)\s*[>\]]?\s*(.*)$/,
    annex: /^\[?\s*(별표\s*\d+(?:\s*의\s*\d+)?)\s*\]?\s*(.*)$/,
    // 번호 없는 하나뿐인 별표·별지 — 본문 속 "별표에 따른…"과 헷갈리지 않게 대괄호로 감싼 경우만(2026-11-15)
    formBare: /^\[\s*(별지(?:\s*서식)?)\s*\]\s*(.*)$/,
    annexBare: /^\[\s*(별표)\s*\]\s*(.*)$/,
    // 번호 뒤에 조사("제5조의", "제5조에")가 붙으면 조문 인용이지 새 조가 아니다.
    // 제목은 (목적)·【목적】·[목적] 모두 받고, 괄호 안 괄호(휴직(육아휴직 등))는 splitArticleTitle이 짝을 맞춰 자른다
    article: /^(제\s*\d+\s*조(?:\s*의\s*\d+)?)(?=\s|\(|【|\[|$)\s*(.*)$/,
    paragraph: new RegExp(`^(${CIRCLED}|\\(\\d+\\))\\s*(.*)$`),
    // 가지 호(1의2.)도 호다 — 예전에는 앞 호의 본문 끝에 붙어 버렸다(2026-11-14)
    item: /^(\d+(?:\s*의\s*\d+)?\s*[.)．])\s*(.*)$/,
    subitem: /^([가나다라마바사아자차카타파하]\s*[.)])\s*(.*)$/,
    formTitle: /^\d+\s*[.)．]\s*(.*)$/,
};

/**
 * 연도로 시작하는 날짜 줄("2022. 8. 26. 개정", "2025. 승인") — "2022."이 호 번호 모양이라 호로 읽으면 첫 조 앞에서
 * '호 앞에 조가 필요' 오류가 났다(2026-12-16, 실제 규정집). 호 번호가 천을 넘는 일은 없으니 1900~2099로 시작하면 호가 아니다.
 */
export const RE_YEAR_LINE = /^(?:19|20)\d{2}\s*[.．]/;

const stripParens = (s: string) => s.trim().replace(/^\((.*)\)$/, '$1').trim();

const TITLE_CLOSE: Record<string, string> = { '(': ')', '【': '】', '[': ']' };

/**
 * 조 번호 뒤 문자열 → [제목, 나머지]. 제목 괄호가 없으면 제목은 undefined.
 * 여는 괄호와 짝이 맞는 닫는 괄호까지를 제목으로 본다 — "(휴직(육아휴직 등))"처럼 안에 괄호가 있어도 된다.
 * "[표 1]"·"[별표 …]"는 제목이 아니다(표 표시·별표 인용).
 */
export function splitArticleTitle(rest: string): [string | undefined, string] {
    const open = rest[0];
    const close = open ? TITLE_CLOSE[open] : undefined;
    if (!open || !close) return [undefined, rest];
    if (open === '[' && /^\[\s*(?:표|별표|별지)/.test(rest)) return [undefined, rest];
    let depth = 0;
    for (let i = 0; i < rest.length; i++) {
        const ch = rest[i];
        if (ch === open) depth++;
        else if (ch === close) {
            depth--;
            if (depth === 0) return [rest.slice(1, i), rest.slice(i + 1).trim()];
        }
    }
    // 괄호가 닫히지 않았다 — 소괄호면 예전처럼 첫 ')'까지만(그것도 없으면 제목 없음)
    if (open === '(') {
        const end = rest.indexOf(')');
        if (end > 0) return [rest.slice(1, end), rest.slice(end + 1).trim()];
    }
    return [undefined, rest];
}

/** 원문자 바로 뒤(띄어 쓰지 않고)에 붙은 조사·기호 — 이것이 오면 본문 속 인용이다("②의 시설", "②에 따라") */
const CITED_AFTER = /^(?:의|에|와|과|및|을|를|은|는|이|가|으로|로|·|,|\)|부터|까지)/;
/** 새 항 앞의 문장 끝 — 마침표·"다"·닫는 괄호(연혁 꼬리표 등) */
const SENTENCE_END = /[.다)>\]」』】〉]$/;

export function preprocess(text: string): string {
    return text
        .replace(/^﻿/, '')
        .replace(/\r\n?/g, '\n')
        .replace(/ /g, ' ')
        .replace(/[​-‍⁠﻿]/g, '');
}

/** "① 가 ② 나" → [['①','가'], ['②','나']]. 본문이 ①로 시작하지 않으면 null */
function splitInlineParagraphs(rest: string): [string, string][] | null {
    const first = rest.match(new RegExp(`^(${CIRCLED})\\s*`));
    if (!first) return null;
    const parts: [string, string][] = [];
    let num = circledValue(first[1]!);
    let cursor = first[0].length;
    let label = first[1]!;
    for (;;) {
        if (num + 1 > 35) break;
        const next = circledChar(num + 1);
        // 다음 번호가 '문장이 끝난 뒤' 나오고 조사가 붙지 않았을 때만 새 항으로 본다 —
        // "별표 ① 또는 ②의 시설" 같은 본문 속 인용을 항으로 쪼개지 않게(2026-11-15)
        let idx = rest.indexOf(` ${next}`, cursor);
        while (idx >= 0) {
            const before = rest.slice(cursor, idx).trim();
            const after = rest.slice(idx + 1 + next.length);
            if (SENTENCE_END.test(before) && !CITED_AFTER.test(after)) break;
            idx = rest.indexOf(` ${next}`, idx + 1);
        }
        if (idx < 0) break;
        parts.push([label, rest.slice(cursor, idx).trim()]);
        label = next;
        num++;
        cursor = idx + 1 + next.length;
    }
    parts.push([label, rest.slice(cursor).trim()]);
    return parts;
}

export function parseRegulationText(input: string, options: ParseOptions = {}): ParseResult {
    const issues: ParseIssue[] = [];
    const preamble: { line: number; text: string }[] = [];
    const rows: Article[] = [];
    const lineOf: Record<string, number> = {};

    if (typeof input !== 'string' || input.length > MAX_IMPORT_CHARS) {
        issues.push({
            level: 'error',
            code: 'INPUT_TOO_LONG',
            message: `가져오기 텍스트는 ${fmt(MAX_IMPORT_CHARS)}자 이하여야 합니다.`,
        });
        return { rows, issues, preamble, lineOf, ok: false };
    }

    const text = preprocess(input);
    const err = (code: ParseIssue['code'], message: string, line?: number, articleId?: string) =>
        issues.push({ level: 'error', code, message, line, articleId });
    const warn = (code: ParseIssue['code'], message: string, line?: number, articleId?: string) =>
        issues.push({ level: 'warning', code, message, line, articleId });

    // 현재 문맥
    let chapter = '';
    let section = '';
    let supplement = '';
    let article = '';
    let paragraph = '';
    let item = '';
    let form = ''; // 별지
    let annex = ''; // 별표
    let tooMany = false;
    // 조문 ID → 붙일 그림(원문 순서) — 표·원문 연혁을 다 붙인 뒤 비고에 더한다
    const pendingImages = new Map<string, { img: RichImage; line: number; n: string }[]>();

    const byId = new Map<string, Article>();
    const add = (type: ArticleType, number: string, title: string, body: string, parent: string, line: number) => {
        if (rows.length >= LIMITS.maxArticles) {
            if (!tooMany) err('VALIDATION', `조항은 ${fmt(LIMITS.maxArticles)}개를 초과할 수 없습니다.`, line);
            tooMany = true;
            return '';
        }
        const id = `P-${rows.length}`;
        const a: Article = { id, order: (rows.length + 1) * 10, type, number: number.trim(), title: title.trim(), body: body.trim(), note: '', parent };
        rows.push(a);
        byId.set(id, a);
        lineOf[id] = line;
        return id;
    };
    const appendBody = (id: string, textLine: string) => {
        const a = byId.get(id);
        if (a) a.body = a.body ? `${a.body}\n${textLine}` : textLine;
    };
    const resetBelowTop = () => {
        article = paragraph = item = form = annex = '';
    };

    const lines = text.split('\n');
    for (let i = 0; i < lines.length && !tooMany; i++) {
        const raw = lines[i]!;
        const l = undecorateHeading(raw.trim());
        const ln = i + 1;
        if (!l) continue;
        let m: RegExpMatchArray | null;

        // 첫 조문 앞의 목차 줄(쪽 번호가 붙은 장·절·조)은 표지·기관명처럼 첫 조문 앞 내용으로 둔다(2026-12-03)
        if (!rows.length && isTocEntry(l)) {
            preamble.push({ line: ln, text: l });
            continue;
        }

        // 그림 자리 줄 — 본문에 넣지 않는다. 그림이 있으면 바로 앞 조문의 비고에 붙이고, 없으면 자리만 알린다(2026-11-26)
        if ((m = l.match(IMAGE_MARK))) {
            const img = options.images?.[Number(m[1]) - 1];
            const target = rows[rows.length - 1];
            if (img && target) {
                if (!pendingImages.has(target.id)) pendingImages.set(target.id, []);
                pendingImages.get(target.id)!.push({ img, line: ln, n: m[1]! });
            } else if (img) {
                warn('IMAGE_NOT_IMPORTED', `그림 ${m[1]}은(는) 첫 조문 앞에 있어 붙일 조문이 없습니다. 필요하면 확정한 뒤 규정 편집에서 넣으세요.`, ln);
            } else if (img === null) {
                warn('IMAGE_NOT_IMPORTED', `그림 ${m[1]}은(는) 형식(EMF·WMF 등)이나 크기 때문에 가져오지 못했습니다. 필요하면 PNG·JPG로 저장해 규정 편집에서 넣으세요.`, ln);
            } else {
                warn('IMAGE_NOT_IMPORTED', `그림 ${m[1]}은(는) 가져오지 않습니다. 필요한 그림이면 확정한 뒤 규정 편집에서 보완하세요.`, ln);
            }
            continue;
        }

        if ((m = l.match(RE.chapter))) {
            chapter = add('장', `제${m[1]}장`, stripParens(m[2]!), '', '', ln);
            section = supplement = '';
            resetBelowTop();
        } else if ((m = l.match(RE.section))) {
            if (!chapter) err('ORPHAN_SECTION', '절 앞에 장이 필요합니다.', ln);
            section = add('절', `제${m[1]}절`, stripParens(m[2]!), '', chapter, ln);
            supplement = '';
            resetBelowTop();
        } else if ((m = l.match(RE.supplement))) {
            supplement = add('부칙', '부칙', m[1]!, '', '', ln);
            chapter = section = '';
            resetBelowTop();
        } else if ((m = l.match(RE.form))) {
            const id = add('별표', m[1]!.replace(/\s/g, ''), m[2]!, '', '', ln);
            chapter = section = supplement = '';
            resetBelowTop();
            form = id;
        } else if ((m = l.match(RE.formBare))) {
            const id = add('별표', m[1]!.replace(/\s/g, ''), m[2]!, '', '', ln);
            chapter = section = supplement = '';
            resetBelowTop();
            form = id;
        } else if ((m = l.match(RE.annex)) || (m = l.match(RE.annexBare))) {
            const id = add('별표', m[1]!.replace(/\s/g, ''), m[2]!, '', '', ln);
            chapter = section = supplement = '';
            resetBelowTop();
            annex = id;
            warn('ANNEX_TABLE_NOT_PRESERVED', '텍스트로는 별표의 표 모양이 남지 않고 칸 내용이 줄글로 들어갑니다. 표가 있으면 HWP·HWPX·DOCX 파일로 여세요.', ln, id);
        } else if ((m = l.match(RE.article)) && isArticleLine(m[2]!, supplement)) {
            // 부칙 안에서 제목 괄호 없이 "제5조 및 제6조는…"으로 시작하는 줄은 본문 인용으로 본다
            let [title, afterTitle] = splitArticleTitle(m[2]!);
            // 괄호 없이 줄 나머지가 짧은 제목인 조("제 1 조 개인정보의 처리 목적", 본문은 다음 줄) — 제목으로 본다(2026-12-03, 실제 규정집)
            if (title === undefined && !supplement && isBareTitle(afterTitle)) {
                title = afterTitle.trim();
                afterTitle = '';
                warn('ARTICLE_TITLE_NO_PARENS', `제목에 괄호가 없어 줄 나머지(${title})를 제목으로 봤습니다. 본문이면 원문 칸에서 고치세요.`, ln);
            }
            const parent = section || chapter || supplement;
            article = add('조', m[1]!.replace(/\s/g, ''), title ?? '', '', parent, ln);
            paragraph = item = form = annex = '';
            const rest = afterTitle;
            const inline = splitInlineParagraphs(rest);
            if (inline) {
                for (const [label, body] of inline) {
                    paragraph = add('항', label, '', body, article, ln);
                }
            } else if (rest) {
                appendBody(article, rest);
            }
        } else if ((form || annex) && !article && (RE.paragraph.test(l) || RE.subitem.test(l) || (annex && RE.item.test(l)))) {
            // 별표·별지 안의 ①·가.(서식 예시·기안문 등)는 하위 조문이 아니라 별표 본문 글이다(2026-12-03, 실제 규정집) — 별표는 하위 항목을 갖지 않는다
            appendBody(form || annex, l);
        } else if ((m = l.match(RE.paragraph))) {
            const parent = article || supplement;
            if (!parent) err('ORPHAN_PARAGRAPH', '항 앞에 조 또는 부칙이 필요합니다.', ln);
            paragraph = add('항', m[1]!, '', m[2]!, parent, ln);
            item = '';
        } else if (form && !article && RE.formTitle.test(l)) {
            const f = byId.get(form)!;
            if (!f.title && !f.body) f.title = l.replace(RE.formTitle, '$1').trim();
            else appendBody(form, l);
        } else if (!RE_YEAR_LINE.test(l) && (m = l.match(RE.item))) {
            // 조가 없는 부칙 아래 "1. (시행일) …"은 부칙에 바로 붙인다 — 예전에는 오류로 막았다(2026-11-26)
            const parent = paragraph || article || supplement;
            if (!parent) err('ORPHAN_ITEM', '호 앞에 조·항 또는 부칙이 필요합니다.', ln);
            else if (!paragraph && article) warn('ITEM_UNDER_ARTICLE', '항이 없어 호를 조에 직접 연결합니다.', ln);
            item = add('호', m[1]!.replace(/\s/g, ''), '', m[2]!, parent, ln);
        } else if ((m = l.match(RE.subitem))) {
            // 호 없이 조·항 바로 아래 "가."는 그 조·항에 붙인다 — 예전에는 오류로 막았다(2026-12-03)
            const parent = item || paragraph || article;
            if (!parent) err('ORPHAN_SUBITEM', '목 앞에 조·항 또는 호가 필요합니다.', ln);
            else if (!item) warn('SUBITEM_WITHOUT_ITEM', `호가 없어 목을 ${paragraph ? '항' : '조'}에 직접 연결합니다.`, ln);
            add('목', m[1]!.replace(/\s/g, ''), '', m[2]!, parent, ln);
        } else if (rows.length) {
            const last = rows[rows.length - 1]!;
            appendBody(last.id, l);
            if (/[\t|]/.test(raw)) warn('TABLE_LIKE_TEXT', '표 형태의 텍스트입니다. 표 모양은 남지 않고 줄글로 들어갑니다. 표를 살리려면 HWP·HWPX·DOCX 파일로 여세요.', ln, last.id);
        } else {
            preamble.push({ line: ln, text: l });
        }
    }

    // 첫 조문 앞의 줄
    if (preamble.length) {
        const mode = options.preamble ?? 'error';
        const range = `${preamble[0]!.line}~${preamble[preamble.length - 1]!.line}행`;
        if (mode === 'error') {
            err('PREAMBLE', `첫 조문 앞에 조문이 아닌 내용이 있습니다(${range}). 제외하거나 보존 방식을 선택하세요.`, preamble[0]!.line);
        } else if (mode === 'exclude') {
            warn('PREAMBLE', `첫 조문 앞의 내용을 제외했습니다(${range}).`, preamble[0]!.line);
        } else {
            const body = preamble.map((p) => p.text).join('\n');
            const keep: Article = { id: 'P-preamble', order: 5, type: '기타', number: '', title: '', body, note: '', parent: '' };
            rows.unshift(keep);
            lineOf[keep.id] = preamble[0]!.line;
            warn('PREAMBLE', `첫 조문 앞의 내용을 '기타' 항목으로 보존했습니다(${range}).`, preamble[0]!.line, keep.id);
        }
    }

    // 파일에서 읽은 표 붙이기 — 연혁 분리·검증보다 먼저(표 줄이 조문 끝 연혁을 가리지 않게)
    if (options.tables?.length) {
        const before = rows.map((a) => a.note);
        const att = attachTables(rows, options.tables);
        att.rows.forEach((a, i) => (rows[i] = a));
        byId.clear();
        for (const a of rows) byId.set(a.id, a);
        // 표가 붙은 조문에는 '표 모양이 남지 않는다'는 경고가 맞지 않으므로 뺀다
        const withTable = new Set(rows.filter((a, i) => a.note !== before[i]).map((a) => a.id));
        for (let k = issues.length - 1; k >= 0; k--) {
            const x = issues[k]!;
            if (x.articleId && withTable.has(x.articleId) && (x.code === 'ANNEX_TABLE_NOT_PRESERVED' || x.code === 'TABLE_LIKE_TEXT')) issues.splice(k, 1);
        }
        for (const x of att.issues) issues.push({ ...x, line: x.articleId ? lineOf[x.articleId] : undefined });
    }

    // 원문 연혁 분리 (IMPORT-02) — 이미 붙은 표는 그대로 두고 연혁만 더한다
    for (const a of rows) {
        const h = extractTrailingHistory(a.body);
        a.body = h.body;
        if (!h.tags.length) continue;
        const cur = a.note ? parseRichNote(a.note, a.id) : null;
        const base = cur?.ok ? cur.value : { version: 1 as const, tables: [], plainNote: a.note, originalHistory: [] };
        a.note = serializeRichNote({ ...base, originalHistory: [...base.originalHistory, ...h.tags] });
    }

    // 그림 붙이기(2026-11-26) — 표·원문 연혁을 다 붙인 뒤 비고에 더한다. 조문 하나의 개수·합계 한도를 넘는 그림은 빼고 알린다
    for (const [id, list] of pendingImages) {
        const a = byId.get(id);
        if (!a) continue;
        const cur = parseRichNote(a.note, a.id);
        const base: RichNote = cur.ok ? cur.value : { version: 1, tables: [], plainNote: a.note, originalHistory: [] };
        const images = [...(base.images ?? [])];
        let total = images.reduce((n, g) => n + g.data.length, 0);
        for (const { img, line, n } of list) {
            if (images.length >= LIMITS.maxImagesPerNote || total + img.data.length > LIMITS.maxNoteImageChars) {
                warn('IMAGE_NOT_IMPORTED', `그림 ${n}은(는) 한 조문에 넣을 수 있는 그림 한도(${LIMITS.maxImagesPerNote}개·약 ${Math.floor((LIMITS.maxNoteImageChars * 3) / 4 / 1024)}KB)를 넘어 빼었습니다.`, line, id);
                continue;
            }
            images.push(img);
            total += img.data.length;
        }
        if (images.length) a.note = serializeRichNote({ ...base, images });
    }

    // 사후 검사: 중복 경로 + 전체 검증 (필수값 누락 포함)
    for (const dup of duplicatePaths(rows)) {
        err('DUPLICATE_PATH', duplicateMessage(dup.path, dup.firstId ? lineOf[dup.firstId] : undefined), lineOf[dup.id], dup.id);
    }
    // 본칙의 서로 다른 장·절 아래 같은 조 번호 — 법제 관례상 본칙 조 번호는 하나뿐이다.
    // 기존 규정 중 장마다 번호를 새로 매긴 것도 있을 수 있어 막지 않고 알린다
    for (const d of duplicateMainArticleNumbers(rows)) {
        warn('DUPLICATE_ARTICLE_NUMBER', `본칙에 ${d.number}가 두 번 이상 나옵니다. 장·절이 달라도 조 번호는 겹치지 않게 매기는 것이 관례입니다.`, lineOf[d.id], d.id);
    }
    try {
        for (const v of validateArticles(normalizeArticles(rows))) {
            if (v.code === 'DUPLICATE_SIBLING_NUMBER') continue; // 위의 중복 경로로 이미 보고
            if (v.code === 'PARENT_NOT_FOUND' || v.code === 'PARENT_REQUIRED') {
                // 고아 항·호·목은 위에서 줄 번호와 함께 보고했다
                if (issues.some((x) => x.line === (v.articleId ? lineOf[v.articleId] : undefined) && x.code.startsWith('ORPHAN'))) continue;
            }
            err('VALIDATION', v.message, v.articleId ? lineOf[v.articleId] : undefined, v.articleId);
        }
    } catch (e) {
        if (e instanceof RegulationValidationError) for (const v of e.issues) err('VALIDATION', v.message, undefined, v.articleId);
        else throw e;
    }

    return { rows, issues, preamble, lineOf, ok: !issues.some((x) => x.level === 'error') };
}

/**
 * 괄호 없는 조 제목으로 볼 만한지 — 짧고(40자 이하), 문장(…다.)·삭제·항 번호·표 표시가 아니다(2026-12-03).
 * 본문을 같은 줄에 쓴 조("제5조 직원은 성실히 근무하여야 한다.")는 여기 걸리지 않아 지금처럼 '제목이 필요합니다' 오류가 난다.
 */
export function isBareTitle(rest: string): boolean {
    const t = rest.trim();
    if (!t || t.length > 40) return false;
    if (/[.。다:;,]$/.test(t)) return false;
    if (/^(?:삭제|\[|<|〈)/.test(t)) return false;
    if (new RegExp(`^${CIRCLED}`).test(t)) return false;
    return true;
}

/**
 * 조 줄인지 — 부칙 안에서 제목 괄호 없이 "제5조 및 제6조는…"으로 시작하는 줄은 본문 인용으로 본다.
 * (부칙 밖의 제목 없는 조는 조로 인식하고 검증에서 "제목이 필요합니다" 오류를 낸다 — T20)
 */
function isArticleLine(afterNumber: string, supplement: string): boolean {
    if (!supplement) return true;
    const [title, rest] = splitArticleTitle(afterNumber);
    return !(title === undefined && rest && !/^삭제/.test(rest));
}

/**
 * 조/항/호/목의 같은 부모·같은 번호 중복 — paths.ts buildPaths와 같은 경로를 쓴다(2026-11-15).
 * buildPaths는 같은 부모 아래 같은 번호가 다시 나오면 `#2`를 붙이므로, 그 접미사가 붙은 조·항·호·목이 곧 중복이다.
 * 부칙이 여러 개(`부칙:부칙`, `부칙:부칙#2`)여도 각 부칙의 제1조는 서로 다른 경로라 중복이 아니다.
 */
function duplicatePaths(rows: readonly Article[]): { id: string; path: string; firstId: string | undefined }[] {
    const paths = buildPaths(rows);
    const first = new Map<string, string>();
    const out: { id: string; path: string; firstId: string | undefined }[] = [];
    for (const a of rows) {
        if (!['조', '항', '호', '목'].includes(a.type)) continue;
        const p = paths.get(a.id) ?? '';
        const base = p.replace(/#\d+$/, '');
        if (/#\d+$/.test(p)) out.push({ id: a.id, path: base, firstId: first.get(base) });
        else first.set(base, a.id);
    }
    return out;
}

/**
 * 같은 번호가 두 번 나온 곳을 처음 보는 사람도 알아듣게 — "장:제5장/조:제38조" 대신 "제5장 안에 제38조가 두 번 나옵니다"
 * (2026-12-21, 사용자 의견 "이게 무슨 말인지 모르겠어"). 앞의 것이 몇 행인지도 알린다.
 */
function duplicateMessage(path: string, firstLine: number | undefined): string {
    const segs = path.split('/').map((s) => s.slice(s.indexOf(':') + 1)).filter(Boolean);
    const last = segs[segs.length - 1] ?? '';
    const where = segs.slice(0, -1).join(' ');
    const kind = /조$/.test(last) ? '조 번호' : '번호';
    const at = firstLine ? ` 앞의 것은 ${firstLine}행입니다.` : '';
    return `${where ? `${where} 안에 ` : ''}${last}이(가) 두 번 나옵니다 — 같은 ${kind}를 두 번 썼습니다.${at}`;
}
