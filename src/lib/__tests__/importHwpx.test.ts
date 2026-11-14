// @vitest-environment jsdom
/**
 * HWPX 가져오기 (2026-11-14) — 우리 HWPX 내보내기로 만든 문서를 다시 읽어 왕복이 맞는지 본다.
 *   - 본문 문단은 줄로, 표는 "[표 n]" 표시 줄 + 칸 구조(병합·머리 칸) 그대로
 *   - 머리말(기관명)처럼 본문 밖 글은 읽지 않는다
 *   - 분석기와 표 붙이기까지 이으면 별표 조문의 비고에 표가 들어간다
 */
import { describe, expect, it } from 'vitest';
import { buildHwpx, type Block } from '../hwpx/build';
import { readHwpx, HwpxReadError } from '../importHwpx';
import { attachTables, parseRegulationText, parseRichNote, serializeRichNote, type RichTable } from '../../../shared/regulation';
import { regulationBlocks } from '../exportHwpx';

const TABLE: RichTable = {
    caption: '',
    rows: [
        [
            { text: '구분', rowspan: 1, colspan: 1, header: true },
            { text: '지급액', rowspan: 1, colspan: 2, header: true },
        ],
        [
            { text: '관내 출장', rowspan: 2, colspan: 1, header: false },
            { text: '4시간 미만', rowspan: 1, colspan: 1, header: false },
            { text: '1만원', rowspan: 1, colspan: 1, header: false },
        ],
        [
            { text: '4시간 이상', rowspan: 1, colspan: 1, header: false },
            { text: '2만원\n(교통비 포함)', rowspan: 1, colspan: 1, header: false },
        ],
    ],
};

const text = (t: string, kind: 'body' | 'jo' | 'heading' = 'body'): Block => ({ kind, runs: [{ text: t, style: 'normal' }] });
const docBytes = () =>
    buildHwpx({
        header: { orgName: '행복복지관', logo: null },
        blocks: [
            text('제1조(목적) 이 규정은 여비에 관한 사항을 정한다.', 'jo'),
            text('제2조(출장비) 출장비는 별표 1과 같다.', 'jo'),
            text('[별표 1] 출장비 지급 기준', 'heading'),
            { kind: 'table', rows: TABLE.rows },
            text('비고: 실비로 정산한다.'),
        ],
    });

describe('readHwpx', () => {
    it('본문 문단은 줄로, 표는 표시 줄과 칸 구조로 읽고 머리말은 건너뛴다', () => {
        const r = readHwpx(docBytes());
        expect(r.text.split('\n')).toEqual([
            '제1조(목적) 이 규정은 여비에 관한 사항을 정한다.',
            '제2조(출장비) 출장비는 별표 1과 같다.',
            '[별표 1] 출장비 지급 기준',
            '[표 1] (3행×3열)',
            '비고: 실비로 정산한다.',
        ]);
        expect(r.text).not.toContain('행복복지관');
        expect(r.tables).toEqual([TABLE]);
    });

    it('우리 규정 HWPX 내보내기를 다시 읽으면 표 이름표([표 1 제목])는 빠지고 표 제목이 된다', () => {
        const note = serializeRichNote({ version: 1, plainNote: '', originalHistory: [], tables: [{ ...TABLE, caption: '출장비' }] });
        const commit = { version: 'v1.0', effective: '2026-11-01', approved: '2026-10-28', mode: 'BASELINE' as const, reason: '' };
        const rows = [
            { id: 'a1', order: 10, type: '조' as const, number: '제1조', title: '목적', body: '이 규정은 여비를 정한다.', note: '', parent: '' },
            { id: 'b1', order: 20, type: '별표' as const, number: '별표1', title: '출장비 지급 기준', body: '', note, parent: '' },
        ];
        const r = readHwpx(buildHwpx({ blocks: regulationBlocks('여비규정', commit, rows) }));
        expect(r.text).not.toMatch(/^\[표 1 출장비\]$/m);
        expect(r.text).toMatch(/^\[표 1\] \(3행×3열 · 출장비\)$/m);
        expect(r.tables).toEqual([{ ...TABLE, caption: '출장비' }]);
        const { issues } = attachTables(parseRegulationText(r.text, { preamble: 'exclude' }).rows, r.tables);
        expect(issues).toEqual([]);
    });

    it('HWPX가 아니면 알아들을 수 있는 오류', () => {
        expect(() => readHwpx(new Uint8Array([1, 2, 3]))).toThrow(HwpxReadError);
    });
});

describe('attachTables — 분석기와 이어서', () => {
    it('표시 줄이 들어간 별표 조문의 비고에 표를 붙이고 본문에서 표시 줄을 뺀다', () => {
        const { text: t, tables } = readHwpx(docBytes());
        const parsed = parseRegulationText(t);
        const { rows, issues } = attachTables(parsed.rows, tables);
        expect(issues).toEqual([]);
        const annex = rows.find((a) => a.type === '별표')!;
        expect(annex.number).toBe('별표1');
        expect(annex.body).toBe('비고: 실비로 정산한다.');
        const note = parseRichNote(annex.note);
        expect(note.ok && note.value.tables).toEqual([TABLE]);
    });

    it('없는 번호·쓰이지 않은 표·두 번 나온 표시는 알린다', () => {
        const parsed = parseRegulationText('제1조(목적) 목적\n[표 1] 설명\n[표 1]\n[표 3]');
        const { rows, issues } = attachTables(parsed.rows, [TABLE, TABLE]);
        expect(issues.map((i) => i.code)).toEqual(['TABLE_DUPLICATE', 'TABLE_UNKNOWN', 'TABLE_UNUSED']);
        expect(rows[0]!.body).toBe('목적\n[표 3]');
    });

    it('표가 없으면 그대로', () => {
        const parsed = parseRegulationText('제1조(목적) 목적');
        expect(attachTables(parsed.rows, [])).toEqual({ rows: parsed.rows, issues: [] });
    });
});
