/**
 * 기준본 날짜 추정(2026-12-04) — 여러 규정을 한 번에 기준본으로 등록할 때 규정마다 승인일·시행일을 미리 채운다.
 * 사용자 의견: "규정집에서 여러 규정이 한 번에 등록되는데 확정은 같은 내용을 여러 번 넣어야 해서 번거롭다."
 *
 * - 날짜는 규정마다 다르므로(마지막 개정 시점이 다름) 하나로 묶지 않고, 각 규정의 **마지막 부칙**에서 찾는다.
 *   '이 규정은 2024년 3월 1일부터 시행한다' → 시행일, '부칙 <2024. 2. 28.>'처럼 부칙 머리의 날짜 → 승인일(없으면 시행일과 같게).
 *   '승인한 날부터 시행한다'처럼 날짜가 문장에 없으면 부칙 머리 날짜를 시행일로도 쓴다.
 * - 추정일 뿐이다 — 화면이 근거 문구를 함께 보여 주고 사람이 확인한다. 확정본의 날짜는 나중에 고칠 수 없다.
 * - 날짜를 찾지 못하면 null(빈칸으로 두어 직접 넣게 한다). 엉뚱한 날짜를 채우는 것보다 낫다.
 */
import type { Article } from '../../shared/regulation';
import type { RegulationMeta } from './regulationData';

export interface BaselineDateGuess {
    approved: string | null;
    effective: string | null;
    /** 사람이 확인할 근거 — 찾은 부칙 머리와 문장(짧게) */
    evidence: string | null;
    /** 날짜를 어디서 찾았는지 */
    from: 'sentence' | 'heading' | null;
}

const DATE = /(\d{4})\s*(?:년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일|[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\.?)/g;

function toIso(y: string, m: string, d: string): string | null {
    const yy = Number(y);
    const mm = Number(m);
    const dd = Number(d);
    if (yy < 1900 || yy > 2100 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
    const dt = new Date(Date.UTC(yy, mm - 1, dd));
    if (dt.getUTCMonth() !== mm - 1 || dt.getUTCDate() !== dd) return null; // 2월 30일 같은 날짜
    return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/** 글 속 날짜들(위치와 함께) */
function datesIn(text: string): { iso: string; end: number }[] {
    const out: { iso: string; end: number }[] = [];
    for (const m of text.matchAll(DATE)) {
        const iso = toIso(m[1]!, (m[2] ?? m[4])!, (m[3] ?? m[5])!);
        if (iso) out.push({ iso, end: m.index! + m[0].length });
    }
    return out;
}

/** '…부터 시행한다'의 날짜 — 날짜 바로 뒤(몇 글자 안)에 '시행'이 오는 것 */
function sentenceDate(text: string): string | null {
    for (const d of datesIn(text)) {
        if (/^\s*(?:부터|에|자로|일자로)?\s*(?:이를\s*)?시행/.test(text.slice(d.end, d.end + 12))) return d.iso;
    }
    return null;
}

interface AddendumGroup {
    heading: string;
    texts: string[];
    /** 근거에 보일 이름 — 없으면 '부칙' */
    label?: string;
}

/** 부칙마다 그 아래 줄(부칙 안의 조·항 등)을 모은다 — 다음 부칙·장·별표 전까지 */
function addendumGroups(rows: readonly Article[]): AddendumGroup[] {
    const groups: AddendumGroup[] = [];
    let cur: AddendumGroup | null = null;
    for (const a of rows) {
        if (a.type === '부칙') {
            cur = { heading: (a.title ?? '').trim(), texts: [a.body ?? ''] };
            groups.push(cur);
        } else if (a.type === '장' || a.type === '절' || a.type === '별표' || a.type === '기타') {
            cur = null;
        } else if (cur) {
            cur.texts.push(`${a.title ? `${a.title} ` : ''}${a.body ?? ''}`);
        }
    }
    return groups;
}

function clip(s: string, n = 60): string {
    const t = s.replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n)}…` : t;
}

function guessGroup(g: AddendumGroup): BaselineDateGuess {
    const body = g.texts.join(' ');
    const sentence = sentenceDate(body);
    const heading = datesIn(g.heading)[0]?.iso ?? null;
    const effective = sentence ?? heading;
    if (!effective) return { approved: null, effective: null, evidence: null, from: null };
    const approved = heading && heading <= effective ? heading : effective;
    const said = body.match(/[^.。]*시행[^.。]*[.。]?/)?.[0] ?? '';
    const evidence = [g.label ?? `부칙${g.heading ? ` ${g.heading}` : ''}`, said && clip(said)].filter(Boolean).join(' — ');
    return { approved, effective, evidence, from: sentence ? 'sentence' : 'heading' };
}

/**
 * 부칙이 없는 규정 — 본문 끝의 '제120조(시행일) 1. 본 규칙은 2012년 1월 1일부터 시행한다'처럼
 * 제목에 '시행'이 든 마지막 조(와 그 아래 항·호)를 대신 본다(실제 규정집에서 본 모양, 2026-12-04)
 */
function effectiveArticleGroup(rows: readonly Article[]): AddendumGroup[] {
    let start = -1;
    rows.forEach((a, i) => {
        if (a.type === '조' && /시행/.test(a.title ?? '')) start = i;
    });
    if (start < 0) return [];
    const texts = [rows[start]!.body ?? ''];
    for (const a of rows.slice(start + 1)) {
        if (['조', '장', '절', '부칙', '별표', '기타'].includes(a.type)) break;
        texts.push(`${a.title ? `${a.title} ` : ''}${a.body ?? ''}`);
    }
    return [{ heading: '', texts, label: `${rows[start]!.number}(${rows[start]!.title})` }];
}

export function guessBaselineDates(rows: readonly Article[]): BaselineDateGuess {
    const found = addendumGroups(rows);
    const groups = found.length ? found : effectiveArticleGroup(rows);
    if (!groups.length) return { approved: null, effective: null, evidence: null, from: null };
    const guesses = groups.map(guessGroup);
    // 마지막 부칙이 가장 최근 개정이다. 날짜를 못 찾으면 옛 부칙으로 대신하지 않는다(더 옛날 날짜가 들어가면 틀린다)
    const last = guesses[guesses.length - 1]!;
    if (!last.effective) return last;
    // 부칙을 최신부터 거꾸로 적은 규정집도 있다 — 더 늦은 시행일이 앞에 있으면 그것을 쓴다
    const latest = guesses.reduce((m, g) => (g.effective && g.effective > (m.effective ?? '') ? g : m), last);
    return latest;
}

/** 기준본 날짜 검사(서버 createBaseline과 같은 기준) — 문제가 없으면 null */
export function baselineDateProblem(approved: string, effective: string, today: string): string | null {
    if (!approved || !effective) return '승인일과 시행일을 넣어 주세요.';
    if (approved > today) return '승인일이 오늘 이후입니다.';
    if (effective < approved) return '시행일이 승인일보다 빠릅니다.';
    if (effective > today) return '시행일이 오늘 이후라 기준본으로 등록할 수 없습니다(아직 시행 전이면 그 규정에서 제정·개정 확정으로).';
    return null;
}

/** 기준본을 아직 등록하지 않았고 초안이 있는 실제 규정 — 목록 화면 안내와 '한 번에 기준본 등록' 화면이 같이 쓴다 */
export function baselineCandidates(list: readonly RegulationMeta[]): RegulationMeta[] {
    return list.filter((r) => !r.practice && r.status !== 'archived' && !r.abolition && !r.headCommitId && r.draftCount > 0);
}
