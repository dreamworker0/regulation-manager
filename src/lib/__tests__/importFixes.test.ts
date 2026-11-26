/**
 * 가져오기 오류 바로 고치기(2026-11-26) — 실제 분석 오류에서 단추를 골라 적용하면 그 오류가 사라지는지까지 본다.
 */
import { describe, expect, it } from 'vitest';
import { parseRegulationText } from '../../../shared/regulation';
import { addArticleTitle, deleteLine, fixesFor, joinWithPrevious } from '../importFixes';

/** 첫 오류에 붙은 단추(key)를 적용한 원문과, 다시 분석한 오류 */
function applyFirst(text: string, key: string, input?: string) {
    const r = parseRegulationText(text, { preamble: 'exclude' });
    const issue = r.issues.find((i) => i.level === 'error')!;
    expect(issue, '오류가 있어야 한다').toBeTruthy();
    const fix = fixesFor(issue, r.rows.find((a) => a.id === issue.articleId), text.split(/\n/)).find((f) => f.key === key);
    expect(fix, `${issue.message}에 ${key} 단추`).toBeTruthy();
    const next = fix!.apply(text, input)!;
    return { next, errors: parseRegulationText(next, { preamble: 'exclude' }).issues.filter((i) => i.level === 'error') };
}

describe('줄 고치기 함수', () => {
    it('앞 줄에 잇기·지우기·제목 넣기', () => {
        expect(joinWithPrevious('가\n\n나\n다', 3)).toBe('가 나\n다');
        expect(joinWithPrevious('가', 1)).toBeNull();
        expect(deleteLine('가\n나\n다', 2)).toBe('가\n다');
        expect(deleteLine('가', 5)).toBeNull();
        expect(addArticleTitle('제3조 직원은 성실히 일한다.', 1, '성실 의무')).toBe('제3조(성실 의무) 직원은 성실히 일한다.');
        expect(addArticleTitle('제3조의2 본문', 1, '(특례)')).toBe('제3조의2(특례) 본문');
        expect(addArticleTitle('제3조', 1, '휴가')).toBe('제3조(휴가)');
        expect(addArticleTitle('제3조 본문', 1, '')).toBeNull();
        expect(addArticleTitle('본문', 1, '제목')).toBeNull();
    });
});

describe('오류마다 단추를 고르고 적용하면 오류가 사라진다', () => {
    it('장 제목 뒤 떠도는 번호(목차 등) — 앞 줄에 이어 붙이기·이 줄 지우기', () => {
        const text = '제1장 총칙\n1. 목차의 번호\n제1조(목적) 목적';
        expect(applyFirst(text, 'join-prev').next).toBe('제1장 총칙 1. 목차의 번호\n제1조(목적) 목적');
        const del = applyFirst(text, 'delete-line');
        expect(del.next).toBe('제1장 총칙\n제1조(목적) 목적');
        expect(del.errors).toEqual([]);
    });

    it('제목 없는 조 — 제목 넣기', () => {
        const { next, errors } = applyFirst('제1조(목적) 목적\n제2조 직원은 성실히 일한다.', 'add-title', '성실 의무');
        expect(next).toBe('제1조(목적) 목적\n제2조(성실 의무) 직원은 성실히 일한다.');
        expect(errors).toEqual([]);
    });

    it('내용 없이 번호만 있는 호(바로 다음 줄도 번호) — 이 줄 지우기. 다음 줄 글은 분석기가 이미 잇는다', () => {
        expect(parseRegulationText('제1조(정의) 뜻\n1.\n직원: 상근 근로자').ok).toBe(true);
        const { next, errors } = applyFirst('제1조(정의) 뜻은 다음과 같다.\n1.\n2. 직원: 상근 근로자', 'delete-line');
        expect(next).toBe('제1조(정의) 뜻은 다음과 같다.\n2. 직원: 상근 근로자');
        expect(errors).toEqual([]);
    });

    it('경고·첫 조문 앞 내용에는 단추를 내지 않는다(첫 조문 앞은 처리 방식 선택이 따로 있다)', () => {
        const text = '제1조(목적) 다음과 같다.\n1. 첫째';
        for (const i of parseRegulationText(text).issues) expect(fixesFor(i, undefined, text.split(/\n/))).toEqual([]);
        const pre = '운영규정\n제1조(목적) 목적';
        expect(fixesFor(parseRegulationText(pre).issues[0]!, undefined, pre.split(/\n/))).toEqual([]);
    });
});
