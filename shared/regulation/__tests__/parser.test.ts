import { describe, expect, it } from 'vitest';
import { parseRegulationText, MAX_IMPORT_CHARS, isTocEntry, undecorateHeading } from '../parser';
import { extractTrailingHistory } from '../originalHistory';
import { parseRichNote } from '../richNote';
import { buildPaths } from '../paths';
import type { Article } from '../types';
import { fixtureFA } from './fixtures';
import { TEXT_FA } from './textFixtures';

/** 임시 ID를 지우고 경로로 비교할 수 있게 만든다 */
function byPath(rows: Article[]) {
    const paths = buildPaths(rows);
    const parentPath = (a: Article) => (a.parent ? paths.get(a.parent)! : '');
    return rows.map((a) => ({
        path: paths.get(a.id)!,
        type: a.type,
        number: a.number,
        title: a.title,
        body: a.body,
        note: a.note,
        parent: parentPath(a),
    }));
}
const errors = (r: ReturnType<typeof parseRegulationText>) => r.issues.filter((i) => i.level === 'error');
const codes = (r: ReturnType<typeof parseRegulationText>) => r.issues.map((i) => i.code);

describe('T18 F-A 분석', () => {
    const r = parseRegulationText(TEXT_FA);

    it('14개 노드, 오류 없음 (별표 표 구조 경고만)', () => {
        expect(r.rows).toHaveLength(14);
        expect(errors(r)).toEqual([]);
        expect(r.ok).toBe(true);
        expect(codes(r)).toEqual(['ANNEX_TABLE_NOT_PRESERVED']);
    });

    it('유형별 개수: 장2 절1 조4 항2 호2 목1 부칙1 별표1', () => {
        const count: Record<string, number> = {};
        for (const a of r.rows) count[a.type] = (count[a.type] ?? 0) + 1;
        expect(count).toEqual({ 장: 2, 절: 1, 조: 4, 항: 2, 호: 2, 목: 1, 부칙: 1, 별표: 1 });
    });

    it('구조·부모·본문·원문 연혁이 기대값(fixtureFA)과 같다', () => {
        expect(byPath(r.rows)).toEqual(byPath(fixtureFA()));
    });

    it('제3조·제4조의 부모는 제1절, 제1절의 부모는 제2장', () => {
        const rows = byPath(r.rows);
        const find = (n: string) => rows.find((x) => x.number === n)!;
        expect(find('제3조').parent).toBe('장:제2장/절:제1절');
        expect(find('제4조').parent).toBe('장:제2장/절:제1절');
        expect(find('제1절').parent).toBe('장:제2장');
    });

    it('제1조 본문에서 개정 꼬리표가 분리되어 원문 연혁에 남는다', () => {
        const a1 = r.rows.find((a) => a.number === '제1조')!;
        expect(a1.body).toBe('이 규정은 가온복지관의 운영에 필요한 사항을 정한다.');
        const note = parseRichNote(a1.note);
        expect(note.ok && note.value.originalHistory).toEqual(['<개정 2020. 1. 1.>']);
    });

    it('조문별 시작 줄 번호를 돌려준다', () => {
        const a3 = r.rows.find((a) => a.number === '제3조')!;
        expect(r.lineOf[a3.id]).toBe(11);
    });
});

describe('T19 전처리', () => {
    it('BOM·CRLF·NBSP·제로폭 문자가 있어도 같은 구조', () => {
        const dirty = '﻿' + TEXT_FA.replace(/\n/g, '\r\n').replace('제2조(운영 원칙)', '제2조(운영 원칙)​').replace('제3조', '제​3조');
        const r = parseRegulationText(dirty);
        expect(byPath(r.rows)).toEqual(byPath(parseRegulationText(TEXT_FA).rows));
    });

    it('첫 조문 앞의 표지는 버리지 않고 오류로 알린다(기본)', () => {
        const r = parseRegulationText('가온복지관 운영규정\n2025년 개정판\n' + TEXT_FA);
        expect(r.ok).toBe(false);
        expect(r.preamble.map((p) => p.text)).toEqual(['가온복지관 운영규정', '2025년 개정판']);
        expect(errors(r)[0]!.code).toBe('PREAMBLE');
        expect(errors(r)[0]!.message).toContain('1~2행');
    });

    it('표지: exclude는 제외 + 경고, keep은 기타 항목으로 보존', () => {
        const text = '가온복지관 운영규정\n' + TEXT_FA;
        const ex = parseRegulationText(text, { preamble: 'exclude' });
        expect(ex.ok).toBe(true);
        expect(ex.rows).toHaveLength(14);

        const keep = parseRegulationText(text, { preamble: 'keep' });
        expect(keep.ok).toBe(true);
        expect(keep.rows).toHaveLength(15);
        expect(keep.rows[0]).toMatchObject({ type: '기타', body: '가온복지관 운영규정' });
    });

    it('300,000자 초과 입력은 거부', () => {
        const r = parseRegulationText('가'.repeat(MAX_IMPORT_CHARS + 1));
        expect(r.ok).toBe(false);
        expect(r.issues[0]!.message).toContain('300,000');
    });
});

describe('T20 구조 오류는 줄 번호와 함께 반영 차단', () => {
    it('부모 없는 ①', () => {
        const r = parseRegulationText('제1장 총칙\n① 본문');
        expect(r.ok).toBe(false);
        expect(errors(r)).toEqual([expect.objectContaining({ code: 'ORPHAN_PARAGRAPH', line: 2 })]);
    });
    it('부모 없는 가.', () => {
        const r = parseRegulationText('제1장 총칙\n가. 세부');
        expect(errors(r)).toEqual([expect.objectContaining({ code: 'ORPHAN_SUBITEM', line: 2 })]);
    });
    it('호 없이 조·항 바로 아래 가.는 그 조·항에 붙이고 경고만 한다(2026-12-03)', () => {
        const r = parseRegulationText('제1조(목적) 본문\n가. 세부\n나. 세부\n제2조(범위) 범위\n① 적용\n가. 직원');
        expect(r.ok).toBe(true);
        expect(r.rows.filter((a) => a.type === '목').map((a) => r.rows.find((p) => p.id === a.parent)!.type)).toEqual(['조', '조', '항']);
        expect(r.issues.filter((i) => i.code === 'SUBITEM_WITHOUT_ITEM').map((i) => i.line)).toEqual([2, 3, 6]);
    });
    it('별표·별지 안의 ①·가.·1.은 하위 조문이 아니라 별표 본문 글이다(2026-12-03)', () => {
        const r = parseRegulationText('제1조(목적) 목적\n<별지 2> 내부기안문\n1. 사업계획에 의거하여\n가. 제목 : 자판기 구입\n① 첨부\n[별표] 수당\n1. 직책수당\n가. 관장');
        expect(r.ok).toBe(true);
        expect(r.rows.map((a) => a.type)).toEqual(['조', '별표', '별표']);
        expect(r.rows[1]!.body).toContain('가. 제목 : 자판기 구입');
        expect(r.rows[2]!.body).toBe('1. 직책수당\n가. 관장');
    });
    it('괄호 없는 짧은 조 제목은 제목으로 보고 경고, 같은 줄 본문 문장은 지금처럼 오류(2026-12-03)', () => {
        const r = parseRegulationText('제 1 조 개인정보의 처리 목적\n복지관은 다음 목적으로 처리한다.\n제2조 직원은 성실히 근무하여야 한다.\n제3조 삭제');
        const rows = r.rows.filter((a) => a.type === '조');
        expect(rows[0]).toMatchObject({ title: '개인정보의 처리 목적', body: '복지관은 다음 목적으로 처리한다.' });
        expect(r.issues.filter((i) => i.code === 'ARTICLE_TITLE_NO_PARENS').map((i) => i.line)).toEqual([1]);
        expect(errors(r).map((i) => i.line)).toEqual([3, 4]);
    });
    it('중복 조문 경로', () => {
        const r = parseRegulationText('제1장 총칙\n제1조(목적) 가\n제1조(범위) 나');
        expect(errors(r).map((i) => [i.code, i.line])).toEqual([['DUPLICATE_PATH', 3]]);
    });
    it('제목 없는 조는 오류 (경고가 아님)', () => {
        const r = parseRegulationText('제1장 총칙\n제5조 참여자는 신청한다.');
        expect(r.ok).toBe(false);
        expect(errors(r)).toEqual([expect.objectContaining({ code: 'VALIDATION', line: 2 })]);
        expect(errors(r)[0]!.message).toContain('제목');
    });
    it('본문 없는 항은 오류', () => {
        const r = parseRegulationText('제1조(목적)\n①');
        expect(r.ok).toBe(false);
    });
});

describe('T21 번호 형식', () => {
    it('제3조의2, ㉑, (1), 1), 1．, 가), 별지 제1호 서식, 별표1의2', () => {
        const text = [
            '제3조의2(취소) 본문',
            '㉑ 스물한째 항',
            '1) 호',
            '가) 목',
            '제4조(기록)',
            '(1) 괄호 항',
            '1． 전각 마침표 호',
            '별지 제1호 서식',
            '1. 신청서 양식',
            '별표1의2 기준표',
        ].join('\n');
        const r = parseRegulationText(text);
        expect(errors(r)).toEqual([]);
        const got = r.rows.map((a) => [a.type, a.number, a.title]);
        expect(got).toEqual([
            ['조', '제3조의2', '취소'],
            ['항', '㉑', ''],
            ['호', '1)', ''],
            ['목', '가)', ''],
            ['조', '제4조', '기록'],
            ['항', '(1)', ''],
            ['호', '1．', ''],
            ['별표', '별지제1호서식', '신청서 양식'],
            ['별표', '별표1의2', '기준표'],
        ]);
    });

    it('조 직속 호는 경고 후 조에 연결', () => {
        const r = parseRegulationText('제1조(목적) 다음과 같다.\n1. 첫째');
        expect(r.ok).toBe(true);
        expect(codes(r)).toContain('ITEM_UNDER_ARTICLE');
        expect(r.rows[1]!.parent).toBe(r.rows[0]!.id);
    });

    it('조가 없는 부칙 아래 "1. (시행일) …"은 부칙의 호다 — 오류·경고 없이(2026-11-26)', () => {
        const r = parseRegulationText(
            [
                '제20조(규정의 해석) 규정은 객관적이고 합리적으로 해석하여야 한다.',
                '부칙',
                '1. (시행일) 이 규정은 2024년 1월 1일부터 시행한다.',
                '2. (개정일) 제6조, 제9조는 2024년 3월 5일부터 시행한다.',
                '3. (법령 등의 우선) 관련 법령이 정하는 바에 따른다.',
                '가. 하위 목도 붙는다',
            ].join('\n'),
        );
        expect(r.issues).toEqual([]);
        const supp = r.rows.find((a) => a.type === '부칙')!;
        const items = r.rows.filter((a) => a.type === '호');
        expect(items.map((a) => [a.number, a.parent])).toEqual([
            ['1.', supp.id],
            ['2.', supp.id],
            ['3.', supp.id],
        ]);
        expect(r.rows.find((a) => a.type === '목')!.parent).toBe(items[2]!.id);
    });

    it('부칙의 항 아래 호는 항에 붙는다', () => {
        const r = parseRegulationText('부칙\n① (시행일) 다음과 같다.\n1. 첫째');
        expect(r.issues).toEqual([]);
        expect(r.rows[2]!.parent).toBe(r.rows[1]!.id);
    });

    it('장 제목 바로 뒤 호처럼 부모가 없으면 여전히 오류', () => {
        const r = parseRegulationText('제1장 총칙\n1. 떠도는 번호');
        expect(codes(r)).toContain('ORPHAN_ITEM');
        expect(r.ok).toBe(false);
    });

    it('조와 같은 줄의 ①②는 항으로 나눈다', () => {
        const r = parseRegulationText('제1조(목적) ① 첫째 항이다. ② 둘째 항이다.');
        expect(r.rows.map((a) => [a.type, a.number, a.body])).toEqual([
            ['조', '제1조', ''],
            ['항', '①', '첫째 항이다.'],
            ['항', '②', '둘째 항이다.'],
        ]);
    });

    it('본문 중간의 "제2조제①항" 인용은 항으로 쪼개지 않는다', () => {
        const r = parseRegulationText('제3조(준용) 제2조제①항에 따른 절차를 준용한다.');
        expect(r.rows).toHaveLength(1);
        expect(r.rows[0]!.body).toBe('제2조제①항에 따른 절차를 준용한다.');
    });

    it('"제5조의 개정규정은…"처럼 조사가 붙은 줄은 새 조가 아니다', () => {
        const r = parseRegulationText('부칙\n이 규정은 공포한 날부터 시행한다.\n제5조의 개정규정은 2026년 1월 1일부터 시행한다.');
        expect(r.rows.filter((a) => a.type === '조')).toHaveLength(0);
        expect(r.rows[0]!.body).toContain('제5조의 개정규정은');
    });

    it('부칙 안의 제목 없는 "제5조 및 제6조는…"은 본문, 제목 있는 조는 조', () => {
        const r = parseRegulationText('부칙\n제1조(시행일) 공포한 날부터 시행한다.\n제5조 및 제6조는 2026년부터 적용한다.');
        expect(r.ok).toBe(true);
        expect(r.rows.map((a) => [a.type, a.number])).toEqual([
            ['부칙', '부칙'],
            ['조', '제1조'],
        ]);
        expect(r.rows[1]!.body).toContain('제5조 및 제6조는');
    });

    it('표 형태 텍스트는 경고', () => {
        const r = parseRegulationText('별표1 기준\n구분\t금액');
        expect(codes(r)).toContain('TABLE_LIKE_TEXT');
        // 없는 기능(HTML 가져오기)을 안내하지 않는다
        expect(r.issues.map((i) => i.message).join(' ')).not.toContain('HTML');
    });

    it('가지 호(1의2.)는 앞 호의 본문에 붙지 않고 따로 호가 된다', () => {
        const r = parseRegulationText('제1조(정의) ① 용어의 뜻은 다음과 같다.\n1. 직원: 상근 근로자\n1의2. 단시간 직원: 주 30시간 미만\n2. 기관: 법인');
        expect(errors(r)).toEqual([]);
        const items = r.rows.filter((a) => a.type === '호').map((a) => [a.number, a.body]);
        expect(items).toEqual([
            ['1.', '직원: 상근 근로자'],
            ['1의2.', '단시간 직원: 주 30시간 미만'],
            ['2.', '기관: 법인'],
        ]);
    });

    it('별표·별지 가지번호도 인식한다', () => {
        const r = parseRegulationText('제1조(목적) 목적\n별표 1의2 수당 기준\n별지 제1호의2 서식 신청서\n별지 제2호 서식 확인서\n별지 3의2 동의서');
        expect(r.rows.filter((a) => a.type === '별표').map((a) => [a.number, a.title])).toEqual([
            ['별표1의2', '수당 기준'],
            ['별지제1호의2서식', '신청서'],
            ['별지제2호서식', '확인서'],
            ['별지3의2', '동의서'],
        ]);
    });
});

describe('T22 원문 연혁 (IMPORT-02)', () => {
    it.each([
        ['본문 <개정 2020.1.1>', ['<개정 2020. 1. 1.>']],
        ['본문 (신설 2019. 3. 5.)', ['<신설 2019. 3. 5.>']],
        ['본문 [제목개정 2021-01-01]', ['[제목개정 2021. 1. 1.]']],
        ['본문 【전문개정 2022/7/15】', ['[전문개정 2022. 7. 15.]']],
        ['본문 〈개정 2020.1.1, 2023.5.1〉', ['<개정 2020. 1. 1., 2023. 5. 1.>']],
        ['본문 2021년 1월 1일 개정', ['<개정 2021. 1. 1.>']],
        ['본문 <개정 2020.1.1> [제목개정 2021.2.3]', ['<개정 2020. 1. 1.>', '[제목개정 2021. 2. 3.]']],
    ])('%s', (input, tags) => {
        const h = extractTrailingHistory(input);
        expect(h.body).toBe('본문');
        expect(h.tags).toEqual(tags);
    });

    it('실제 없는 날짜(2025-02-30)는 연혁으로 보지 않고 원문에 남긴다', () => {
        const h = extractTrailingHistory('본문 <개정 2025.2.30>');
        expect(h).toEqual({ body: '본문 <개정 2025.2.30>', tags: [] });
    });

    it('여러 날짜 중 하나라도 없는 날짜면 원문에 남긴다', () => {
        expect(extractTrailingHistory('본문 <개정 2020.1.1, 2025.2.30>').tags).toEqual([]);
    });

    it('괄호 짝이 맞지 않으면 연혁으로 보지 않는다', () => {
        expect(extractTrailingHistory('본문 <개정 2020.1.1]').tags).toEqual([]);
    });

    it('본문 중간의 날짜·개정 언급은 건드리지 않는다', () => {
        const s = '2020.1.1 개정된 기준에 따라 처리한다.';
        expect(extractTrailingHistory(s)).toEqual({ body: s, tags: [] });
    });

    it('꼬리표가 다음 줄에 따로 있어도 분리된다', () => {
        const r = parseRegulationText('제1조(목적) 본문이다.\n<개정 2020.1.1>');
        expect(r.rows[0]!.body).toBe('본문이다.');
        const note = parseRichNote(r.rows[0]!.note);
        expect(note.ok && note.value.originalHistory).toEqual(['<개정 2020. 1. 1.>']);
    });
});

describe('규정집에서 온 머리줄 (2026-12-03)', () => {
    it('"*   부   칙   *"처럼 꾸민 부칙 머리줄을 부칙으로 읽는다', () => {
        const r = parseRegulationText('제1조(목적) 목적\n*   부       칙   *\n제1조(시행일) 공포한 날부터 시행한다.');
        expect(r.rows.map((a) => a.type)).toEqual(['조', '부칙', '조']);
        expect(isTocEntry('◎ 부칙 ◎')).toBe(false);
        expect(undecorateHeading('◎ 부칙 ◎')).toBe('부칙');
        expect(undecorateHeading('* 보 칙 *')).toBe('* 보 칙 *');
    });

    it('첫 조문 앞의 목차 줄(쪽 번호가 붙은 장·절·조)은 장·절이 아니라 첫 조문 앞 내용이다', () => {
        const text = ['<목  차>', '제 1 장  총  칙\t2', '제 1 절 인   사\t5', '제1조(목적) ........ 3', '제 1 장  총  칙', '제1조(목적) 목적을 정한다.'].join('\n');
        const r = parseRegulationText(text, { preamble: 'exclude' });
        expect(r.ok).toBe(true);
        expect(r.rows.map((a) => a.type)).toEqual(['장', '조']);
        expect(r.preamble.map((p) => p.line)).toEqual([1, 2, 3, 4]);
    });

    it('본문 속 장·조는 끝에 숫자가 있어도 목차로 보지 않는다', () => {
        expect(isTocEntry('제5조(정원) 정원은 20')).toBe(false);
        expect(isTocEntry('제5조(정원) 정원은  20')).toBe(false);
        const r = parseRegulationText('제1장 총칙\n제1조(목적) 목적\n제2장 운영  2\n제2조(운영) 운영', {});
        expect(r.rows.map((a) => a.type)).toEqual(['장', '조', '장', '조']);
    });
});
