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
import { serializeRichNote } from './richNote';
import { normalizeArticles } from './normalize';
import { validateArticles } from './validate';
import { RegulationValidationError } from './errors';

export const MAX_IMPORT_CHARS = 300_000;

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
        | 'TABLE_LIKE_TEXT'
        | 'ANNEX_TABLE_NOT_PRESERVED'
        | 'DUPLICATE_PATH'
        | 'VALIDATION';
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
    // 번호 뒤에 조사("제5조의", "제5조에")가 붙으면 조문 인용이지 새 조가 아니다
    article: /^(제\s*\d+\s*조(?:\s*의\s*\d+)?)(?=\s|\(|$)\s*(?:\(([^)]*)\))?\s*(.*)$/,
    paragraph: new RegExp(`^(${CIRCLED}|\\(\\d+\\))\\s*(.*)$`),
    // 가지 호(1의2.)도 호다 — 예전에는 앞 호의 본문 끝에 붙어 버렸다(2026-11-14)
    item: /^(\d+(?:\s*의\s*\d+)?\s*[.)．])\s*(.*)$/,
    subitem: /^([가나다라마바사아자차카타파하]\s*[.)])\s*(.*)$/,
    formTitle: /^\d+\s*[.)．]\s*(.*)$/,
};

const stripParens = (s: string) => s.trim().replace(/^\((.*)\)$/, '$1').trim();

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
        const idx = rest.indexOf(` ${next}`, cursor);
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
        const l = raw.trim();
        const ln = i + 1;
        if (!l) continue;
        let m: RegExpMatchArray | null;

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
        } else if ((m = l.match(RE.annex))) {
            const id = add('별표', m[1]!.replace(/\s/g, ''), m[2]!, '', '', ln);
            chapter = section = supplement = '';
            resetBelowTop();
            annex = id;
            warn('ANNEX_TABLE_NOT_PRESERVED', '텍스트로는 별표의 표 모양이 남지 않고 칸 내용이 줄글로 들어갑니다. 표가 있으면 한글에서 HWPX로 저장해 [TXT·HWPX 파일 열기]로 여세요.', ln, id);
        } else if ((m = l.match(RE.article)) && !(supplement && m[2] === undefined && m[3] && !/^삭제/.test(m[3]))) {
            // 부칙 안에서 제목 괄호 없이 "제5조 및 제6조는…"으로 시작하는 줄은 본문 인용으로 본다
            const parent = section || chapter || supplement;
            article = add('조', m[1]!.replace(/\s/g, ''), m[2] ?? '', '', parent, ln);
            paragraph = item = form = annex = '';
            const rest = m[3] ?? '';
            const inline = splitInlineParagraphs(rest);
            if (inline) {
                for (const [label, body] of inline) {
                    paragraph = add('항', label, '', body, article, ln);
                }
            } else if (rest) {
                appendBody(article, rest);
            }
        } else if ((m = l.match(RE.paragraph))) {
            const parent = article || supplement;
            if (!parent) err('ORPHAN_PARAGRAPH', '항 앞에 조 또는 부칙이 필요합니다.', ln);
            paragraph = add('항', m[1]!, '', m[2]!, parent, ln);
            item = '';
        } else if (form && !article && RE.formTitle.test(l)) {
            const f = byId.get(form)!;
            if (!f.title && !f.body) f.title = l.replace(RE.formTitle, '$1').trim();
            else appendBody(form, l);
        } else if ((m = l.match(RE.item))) {
            const parent = paragraph || article;
            if (!parent) err('ORPHAN_ITEM', '호 앞에 조 또는 항이 필요합니다.', ln);
            else if (!paragraph) warn('ITEM_UNDER_ARTICLE', '항이 없어 호를 조에 직접 연결합니다.', ln);
            item = add('호', m[1]!.replace(/\s/g, ''), '', m[2]!, parent, ln);
        } else if ((m = l.match(RE.subitem))) {
            if (!item) err('ORPHAN_SUBITEM', '목 앞에 호가 필요합니다.', ln);
            add('목', m[1]!.replace(/\s/g, ''), '', m[2]!, item, ln);
        } else if (rows.length) {
            const last = rows[rows.length - 1]!;
            appendBody(last.id, l);
            if (/[\t|]/.test(raw)) warn('TABLE_LIKE_TEXT', '표 형태의 텍스트입니다. 표 모양은 남지 않고 줄글로 들어갑니다. 표를 살리려면 HWPX 파일로 여세요.', ln, last.id);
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

    // 원문 연혁 분리 (IMPORT-02)
    for (const a of rows) {
        const h = extractTrailingHistory(a.body);
        a.body = h.body;
        if (h.tags.length) a.note = serializeRichNote({ version: 1, tables: [], plainNote: '', originalHistory: h.tags });
    }

    // 사후 검사: 중복 경로 + 전체 검증 (필수값 누락 포함)
    for (const dup of duplicatePaths(rows)) {
        err('DUPLICATE_PATH', `같은 위치에 같은 번호의 조문이 두 번 나옵니다: ${dup.path}`, lineOf[dup.id], dup.id);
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

/** 조/항/호/목의 같은 부모·같은 번호 중복 (경로 기준) */
function duplicatePaths(rows: readonly Article[]): { id: string; path: string }[] {
    const byId = new Map(rows.map((a) => [a.id, a]));
    const seen = new Set<string>();
    const out: { id: string; path: string }[] = [];
    for (const a of rows) {
        if (!['조', '항', '호', '목'].includes(a.type)) continue;
        const parts: string[] = [];
        let cur: Article | undefined = a;
        const guard = new Set<string>();
        while (cur && !guard.has(cur.id)) {
            guard.add(cur.id);
            parts.unshift(`${cur.type}:${cur.number.replace(/\s/g, '')}`);
            cur = cur.parent ? byId.get(cur.parent) : undefined;
        }
        const path = parts.join('/');
        if (seen.has(path)) out.push({ id: a.id, path });
        seen.add(path);
    }
    return out;
}
