/**
 * 가져오기 오류 바로 고치기(2026-11-26) — 실제 분석 오류에서 단추를 골라 적용하면 그 오류가 사라지는지까지 본다.
 */
import { describe, expect, it } from 'vitest';
import { parseRegulationText } from '../../../shared/regulation';
import { addArticleTitle, deleteLine, fixesFor, joinWithPrevious, planAllFixes } from '../importFixes';

/** 첫 오류에 붙은 단추(key)를 적용한 원문과, 다시 분석한 오류 */
function applyFirst(text: string, key: string, input?: string) {
    const r = parseRegulationText(text, { preamble: 'exclude' });
    const issue = r.issues.find((i) => i.level === 'error')!;
    expect(issue, '오류가 있어야 한다').toBeTruthy();
    const fix = fixesFor(issue, r.rows.find((a) => a.id === issue.articleId), text.split(/\n/), r).find((f) => f.key === key);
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

describe('같은 번호가 두 번 — 번호 이어 매기기(2026-12-03)', () => {
    const fixesOf = (text: string) => {
        const r = parseRegulationText(text, { preamble: 'exclude' });
        const issue = r.issues.find((i) => i.level === 'error')!;
        return fixesFor(issue, r.rows.find((a) => a.id === issue.articleId), text.split(/\n/), r);
    };

    it('소제목 아래에서 ①부터 다시 매긴 조(실제 문서관리지침 제40조 모양) — 다시 시작한 줄부터 이어서', () => {
        const text = [
            '제40조(문서의 등록)',
            '① 결재가 끝나면 등록한다.',
            '② 내부결재는 표시한다.',
            '③ 등록대상 문서',
            '1. 기안 문서',
            '2. 그 밖의 문서',
            '① 등록대상',
            '1. 공문서',
            '② 등록방법',
            '1. 부서별로 등록',
        ].join('\n');
        expect(fixesOf(text).map((f) => f.label)).toEqual(['번호 이어 매기기 (①→④ 외 1줄)']);
        const { next, errors } = applyFirst(text, 'continue-numbers');
        expect(next.split('\n')[6]).toBe('④ 등록대상');
        expect(next.split('\n')[8]).toBe('⑤ 등록방법');
        expect(errors).toEqual([]);
    });

    it('같은 제목으로 ①을 두 번 쓴 조(실제 고충처리지침 제4조 모양) — 뒤따르는 ②도 함께 민다', () => {
        const text = ['제4조(고충처리)', '① 고충처리 절차', '1. 대상자', '① 고충처리 절차', '1. 직원', '② 보고체계'].join('\n');
        const { next, errors } = applyFirst(text, 'continue-numbers');
        expect(next).toBe(['제4조(고충처리)', '① 고충처리 절차', '1. 대상자', '② 고충처리 절차', '1. 직원', '③ 보고체계'].join('\n'));
        expect(errors).toEqual([]);
    });

    it('번호 모양은 줄마다 그대로 — 1)·가.도', () => {
        const ho = applyFirst('제1조(대상) 다음과 같다.\n1) 노인\n2) 장애인\n1) 아동', 'continue-numbers');
        expect(ho.next).toBe('제1조(대상) 다음과 같다.\n1) 노인\n2) 장애인\n3) 아동');
        expect(ho.errors).toEqual([]);
        const mok = applyFirst('제1조(대상) 다음과 같다.\n1. 사람\n가. 노인\n나. 장애인\n가. 아동', 'continue-numbers');
        expect(mok.next.split('\n').at(-1)).toBe('다. 아동');
        expect(mok.errors).toEqual([]);
    });

    it('여러 번 다시 시작하면 한 번에 한 구간씩', () => {
        const text = '제1조(목적) 목적\n① 가\n② 나\n① 다\n② 라\n① 마';
        const first = applyFirst(text, 'continue-numbers');
        expect(first.next).toBe('제1조(목적) 목적\n① 가\n② 나\n③ 다\n④ 라\n① 마');
        const second = applyFirst(first.next, 'continue-numbers');
        expect(second.next.split('\n').at(-1)).toBe('⑤ 마');
        expect(second.errors).toEqual([]);
    });

    it('조 번호 중복·⑳을 넘는 번호에는 단추를 내지 않는다', () => {
        expect(fixesOf('제1조(목적) 가\n제1조(범위) 나')).toEqual([]);
        const many = ['제1조(목록) 목록', ...'①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'.split('').map((c) => `${c} 항목`), '① 넘침'].join('\n');
        expect(fixesOf(many)).toEqual([]);
    });

    it('원문이 바뀌었으면 엉뚱한 줄을 바꾸지 않는다', () => {
        const fix = fixesOf('제1조(목적) 목적\n① 가\n① 나')[0]!;
        expect(fix.apply('제1조(목적) 목적\n① 가\n① 다른 글')).toBeNull();
    });
});

describe('한 번에 고치기 + 번호 이어 매기기(planAllFixes, 2026-12-04)', () => {
    const parse = (t: string) => parseRegulationText(t, { preamble: 'exclude' });

    it('번호 단계 맞추기 뒤에 남는 같은 번호도 이어 매겨 오류 0건 — 실제 고충처리지침 모양', () => {
        const text = ['1. 목적', '이 지침은 고충 처리를 정한다.', '2. 고충처리 대응지침', '1) 고충처리 절차', '(1) 대상자', '1) 고충처리 절차', '(1) 직원', '2) 보고체계'].join('\n');
        expect(parse(text).ok).toBe(false);
        const plan = planAllFixes(text, parse)!;
        expect(plan.after).toBe(0);
        expect(plan.parsed.ok).toBe(true);
        expect(plan.groups.map((g) => g.kind)).toEqual(['list-to-articles', 'renumber', 'continue-numbers']);
        expect(plan.text.split('\n').slice(3)).toEqual(['① 고충처리 절차', '1. 대상자', '② 고충처리 절차', '1. 직원', '③ 보고체계']);
        expect(plan.lines).toBe(plan.groups.reduce((n, g) => n + g.changes.length, 0));
    });

    it('번호 이어 매기기만으로 고쳐지는 원문 — 여러 구간도 한 번에', () => {
        const text = '제1조(목적) 목적\n① 가\n② 나\n① 다\n② 라\n① 마';
        const plan = planAllFixes(text, parse)!;
        expect(plan.groups.map((g) => g.kind)).toEqual(['continue-numbers']);
        expect(plan.text).toBe('제1조(목적) 목적\n① 가\n② 나\n③ 다\n④ 라\n⑤ 마');
        expect(plan.groups[0]!.changes).toEqual([
            { line: 4, before: '① 다', after: '③ 다' },
            { line: 5, before: '② 라', after: '④ 라' },
            { line: 6, before: '① 마', after: '⑤ 마' },
        ]);
        expect([plan.before, plan.after]).toEqual([3, 0]); // ①·①·② 세 곳이 같은 번호
    });

    it('고칠 것이 없거나 오류가 줄지 않으면 null', () => {
        expect(planAllFixes('제1조(목적) 목적\n① 가', parse)).toBeNull();
        expect(planAllFixes('제1조(목적) 가\n제1조(범위) 나', parse)).toBeNull();
    });
});
