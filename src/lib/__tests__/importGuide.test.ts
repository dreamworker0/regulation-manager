/**
 * 가져오기 도우미(2026-12-03) — 화면 상태마다 한 가지 할 일과 단추를 고르는지 본다.
 */
import { describe, expect, it } from 'vitest';
import type { ParseIssue } from '../../../shared/regulation';
import { explainIssue, importGuide, type GuideInput } from '../importGuide';

const base: GuideInput = {
    hasText: true,
    working: null,
    practice: false,
    isAdmin: true,
    bookParts: 1,
    bookPending: false,
    splitDone: false,
    preamble: 'keep',
    preambleLines: 0,
    preambleToc: false,
    errors: [],
    errorIndex: 0,
    errorFixes: [],
    bulk: null,
    canUndo: false,
    ok: true,
    rows: 12,
    plan: null,
    applied: false,
};
const err = (line: number, code: ParseIssue['code'] = 'DUPLICATE_PATH'): ParseIssue => ({ level: 'error', code, message: '같은 위치에 같은 번호의 조문이 두 번 나옵니다', line });
const ids = (g: GuideInput) => importGuide(g).actions.map((a) => a.id);
const primary = (g: GuideInput) => importGuide(g).actions.find((a) => a.primary)?.id;

describe('가져오기 도우미', () => {
    it('원문이 없으면 파일 열기부터', () => {
        const s = importGuide({ ...base, hasText: false, ok: false });
        expect(s.step).toBe('input');
        expect(primary({ ...base, hasText: false })).toBe('open-file');
        expect(ids({ ...base, hasText: false, practice: true })).toContain('sample');
    });

    it('규정집이면 나누기를 먼저 묻는다 — 관리자는 만들기, 직원은 첫 규정만 남기기', () => {
        const g = { ...base, bookParts: 10, bookPending: true, ok: false, errors: [err(3)], preamble: 'error' as const, preambleLines: 3 };
        const s = importGuide(g);
        expect(s.step).toBe('split');
        expect(s.title).toContain('규정 10개');
        expect(primary(g)).toBe('split-create');
        expect(primary({ ...g, isAdmin: false })).toBe('split-keep-first');
        expect(s.skipped).toEqual([]);
    });

    it('나눌 것이 없는 원문은 나누기 단계를 건너뛴 것으로 보인다', () => {
        expect(importGuide(base).skipped).toEqual(['split']);
        expect(importGuide({ ...base, splitDone: true }).skipped).toEqual([]);
    });

    it('첫 조문 앞 내용을 고르지 않았으면 그것을 묻는다(남겨 두기 추천)', () => {
        const g = { ...base, ok: false, preamble: 'error' as const, preambleLines: 3, errors: [err(1, 'PREAMBLE')] };
        expect(importGuide(g).title).toContain('맨 앞 3줄');
        expect(primary(g)).toBe('preamble-keep');
        // 목차가 들어 있으면 빼기를 권한다(목차는 저절로 만들어진다)
        expect(primary({ ...g, preambleToc: true })).toBe('preamble-exclude');
        expect(importGuide({ ...g, preambleToc: true }).body).toContain('목차');
    });

    it('한 번에 고칠 수 있으면 개별 오류보다 먼저', () => {
        const g = { ...base, ok: false, errors: [err(5), err(9)], bulk: { before: 2, after: 0, lines: 4 } };
        expect(primary(g)).toBe('bulk-apply');
        expect(importGuide(g).body).toContain('2건이 0건');
    });

    it('남은 오류는 하나씩 — 바로 고치기 단추가 있으면 그것이 먼저, 없으면 그 줄로 가기', () => {
        const g = { ...base, ok: false, errors: [err(5), err(9)], errorIndex: 1 };
        const s = importGuide(g);
        expect(s.title).toBe('고칠 곳이 2곳 남았어요 (2번째)');
        expect(s.body).toMatch(/^9행: 같은 위치에 같은 번호의 조문이 두 번 나옵니다 한 조 안에서 번호를 1부터 다시 매긴/);
        expect(primary(g)).toBe('jump-error');
        expect(ids(g)).toContain('next-error');
        const withFix = { ...g, errorFixes: [{ key: 'join-prev', label: '앞 줄에 이어 붙이기' }], canUndo: true };
        expect(primary(withFix)).toBe('fix:join-prev');
        expect(ids(withFix)).toEqual(['fix:join-prev', 'jump-error', 'next-error', 'undo-fix']);
    });

    it('AI 번호 정리(12-04) — 켠 기관만 남은 오류에 단추, 제안이 오면 그것을 먼저 묻는다(규칙 묶음보다는 뒤)', () => {
        const g = { ...base, ok: false, errors: [err(5)] };
        expect(ids(g)).not.toContain('ai-levels');
        expect(ids({ ...g, ai: { available: true, plan: null } })).toEqual(['jump-error', 'ai-levels']);
        const withPlan = { ...g, ai: { available: false, plan: { before: 4, after: 0, lines: 5 } } };
        expect(ids(withPlan)).toEqual(['ai-apply', 'ai-preview', 'ai-dismiss']);
        expect(importGuide(withPlan).body).toContain('4건이 0건');
        expect(primary({ ...withPlan, bulk: { before: 4, after: 1, lines: 2 } })).toBe('bulk-apply');
    });

    it('오류가 없으면 비교, 계획이 나오면 넣기, 넣은 뒤에는 규정 편집으로', () => {
        expect(primary(base)).toBe('compare');
        const plan = { ok: true, changed: 12, added: 12, modified: 0, deleted: 0 };
        expect(primary({ ...base, plan })).toBe('apply');
        expect(importGuide({ ...base, plan }).body).toContain('새로 12개');
        expect(primary({ ...base, plan: { ...plan, changed: 0, added: 0 } })).toBe('go-edit');
        expect(primary({ ...base, plan: { ...plan, ok: false, problem: '초안이 바뀌었습니다' } })).toBe('show-plan');
        expect(importGuide({ ...base, hasText: false, applied: true }).title).toBe('초안에 넣었어요');
    });

    it('읽는 중·계산 중에는 단추 없이 상태만', () => {
        const s = importGuide({ ...base, working: '계산 중…' });
        expect(s.tone).toBe('busy');
        expect(s.actions).toEqual([]);
    });

    // 2026-12-21 사용자 의견 "이게 무슨 말인지 모르겠어" — 조 번호가 겹치면 '1부터 다시 매김' 대신 조 번호 이야기를 한다
    it('조 번호가 두 번 나오면 어느 장의 몇 조인지와 앞의 것이 몇 행인지를 쉬운 말로 알린다', async () => {
        const { parseRegulationText } = await import('../../../shared/regulation');
        const text = ['제1장 총칙', '제1조(목적) 목적', '제5장 보칙', '제38조(문서) 문서', '제38조(보존) 보존'].join('\n');
        const issue = parseRegulationText(text).issues.find((i) => i.code === 'DUPLICATE_PATH')!;
        expect(issue.message).toBe('제5장 안에 제38조이(가) 두 번 나옵니다 — 같은 조 번호를 두 번 썼습니다. 앞의 것은 4행입니다.');
        expect(issue.line).toBe(5);
        expect(explainIssue(issue)).toContain('뒤쪽 조의 번호를 바로잡거나');
        expect(explainIssue(issue)).not.toContain('1부터 다시');
    });
});
