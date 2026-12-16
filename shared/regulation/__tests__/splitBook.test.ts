import { describe, expect, it } from 'vitest';
import { splitRegulationBook } from '../splitBook';
import { parseRegulationText } from '../parser';
import type { RichTable } from '../richNote';

const table = (caption: string): RichTable => ({ caption, rows: [[{ text: caption, rowspan: 1, colspan: 1, header: false }]] });

const BOOK = [
    '운영규정',
    '제정 2010. 3. 1.',
    '제1장 총칙',
    '제1조(목적) 이 규정은 운영에 관한 사항을 정한다.',
    '제2조(적용) 이 규정은 직원에게 적용한다.',
    '부칙',
    '1. (시행일) 이 규정은 2024년 1월 1일부터 시행한다.',
    '부칙 <2023. 5. 1.>',
    '제1조(시행일) 이 규정은 공포한 날부터 시행한다.',
    '제2조(경과조치) 종전 규정에 따른다.',
    '',
    '인사규정',
    '제1조(목적) 이 규정은 인사에 관한 사항을 정한다.',
    '[표 1] (1행×1열)',
    '부칙',
    '이 규정은 2020년 1월 1일부터 시행한다.',
    '복무규정',
    '전부개정 2022. 1. 1.',
    '제1장 총칙',
    '제1조(목적) 복무에 관한 사항을 정한다.',
    '[표 2] (1행×1열)',
].join('\n');

describe('규정집 나누기 (2026-11-26)', () => {
    it('부칙 뒤 제목 줄 + 제1장·제1조에서 나눈다 — 개정 부칙·부칙의 제1조는 경계가 아니다', () => {
        const parts = splitRegulationBook(BOOK, [table('가'), table('나')]);
        expect(parts.map((p) => [p.name, p.startLine, p.endLine])).toEqual([
            ['운영규정', 1, 10],
            ['인사규정', 12, 16],
            ['복무규정', 17, 21],
        ]);
    });

    it('제목 줄은 본문에서 빼고, 표 표시 줄은 규정 안에서 1부터 다시 매긴다', () => {
        const parts = splitRegulationBook(BOOK, [table('가'), table('나')]);
        const third = parts[2]!;
        expect(third.body.startsWith('전부개정 2022. 1. 1.')).toBe(true);
        expect(third.text).toContain('[표 1] (1행×1열)');
        expect(third.tables.map((t) => t.caption)).toEqual(['나']);
        expect(parts[1]!.tables.map((t) => t.caption)).toEqual(['가']);
        expect(parts[0]!.tables).toEqual([]);
        // 나눈 원문은 그대로 분석된다(표도 붙는다)
        const r = parseRegulationText(parts[1]!.body, { tables: parts[1]!.tables });
        expect(r.ok).toBe(true);
        expect(r.rows.find((a) => a.type === '조')!.note).toContain('가');
    });

    it('부칙 본문 문장은 앞 규정에 남는다', () => {
        const parts = splitRegulationBook(BOOK);
        expect(parts[1]!.text).toContain('이 규정은 2020년 1월 1일부터 시행한다.');
        expect(parts[2]!.text).not.toContain('2020년 1월 1일');
    });

    it('규정 하나뿐이면 하나만 — 장마다 제1조로 다시 매겨도 부칙 전에는 나누지 않는다', () => {
        const one = '복무규정\n제1장 총칙\n제1조(목적) 목적\n제2장 근무\n세부 사항\n제1조(근무) 근무';
        const parts = splitRegulationBook(one);
        expect(parts).toHaveLength(1);
        expect(parts[0]!.name).toBe('복무규정');
    });

    it('제목 없는 첫 규정은 이름이 비고, 별표 칸 글보다 ‘…규정’ 줄을 이름으로 고른다', () => {
        const text = ['제1조(목적) 목적', '부칙', '이 규정은 공포한 날부터 시행한다.', '별표 1 수당', '구분', '금액', '회계규정', '제1조(목적) 회계'].join('\n');
        const parts = splitRegulationBook(text);
        expect(parts.map((p) => p.name)).toEqual(['', '회계규정']);
        expect(parts[0]!.text).toContain('금액');
        expect(parts[1]!.startLine).toBe(7);
    });

    it('부칙 뒤라도 제목 줄 없이 문장만 있으면 나누지 않는다', () => {
        const text = '제1조(목적) 목적\n부칙\n이 규정은 시행한다.\n제1조(시행일) 공포한 날부터 시행한다.';
        expect(splitRegulationBook(text)).toHaveLength(1);
    });
});

// 2026-12-03 실제 규정집(사회복지관, 규정 10개) — 맨 앞 목차가 있고, 부칙이 하나뿐이며(그것도 "* 부 칙 *"),
// 제목은 글자마다 띄어 쓰고, 제목마다 법인·기관 이름 두 줄이 되풀이되고, 조 없는 "1. 목적" 지침이 섞여 있었다
const HEAD = ['사회복지법인 가온재단', '가온구립 가온복지관'];
const REAL_BOOK = [
    '규  정  집',
    '[그림 1]',
    '목 차 Contents',
    '01. 운영규정 ............................ 1',
    '02. 취업규칙 ............................ 20',
    '03. 영상정보처리기기운영 관리지침 ........ 40',
    '04. 고충처리지침 ........................ 50',
    '운 영 규 정',
    ...HEAD,
    '<목  차>',
    '제 1 장  총  칙\t2',
    '제 2 장  운영위원회\t3',
    '제 1 장  총  칙',
    '제 1 조【목적】이 규정은 운영에 관한 사항을 정한다.',
    '제 2 장  운영위원회',
    '제 2 조【설치】위원회를 둔다.',
    '*   부       칙   *',
    '제1조(시행일) 이 규정은 의결한 날부터 시행한다.',
    '취 업 규 칙',
    ...HEAD,
    '제 1 장  총   칙',
    '제 1 조(목 적)',
    '1. 이 규칙은 근로조건을 정한다.',
    '제 2 조(시행일)',
    '1. (시행일) 이 규칙은 2012년 1월 1일부터 시행한다.',
    '영상정보처리기기',
    '운영관리지침',
    ...HEAD,
    '1. 설치 목적',
    '① 시설 안전을 위하여 설치한다.',
    '고충처리지침',
    ...HEAD,
    '1. 목적',
    '고충을 처리한다.',
].join('\n');

describe('규정집 나누기 — 실제 규정집 모양 (2026-12-03)', () => {
    it('맨 앞 목차 이름으로 나누고(두 줄 제목·조 없는 지침 포함), 표지·목차는 뺀다', () => {
        const parts = splitRegulationBook(REAL_BOOK, [], [null]);
        expect(parts.map((p) => p.name)).toEqual(['운영규정', '취업규칙', '영상정보처리기기 운영관리지침', '고충처리지침']);
        expect(parts[0]!.startLine).toBe(8);
        expect(parts[0]!.images).toEqual([]); // 표지 그림은 어느 규정에도 붙지 않는다
        expect(parts[2]!.body.startsWith('사회복지법인 가온재단')).toBe(true); // 두 줄 제목은 둘 다 본문에서 뺀다
    });

    it('나눈 운영규정은 목차 줄이 장이 되지 않고, 꾸민 부칙을 부칙으로 읽는다', () => {
        const r = parseRegulationText(splitRegulationBook(REAL_BOOK)[0]!.body, { preamble: 'exclude' });
        expect(r.ok).toBe(true);
        expect(r.rows.map((a) => a.type)).toEqual(['장', '조', '장', '조', '부칙', '조']);
    });

    it('목차가 없어도 부칙 없이 끝난 규정 뒤 — 되풀이되는 머리글이나 ‘…규정’ 제목이 있으면 제1장·제1조에서 나눈다', () => {
        const noToc = REAL_BOOK.split('\n').filter((l) => !/\.{4,}/.test(l)).join('\n');
        expect(splitRegulationBook(noToc).map((p) => p.name)).toEqual(['운영규정', '취업규칙']); // 조 없는 지침은 목차 없이는 못 찾는다
        const plain = ['인사규정', '제1조(목적) 인사', '제2조(시행일) 공포한 날부터 시행한다.', '복무규정', '제1조(목적) 복무'].join('\n');
        expect(splitRegulationBook(plain).map((p) => p.name)).toEqual(['인사규정', '복무규정']);
        // 제목 괄호 없는 제1조도
        const bare = ['인사규정', '제1조(목적) 인사', '개인정보보호지침', '제 1 조 개인정보의 처리 목적', '처리한다.'].join('\n');
        expect(splitRegulationBook(bare).map((p) => p.name)).toEqual(['인사규정', '개인정보보호지침']);
    });

    it('부칙 없이 제1조가 다시 나와도, 제목이 규정 이름 같지 않고 머리글도 없으면 나누지 않는다', () => {
        const text = ['인사규정', '제1조(목적) 인사', '제2조(임용) 임용한다.', '세부 사항', '제1조(채용) 채용한다.'].join('\n');
        expect(splitRegulationBook(text)).toHaveLength(1);
    });

    // 2026-12-16 실제 규정집(노원1복지관) — 제목 줄 밑 "2022. 8. 26. 개정"을 호로 보아 제목을 놓치고 앞 규정에 합쳤다(10개 → 8개)
    it('제목 줄 밑에 연도로 시작하는 개정 날짜 줄이 있어도 그 제목에서 나누고, 첫 규정은 표지 이름 대신 실제 제목을 쓴다', () => {
        const text = [
            '2025. 승인',
            '운영규정',
            '사회복지법인 테스트',
            '01',
            '규정관리',
            '규정관리규정',
            '2022.08.26. 개정',
            '제1장 총칙',
            '제1조(목적) 규정 관리를 정한다.',
            '부칙',
            '제1조(시행일) 이 규정은 승인한 날부터 시행한다.',
            '02',
            '인사관리',
            '인사관리 규정',
            '2022. 8. 26. 개정',
            '2024. 8. 20. 개정',
            '제1장 총칙',
            '제1조(목적) 인사를 정한다.',
            '1. 채용',
            '부칙',
            '제1조(시행일) 이 규정은 승인한 날부터 시행한다.',
        ].join('\n');
        const parts = splitRegulationBook(text);
        expect(parts.map((p) => p.name)).toEqual(['규정관리규정', '인사관리 규정']);
        // 날짜 줄은 첫 조 앞 내용(머리말)으로 남고 호 오류가 나지 않는다
        const parsed = parseRegulationText(parts[1]!.body, { preamble: 'exclude' });
        expect(parsed.issues.filter((i) => i.level === 'error')).toEqual([]);
        expect(parsed.rows.filter((a) => a.type === '호').map((a) => a.number)).toEqual(['1.']);
    });
});
