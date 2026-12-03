/**
 * 오류 한 번에 고치기(2026-12-03) — 실제 규정집(대치노인복지관)에서 본 세 모양을 줄여 옮겨,
 * 고친 원문을 다시 분석하면 오류가 사라지는지와 오류 없는 조는 건드리지 않는지 본다.
 */
import { describe, expect, it } from 'vitest';
import { parseRegulationText } from '../../../shared/regulation';
import { planBulkFixes } from '../bulkFixes';

const errorsOf = (t: string) => parseRegulationText(t, { preamble: 'keep' }).issues.filter((i) => i.level === 'error');
const plan = (t: string) => planBulkFixes(t, parseRegulationText(t, { preamble: 'keep' }).issues);

describe('번호 단계가 뒤바뀐 조', () => {
    const text = [
        '제1조(목적) 이 규칙은 근무에 관한 사항을 정한다.',
        '제2조(퇴직 및 퇴직일)',
        '1. 다음 각 호에 해당할 때에는 퇴직시킬 수 있다.',
        '① 본인이 퇴직을 원하는 경우',
        '② 사망하였을 경우',
        '2. 퇴직일은 다음 각 호와 같다.',
        '① 사직원을 수리한 날',
        '② 사망한 날',
        '제3조(휴가) 휴가는 다음과 같다.',
        '1. 연차',
        '2. 병가',
    ].join('\n');

    it('그 조 안의 1.과 ①을 맞바꿔 오류가 사라진다', () => {
        expect(errorsOf(text).length).toBeGreaterThan(0);
        const p = plan(text)!;
        expect(p.groups.map((g) => g.kind)).toEqual(['renumber']);
        expect(p.groups[0]!.label).toContain('제2조');
        const lines = p.text.split('\n');
        expect(lines.slice(2, 8)).toEqual(['① 다음 각 호에 해당할 때에는 퇴직시킬 수 있다.', '1. 본인이 퇴직을 원하는 경우', '2. 사망하였을 경우', '② 퇴직일은 다음 각 호와 같다.', '1. 사직원을 수리한 날', '2. 사망한 날']);
        expect(errorsOf(p.text)).toEqual([]);
    });

    it('오류 없는 조(제3조, 항 없이 호만)는 그대로 둔다', () => {
        const lines = plan(text)!.text.split('\n');
        expect(lines.slice(8)).toEqual(['제3조(휴가) 휴가는 다음과 같다.', '1. 연차', '2. 병가']);
    });

    it('1)·(1)·가. 문서식 번호도 처음 나온 순서대로 항·호·목으로', () => {
        const t = ['제1조(절차)', '1) 접수', '(1) 방문 접수', '가. 창구', '(2) 전화 접수', '2) 처리', '(1) 검토'].join('\n');
        expect(errorsOf(t).length).toBeGreaterThan(0);
        const p = plan(t)!;
        expect(p.text.split('\n')).toEqual(['제1조(절차)', '① 접수', '1. 방문 접수', '가. 창구', '2. 전화 접수', '② 처리', '1. 검토']);
        expect(errorsOf(p.text)).toEqual([]);
    });

    it('가지 번호(1의2.)가 있는 조는 손대지 않는다', () => {
        const t = ['제1조(목적)', '1. 가', '① 나', '1의2. 다', '2. 라', '① 마'].join('\n');
        expect(plan(t)).toBeNull();
    });

    it('오류가 없으면 고칠 것도 없다', () => {
        expect(plan('제1조(목적) 본문\n① 첫째\n1. 하나')).toBeNull();
    });
});

describe('조 없이 "1. 제목"으로 쓴 지침', () => {
    const text = [
        '영상정보처리기기 운영관리지침',
        '본 복지관은 다음과 같이 운영한다.',
        '1. 설치 근거 및 목적',
        '① 다음과 같은 목적으로 설치한다.',
        '1. 시설안전 및 화재 예방',
        '2. 범죄 예방',
        '2. 설치 대수(본관 포함)',
        '① 설치 대수는 별도로 정한다.',
        '3. 확인 방법',
        '① 확인방법 : 미리 연락한다.',
        '② 확인장소 : 1층 방재실',
    ].join('\n');

    it('맨 윗단 번호만 조로 바꾸고, 그 아래 1부터 다시 세는 목록은 그대로 둔다', () => {
        const p = plan(text)!;
        expect(p.groups[0]!.kind).toBe('list-to-articles');
        expect(p.groups[0]!.changes.map((c) => [c.line, c.after])).toEqual([
            [3, '제1조(설치 근거 및 목적)'],
            [7, '제2조(설치 대수)'], // 조 제목에는 괄호를 넣을 수 없어 덧말을 뺀다
            [9, '제3조(확인 방법)'],
        ]);
        expect(p.text.split('\n')[4]).toBe('1. 시설안전 및 화재 예방');
        expect(errorsOf(p.text)).toEqual([]);
    });

    it('조로 바꾼 뒤에도 단계가 뒤바뀌었으면 이어서 맞춘다', () => {
        const t = ['고충처리지침', '1. 목적', '대상자의 고충을 처리한다.', '2. 대응지침', '1) 절차', '(1) 인권 고충', '2) 보고체계', '(1) 직원 고충'].join('\n');
        const p = plan(t)!;
        expect(p.groups.map((g) => g.kind)).toEqual(['list-to-articles', 'renumber']);
        expect(p.text.split('\n').slice(3)).toEqual(['제2조(대응지침)', '① 절차', '1. 인권 고충', '② 보고체계', '1. 직원 고충']);
        expect(errorsOf(p.text)).toEqual([]);
    });
});

describe('마지막 조 뒤에 이어 붙인 참고 글', () => {
    it('단계가 너무 많아 조로 정리할 수 없으면 별표로 옮긴다', () => {
        const text = [
            '제1조(목적) 이 지침은 이용자 인권을 보호한다.',
            '제2조(조치)',
            '① 시설장은 다음 각 호의 자를 제한할 수 있다.',
            '가. 프로그램을 방해한 자',
            '나. 흡연한 자',
            '1. 노인권리',
            '1) 노인의 인권사상',
            '(1) 권리의 주체',
            '설명 글',
            '2) 이용자의 권리',
            '① 기본적 인권을 보장받을 권리',
            '② 폭력을 받지 않을 권리',
        ].join('\n');
        expect(errorsOf(text).length).toBeGreaterThan(0);
        const p = plan(text)!;
        expect(p.groups.map((g) => g.kind)).toEqual(['tail-to-annex']);
        expect(p.groups[0]!.changes).toEqual([{ line: 6, before: null, after: '[별표 1] 참고 자료' }]);
        expect(p.text.split('\n')[5]).toBe('[별표 1] 참고 자료');
        expect(errorsOf(p.text)).toEqual([]);
    });

    it('세 단계로 맞출 수 있는 조 안 목록은 별표로 빼지 않는다(같은 번호를 두 번 쓴 실수가 남아 있어도)', () => {
        // 실제 고충처리지침을 한 번 고친 뒤의 모양 — "1) 절차"를 두 번 써서 ①이 두 번 남았다
        const t = ['제1조(목적) 본문', '제2조(대응지침)', '① 고충처리 절차', '1. 인권 고충', '가. 의뢰', '① 고충처리 절차', '1. 직원 고충', '② 보고체계'].join('\n');
        expect(errorsOf(t).length).toBe(1);
        expect(plan(t)).toBeNull();
    });

    it('조 뒤에 별표·부칙이 이어지면(조가 이미 끝났으면) 옮기지 않는다', () => {
        const text = ['제1조(목적)', '① 가', '가. 나', '1. 참고', '1) 하나', '(1) 둘', '① 셋', '① 넷', '[별표 2] 서식'].join('\n');
        expect(plan(text)?.groups.some((g) => g.kind === 'tail-to-annex') ?? false).toBe(false);
    });
});
