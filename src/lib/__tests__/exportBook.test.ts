// @vitest-environment jsdom
/**
 * 규정집 내려받기(2026-12-21) — 현행 판 고르기·빠지는 규정·표지·규정마다 새 쪽.
 * 한글에서 열리는지는 HWPX_OUT(폴더) 환경변수로 파일을 남겨 한컴오피스로 확인한다(자동 테스트 밖).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeFileSync } from 'node:fs';
import type { DisplayArticle } from '../../components/regulation/articleView';
import type { CommitMeta, RegulationMeta } from '../regulationData';

const commitsByReg = new Map<string, Partial<CommitMeta>[]>();
const failing = new Set<string>();
vi.mock('../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_db: unknown, path: string) => path,
    where: () => null,
    orderBy: () => null,
    query: (path: string) => path,
    getDocs: async (path: string) => {
        const regId = path.split('/')[3]!;
        if (failing.has(regId)) throw new Error('읽기 실패');
        return { docs: (commitsByReg.get(regId) ?? []).map((c) => ({ data: () => c })) };
    },
}));
// 판 본문은 엔진 대신 간단히 — 고른 확정본 id를 본문에 적어 어느 판을 읽었는지 확인한다
vi.mock('../regulationData', () => ({ loadVersionSources: async (_o: string, _r: string, _c: unknown, targetId: string) => ({ targetId }) }));
vi.mock('../../../shared/regulation', async (orig) => ({
    ...(await orig<typeof import('../../../shared/regulation')>()),
    buildVersionView: (s: { targetId: string }) => ({ commit: { id: s.targetId }, rows: [art(`${s.targetId}-1`, '조', '제1조', '목적', `${s.targetId} 본문`)] }),
}));

const { loadBook, bookCover, bookHwpxBlocks, bookFileName } = await import('../exportBook');
const { blockXml, buildHwpx } = await import('../hwpx/build');
const { buildBookDocx } = await import('../exportDocx');

function art(id: string, type: string, number: string, title: string, body: string): DisplayArticle {
    return { id, order: 0, type, number, title, body, note: '', parent: '' } as DisplayArticle;
}
const reg = (id: string, extra: Partial<RegulationMeta> = {}) => ({ id, name: `${id}규정`, headCommitId: `${id}-h`, abolition: null, ...extra }) as RegulationMeta;
const cm = (id: string, sequence: number, effective: string): Partial<CommitMeta> => ({ id, sequence, effective, version: `v${sequence}.0`, approved: effective, mode: 'AMENDMENT', reason: '개정' });

beforeEach(() => {
    commitsByReg.clear();
    failing.clear();
});

describe('loadBook', () => {
    it('규정마다 오늘 시행 중인 판을 목록 순서대로 읽고, 못 넣는 규정은 이유와 함께 따로 둔다', async () => {
        commitsByReg.set('인사', [cm('인사-1', 1, '2025-01-01'), cm('인사-2', 2, '2026-12-01'), cm('인사-3', 3, '2027-03-01')]);
        commitsByReg.set('복무', [cm('복무-1', 1, '2027-01-01')]);
        commitsByReg.set('회계', [cm('회계-1', 1, '2024-05-01')]);
        failing.add('깨짐');
        const progress: number[] = [];
        const book = await loadBook(
            'org1',
            [reg('인사'), reg('복무'), reg('초안', { headCommitId: null }), reg('폐지', { abolition: { effective: '2026-06-01' } as RegulationMeta['abolition'] }), reg('깨짐'), reg('회계')],
            '2026-12-21',
            (d) => progress.push(d),
        );
        // 시행 예정(2027-03-01) 판이 아니라 오늘 시행 중인 판
        expect(book.parts.map((p) => [p.name, p.commit.id])).toEqual([
            ['인사규정', '인사-2'],
            ['회계규정', '회계-1'],
        ]);
        expect(book.parts[0]!.rows[0]!.body).toBe('인사-2 본문');
        expect(book.skipped).toEqual([
            { name: '복무규정', reason: '시행 중인 판 없음(시행일 전)' },
            { name: '초안규정', reason: '확정본 없음' },
            { name: '폐지규정', reason: '폐지됨' },
            { name: '깨짐규정', reason: '본문을 읽지 못함' },
        ]);
        expect(progress.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    });
});

describe('규정집 파일', () => {
    const book = {
        parts: [
            { regId: 'a', name: '인사규정', commit: cm('a1', 2, '2026-12-01') as CommitMeta, rows: [art('x', '조', '제1조', '목적', '인사 본문')] },
            { regId: 'b', name: '회계규정', commit: cm('b1', 1, '2024-05-01') as CommitMeta, rows: [art('y', '조', '제1조', '목적', '회계 본문')] },
        ],
        skipped: [{ name: '복무규정', reason: '확정본 없음' }],
    };

    it('표지에 기관명·기준일·목차(판·시행일)와 넣지 않은 규정을 적는다', () => {
        const c = bookCover('행복복지관', '2026-12-21', book);
        expect(c.title).toBe('행복복지관 규정집');
        expect(c.lines).toEqual(['2026-12-21 기준 현행 규정 2개']);
        expect(c.toc).toEqual(['1. 인사규정 (v2.0, 시행 2026-12-01)', '2. 회계규정 (v1.0, 시행 2024-05-01)']);
        expect(c.notes[0]).toContain('복무규정(확정본 없음)');
        expect(bookFileName('행복복지관', '2026-12-21')).toBe('행복복지관_규정집_2026-12-21');
    });

    it('HWPX — 규정마다 제목 문단이 새 쪽에서 시작한다', async () => {
        const blocks = await bookHwpxBlocks('행복복지관', '2026-12-21', book);
        const titles = blocks.filter((b) => b.kind === 'title');
        expect(titles.map((b) => (b.kind === 'title' ? [b.runs[0]!.text, !!b.pageBreak] : null))).toEqual([
            ['행복복지관 규정집', false],
            ['인사규정', true],
            ['회계규정', true],
        ]);
        let id = 0;
        expect(blockXml(titles[1]!, () => ++id)).toContain('pageBreak="1"');
        expect(blockXml(titles[0]!, () => ++id)).toContain('pageBreak="0"');
        const data = buildHwpx({ blocks, header: { orgName: '행복복지관', logo: null } });
        const section = strFromU8(unzipSync(data)['Contents/section0.xml']!);
        expect(section.match(/pageBreak="1"/g)).toHaveLength(2);
        expect(section).toContain('인사 본문');
        if (process.env.HWPX_OUT) writeFileSync(`${process.env.HWPX_OUT}/book.hwpx`, data);
        // 우리 가져오기로 다시 읽어도 표지·두 규정의 글이 순서대로 나온다(한컴오피스가 없는 PC에서의 최소 확인)
        const { readHwpx } = await import('../importHwpx');
        const text = readHwpx(data).text;
        expect(text.indexOf('행복복지관 규정집')).toBeLessThan(text.indexOf('인사 본문'));
        expect(text.indexOf('인사 본문')).toBeLessThan(text.indexOf('회계 본문'));
    });

    it('DOCX — 표지 구역 뒤에 규정마다 구역 하나', async () => {
        const blob = await buildBookDocx(bookCover('행복복지관', '2026-12-21', book), book.parts, { orgName: '행복복지관', logo: null });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const doc = strFromU8(unzipSync(bytes)['word/document.xml']!);
        expect(doc.match(/<w:sectPr/g)).toHaveLength(3);
        expect(doc).toContain('회계 본문');
        if (process.env.HWPX_OUT) writeFileSync(`${process.env.HWPX_OUT}/book.docx`, bytes);
    });
});
