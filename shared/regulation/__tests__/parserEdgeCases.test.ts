/**
 * 파서·가져오기 경계 사례(2026-11-15)
 *  - 부칙이 여러 개일 때 각 부칙의 제1조·①은 중복이 아니다(DUPLICATE_PATH 오탐)
 *  - 개정 부칙만 병합해도 제정 부칙을 덮지 않는다(날짜 표기로 맞춤)
 *  - 번호 없는 [별표]·[별지 서식], 【목적】·[목적] 제목, 괄호 안 괄호 제목
 *  - 인라인 항 분리가 본문 속 "① 또는 ②의" 인용을 쪼개지 않는다
 *  - 조문 끝 연혁 + [표 1] 표시 줄이 함께 있어도 표를 붙인 뒤 연혁이 떨어진다
 *  - 본칙의 서로 다른 장 아래 같은 조 번호는 경고
 */
import { describe, expect, it } from 'vitest';
import { parseRegulationText, splitArticleTitle } from '../parser';
import { buildImportPlan, supplementKey } from '../importPlan';
import { parseRichNote } from '../richNote';
import { buildPaths } from '../paths';
import { duplicateMainArticleNumbers } from '../validate';
import type { RichTable } from '../richNote';

const codes = (r: { issues: { code: string }[] }) => r.issues.map((i) => i.code);

describe('다중 부칙', () => {
    const text = `제1조(목적) 본문이다.
부칙 <제정 2010. 1. 1.>
제1조(시행일) 이 규정은 2010년 1월 1일부터 시행한다.
① 첫째 항이다.
부칙 <개정 2023. 3. 1.>
제1조(시행일) 이 규정은 2023년 3월 1일부터 시행한다.
① 첫째 항이다.`;

    it('부칙마다 제1조·①이 있어도 중복 경로 오류가 아니다', () => {
        const r = parseRegulationText(text);
        expect(codes(r)).not.toContain('DUPLICATE_PATH');
        expect(r.ok, JSON.stringify(r.issues)).toBe(true);
    });

    it('같은 부칙 안에 같은 조 번호가 두 번이면 여전히 중복이다', () => {
        const r = parseRegulationText('부칙 <제정 2010. 1. 1.>\n제1조(시행일) 가.\n제1조(경과조치) 나.');
        expect(codes(r)).toContain('DUPLICATE_PATH');
    });

    it('부칙 날짜 식별값', () => {
        expect(supplementKey('<개정 2023. 3. 1.>')).toBe('2023-03-01');
        expect(supplementKey('<2023.3.1>')).toBe('2023-03-01');
        expect(supplementKey('')).toBe('');
    });

    it('개정 부칙 하나만 병합하면 제정 부칙을 덮지 않고 새 부칙으로 들어간다', async () => {
        const base = await buildImportPlan({ base: [], incoming: parseRegulationText('제1조(목적) 본문이다.\n부칙 <제정 2010. 1. 1.>\n이 규정은 2010년 1월 1일부터 시행한다.').rows, mode: 'MERGE' });
        expect(base.ok, JSON.stringify(base.issues)).toBe(true);
        const plan = await buildImportPlan({ base: base.rows, incoming: parseRegulationText('부칙 <개정 2023. 3. 1.>\n이 규정은 2023년 3월 1일부터 시행한다.').rows, mode: 'MERGE' });
        expect(plan.ok, JSON.stringify(plan.issues)).toBe(true);
        const supps = plan.rows.filter((a) => a.type === '부칙');
        expect(supps.map((a) => a.title)).toEqual(['<제정 2010. 1. 1.>', '<개정 2023. 3. 1.>']);
        expect(supps[0]!.body).toContain('2010년');
        expect(plan.summary).toMatchObject({ added: 1, modified: 0, deleted: 0 });
    });

    it('같은 날짜의 부칙을 다시 가져오면 그 부칙을 고친다', async () => {
        const full = '제1조(목적) 본문이다.\n부칙 <제정 2010. 1. 1.>\n이 규정은 시행한다.\n부칙 <개정 2023. 3. 1.>\n이 규정은 2023년 시행한다.';
        const base = await buildImportPlan({ base: [], incoming: parseRegulationText(full).rows, mode: 'MERGE' });
        const plan = await buildImportPlan({ base: base.rows, incoming: parseRegulationText('부칙 <개정 2023. 3. 1.>\n이 규정은 2023년 3월 1일부터 시행한다.').rows, mode: 'MERGE' });
        expect(plan.ok, JSON.stringify(plan.issues)).toBe(true);
        expect(plan.summary).toMatchObject({ added: 0, modified: 1 });
        const supps = plan.rows.filter((a) => a.type === '부칙');
        expect(supps[0]!.body).toBe('이 규정은 시행한다.');
        expect(supps[1]!.body).toBe('이 규정은 2023년 3월 1일부터 시행한다.');
    });
});

describe('실무 문법', () => {
    it('번호 없는 [별표]·[별지 서식]', () => {
        const r = parseRegulationText('제1조(목적) 본문이다.\n[별표] 수당 기준\n구분 금액\n[별지 서식] 신청서');
        expect(r.rows.filter((a) => a.type === '별표').map((a) => [a.number, a.title])).toEqual([
            ['별표', '수당 기준'],
            ['별지서식', '신청서'],
        ]);
    });

    it('본문 속 "별표에 따른"은 별표 머리가 아니다', () => {
        const r = parseRegulationText('제1조(목적) 본문이다.\n별표에 따른 기준을 적용한다.');
        expect(r.rows.filter((a) => a.type === '별표')).toHaveLength(0);
    });

    it('【목적】·[목적]·괄호 안 괄호 제목', () => {
        const r = parseRegulationText('제1조【목적】 이 규정은 목적이다.\n제2조 [정의] 정의한다.\n제15조(휴직(육아휴직 등)) 휴직할 수 있다.');
        expect(r.ok, JSON.stringify(r.issues)).toBe(true);
        expect(r.rows.map((a) => [a.number, a.title, a.body])).toEqual([
            ['제1조', '목적', '이 규정은 목적이다.'],
            ['제2조', '정의', '정의한다.'],
            ['제15조', '휴직(육아휴직 등)', '휴직할 수 있다.'],
        ]);
    });

    it('splitArticleTitle — [표 1]은 제목이 아니다', () => {
        expect(splitArticleTitle('[표 1] (2행×2열)')).toEqual([undefined, '[표 1] (2행×2열)']);
        expect(splitArticleTitle('(목적) 본문')).toEqual(['목적', '본문']);
    });

    it('인라인 항 분리가 본문 속 원문자 인용을 쪼개지 않는다', () => {
        const r = parseRegulationText('제5조(시설) ① 시설은 별표 ① 또는 ②의 기준에 따른다. ② 원장은 시설을 점검한다.');
        expect(r.rows.filter((a) => a.type === '항').map((a) => [a.number, a.body])).toEqual([
            ['①', '시설은 별표 ① 또는 ②의 기준에 따른다.'],
            ['②', '원장은 시설을 점검한다.'],
        ]);
    });

    it('"② 이 규정은"처럼 띄어 쓴 새 항은 그대로 나눈다', () => {
        const r = parseRegulationText('제1조(시행) ① 공포한 날부터 시행한다. ② 이 규정은 모든 직원에게 적용한다.');
        expect(r.rows.filter((a) => a.type === '항')).toHaveLength(2);
    });
});

describe('표 + 원문 연혁', () => {
    const table: RichTable = { caption: '', rows: [[{ text: '가', colspan: 1, rowspan: 1, header: false }]] };

    it('조문 끝 연혁 뒤에 [표 1] 줄이 있어도 표를 붙인 뒤 연혁을 떼어 낸다', () => {
        const r = parseRegulationText('제1조(수당) 수당은 다음 표와 같다. <개정 2023. 5. 1.>\n[표 1] (1행×1열)', { tables: [table] });
        expect(r.ok, JSON.stringify(r.issues)).toBe(true);
        const a = r.rows[0]!;
        expect(a.body).toBe('수당은 다음 표와 같다.');
        const note = parseRichNote(a.note);
        expect(note.ok && note.value.tables).toHaveLength(1);
        expect(note.ok && note.value.originalHistory).toEqual(['<개정 2023. 5. 1.>']);
    });

    it('표가 붙은 별표에는 표 모양 경고를 남기지 않는다', () => {
        const r = parseRegulationText('별표1 기준\n[표 1]', { tables: [table] });
        expect(codes(r)).not.toContain('ANNEX_TABLE_NOT_PRESERVED');
    });
});

describe('본칙 조 번호 중복', () => {
    it('서로 다른 장 아래 같은 조 번호는 경고(반영은 막지 않음)', () => {
        const r = parseRegulationText('제1장 총칙\n제3조(가) 가.\n제2장 운영\n제3조(나) 나.\n부칙\n제1조(시행일) 시행한다.');
        expect(codes(r)).toContain('DUPLICATE_ARTICLE_NUMBER');
        expect(r.ok).toBe(true);
        expect(duplicateMainArticleNumbers(r.rows).map((d) => d.number)).toEqual(['제3조']);
        expect([...buildPaths(r.rows).values()]).toContain('부칙:부칙/조:제1조');
    });
});
