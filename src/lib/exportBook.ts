/**
 * 규정집 내려받기(2026-12-21, 기관 의견 "직원들에게 공유할 때 규정 전체를 한 번에 내려받을 필요가 있음") —
 * 볼 수 있는 규정마다 오늘 시행 중인 판(현행)을 규정 보기 화면과 같은 본문(정정·연혁 표기 포함)으로 읽어 한 파일로 묶는다.
 * 표지·목차 뒤에 규정마다 새 쪽에서 시작한다. HWPX·DOCX는 규정 하나 내려받기와 같은 변환을 그대로 쓴다.
 *
 * - 빠지는 규정: 확정본이 없거나 시행일 전인 규정, 오늘 폐지된 규정, 연습용 규정(부르는 쪽이 이미 뺀다),
 *   본문을 읽지 못한 규정(해시 불일치 등) — 표지에 무엇이 왜 빠졌는지 적는다.
 * - 초안은 넣지 않는다(직원은 확정본만 본다 — 누구에게나 같은 결과).
 * - 저장 기록(접속기록)은 들어간 규정마다 남긴다(규정 하나 내려받기와 같은 기준).
 */
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import { db } from './firebase';
import { buildVersionView, isAbolishedAt, safeFileName } from '../../shared/regulation';
import { loadVersionSources, type CommitMeta, type RegulationMeta } from './regulationData';
import { effectiveMetaAt } from '../pages/regulations/tabs/useVersionView';
import type { DisplayArticle } from '../components/regulation/articleView';
import type { Branding } from './exportDocx';
import type { Block } from './hwpx/build';

export interface BookPart {
    regId: string;
    name: string;
    commit: CommitMeta;
    rows: DisplayArticle[];
}
export interface BookSkip {
    name: string;
    reason: string;
}
export interface Book {
    parts: BookPart[];
    skipped: BookSkip[];
}

/** 한꺼번에 읽는 규정 수 — 규정이 많은 기관에서 요청이 한 번에 몰리지 않게 */
const CONCURRENCY = 4;

async function loadPart(orgId: string, reg: RegulationMeta, today: string): Promise<BookPart | BookSkip> {
    if (isAbolishedAt(reg.abolition, today)) return { name: reg.name, reason: '폐지됨' };
    if (!reg.headCommitId) return { name: reg.name, reason: '확정본 없음' };
    const snap = await getDocs(query(collection(db, `organizations/${orgId}/regulations/${reg.id}/commits`), where('status', '==', 'COMMITTED'), orderBy('sequence')));
    const commits = snap.docs.map((d) => d.data() as CommitMeta);
    const effective = effectiveMetaAt(commits, today);
    if (!effective) return { name: reg.name, reason: '시행 중인 판 없음(시행일 전)' };
    const sources = await loadVersionSources(orgId, reg.id, commits, effective.id);
    const view = buildVersionView(sources, effective.id);
    if (!view.commit) return { name: reg.name, reason: '본문을 읽지 못함' };
    return { regId: reg.id, name: reg.name, commit: effective, rows: view.rows as DisplayArticle[] };
}

/** 규정 목록 순서대로 현행 판을 읽는다. onProgress(읽은 수, 전체) */
export async function loadBook(orgId: string, regs: readonly RegulationMeta[], today: string, onProgress?: (done: number, total: number) => void): Promise<Book> {
    const results: (BookPart | BookSkip)[] = new Array(regs.length);
    let next = 0;
    let done = 0;
    const worker = async () => {
        while (next < regs.length) {
            const i = next++;
            const reg = regs[i]!;
            try {
                results[i] = await loadPart(orgId, reg, today);
            } catch {
                results[i] = { name: reg.name, reason: '본문을 읽지 못함' };
            }
            onProgress?.(++done, regs.length);
        }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, regs.length) }, worker));
    return {
        parts: results.filter((r): r is BookPart => 'rows' in r),
        skipped: results.filter((r): r is BookSkip => !('rows' in r)),
    };
}

/** 표지 글 — 제목·기준일·목차·빠진 규정 */
export function bookCover(orgName: string, today: string, book: Book): { title: string; lines: string[]; toc: string[]; notes: string[] } {
    return {
        title: `${orgName ? `${orgName} ` : ''}규정집`,
        lines: [`${today} 기준 현행 규정 ${book.parts.length}개`],
        toc: book.parts.map((p, i) => `${i + 1}. ${p.name} (${p.commit.version}, 시행 ${p.commit.effective})`),
        notes: book.skipped.length ? [`※ 넣지 않은 규정: ${book.skipped.map((s) => `${s.name}(${s.reason})`).join(', ')}`] : [],
    };
}

export function bookFileName(orgName: string, today: string): string {
    return safeFileName(`${orgName ? `${orgName}_` : ''}규정집_${today}`);
}

/** 규정집 HWPX 블록 — 표지·목차 뒤에 규정마다 새 쪽 */
export async function bookHwpxBlocks(orgName: string, today: string, book: Book): Promise<Block[]> {
    const { regulationBlocks } = await import('./exportHwpx');
    const c = bookCover(orgName, today, book);
    const blocks: Block[] = [
        { kind: 'title', runs: [{ text: c.title, style: 'title' }] },
        ...c.lines.map((l): Block => ({ kind: 'meta', runs: [{ text: l, style: 'meta' }] })),
        { kind: 'body', runs: [] },
        { kind: 'heading', runs: [{ text: '목차', style: 'heading' }] },
        ...c.toc.map((l): Block => ({ kind: 'body', runs: [{ text: l, style: 'normal' }] })),
        ...c.notes.map((l): Block => ({ kind: 'body', runs: [{ text: l, style: 'meta' }] })),
    ];
    for (const p of book.parts) {
        const [first, ...rest] = regulationBlocks(p.name, p.commit, p.rows);
        if (first && first.kind !== 'table' && first.kind !== 'image') blocks.push({ ...first, pageBreak: true }, ...rest);
    }
    return blocks;
}

export async function downloadBook(format: 'hwpx' | 'docx', orgName: string, today: string, book: Book, branding?: Branding): Promise<void> {
    const name = bookFileName(orgName, today);
    if (format === 'hwpx') {
        const { saveHwpx, logoFor } = await import('./exportHwpx');
        await saveHwpx(
            { blocks: await bookHwpxBlocks(orgName, today, book), header: branding?.orgName ? { orgName: branding.orgName, logo: logoFor(branding) } : undefined },
            name,
        );
        return;
    }
    const { buildBookDocx, saveDocx } = await import('./exportDocx');
    saveDocx(await buildBookDocx(bookCover(orgName, today, book), book.parts, branding), name);
}
