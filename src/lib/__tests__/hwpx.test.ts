/**
 * HWPX 출력 — 묶음 구조·본문 문단·머리말(로고·기관명)
 * 실제로 한글에서 열리는지는 HWPX_OUT 환경변수로 파일을 남겨 한컴오피스로 확인한다(자동 테스트 밖).
 */
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeFileSync } from 'node:fs';
import { blockXml, buildHwpx, CHAR, PARA, BORDER, TEXT_WIDTH, TEXT_WIDTH_LANDSCAPE, columnWidths, layoutTable, xmlText, type Block, type TextBlock } from '../hwpx/build';
import { comparisonBlocks, regulationBlocks } from '../exportHwpx';
import type { DisplayArticle } from '../../components/regulation/articleView';
import { serializeRichNote } from '../../../shared/regulation';

const art = (id: string, type: string, number: string, title: string, body: string, extra: Partial<DisplayArticle> = {}): DisplayArticle =>
    ({ id, order: 0, type, number, title, body, note: '', parent: '', ...extra }) as DisplayArticle;

const rows = [
    art('c1', '장', '제1장', '총칙', ''),
    art('a1', '조', '제1조', '목적', '이 규정은 <복무> & 근태에 관한 사항을 정한다.', { inlineHistory: '<개정 2026.11.1>' }),
    art('a2', '조', '제2조', '휴가', ''),
    art('h1', '항', '①', '', '연차휴가는 15일로 한다.\n다만, 첫해는 예외로 한다.'),
    art('o1', '호', '1.', '', '병가'),
];
const commit = { version: 'v1.0', effective: '2026-11-01', approved: '2026-10-28', mode: 'BASELINE' as const, reason: '현행 규정 등록' };
// 1x1 투명 PNG
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

describe('regulationBlocks', () => {
    // 이 조문들에는 별지 표가 없어 모두 글 블록이다
    const blocks = regulationBlocks('복무규정', commit, rows) as TextBlock[];

    it('별지 표는 칸 합치기·머리 칸을 살린 한글 표 블록이 된다', () => {
        const note = serializeRichNote({
            version: 1,
            plainNote: '',
            originalHistory: [],
            tables: [{ caption: '수당', rows: [[{ text: '구분', rowspan: 1, colspan: 2, header: true }], [{ text: '가', rowspan: 1, colspan: 1, header: false }, { text: '나', rowspan: 1, colspan: 1, header: false }]] }],
        });
        const withTable = regulationBlocks('복무규정', commit, [art('a9', '조', '제9조', '수당', '수당은 별표와 같다.', { note })]);
        const table = withTable.find((b) => b.kind === 'table');
        expect(table).toMatchObject({ kind: 'table', repeatHeader: true });
        expect(table && table.kind === 'table' && table.rows[0]?.[0]).toMatchObject({ text: '구분', colspan: 2, header: true });
    });

    it('제목·버전·사유 다음에 조문이 온다', () => {
        expect(blocks.slice(0, 3).map((b) => b.kind)).toEqual(['title', 'meta', 'body']);
        expect(blocks[1]?.runs[0]?.text).toBe('v1.0 | 시행 2026-11-01 | 승인 2026-10-28');
        expect(blocks[2]?.runs[0]?.text).toBe('기준본 이관 사유: 현행 규정 등록');
    });

    it('장은 큰 굵은 글씨, 조 머리는 굵게, 항·호는 들여쓰고, 연혁은 파란 글씨', () => {
        const jo = blocks.find((b) => b.runs[0]?.text.startsWith('제1조'))!;
        expect(jo.kind).toBe('jo');
        expect(jo.runs.map((r) => r.style)).toEqual(['bold', 'normal', 'history']);
        expect(blocks.find((b) => b.runs[0]?.text.startsWith('제1장'))?.runs[0]?.style).toBe('heading');
        expect(blocks.find((b) => b.runs[0]?.text.startsWith('①'))?.kind).toBe('hang');
        expect(blocks.find((b) => b.runs[0]?.text.startsWith('1.'))?.kind).toBe('ho');
    });
});

describe('HWPX 묶음', () => {
    it('mimetype이 맨 앞이고 압축하지 않으며, 필수 파일이 모두 있다', () => {
        const zip = buildHwpx({ blocks: [{ kind: 'body', runs: [{ text: '본문', style: 'normal' }] }] });
        // ZIP 첫 항목: 로컬 헤더(30바이트) 뒤 파일명 'mimetype', 압축 방식 0(저장)
        expect(strFromU8(zip.slice(30, 38))).toBe('mimetype');
        expect(zip[8]).toBe(0);
        const files = unzipSync(zip);
        expect(Object.keys(files)).toEqual(expect.arrayContaining(['mimetype', 'version.xml', 'Contents/header.xml', 'Contents/section0.xml', 'Contents/content.hpf', 'META-INF/container.xml', 'settings.xml']));
        expect(strFromU8(files.mimetype!)).toBe('application/hwp+zip');
        const sec = strFromU8(files['Contents/section0.xml']!);
        expect(sec).toContain('<hp:secPr');
        expect(sec).not.toContain('<!--HEADER-->');
        expect(sec.endsWith('</hs:sec>')).toBe(true);
    });

    it('로고가 있으면 머리말에 그림과 기관명을 넣고 BinData·목록에 등록한다', () => {
        const files = unzipSync(buildHwpx({ blocks: [], header: { orgName: '테스트복지관', logo: { bytes: PNG, type: 'png', width: 96, height: 32 } } }));
        const sec = strFromU8(files['Contents/section0.xml']!);
        expect(sec).toContain('<hp:header');
        expect(sec).toContain('binaryItemIDRef="BIN0001"');
        expect(sec).toContain('<hp:sz width="7200" height="2400"');
        expect(sec).toContain('테스트복지관');
        expect(files['BinData/BIN0001.png']).toEqual(PNG);
        expect(strFromU8(files['Contents/content.hpf']!)).toContain('href="BinData/BIN0001.png" media-type="image/png"');
    });

    it('기관명이 없으면 머리말·그림을 넣지 않는다', () => {
        const files = unzipSync(buildHwpx({ blocks: [], header: { orgName: '', logo: { bytes: PNG, type: 'png', width: 10, height: 10 } } }));
        expect(strFromU8(files['Contents/section0.xml']!)).not.toContain('<hp:header');
        expect(Object.keys(files).some((k) => k.startsWith('BinData/'))).toBe(false);
    });

    it('특수문자를 바꾸고 제어 문자를 지우며, 줄바꿈은 같은 모양의 문단으로 나눈다', () => {
        expect(xmlText('a<b>&c\u0001')).toBe('a&lt;b&gt;&amp;c');
        let id = 1;
        const xml = blockXml({ kind: 'hang', runs: [{ text: '첫 줄\n둘째 줄', style: 'normal' }] }, () => id++);
        expect(xml.match(/<hp:p /g)).toHaveLength(2);
        expect(xml.match(new RegExp(`paraPrIDRef="${PARA.hang}"`, 'g'))).toHaveLength(2);
        expect(xml).toContain(`charPrIDRef="${CHAR.normal}"><hp:t>둘째 줄</hp:t>`);
        expect(blockXml({ kind: 'body', runs: [] }, () => 99)).toContain('<hp:t/>');
    });

    it('검증용 파일 남기기 (HWPX_OUT이 있을 때만)', () => {
        const out = process.env.HWPX_OUT;
        if (!out) return;
        const blocks: Block[] = regulationBlocks('복무규정', commit, rows);
        writeFileSync(`${out}/plain.hwpx`, buildHwpx({ blocks }));
        writeFileSync(`${out}/logo.hwpx`, buildHwpx({ blocks, header: { orgName: '테스트복지관', logo: { bytes: PNG, type: 'png', width: 96, height: 32 } } }));
        // 별지 표: 머리줄(가로 합치기) + 세로 합치기
        writeFileSync(
            `${out}/table.hwpx`,
            buildHwpx({
                blocks: [
                    { kind: 'title', runs: [{ text: '별표 1 수당 지급 기준', style: 'title' }] },
                    {
                        kind: 'table',
                        repeatHeader: true,
                        rows: [
                            [{ text: '구분', header: true, rowspan: 2 }, { text: '지급액', header: true, colspan: 2 }],
                            [{ text: '정규직', header: true }, { text: '계약직', header: true }],
                            [{ text: '가족수당' }, { text: '배우자 4만원\n자녀 2만원' }, { text: '같음' }],
                            [{ text: '식대' }, { text: '20만원', colspan: 2 }],
                        ],
                    },
                ],
            }),
        );
        // 신구조문대비표 (가로 쪽)
        writeFileSync(
            `${out}/compare.hwpx`,
            buildHwpx({
                landscape: true,
                header: { orgName: '테스트복지관', logo: null },
                blocks: comparisonBlocks({
                    regulationName: '복무규정',
                    baseLabel: 'v1.0 (시행 2026-11-01)',
                    targetLabel: '작업 초안',
                    reason: '휴가 일수 조정',
                    warning: null,
                    groups: [
                        {
                            rootId: 'a2',
                            label: '제2조(휴가)',
                            before: [{ text: '제2조(휴가)', indent: 0, articleId: 'a2', changed: false }, { text: '① 연차휴가는 15일로 한다.', indent: 1, articleId: 'h1', changed: true }],
                            after: [{ text: '제2조(휴가)', indent: 0, articleId: 'a2', changed: false }, { text: '① 연차휴가는 20일로 한다.', indent: 1, articleId: 'h1', changed: true }],
                            changes: [],
                            summary: '수정: ①(본문)',
                        },
                    ],
                }),
            }),
        );
    });
});

describe('한글 표', () => {
    const rows = [
        [{ text: '구분', header: true, rowspan: 2 }, { text: '지급액', header: true, colspan: 2 }],
        [{ text: '정규직', header: true }, { text: '계약직', header: true }],
        [{ text: '식대' }, { text: '20만원', colspan: 2 }],
    ];

    it('칸 합치기로 가려지는 자리를 건너뛰며 열 번호를 매긴다', () => {
        const { cells, colCount, rowCount } = layoutTable(rows);
        expect([colCount, rowCount]).toEqual([3, 3]);
        expect(cells.map((c) => `${c.row}:${c.col}:${c.rowspan}x${c.colspan}`)).toEqual(['0:0:2x1', '0:1:1x2', '1:1:1x1', '1:2:1x1', '2:0:1x1', '2:1:1x2']);
    });

    it('표 끝을 넘는 세로 합치기는 남은 줄 수로 줄인다', () => {
        expect(layoutTable([[{ text: 'a', rowspan: 5 }]]).cells[0]?.rowspan).toBe(1);
    });

    it('열 너비는 비율대로 나누고 합이 본문 너비와 정확히 같다', () => {
        const w = columnWidths(3, [38, 38, 24], TEXT_WIDTH_LANDSCAPE);
        expect(w.reduce((a, b) => a + b, 0)).toBe(TEXT_WIDTH_LANDSCAPE);
        expect(w[0]).toBe(w[1]);
        expect(columnWidths(3).reduce((a, b) => a + b, 0)).toBe(TEXT_WIDTH);
    });

    it('합친 칸에 cellSpan과 합친 너비를 적고, 머리 칸은 음영 테두리·머리줄 반복', () => {
        let id = 1;
        const xml = blockXml({ kind: 'table', rows, repeatHeader: true }, () => id++);
        expect(xml).toContain('rowCnt="3" colCnt="3"');
        expect(xml).toContain('repeatHeader="1"');
        expect(xml).toContain('<hp:cellAddr colAddr="1" rowAddr="0"/><hp:cellSpan colSpan="2" rowSpan="1"/>');
        expect(xml).toContain(`header="1" hasMargin="0" protect="0" editable="0" dirty="1" borderFillIDRef="${BORDER.tableHead}"`);
        expect(xml.match(/<hp:tc /g)).toHaveLength(6);
        expect(xml).toContain(`paraPrIDRef="${PARA.cellHead}"`);
    });

    it('신구조문대비표는 가로 쪽이고, 표가 가로 본문 너비를 쓴다', () => {
        const blocks = comparisonBlocks({ regulationName: '복무규정', baseLabel: 'v1', targetLabel: '초안', reason: '', warning: '시행일이 지난 개정입니다', groups: [] });
        const files = unzipSync(buildHwpx({ blocks, landscape: true }));
        const sec = strFromU8(files['Contents/section0.xml']!);
        expect(sec).toContain('landscape="NARROWLY"');
        expect(sec).toContain(`<hp:sz width="${TEXT_WIDTH_LANDSCAPE}"`);
        expect(sec).toContain('※ 시행일이 지난 개정입니다');
        expect(sec).toContain('개정 내용 및 사유');
    });
});

// 2026-11-26 비고 속 그림 — 본문 그림 블록으로, BinData·차례(content.hpf)·hc:img 번호가 이어진다(한컴오피스로 열기·PDF 확인함)
describe('HWPX 본문 그림', () => {
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const commit = { id: 'C1', version: 'v1.0', effective: '2026-01-01', approved: '2026-01-01', mode: 'AMENDMENT', reason: '' } as never;
    const note = (w: number, h: number) => serializeRichNote({ version: 1, tables: [], plainNote: '', originalHistory: [], images: [{ mime: 'image/png', data: PNG, width: w, height: h, caption: '조직도' }] });
    const row = (n: string): DisplayArticle => ({ id: 'a', order: 10, type: '조', number: '제2조', title: '조직', body: '다음 그림과 같다.', note: n, parent: '' });

    it('그림은 본문 폭 안으로 줄이고 작은 그림은 키우지 않으며, 설명은 그 아래 줄', () => {
        const big = regulationBlocks('직제규정', commit, [row(note(2000, 1000))]);
        const img = big.find((b) => b.kind === 'image');
        expect(img && img.kind === 'image' && [img.image.width, img.image.height]).toEqual([566, 283]);
        expect(big[big.indexOf(img!) + 1]).toMatchObject({ kind: 'body', runs: [{ text: '조직도' }] });
        const small = regulationBlocks('직제규정', commit, [row(note(200, 100))]).find((b) => b.kind === 'image');
        expect(small && small.kind === 'image' && [small.image.width, small.image.height]).toEqual([200, 100]);
    });

    it('로고(BIN0001) 다음 번호로 BinData·차례·hc:img가 맞물린다', () => {
        const blocks = regulationBlocks('직제규정', commit, [row(note(200, 100))]);
        const files = unzipSync(buildHwpx({ header: { orgName: '복지관', logo: { bytes: new Uint8Array([1]), type: 'png', width: 10, height: 10 } }, blocks }));
        expect(Object.keys(files).filter((k) => k.startsWith('BinData/')).sort()).toEqual(['BinData/BIN0001.png', 'BinData/BIN0002.png']);
        const hpf = strFromU8(files['Contents/content.hpf']!);
        expect(hpf).toContain('<opf:item id="BIN0002" href="BinData/BIN0002.png" media-type="image/png" isEmbeded="1"/>');
        const sec = strFromU8(files['Contents/section0.xml']!);
        expect(sec).toContain('binaryItemIDRef="BIN0002"');
        expect(sec.match(/<hp:pic /g)).toHaveLength(2);
    });
});
