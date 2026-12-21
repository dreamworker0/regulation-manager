/**
 * HWPX 출력 — 확정본 규정 문서와 신구조문대비표 (DOCX 출력과 같은 내용·순서).
 *
 * 머리말에 설정의 출력 로고와 기관명을 넣는다. 별지 표와 신구조문대비표는 한글 표로 만든다
 * (칸 합치기·머리 칸 음영 포함). 신구조문대비표는 가로 쪽이다.
 * 조문 → 블록 변환(regulationBlocks·comparisonBlocks)은 순수 함수라 테스트하고, 실제 묶기는 hwpx/build.ts가 한다.
 */
import { comparisonFileName, imageDataUrl, parseRichNote, regulationFileName, type CompareGroup, type RichTable } from '../../shared/regulation';
import type { CommitMeta } from './regulationData';
import type { DisplayArticle } from '../components/regulation/articleView';
import { articleHead } from '../components/regulation/articleView';
import type { Branding } from './exportDocx';
import { dataUrlBytes, fitBox, printSize } from './orgLogo';
import type { Block, HwpxInput, TableBlock, TextBlock } from './hwpx/build';

type TextKind = TextBlock['kind'];
/** 본문 그림 최대 폭(px) — A4 본문 너비 42520 HWPUNIT ÷ 75(hwpx/build TEXT_WIDTH·PX_TO_HWPUNIT) */
const BODY_IMAGE_MAX_PX = 566;
const KIND_BY_TYPE: Record<string, TextKind> = { 장: 'heading', 절: 'heading', 부칙: 'heading', 별표: 'heading', 조: 'jo', 항: 'hang', 호: 'ho', 목: 'mok' };

/** 별지 표 → 한글 표 (칸 합치기·머리 칸 그대로) */
export function richTableBlock(t: RichTable): TableBlock {
    return {
        kind: 'table',
        rows: t.rows.map((row) => row.map((c) => ({ text: c.text, header: c.header, rowspan: c.rowspan, colspan: c.colspan }))),
        repeatHeader: t.rows[0]?.every((c) => c.header) ?? false,
    };
}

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
        // 부칙·별표·장·절의 본문은 다음 줄에 — 같은 줄에 쓰면 다시 가져올 때 제목으로 읽힌다(2026-11-15 왕복 검증)
        if (kind === 'heading' && head && a.body) {
            blocks.push({ kind, runs: [{ text: head, style: 'heading' }] });
            blocks.push({
                kind: 'body',
                runs: [{ text: a.body, style: 'normal' }, ...(a.inlineHistory ? [{ text: ` ${a.inlineHistory}`, style: 'history' as const }] : [])],
            });
        } else blocks.push({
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
                blocks.push(richTableBlock(t));
            }
            // 비고 속 그림(2026-11-26) — 본문 폭(약 560px) 안에, 작은 그림은 키우지 않는다
            for (const g of note.value.images ?? []) {
                const { bytes, type } = dataUrlBytes(imageDataUrl(g));
                blocks.push({ kind: 'image', image: { bytes, type, ...fitBox(g, BODY_IMAGE_MAX_PX, 900) } });
                if (g.caption) blocks.push({ kind: 'body', runs: [{ text: g.caption, style: 'meta' }] });
            }
        } else if (a.note) {
            // 깨진 리치 비고도 버리지 않고 원문 그대로 남긴다(화면 noteToLines와 같게)
            blocks.push({ kind: 'body', runs: [{ text: a.note, style: 'meta' }] });
        }
    }
    return blocks;
}

/** 신구조문대비표 — 제목·버전·경고·사유 뒤에 현행 | 개정안 | 개정 내용 및 사유 표 */
export function comparisonBlocks(opts: { regulationName: string; baseLabel: string; targetLabel: string; reason: string; warning: string | null; groups: CompareGroup[] }): Block[] {
    const cellText = (lines: CompareGroup['before']) => lines.map((l) => `${'  '.repeat(l.indent)}${l.text}`).join('\n');
    // 바뀐 줄은 굵게 — 화면·HTML의 색 구분을 인쇄물에서도 알아보게(2026-11-15)
    const cell = (lines: CompareGroup['before']) => ({ text: cellText(lines), boldLines: lines.flatMap((l) => l.text.split('\n').map(() => l.changed)) });
    return [
        { kind: 'title', runs: [{ text: `${opts.regulationName} 신구조문대비표`, style: 'title' }] },
        { kind: 'meta', runs: [{ text: `${opts.baseLabel} → ${opts.targetLabel}`, style: 'meta' }] },
        ...(opts.warning ? [{ kind: 'body' as const, runs: [{ text: `※ ${opts.warning}`, style: 'warn' as const }] }] : []),
        ...(opts.reason ? [{ kind: 'body' as const, runs: [{ text: `개정 사유: ${opts.reason}`, style: 'normal' as const }] }] : []),
        { kind: 'body', runs: [] },
        {
            kind: 'table',
            colWeights: [38, 38, 24],
            repeatHeader: true,
            rows: [
                [
                    { text: '현행', header: true },
                    { text: '개정안', header: true },
                    { text: '개정 내용 및 사유', header: true },
                ],
                ...opts.groups.map((g) => [cell(g.before), cell(g.after), { text: g.summary }]),
            ],
        },
    ];
}

export function logoFor(branding?: Branding): NonNullable<HwpxInput['header']>['logo'] {
    if (!branding?.logo) return null;
    const { bytes, type } = dataUrlBytes(branding.logo.dataUrl);
    return { bytes, type, ...printSize(branding.logo, 32, 140) };
}

export async function saveHwpx(input: HwpxInput, name: string) {
    const { buildHwpx } = await import('./hwpx/build');
    const data = buildHwpx(input);
    const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/hwp+zip' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name}.hwpx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadRegulationHwpx(regulationName: string, commit: CommitMeta, rows: DisplayArticle[], branding?: Branding) {
    await saveHwpx(
        {
            blocks: regulationBlocks(regulationName, commit, rows),
            header: branding?.orgName ? { orgName: branding.orgName, logo: logoFor(branding) } : undefined,
        },
        regulationFileName(regulationName, commit.version, commit.effective),
    );
}

export async function downloadComparisonHwpx(opts: Parameters<typeof comparisonBlocks>[0] & { branding?: Branding }) {
    await saveHwpx(
        {
            blocks: comparisonBlocks(opts),
            header: opts.branding?.orgName ? { orgName: opts.branding.orgName, logo: logoFor(opts.branding) } : undefined,
            landscape: true,
        },
        comparisonFileName(opts.regulationName, opts.baseLabel, opts.targetLabel),
    );
}
