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
