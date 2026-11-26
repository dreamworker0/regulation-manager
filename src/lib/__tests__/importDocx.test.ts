// @vitest-environment jsdom
/**
 * DOCX 가져오기 (2026-11-14)
 *   - 우리 DOCX 내보내기로 만든 문서를 다시 읽어 표(병합 칸)가 그대로 돌아오는지
 *   - 워드 자동 번호(①·1.·가.)를 되살려 분석기가 항·호·목으로 나누는지, 삭제 추적분은 빼는지
 */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { buildRegulationDocx } from '../exportDocx';
import { readDocx, DocxReadError, formatNumber } from '../importDocx';
import { attachTables, parseRegulationText, parseRichNote, serializeRichNote, type RichTable } from '../../../shared/regulation';
import type { DisplayArticle } from '../../components/regulation/articleView';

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
            { text: '2만원', rowspan: 1, colspan: 1, header: false },
        ],
    ],
};
const art = (id: string, type: DisplayArticle['type'], number: string, title: string, body: string, note = ''): DisplayArticle => ({ id, order: 10, type, number, title, body, note, parent: '' });

describe('readDocx — 내보내기와 왕복', () => {
    it('본문 조문과 별표의 병합 칸 표를 다시 읽는다', async () => {
        const rows = [
            art('a1', '조', '제1조', '목적', '이 규정은 여비에 관한 사항을 정한다.'),
            art('b1', '별표', '별표1', '출장비 지급 기준', '', serializeRichNote({ version: 1, tables: [TABLE], plainNote: '', originalHistory: [] })),
        ];
        const commit = { id: 'C1', version: 'v1.0', effective: '2026-01-01', approved: '2026-01-01', mode: 'AMENDMENT', reason: '' };
        const { blob } = await buildRegulationDocx('여비규정', commit as never, rows);
        const r = readDocx(new Uint8Array(await blob.arrayBuffer()));
        expect(r.text).toContain('제1조(목적) 이 규정은 여비에 관한 사항을 정한다.');
        expect(r.text).toMatch(/별표1[^\n]*\n\[표 1\] \(3행×3열\)/);
        expect(r.tables).toEqual([TABLE]);
    });

    it('DOCX가 아니면 알아들을 수 있는 오류', () => {
        expect(() => readDocx(new Uint8Array([1, 2, 3]))).toThrow(DocxReadError);
    });
});

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const p = (text: string, numId?: number, ilvl = 0) =>
    `<w:p>${numId ? `<w:pPr><w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const docx = (body: string, numbering?: string) =>
    zipSync({
        'word/document.xml': strToU8(`<w:document ${W}><w:body>${body}</w:body></w:document>`),
        ...(numbering ? { 'word/numbering.xml': strToU8(`<w:numbering ${W}>${numbering}</w:numbering>`) } : {}),
    });
const NUMBERING =
    `<w:abstractNum w:abstractNumId="0">` +
    `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimalEnclosedCircle"/><w:lvlText w:val="%1"/></w:lvl>` +
    `<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%2."/></w:lvl>` +
    `<w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="ganada"/><w:lvlText w:val="%3."/></w:lvl>` +
    `</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>` +
    `<w:num w:numId="2"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`;

describe('readDocx — 워드 자동 번호', () => {
    it('항(①)·호(1.)·목(가.) 번호를 되살리고, 윗단계가 나오면 아랫단계는 처음부터', () => {
        const body =
            p('제1조(정의)') + p('이 규정에서 쓰는 말의 뜻은 다음과 같다.', 1, 0) + p('직원', 1, 1) + p('상근 직원', 1, 2) + p('단시간 직원', 1, 2) + p('기관', 1, 1) +
            p('그 밖의 말은 관계 법령에 따른다.', 1, 0) + p('호 다시 시작', 1, 1) +
            p('제2조(시행)') + p('다른 목록은 ①부터', 2, 0) +
            `<w:p><w:r><w:t>남은 글</w:t></w:r><w:del><w:r><w:delText>지운 글</w:delText></w:r></w:del><w:r><w:tab/><w:t>끝</w:t></w:r></w:p>`;
        const { text, tables } = readDocx(docx(body, NUMBERING));
        expect(tables).toEqual([]);
        expect(text.split('\n')).toEqual([
            '제1조(정의)',
            '① 이 규정에서 쓰는 말의 뜻은 다음과 같다.',
            '1. 직원',
            '가. 상근 직원',
            '나. 단시간 직원',
            '2. 기관',
            '② 그 밖의 말은 관계 법령에 따른다.',
            '1. 호 다시 시작',
            '제2조(시행)',
            '① 다른 목록은 ①부터',
            '남은 글\t끝',
        ]);
        const parsed = parseRegulationText(text, { preamble: 'keep' });
        expect(parsed.rows.filter((a) => a.parent).map((a) => `${a.type}:${a.number}`).slice(0, 7)).toEqual(['항:①', '호:1.', '목:가.', '목:나.', '호:2.', '항:②', '호:1.']);
    });

    it('번호 모양', () => {
        expect([formatNumber('decimalEnclosedCircle', 3), formatNumber('ganada', 2), formatNumber('upperRoman', 4), formatNumber('decimal', 7), formatNumber('bullet', 1)]).toEqual(['③', '나', 'IV', '7', '']);
    });

    it('표 자리 줄과 attachTables로 별표에 표가 붙는다(세로 병합 vMerge·가로 병합 gridSpan)', () => {
        const tc = (t: string, pr = '') => `<w:tc><w:tcPr>${pr}</w:tcPr>${p(t)}</w:tc>`;
        const tbl =
            `<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr>${tc('구분')}${tc('지급액', '<w:gridSpan w:val="2"/>')}</w:tr>` +
            `<w:tr>${tc('관내 출장', '<w:vMerge w:val="restart"/>')}${tc('4시간 미만')}${tc('1만원')}</w:tr>` +
            `<w:tr>${tc('', '<w:vMerge/>')}${tc('4시간 이상')}${tc('2만원')}</w:tr></w:tbl>`;
        const { text, tables } = readDocx(docx(p('제1조(목적) 목적') + p('[별표 1] 출장비') + tbl));
        const { rows, issues } = attachTables(parseRegulationText(text).rows, tables);
        expect(issues).toEqual([]);
        const note = parseRichNote(rows.find((a) => a.type === '별표')!.note);
        expect(note.ok && note.value.tables).toEqual([{ ...TABLE, rows: TABLE.rows.map((r, i) => r.map((c) => ({ ...c, text: i === 2 && c.text === '2만원' ? '2만원' : c.text }))) }]);
    });
});

// 2026-11-26 그림은 옮기지 않고 자리만 — 본문 그림은 "[그림 n]" 줄, 표 칸 안 그림은 뺀다
describe('readDocx — 그림 자리', () => {
    it('그림만 있는 문단·글 사이 그림은 [그림 n] 줄로, 칸 안 그림은 빠진다', () => {
        const body =
            p('제1조(조직) 조직은 다음과 같다.') +
            `<w:p><w:r><w:drawing><wp:inline/></w:drawing></w:r></w:p>` +
            `<w:p><w:r><w:t>앞 글</w:t></w:r><w:r><w:pict/></w:r><w:r><w:t>뒤 글</w:t></w:r></w:p>` +
            p('제2조(서식) 서식은 별지와 같다.') +
            `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>칸 글</w:t></w:r><w:r><w:drawing/></w:r></w:p></w:tc></w:tr></w:tbl>`;
        const { text, tables } = readDocx(docx(body.replace('<wp:inline/>', '')));
        expect(text.split('\n')).toEqual(['제1조(조직) 조직은 다음과 같다.', '[그림 1]', '앞 글', '[그림 2]', '뒤 글', '제2조(서식) 서식은 별지와 같다.', '[표 1] (1행×1열)']);
        expect(tables[0]!.rows[0]![0]!.text).toBe('칸 글');
    });

    it('그림(a:blip r:embed·v:imagedata r:id → 관계 파일 → word/media)의 바이트를 꺼낸다 — 바깥 연결·없는 관계는 null', () => {
        const JPG = new Uint8Array([0xff, 0xd8, 0xff, 9, 8, 7]);
        const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml"';
        const body =
            p('제1조(조직) 조직은 다음과 같다.') +
            `<w:p><w:r><w:drawing ${R}><a:graphic><a:graphicData><a:blip r:embed="rId5"/></a:graphicData></a:graphic></w:drawing></w:r></w:p>` +
            `<w:p><w:r><w:pict ${R}><v:shape><v:imagedata r:id="rId6"/></v:shape></w:pict></w:r></w:p>` +
            `<w:p><w:r><w:drawing ${R}><a:blip r:embed="rId7"/></w:drawing></w:r></w:p>` +
            `<w:p><w:r><w:drawing ${R}><a:blip r:embed="rId99"/></w:drawing></w:r></w:p>`;
        const rels =
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            '<Relationship Id="rId5" Type="image" Target="media/image1.jpeg"/>' +
            '<Relationship Id="rId6" Type="image" Target="media/image1.jpeg"/>' +
            '<Relationship Id="rId7" Type="image" Target="http://example.com/a.png" TargetMode="External"/>' +
            '</Relationships>';
        const bytes = zipSync({
            'word/document.xml': strToU8(`<w:document ${W}><w:body>${body}</w:body></w:document>`),
            'word/_rels/document.xml.rels': strToU8(rels),
            'word/media/image1.jpeg': JPG,
        });
        const r = readDocx(bytes);
        const jpg = { mime: 'image/jpeg', data: btoa(String.fromCharCode(...JPG)) };
        expect(r.text.split('\n').filter((l) => l.startsWith('[그림'))).toEqual(['[그림 1]', '[그림 2]', '[그림 3]', '[그림 4]']);
        expect(r.images).toEqual([jpg, jpg, null, null]);
    });
});
