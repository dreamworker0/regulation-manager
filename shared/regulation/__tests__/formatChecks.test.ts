import { describe, expect, it } from 'vitest';
import { parseRegulationText } from '../parser';
import { checkImportFormat } from '../formatChecks';
import type { Article } from '../types';

const parse = (text: string) => {
    const r = parseRegulationText(text, { preamble: 'exclude' });
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    return r.rows;
};
const kinds = (rows: Article[], opts = {}) => checkImportFormat(rows, opts).map((n) => n.kind);
const messages = (rows: Article[], opts = {}) => checkImportFormat(rows, opts).map((n) => n.message);

const CLEAN = `제1장 총칙
제1조(목적) 이 규정은 직원의 복무에 관한 사항을 정한다.
제2조(적용) ① 이 규정은 모든 직원에게 적용한다.
② 제1항에도 불구하고 제3조는 계약직에 적용하지 않는다.
제3조(근무시간) 근무시간은 「근로기준법」 제50조 및 제51조에 따른다.
부칙
이 규정은 2026년 1월 1일부터 시행한다.`;

describe('가져오기 형식 확인', () => {
    it('형식이 맞으면 아무것도 없다(상위 법령 인용·이음말로 이은 인용은 빼고 본다)', () => {
        expect(checkImportFormat(parse(CLEAN))).toEqual([]);
    });

    it('조 번호 건너뜀과 거꾸로 — 본칙 조는 장을 넘어 이어서 본다', () => {
        const rows = parse(`제1장 총칙
제1조(목적) 목적.
제2조(정의) 정의.
제2장 복무
제5조(출장) 출장.
제4조(휴가) 휴가.
부칙
이 규정은 공포한 날부터 시행한다.`);
        const m = messages(rows);
        expect(m).toHaveLength(2);
        expect(m[0]).toContain('제2조 다음이 제5조');
        expect(m[0]).toContain('제3조~제4조 자리');
        expect(m[1]).toContain('제5조 → 제4조 순서가 거꾸로');
    });

    it('항 번호 건너뜀은 조 이름을 붙여 알려 준다, 가지 조(제3조의2)는 건너뜀이 아니다', () => {
        const rows = parse(`제1조(목적) 목적.
제2조(휴가) ① 첫째.
② 둘째.
④ 넷째.
제2조의2(특별휴가) 특별휴가.
제3조(출장) 출장.
부칙
이 규정은 공포한 날부터 시행한다.`);
        expect(messages(rows)).toEqual(['제2조: ② 다음이 ④입니다 — ③ 자리가 비어 있습니다. 빠졌는지 원문을 확인하세요.']);
    });

    it('장마다 조 번호를 새로 매긴 규정은 본칙 조 순서를 따로 말하지 않는다(분석기가 중복을 이미 경고)', () => {
        const rows = parse(`제1장 총칙
제1조(목적) 목적.
제2조(정의) 정의.
제2장 복무
제1조(출장) 출장.
부칙
이 규정은 공포한 날부터 시행한다.`);
        expect(kinds(rows)).toEqual([]);
    });

    it('없는 조·항 인용 — 이 규정 인용만, 상위 법령·다른 규정 인용은 뺀다', () => {
        const rows = parse(`제1조(목적) 이 규정은 「사회복지사업법」 제34조에 따라 정한다.
제2조(휴가) ① 휴가는 제12조에 따른다.
② 인사규정 제7조와 같은 법 제9조, 이 규정 제1조를 따른다.
제3조(출장) 출장은 제2조제3항과 제2조제2항을 따른다.
부칙
① 이 규정은 공포한 날부터 시행한다.
② 종전의 제9조는 폐지한다.`);
        const m = messages(rows);
        expect(m).toEqual([
            '제2조 ①의 "제12조" — 이 규정에 제12조가 없습니다. 조 번호가 바뀌었는지 확인하세요.',
            '제3조의 "제2조제3항" — 제2조에 제3항이 없습니다(항 2개).',
        ]);
    });

    it('부분 입력은 기존 초안의 조를 인용해도 없다고 하지 않는다', () => {
        const rows = parse(`제7조(출장) 출장비는 제12조에 따른다.`);
        expect(kinds(rows, { partial: true })).toEqual(['인용']);
        const known = [{ id: 'k12', type: '조' as const, number: '제12조', parent: '' }];
        expect(kinds(rows, { partial: true, known })).toEqual([]);
    });

    it('항·호 번호 꼴이 섞이면 적은 쪽을 쓴 조를 알려 준다', () => {
        const rows = parse(`제1조(목적) ① 첫째.
② 둘째.
제2조(정의) (1) 첫째.
(2) 둘째.
1. 하나
2) 둘
제3조(휴가) ① 첫째.
부칙
이 규정은 공포한 날부터 시행한다.`);
        const notes = checkImportFormat(rows).filter((n) => n.kind === '표기');
        expect(notes.map((n) => n.message)).toEqual([
            '항 번호가 ①과 (1) 두 가지로 섞여 있습니다 — (1) 꼴: 제2조.',
            '호 번호가 1.과 1) 두 가지로 섞여 있습니다 — 1) 꼴: 제2조.',
        ]);
    });

    it('부칙이 없거나 시행 문구가 없으면 알려 준다, 부분 입력이면 부칙 없음은 말하지 않는다', () => {
        const noSupp = parse(`제1조(목적) 목적.`);
        expect(messages(noSupp)).toEqual(['부칙이 없습니다 — 시행일을 적은 부칙이 원문에 있는지 확인하세요.']);
        expect(kinds(noSupp, { partial: true })).toEqual([]);
        const noDate = parse(`제1조(목적) 목적.
부칙 <2020. 1. 1.>
이 규정은 이사회 의결을 거쳐 정한다.`);
        expect(messages(noDate)).toEqual(['부칙(<2020. 1. 1.>)에 시행일 문구가 없습니다 — 언제부터 시행했는지 확인하세요.']);
        expect(checkImportFormat(noDate)[0]!.articleId).toBe(noDate.find((a) => a.type === '부칙')!.id);
    });

    it('빈 입력은 빈 목록', () => {
        expect(checkImportFormat([])).toEqual([]);
    });
});
