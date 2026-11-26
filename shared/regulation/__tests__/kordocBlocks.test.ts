import { describe, expect, it } from 'vitest';
import { kordocItems, kordocTable, type KordocBlock } from '../kordocBlocks';
import { assembleImport, attachTables } from '../importTables';
import { parseRegulationText } from '../parser';
import { parseRichNote } from '../richNote';

// kordoc 표 격자 — 병합으로 가려지는 자리도 빈 칸으로 들어 있다(시험 HWP에서 확인한 모양)
const GRID: NonNullable<KordocBlock['table']> = {
    rows: 3,
    cols: 3,
    hasHeader: true,
    cells: [
        [
            { text: '구분', colSpan: 1, rowSpan: 1 },
            { text: '지급액', colSpan: 2, rowSpan: 1 },
            { text: '', colSpan: 1, rowSpan: 1 },
        ],
        [
            { text: '관내 출장', colSpan: 1, rowSpan: 2 },
            { text: '4시간 미만', colSpan: 1, rowSpan: 1 },
            { text: '1만원\\$', colSpan: 1, rowSpan: 1 },
        ],
        [
            { text: '', colSpan: 1, rowSpan: 1 },
            { text: '4시간 이상', colSpan: 1, rowSpan: 1 },
            { text: '2만원', colSpan: 1, rowSpan: 1 },
        ],
    ],
};

describe('kordocTable', () => {
    it('병합으로 가려진 빈 칸은 빼고, 머리 칸 표시가 없으면 첫 줄을 머리줄로, \\$는 $로', () => {
        expect(kordocTable(GRID)).toEqual({
            caption: '',
            rows: [
                [
                    { text: '구분', rowspan: 1, colspan: 1, header: true },
                    { text: '지급액', rowspan: 1, colspan: 2, header: true },
                ],
                [
                    { text: '관내 출장', rowspan: 2, colspan: 1, header: false },
                    { text: '4시간 미만', rowspan: 1, colspan: 1, header: false },
                    { text: '1만원$', rowspan: 1, colspan: 1, header: false },
                ],
                [
                    { text: '4시간 이상', rowspan: 1, colspan: 1, header: false },
                    { text: '2만원', rowspan: 1, colspan: 1, header: false },
                ],
            ],
        });
    });
});

describe('kordocItems → assembleImport → 분석·표 붙이기', () => {
    it('문단·제목·목록은 줄로, 구분선은 빼고, 그림은 자리 줄로, 표는 별표에 붙는다', () => {
        const blocks: KordocBlock[] = [
            { type: 'heading', text: '여비규정' },
            { type: 'paragraph', text: '제1조(목적) 이 규정은 여비에 관한 사항을 정한다.' },
            { type: 'list', children: [{ type: 'paragraph', text: '제2조(정의) 출장이란 근무지 밖 업무를 말한다.' }] },
            { type: 'image' },
            { type: 'separator' },
            { type: 'paragraph', text: '[별표 1] 출장비 지급 기준' },
            { type: 'paragraph', text: '[표 1 출장비]' },
            { type: 'table', table: GRID },
        ];
        const { text, tables } = assembleImport(kordocItems(blocks));
        expect(text.split('\n')).toEqual([
            '여비규정',
            '제1조(목적) 이 규정은 여비에 관한 사항을 정한다.',
            '제2조(정의) 출장이란 근무지 밖 업무를 말한다.',
            '[그림 1]', // 2026-11-26 그림은 옮기지 않고 자리만
            '[별표 1] 출장비 지급 기준',
            '[표 1] (3행×3열 · 출장비)',
        ]);
        const parsed = parseRegulationText(text, { preamble: 'exclude' });
        // 그림 자리 줄은 본문에 들어가지 않고 줄 번호와 함께 알린다
        expect(parsed.issues.filter((i) => i.code === 'IMAGE_NOT_IMPORTED').map((i) => i.line)).toEqual([4]);
        expect(parsed.rows.some((a) => a.body.includes('[그림'))).toBe(false);
        const { rows, issues } = attachTables(parsed.rows, tables);
        expect(issues).toEqual([]);
        const note = parseRichNote(rows.find((a) => a.type === '별표')!.note);
        expect(note.ok && note.value.tables[0]!.caption).toBe('출장비');
    });
});
