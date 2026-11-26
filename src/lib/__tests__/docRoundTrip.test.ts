// @vitest-environment jsdom
/**
 * 대표 문서 왕복 검증 (2026-11-15) — 실제 규정에 가까운 문서를 HWPX·DOCX로 내보내고 다시 가져와 비교한다.
 *  대표 문서: 장·조·항·호·목, 긴 조문(2천 자 넘음), 가지 조문(제3조의2), 별표의 가로·세로 병합 표, 부칙, 기관 로고 머리말
 *  비교: 조문 종류·번호·제목·본문·상위 항목, 표 구조(병합·머리 칸)
 *  여러 쪽 신구조문대비표(바뀐 조문 40개)도 HWPX·DOCX로 만들어 모든 조문이 들어갔는지 본다.
 *
 * 한글·워드에서 직접 열어 보는 육안 검증용 파일이 필요하면:
 *   DOC_SAMPLE_OUT=<폴더> npx vitest run src/lib/__tests__/docRoundTrip.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildHwpx } from '../hwpx/build';
import { comparisonBlocks, logoFor, regulationBlocks } from '../exportHwpx';
import { buildComparisonDocx, buildRegulationDocx, type Branding } from '../exportDocx';
import { readHwpx } from '../importHwpx';
import { readDocx } from '../importDocx';
import { attachTables, compareArticles, parseRegulationText, parseRichNote, serializeRichNote, type Article, type RichTable } from '../../../shared/regulation';

const LOGO_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const BRANDING: Branding = { orgName: '행복종합사회복지관', logo: { dataUrl: LOGO_PNG, width: 120, height: 40 } };
const COMMIT = { id: 'C1', version: 'v2.3', effective: '2027-01-01', approved: '2026-12-15', mode: 'AMENDMENT' as const, reason: '근로기준법 개정 반영' };

/** 가로·세로 병합이 섞인 별표 표 */
const TABLE: RichTable = {
    caption: '',
    rows: [
        [
            { text: '구분', rowspan: 2, colspan: 1, header: true },
            { text: '지급 기준', rowspan: 1, colspan: 2, header: true },
        ],
        [
            { text: '관내', rowspan: 1, colspan: 1, header: true },
            { text: '관외', rowspan: 1, colspan: 1, header: true },
        ],
        [
            { text: '일비', rowspan: 1, colspan: 1, header: false },
            { text: '1만원', rowspan: 1, colspan: 1, header: false },
            { text: '2만5천원', rowspan: 3, colspan: 1, header: false },
        ],
        [
            { text: '식비', rowspan: 1, colspan: 1, header: false },
            { text: '8천원', rowspan: 1, colspan: 1, header: false },
        ],
        [
            { text: '교통비', rowspan: 1, colspan: 1, header: false },
            { text: '실비\n(영수증 첨부)', rowspan: 1, colspan: 1, header: false },
        ],
    ],
};

let order = 0;
const a = (id: string, type: Article['type'], number: string, title: string, body: string, parent = '', note = ''): Article => ({ id, order: (order += 10), type, number, title, body, note, parent });
const LONG = '직원은 업무 수행 중 알게 된 이용자의 개인정보와 기관의 내부 정보를 정당한 사유 없이 외부에 누설하거나 업무 외의 목적으로 이용하여서는 아니 된다. '.repeat(24).trim();

const REP: Article[] = [
    a('ch1', '장', '제1장', '총칙', ''),
    a('j1', '조', '제1조', '목적', '이 규정은 행복종합사회복지관 직원의 복무에 관한 사항을 정함을 목적으로 한다.', 'ch1'),
    a('j2', '조', '제2조', '근무시간', '', 'ch1'),
    a('h1', '항', '①', '', '직원의 근무시간은 휴게시간을 제외하고 1일 8시간, 1주 40시간으로 한다.', 'j2'),
    a('h2', '항', '②', '', '기관장은 다음 각 호의 경우 근무시간을 달리 정할 수 있다.', 'j2'),
    a('ho1', '호', '1.', '', '이용자 보호를 위하여 야간 근무가 필요한 경우', 'h2'),
    a('ho2', '호', '2.', '', '다음 각 목의 행사를 운영하는 경우', 'h2'),
    a('m1', '목', '가.', '', '지역 축제', 'ho2'),
    a('m2', '목', '나.', '', '후원 행사', 'ho2'),
    a('j3', '조', '제3조', '비밀 유지', LONG, 'ch1'),
    a('j3b', '조', '제3조의2', '유연근무', '직원은 기관장의 승인을 받아 출근 시각을 1시간 범위에서 조정할 수 있다.', 'ch1'),
    a('b1', '별표', '별표 1', '출장비 지급 기준', '', '', serializeRichNote({ version: 1, tables: [TABLE], plainNote: '', originalHistory: [] })),
    a('s1', '부칙', '부칙', '', '이 규정은 2027년 1월 1일부터 시행한다.'),
];

/** 비교용 모양 — id 대신 상위 항목의 번호로 */
function shape(rows: readonly Article[]) {
    const byId = new Map(rows.map((r) => [r.id, r]));
    return rows.map((r) => ({ type: r.type, number: r.number.replace(/\s+/g, ''), title: r.title, body: r.body.replace(/\s+/g, ' ').trim(), parent: r.parent ? byId.get(r.parent)?.number.replace(/\s+/g, '') ?? '?' : '' }));
}
function tablesOf(rows: readonly Article[]) {
    return rows.flatMap((r) => {
        const n = r.note ? parseRichNote(r.note) : null;
        return n && n.ok ? n.value.tables.map((t) => t.rows) : [];
    });
}
function roundTrip(read: { text: string; tables: RichTable[] }) {
    const parsed = parseRegulationText(read.text, { preamble: 'exclude' });
    const attached = attachTables(parsed.rows, read.tables);
    return { rows: attached.rows, issues: [...parsed.issues.filter((i) => i.level === 'error'), ...attached.issues] };
}

const out = process.env.DOC_SAMPLE_OUT;
const save = (name: string, bytes: Uint8Array) => {
    if (!out) return;
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, name), bytes);
};

describe('대표 문서 왕복 — 조문 번호·본문·표 구조가 그대로 돌아온다', () => {
    it('HWPX(기관 로고 머리말 포함)', () => {
        const bytes = buildHwpx({ blocks: regulationBlocks('복무규정', COMMIT, REP), header: { orgName: BRANDING.orgName, logo: logoFor(BRANDING) } });
        save('대표문서_복무규정.hwpx', bytes);
        const back = roundTrip(readHwpx(bytes));
        expect(back.issues).toEqual([]);
        expect(shape(back.rows)).toEqual(shape(REP));
        expect(tablesOf(back.rows)).toEqual([TABLE.rows]);
        expect(LONG.length).toBeGreaterThan(2000);
    });

    it('DOCX(기관 로고 머리말 포함)', async () => {
        const { blob } = await buildRegulationDocx('복무규정', COMMIT as never, REP, BRANDING);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        save('대표문서_복무규정.docx', bytes);
        const back = roundTrip(readDocx(bytes));
        expect(back.issues).toEqual([]);
        expect(shape(back.rows)).toEqual(shape(REP));
        expect(tablesOf(back.rows)).toEqual([TABLE.rows]);
    });
});

describe('여러 쪽 신구조문대비표 — 바뀐 조문 40개', () => {
    const before: Article[] = Array.from({ length: 40 }, (_, i) => a(`c${i}`, '조', `제${i + 1}조`, `조항${i + 1}`, `현행 내용 ${i + 1}. ${'근무 조건에 관한 세부 기준을 정한다. '.repeat(4)}`));
    const after = before.map((r, i) => ({ ...r, body: `개정 내용 ${i + 1}. ${'근무 조건에 관한 세부 기준을 새로 정한다. '.repeat(4)}` }));
    const groups = compareArticles(before, after).groups;
    const opts = { regulationName: '복무규정', baseLabel: 'v2.2', targetLabel: 'v2.3', reason: '근로기준법 개정 반영', warning: null, groups };

    /** 대비표는 하나의 표(머리줄 + 조문 40줄)로 다시 읽히고, 모든 조문의 현행·개정안이 칸에 들어 있다 */
    const expectAllRows = (r: { text: string; tables: RichTable[] }) => {
        expect(r.tables).toHaveLength(1);
        const rows = r.tables[0]!.rows;
        expect(rows).toHaveLength(41);
        expect(rows[0]!.map((c) => c.text)).toEqual(['현행', '개정안', '개정 내용 및 사유']);
        const cells = rows.map((row) => row.map((c) => c.text).join(' | ')).join('\n');
        for (let i = 1; i <= 40; i++) {
            expect(cells).toContain(`현행 내용 ${i}.`);
            expect(cells).toContain(`개정 내용 ${i}.`);
        }
    };

    it('바뀐 조문이 모두 묶인다', () => {
        expect(groups).toHaveLength(40);
    });

    it('HWPX(가로)에 40개 조문의 현행·개정안이 모두 들어간다', () => {
        const bytes = buildHwpx({ blocks: comparisonBlocks(opts), header: { orgName: BRANDING.orgName, logo: logoFor(BRANDING) }, landscape: true });
        save('대표문서_신구조문대비표.hwpx', bytes);
        const r = readHwpx(bytes);
        expectAllRows(r);
    });

    it('DOCX(가로)에 40개 조문의 현행·개정안이 모두 들어간다', async () => {
        const { blob } = await buildComparisonDocx({ ...opts, branding: BRANDING });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        save('대표문서_신구조문대비표.docx', bytes);
        const r = readDocx(bytes);
        expectAllRows(r);
    });
});

// 2026-11-26 비고 속 그림 — 내보낸 HWPX·DOCX를 다시 가져오면 같은 그림이 같은 조문 자리로 돌아온다
describe('그림 왕복', () => {
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const note = serializeRichNote({ version: 1, tables: [], plainNote: '', originalHistory: [], images: [{ mime: 'image/png', data: PNG, width: 1, height: 1, caption: '' }] });
    const rows = [
        { id: 'a1', order: 10, type: '조', number: '제1조', title: '목적', body: '목적을 정한다.', note: '', parent: '' },
        { id: 'a2', order: 20, type: '조', number: '제2조', title: '조직', body: '다음 그림과 같다.', note, parent: '' },
    ] as never[];
    const commit = { id: 'C1', version: 'v1.0', effective: '2026-01-01', approved: '2026-01-01', mode: 'AMENDMENT', reason: '' } as never;
    const check = (r: { text: string; images: ({ mime: string; data: string } | null)[] }) => {
        expect(r.images).toEqual([{ mime: 'image/png', data: PNG }]);
        const parsed = parseRegulationText(r.text, { preamble: 'exclude', images: r.images.map((g) => (g ? { mime: 'image/png' as const, data: g.data, width: 1, height: 1, caption: '' } : null)) });
        const n = parseRichNote(parsed.rows.find((a) => a.number === '제2조')!.note);
        expect(n.ok && n.value.images?.[0]!.data).toBe(PNG);
    };
    it('HWPX', () => check(readHwpx(buildHwpx({ blocks: regulationBlocks('직제규정', commit, rows) }))));
    it('DOCX', async () => {
        const { blob } = await buildRegulationDocx('직제규정', commit, rows);
        check(readDocx(new Uint8Array(await blob.arrayBuffer())));
    });
});
