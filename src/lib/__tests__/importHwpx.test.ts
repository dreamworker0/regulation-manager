// @vitest-environment jsdom
/**
 * HWPX 가져오기 (2026-11-14) — 우리 HWPX 내보내기로 만든 문서를 다시 읽어 왕복이 맞는지 본다.
 *   - 본문 문단은 줄로, 표는 "[표 n]" 표시 줄 + 칸 구조(병합·머리 칸) 그대로
 *   - 머리말(기관명)처럼 본문 밖 글은 읽지 않는다
 *   - 분석기와 표 붙이기까지 이으면 별표 조문의 비고에 표가 들어간다
 */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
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

// 2026-11-26 그림은 옮기지 않고 자리만 — 본문의 그림은 "[그림 n]" 줄, 표 칸 안 그림은 뺀다
describe('readHwpx — 그림 자리', () => {
    const HP = 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section"';
    const run = (inner: string) => `<hp:p><hp:run>${inner}</hp:run></hp:p>`;
    const sec = (body: string) => zipSync({ 'Contents/section0.xml': strToU8(`<hs:sec ${HP}>${body}</hs:sec>`) });

    it('문단 속 그림·OLE 개체는 그 자리에 [그림 n] 줄, 칸 안 그림은 빠진다 — 분석하면 줄 번호와 함께 경고', () => {
        const body =
            run('<hp:t>제1조(조직) 조직은 다음 그림과 같다.</hp:t>') +
            run('<hp:pic id="1"/>') +
            run('<hp:t>앞 글</hp:t><hp:ole id="2"/><hp:t>뒤 글</hp:t>') +
            run('<hp:tbl rowCnt="1" colCnt="1"><hp:tr><hp:tc><hp:subList><hp:p><hp:run><hp:t>칸 글</hp:t><hp:pic id="3"/></hp:run></hp:p></hp:subList></hp:tc></hp:tr></hp:tbl>');
        const { text: t, tables } = readHwpx(sec(body));
        expect(t.split('\n')).toEqual(['제1조(조직) 조직은 다음 그림과 같다.', '[그림 1]', '앞 글', '[그림 2]', '뒤 글', '[표 1] (1행×1열)']);
        expect(tables[0]!.rows[0]![0]!.text).toBe('칸 글');
        const parsed = parseRegulationText(t, { tables });
        expect(parsed.issues.filter((i) => i.code === 'IMAGE_NOT_IMPORTED').map((i) => i.line)).toEqual([2, 4]);
        expect(parsed.rows[0]!.body).toBe('조직은 다음 그림과 같다.\n앞 글\n뒤 글');
    });

    it('그림(hp:pic → hc:img binaryItemIDRef → content.hpf → BinData)의 바이트를 꺼낸다 — OLE·없는 파일·EMF는 null', () => {
        const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
        const body =
            run('<hp:t>제1조(조직) 조직은 다음과 같다.</hp:t>') +
            run('<hp:pic id="1"><hc:img xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" binaryItemIDRef="image1"/></hp:pic>') +
            run('<hp:ole id="2"/>') +
            run('<hp:pic id="3"><hc:img xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" binaryItemIDRef="image9"/></hp:pic>') +
            run('<hp:pic id="4"><hc:img xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" binaryItemIDRef="image2"/></hp:pic>');
        const hpf =
            '<opf:package xmlns:opf="http://www.idpf.org/2007/opf/"><opf:manifest>' +
            '<opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/>' +
            '<opf:item id="image1" href="BinData/image1.png" media-type="image/png"/>' +
            '<opf:item id="image2" href="BinData/image2.emf" media-type="image/emf"/>' +
            '</opf:manifest><opf:spine><opf:itemref idref="section0"/></opf:spine></opf:package>';
        const bytes = zipSync({
            'Contents/section0.xml': strToU8(`<hs:sec ${HP}>${body}</hs:sec>`),
            'Contents/content.hpf': strToU8(hpf),
            'BinData/image1.png': PNG,
            'BinData/image2.emf': new Uint8Array([1, 2, 3]),
        });
        const r = readHwpx(bytes);
        expect(r.text.split('\n').filter((l) => l.startsWith('[그림'))).toEqual(['[그림 1]', '[그림 2]', '[그림 3]', '[그림 4]']);
        expect(r.images).toEqual([{ mime: 'image/png', data: btoa(String.fromCharCode(...PNG)) }, null, null, null]);
    });
});
