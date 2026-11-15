/**
 * 현행·과거 버전 표시와 법제처식 연혁 — 명세 01 §8.1 VIEW-01, §8.3 HISTORY-02·03, §10 정정 오버레이.
 *
 * 표시 데이터 = 원본 스냅샷 + 그 커밋의 유효한 정정 + 표시용 연혁 + 삭제 행.
 * 원본 스냅샷·변경 이력은 읽기만 한다(CORE-03). 삭제 행은 표시 데이터에만 끼워 넣는다.
 *
 * ## 연혁 규칙 (날짜는 모두 승인일)
 * | 사건 | 표시 |
 * |---|---|
 * | 첫 확정(제정·기준본 이관) | 자동 연혁 없음. 원문에서 가져온 연혁은 유지 |
 * | 신설 | `<신설 …>` — 상위 조문이 같은 커밋에서 함께 신설됐으면 생략 |
 * | 본문·비고·번호·구분 변경 | `<개정 …>` |
 * | 상위 편제(장·절)만 바뀜 | 연혁 없음 — 장·절 신설·통폐합으로 조문이 옮겨 갔을 뿐 조문 자체는 그대로다(2026-11-15) |
 * | 제목만 변경 | `[제목개정 …]` (별도 줄) |
 * | 수동 전문개정 | `[전문개정 …]` (별도 줄), 그 커밋의 일반 개정은 생략. 조문 자체 변경이 없어도 표시 |
 * | 삭제 | `제7조 삭제 <…>` 행을 원래 자리에 표시 — 상위가 같은 커밋에서 함께 삭제됐으면 생략,
 * |      | 대상 버전에 같은 자리·같은 번호의 조문이 새로 있으면 생략(삭제 뒤 같은 번호로 다시 만든 경우) |
 * | 이동·단순 정정 | 연혁 없음 |
 *
 * 같은 유형은 날짜를 중복 없이 묶는다: `<개정 2020. 1. 1., 2023. 5. 1.>`
 * 대상 버전 이후의 커밋은 보지 않는다 — 과거 버전에 미래 연혁이 나오지 않는다.
 *
 * ## 보존 연혁 (HISTORY-03)
 * 커밋 C에 조항 X의 보존 연혁 문자열이 있으면, C까지의 연혁(원문 + 계산)은 그 문자열로 대신하고
 * C 이후 커밋의 사건만 계산해 덧붙인다. 기존 시트 K열 이관과 정정 시 연혁 보존에 쓴다.
 */
import type { Article } from './types';
import type { ChangeKind } from './diff';
import type { MeaningField } from './types';
import { compareOrderId } from './hash';
import { compactNumber } from './numbering';
import { formatHistoryTag, type HistoryKind } from './originalHistory';
import { formatLawDate, isValidDate } from './dates';
import { parseRichNote, serializeRichNote } from './richNote';

export type CommitChangeKind = ChangeKind | '기준본 이관';

export interface CommitChange {
    articleId: string;
    kind: CommitChangeKind;
    before: Article | null;
    after: Article | null;
    fields: MeaningField[];
}

/** 확정 커밋 — 조회에 필요한 만큼만. status가 COMMITTED인 것만 넘긴다. */
export interface CommitRecord {
    id: string;
    sequence: number;
    version: string;
    approved: string;
    effective: string;
    reason: string;
    mode: 'AMENDMENT' | 'BASELINE';
    snapshot: readonly Article[];
    changes: readonly CommitChange[];
}

export interface CorrectionRecord {
    id: string;
    seq: number;
    commitId: string;
    articleId: string;
    after: { title: string; body: string; note: string };
}

export interface SpecialHistoryRecord {
    commitId: string;
    articleId: string;
    type: '전문개정';
}

/** 커밋별 보존 연혁: articleId → 연혁 문자열 */
export interface PreservedHistoryRecord {
    commitId: string;
    entries: Readonly<Record<string, string>>;
}

export interface HistorySources {
    commits: readonly CommitRecord[];
    corrections?: readonly CorrectionRecord[];
    specialHistory?: readonly SpecialHistoryRecord[];
    preservedHistory?: readonly PreservedHistoryRecord[];
}

export interface DisplayRow extends Article {
    /** 본문 끝에 붙는 연혁: `<신설 …> <개정 …>` */
    inlineHistory: string;
    /** 본문 아래 별도 줄 연혁: `[전문개정 …]`, `[제목개정 …]` */
    blockHistory: string;
    /** 삭제 표시 행 (스냅샷에는 없음) */
    deleted: boolean;
}

export interface VersionView {
    commit: CommitRecord | null;
    rows: DisplayRow[];
}

const sortCommits = (cs: readonly CommitRecord[]) => [...cs].sort((a, b) => a.sequence - b.sequence);

/**
 * 조회일에 유효한 커밋 (CORE-04·05): 시행일 ≤ 조회일인 커밋 중 확정 순번이 가장 큰 것.
 * 시행일이 미래인 커밋은 그날이 오기 전까지 적용하지 않는다.
 */
export function effectiveCommitAt(commits: readonly CommitRecord[], date: string): CommitRecord | null {
    if (!isValidDate(date)) throw new Error('실제로 존재하는 날짜(YYYY-MM-DD)를 입력하세요.');
    let found: CommitRecord | null = null;
    for (const c of sortCommits(commits)) if (c.effective <= date) found = c;
    return found;
}

/** 시행 대기 중인 커밋 (조회일보다 시행일이 뒤) */
export function pendingCommitsAfter(commits: readonly CommitRecord[], date: string): CommitRecord[] {
    return sortCommits(commits).filter((c) => c.effective > date);
}

/**
 * 정정 적용본: 스냅샷 위에 그 커밋의 정정을 순번대로 덧씌운다.
 * 비고를 정정해도 기존 원문 연혁은 남긴다(CORRECT-01 — 리치 비고를 일반 비고로 바꿔도 연혁 유지).
 */
export function applyCorrections(commit: CommitRecord, corrections: readonly CorrectionRecord[] = []): Article[] {
    const mine = corrections.filter((c) => c.commitId === commit.id).sort((a, b) => a.seq - b.seq);
    if (!mine.length) return [...commit.snapshot];
    const byId = new Map(commit.snapshot.map((a) => [a.id, { ...a }]));
    for (const c of mine) {
        const a = byId.get(c.articleId);
        if (!a) continue;
        a.title = c.after.title;
        a.body = c.after.body;
        a.note = keepOriginalHistory(a.note, c.after.note);
    }
    return commit.snapshot.map((a) => byId.get(a.id)!);
}

/** 새 비고로 바꾸되 이전 비고의 원문 연혁은 유지한다 */
export function keepOriginalHistory(oldNote: string, newNote: string): string {
    const o = parseRichNote(oldNote);
    const n = parseRichNote(newNote);
    if (!o.ok || !n.ok || o.value.originalHistory.length === 0) return newNote;
    const history = [...new Set([...o.value.originalHistory, ...n.value.originalHistory])];
    return serializeRichNote({ ...n.value, originalHistory: history });
}

interface HistoryEvent {
    kind: HistoryKind;
    date: string;
}

const TAG_RE = /[<\[]\s*(제목개정|전문개정|개정|신설)\s+([^>\]]+)[>\]]/g;
const DATE_RE = /(\d{4})\s*[.년/-]\s*(\d{1,2})\s*[.월/-]\s*(\d{1,2})/g;

/** `<개정 2020. 1. 1., 2023. 5. 1.>` 같은 연혁 문자열 → 사건 목록 */
export function parseHistoryText(text: string): HistoryEvent[] {
    const out: HistoryEvent[] = [];
    for (const m of text.matchAll(TAG_RE)) {
        for (const d of m[2]!.matchAll(DATE_RE)) {
            const iso = `${d[1]}-${d[2]!.padStart(2, '0')}-${d[3]!.padStart(2, '0')}`;
            if (isValidDate(iso)) out.push({ kind: m[1] as HistoryKind, date: iso });
        }
    }
    return out;
}

const INLINE_KINDS: HistoryKind[] = ['신설', '개정'];
const BLOCK_KINDS: HistoryKind[] = ['전문개정', '제목개정'];

function formatEvents(events: readonly HistoryEvent[]): { inline: string; block: string } {
    const grouped = new Map<HistoryKind, Set<string>>();
    for (const e of events) {
        const set = grouped.get(e.kind) ?? new Set<string>();
        set.add(e.date);
        grouped.set(e.kind, set);
    }
    const render = (kinds: HistoryKind[]) =>
        kinds
            .filter((k) => grouped.has(k))
            .map((k) => formatHistoryTag(k, [...grouped.get(k)!].sort()))
            .join(' ');
    return { inline: render(INLINE_KINDS), block: render(BLOCK_KINDS) };
}

/**
 * 연혁 계산용 색인 — 커밋 배열을 한 번만 훑어 Map·Set으로 만든다(2026-11-15).
 * 예전에는 조문마다 모든 커밋의 변경 목록을 선형 탐색해(조문 N × 커밋 C × 변경 M) 큰 규정에서 느렸다.
 */
interface HistoryIndex {
    /** 커밋 순번(upto 안의 위치)별 articleId → 변경 */
    changes: Map<string, CommitChange>[];
    /** 커밋별 그 커밋에서 신설·삭제된 조항ID */
    added: Set<string>[];
    deleted: Set<string>[];
    /** 커밋별 보존 연혁 */
    preserved: (Readonly<Record<string, string>> | undefined)[];
    /** `${commitId}\u0000${articleId}` — 수동 전문개정 */
    special: Set<string>;
}

function indexHistory(sources: HistorySources, upto: readonly CommitRecord[]): HistoryIndex {
    const preservedBy = new Map<string, Readonly<Record<string, string>>>();
    for (const p of sources.preservedHistory ?? []) if (!preservedBy.has(p.commitId)) preservedBy.set(p.commitId, p.entries);
    const special = new Set<string>();
    for (const s of sources.specialHistory ?? []) if (s.type === '전문개정') special.add(`${s.commitId}\u0000${s.articleId}`);
    const changes: Map<string, CommitChange>[] = [];
    const added: Set<string>[] = [];
    const deleted: Set<string>[] = [];
    for (const c of upto) {
        const m = new Map<string, CommitChange>();
        const a = new Set<string>();
        const d = new Set<string>();
        for (const ch of c.changes) {
            if (!m.has(ch.articleId)) m.set(ch.articleId, ch); // 예전 find와 같게 첫 변경을 쓴다
            if (ch.kind === '신설') a.add(ch.articleId);
            else if (ch.kind === '삭제') d.add(ch.articleId);
        }
        changes.push(m);
        added.push(a);
        deleted.push(d);
    }
    return { changes, added, deleted, preserved: upto.map((c) => preservedBy.get(c.id)), special };
}

/** 상위 편제(장·절)만 바뀐 수정인가 — 이때는 개정 연혁을 붙이지 않는다 */
const parentOnly = (fields: readonly MeaningField[]) => fields.length > 0 && fields.every((f) => f === 'parent');

/** 한 조항의 연혁 사건 (대상 커밋까지) */
function historyEventsFor(idx: HistoryIndex, upto: readonly CommitRecord[], articleId: string, rowNote: string): HistoryEvent[] {
    // 가장 최근 보존 연혁
    let preservedIdx = -1;
    let preservedText = '';
    idx.preserved.forEach((entries, i) => {
        const p = entries?.[articleId];
        if (p !== undefined) {
            preservedIdx = i;
            preservedText = p;
        }
    });

    const events: HistoryEvent[] = [];
    if (preservedIdx >= 0) {
        events.push(...parseHistoryText(preservedText));
    } else {
        const note = parseRichNote(rowNote);
        if (note.ok) for (const h of note.value.originalHistory) events.push(...parseHistoryText(h));
    }

    upto.forEach((c, i) => {
        if (i === 0 || i <= preservedIdx) return; // 첫 확정은 자동 연혁 없음, 보존 연혁에 이미 포함
        const date = c.approved;
        if (idx.special.has(`${c.id}\u0000${articleId}`)) {
            events.push({ kind: '전문개정', date });
            return; // 그 커밋의 일반 개정 표기는 생략
        }
        const ch = idx.changes[i]!.get(articleId);
        if (!ch) return;
        if (ch.kind === '신설') {
            const parent = ch.after?.parent;
            const parentAdded = parent && idx.added[i]!.has(parent);
            if (!parentAdded) events.push({ kind: '신설', date });
        } else if (ch.kind === '수정') {
            if (parentOnly(ch.fields)) return; // 장·절 개편으로 옮겨 갔을 뿐 — 연혁 없음
            const titleOnly = ch.fields.length === 1 && ch.fields[0] === 'title';
            events.push({ kind: titleOnly ? '제목개정' : '개정', date });
        }
        // 이동·삭제·기준본 이관: 연혁 없음 (삭제는 삭제 행으로 표시)
    });
    return events;
}

/**
 * 버전 표시 데이터 — 대상 커밋까지의 연혁과 삭제 행을 붙인다.
 * 결과는 화면·문서 출력 순서대로 정렬되어 있다(삭제 행은 원래 있던 자리).
 */
export function buildVersionView(sources: HistorySources, commitId: string | null): VersionView {
    if (!commitId) return { commit: null, rows: [] };
    const commits = sortCommits(sources.commits);
    const targetIdx = commits.findIndex((c) => c.id === commitId);
    if (targetIdx < 0) throw new Error('확정본을 찾을 수 없습니다.');
    const target = commits[targetIdx]!;
    const upto = commits.slice(0, targetIdx + 1);

    const idx = indexHistory(sources, upto);
    const current = applyCorrections(target, sources.corrections).sort(compareOrderId);
    const rows: DisplayRow[] = current.map((a) => {
        const h = formatEvents(historyEventsFor(idx, upto, a.id, a.note));
        return { ...a, inlineHistory: h.inline, blockHistory: h.block, deleted: false };
    });
    const presentIds = new Set(current.map((a) => a.id));
    // 대상 버전에 있는 (상위·구분·번호) — 삭제한 번호로 새 조문을 만들었으면 삭제 행을 함께 보이지 않는다
    const slotKey = (a: Pick<Article, 'parent' | 'type' | 'number'>) => `${a.parent}\u0000${a.type}\u0000${compactNumber(a.number)}`;
    const presentSlots = new Set(current.filter((a) => a.number.trim()).map(slotKey));

    // 삭제 행: 커밋마다, 삭제 직전 스냅샷 순서에서 "뒤따르던 조문" 중 대상 버전에 남아 있는 첫 조문 앞에 둔다
    interface Marker {
        row: DisplayRow;
        anchor: string | null; // 이 조문 바로 앞에 둔다. null이면 맨 끝
        key: [number, number];
    }
    const markers = new Map<string, Marker>();
    upto.forEach((c, i) => {
        if (!c.changes.some((ch) => ch.kind === '삭제')) {
            for (const ch of c.changes) if (ch.kind === '신설' || ch.kind === '기준본 이관') markers.delete(ch.articleId);
            return;
        }
        const prev = i > 0 ? [...commits[i - 1]!.snapshot].sort(compareOrderId) : [];
        const prevIdx = new Map(prev.map((a, k) => [a.id, k]));
        for (const ch of c.changes) {
            if (ch.kind === '신설' || ch.kind === '기준본 이관') {
                markers.delete(ch.articleId); // 같은 ID가 다시 생기면 삭제 행 제거
                continue;
            }
            if (ch.kind !== '삭제' || !ch.before) continue;
            const b = ch.before;
            if (b.parent && idx.deleted[i]!.has(b.parent)) continue;
            // 삭제한 번호로 대상 버전에 새 조문이 있으면 "제N조 삭제" 행을 나란히 두지 않는다
            if (b.number.trim() && presentSlots.has(slotKey(b))) continue;
            const start = prevIdx.get(b.id);
            let anchor: string | null = null;
            if (start !== undefined) {
                for (let k = start + 1; k < prev.length; k++) {
                    if (presentIds.has(prev[k]!.id)) {
                        anchor = prev[k]!.id;
                        break;
                    }
                }
            }
            markers.set(b.id, {
                anchor,
                key: [c.sequence, b.order],
                row: {
                    ...b,
                    number: `${b.number} 삭제`.trim(),
                    title: '',
                    body: `<${formatLawDate(c.approved)}>`,
                    note: '',
                    parent: b.parent && presentIds.has(b.parent) ? b.parent : '',
                    inlineHistory: '',
                    blockHistory: '',
                    deleted: true,
                },
            });
        }
    });

    const before = new Map<string | null, Marker[]>();
    for (const m of markers.values()) {
        const list = before.get(m.anchor) ?? [];
        list.push(m);
        before.set(m.anchor, list);
    }
    for (const list of before.values()) list.sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1]);

    const out: DisplayRow[] = [];
    for (const r of rows) {
        for (const m of before.get(r.id) ?? []) out.push(m.row);
        out.push(r);
    }
    for (const m of before.get(null) ?? []) out.push(m.row);
    return { commit: target, rows: out };
}

/**
 * 특정 확정본의 버전 보기(buildVersionView)에 실제로 필요한 조각(2026-11-15).
 *
 * 버전 보기는 대상까지의 확정본만 보고, 그중에서도
 * - 본문(스냅샷): 대상 확정본, 그리고 삭제가 있었던 확정본의 바로 앞 확정본(삭제 행 자리 잡기용)
 * - 변경 이력: 두 번째 이후 확정본(첫 확정은 자동 연혁이 없고 삭제도 있을 수 없다 — 기준본 이관 변경 목록은 본문만큼 크다)
 * 만 쓴다. 나머지는 빈 배열로 넘겨도 결과가 같다(테스트로 고정). 화면이 확정본마다 모든 묶음을 받던 것을 줄인다.
 *
 * deleted: 그 확정본의 삭제 건수 — 모르면 undefined(있다고 보고 앞 본문을 받는다)
 */
export function versionViewNeeds(
    commits: readonly { id: string; sequence: number; deleted?: number }[],
    targetId: string,
): { upto: string[]; snapshots: Set<string>; changes: Set<string> } {
    const sorted = [...commits].sort((a, b) => a.sequence - b.sequence);
    const t = sorted.findIndex((c) => c.id === targetId);
    if (t < 0) return { upto: [], snapshots: new Set(), changes: new Set() };
    const upto = sorted.slice(0, t + 1);
    const snapshots = new Set<string>([targetId]);
    const changes = new Set<string>();
    upto.forEach((c, i) => {
        if (i === 0) return;
        changes.add(c.id);
        if (c.deleted === undefined || c.deleted > 0) snapshots.add(upto[i - 1]!.id);
    });
    return { upto: upto.map((c) => c.id), snapshots, changes };
}

/** 날짜 기준 조회 (VIEW-01) */
export function buildViewAt(sources: HistorySources, date: string): VersionView {
    const c = effectiveCommitAt(sources.commits, date);
    return buildVersionView(sources, c?.id ?? null);
}

export interface ArticleHistoryEntry {
    commitId: string;
    version: string;
    approved: string;
    effective: string;
    reason: string;
    kind: CommitChangeKind;
    fields: MeaningField[];
    before: Article | null;
    after: Article | null;
}

/** 조항ID별 개정이력 (HISTORY-01) */
export function articleHistory(commits: readonly CommitRecord[], articleId: string): ArticleHistoryEntry[] {
    const out: ArticleHistoryEntry[] = [];
    for (const c of sortCommits(commits)) {
        const ch = c.changes.find((x) => x.articleId === articleId);
        if (!ch) continue;
        out.push({
            commitId: c.id,
            version: c.version,
            approved: c.approved,
            effective: c.effective,
            reason: c.reason,
            kind: ch.kind,
            fields: ch.fields,
            before: ch.before,
            after: ch.after,
        });
    }
    return out;
}

/** 현재 표시 연혁을 보존용 문자열로 만든다 (HISTORY-03, 정정 전 자동 보존에 사용) */
export function snapshotDisplayedHistory(view: VersionView): Record<string, string> {
    const out: Record<string, string> = {};
    for (const r of view.rows) {
        if (r.deleted) continue;
        const text = [r.inlineHistory, r.blockHistory].filter(Boolean).join(' ');
        if (text) out[r.id] = text;
    }
    return out;
}
