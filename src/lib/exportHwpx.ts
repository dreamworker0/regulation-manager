/**
 * HWPX 출력 — 확정본 규정 문서 (DOCX 출력과 같은 내용·순서).
 *
 * 머리말에 설정의 출력 로고와 기관명을 넣는다. 별지 표는 한글 표 대신 "칸 | 칸" 글로 넣는다(후속 과제).
 * 조문 → 문단 변환(regulationBlocks)은 순수 함수라 테스트하고, 실제 HWPX 묶기는 hwpx/build.ts가 한다.
 */
import { parseRichNote, regulationFileName } from '../../shared/regulation';
import type { CommitMeta } from './regulationData';
import type { DisplayArticle } from '../components/regulation/articleView';
import { articleHead } from '../components/regulation/articleView';
import type { Branding } from './exportDocx';
import { dataUrlBytes, printSize } from './orgLogo';
import type { Block, ParaKind } from './hwpx/build';

const KIND_BY_TYPE: Record<string, ParaKind> = { 장: 'heading', 절: 'heading', 부칙: 'heading', 별표: 'heading', 조: 'jo', 항: 'hang', 호: 'ho', 목: 'mok' };

export function regulationBlocks(
    regulationName: string,
    commit: Pick<CommitMeta, 'version' | 'effective' | 'approved' | 'mode' | 'reason'>,
    rows: DisplayArticle[],
): Block[] {
    const blocks: Block[] = [
        { kind: 'title', runs: [{ text: regulationName, style: 'title' }] },
        { kind: 'meta', runs: [{ text: `${commit.version} | 시행 ${commit.effective} | 승인 ${commit.approved}`, style: 'meta' }] },
        { kind: 'body', runs: [{ text: `${commit.mode === 'BASELINE' ? '기준본 이관 사유' : '개정 사유'}: ${commit.reason}`, style: 'meta' }] },
        { kind: 'body', runs: [] },
    ];
    for (const a of rows) {
        const kind = KIND_BY_TYPE[a.type] ?? 'body';
        const head = articleHead(a);
        const strong = kind === 'heading' || kind === 'jo';
        blocks.push({
            kind,
            runs: [
                ...(head ? [{ text: head + (a.body ? ' ' : ''), style: kind === 'heading' ? ('heading' as const) : strong ? ('bold' as const) : ('normal' as const) }] : []),
                ...(a.body ? [{ text: a.body, style: kind === 'heading' ? ('heading' as const) : ('normal' as const) }] : []),
                ...(a.inlineHistory ? [{ text: ` ${a.inlineHistory}`, style: 'history' as const }] : []),
            ],
        });
        if (a.blockHistory) blocks.push({ kind: kind === 'heading' || kind === 'jo' ? 'body' : kind, runs: [{ text: a.blockHistory, style: 'history' }] });
        const note = parseRichNote(a.note);
        if (note.ok) {
            if (note.value.plainNote) blocks.push({ kind: 'body', runs: [{ text: note.value.plainNote, style: 'meta' }] });
            for (const [i, t] of note.value.tables.entries()) {
                blocks.push({ kind: 'body', runs: [{ text: `[표 ${i + 1}${t.caption ? ' ' + t.caption : ''}]`, style: 'bold' }] });
                for (const row of t.rows) {
                    blocks.push({ kind: 'body', runs: [{ text: row.map((c) => c.text.replace(/\n/g, ' ')).join(' | '), style: row.some((c) => c.header) ? 'bold' : 'normal' }] });
                }
            }
        }
    }
    return blocks;
}

export async function downloadRegulationHwpx(regulationName: string, commit: CommitMeta, rows: DisplayArticle[], branding?: Branding) {
    const { buildHwpx } = await import('./hwpx/build');
    const logo = branding?.logo
        ? (() => {
              const { bytes, type } = dataUrlBytes(branding.logo.dataUrl);
              return { bytes, type, ...printSize(branding.logo, 32, 140) };
          })()
        : null;
    const data = buildHwpx({
        blocks: regulationBlocks(regulationName, commit, rows),
        header: branding?.orgName ? { orgName: branding.orgName, logo } : undefined,
    });
    const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/hwp+zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${regulationFileName(regulationName, commit.version, commit.effective)}.hwpx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
