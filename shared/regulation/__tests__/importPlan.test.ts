import { describe, expect, it } from 'vitest';
import { buildImportPlan, verifyImportPlan, mergeNotes, newImportedId, type ImportPlanInput } from '../importPlan';
import { parseRegulationText } from '../parser';
import { parseRichNote, serializeRichNote, RICH_NOTE_PREFIX } from '../richNote';
import { hashArticles, sha256Hex } from '../hash';
import { buildPaths } from '../paths';
import type { Article } from '../types';
import { TEXT_FA } from './textFixtures';

const parse = (text: string) => {
    const r = parseRegulationText(text);
    expect(r.ok, JSON.stringify(r.issues)).toBe(true);
    return r.rows;
};

/** S1: 빈 초안에 F-A를 가져온 결과 */
async function stateS1(): Promise<Article[]> {
    const plan = await buildImportPlan({ base: [], incoming: parse(TEXT_FA), mode: 'MERGE' });
    expect(plan.ok, JSON.stringify(plan.issues)).toBe(true);
    return plan.rows;
}
const idOf = (rows: Article[], number: string) => rows.find((a) => a.number === number)!.id;

describe('S1 만들기 — 빈 초안에 F-A', () => {
    it('14개 모두 신설, 영구 ID는 N- + 18자리', async () => {
        const plan = await buildImportPlan({ base: [], incoming: parse(TEXT_FA), mode: 'MERGE' });
        expect(plan.summary).toEqual({ added: 14, modified: 0, deleted: 0, moved: 0, unchanged: 0 });
        expect(plan.rows.every((a) => /^N-[0-9a-f]{18}$/.test(a.id))).toBe(true);
    });

    it('새 ID = N- + sha256("{draftHash}|{경로}") 앞 18자리', async () => {
        const plan = await buildImportPlan({ base: [], incoming: parse(TEXT_FA), mode: 'MERGE' });
        const draftHash = await hashArticles([]);
        const a3 = plan.rows.find((a) => a.number === '제3조')!;
        const expected = 'N-' + (await sha256Hex(`${draftHash}|장:제2장/절:제1절/조:제3조`)).slice(0, 18);
        expect(a3.id).toBe(expected);
        expect(await newImportedId(draftHash, '장:제2장/절:제1절/조:제3조')).toBe(expected);
    });

    it('부모 관계가 영구 ID로 이어진다', async () => {
        const s1 = await stateS1();
        expect(s1.find((a) => a.number === '제3조')!.parent).toBe(idOf(s1, '제1절'));
    });
});

describe('T23 같은 원문으로 두 번 계획', () => {
    it('기존 ID 유지, 같은 planHash, 변경 없음', async () => {
        const s1 = await stateS1();
        const input: ImportPlanInput = { base: s1, incoming: parse(TEXT_FA), mode: 'MERGE' };
        const p1 = await buildImportPlan(input);
        const p2 = await buildImportPlan({ ...input, incoming: parse(TEXT_FA) });

        expect(p1.ok).toBe(true);
        expect(p1.summary).toEqual({ added: 0, modified: 0, deleted: 0, moved: 0, unchanged: 14 });
        expect(p1.rows.map((a) => a.id)).toEqual(s1.map((a) => a.id));
        expect(p1.planHash).toBe(p2.planHash);
        expect(p1.planHash).toMatch(/^[0-9a-f]{64}$/);
        expect(await hashArticles(p1.rows)).toBe(await hashArticles(s1));
    });
});

describe('T24 부분 입력 MERGE', () => {
    it('제1장을 붙일 위치로 지정하면 제1조 ID 유지, 나머지 13개 그대로', async () => {
        const s2 = await stateS1();
        const plan = await buildImportPlan({
            base: s2,
            incoming: parse('제1조(목적) 이 규정은 가온복지관 운영의 기준을 정한다.'),
            mode: 'MERGE',
            anchorId: idOf(s2, '제1장'),
        });
        expect(plan.ok, JSON.stringify(plan.issues)).toBe(true);
        expect(plan.summary).toMatchObject({ added: 0, modified: 1, deleted: 0 });

        const changed = plan.items.find((i) => i.status === '수정')!;
        expect(changed.articleId).toBe(idOf(s2, '제1조'));
        expect(changed.fields).toEqual(['body']);
        expect(plan.rows).toHaveLength(14);

        const others = (rows: Article[]) => rows.filter((a) => a.number !== '제1조');
        expect(others(plan.rows)).toEqual(others(s2));
    });

    it('비고 병합: 기존 원문 연혁·표·일반 비고는 남고, 새 연혁이 더해진다', async () => {
        const s2 = await stateS1();
        const plan = await buildImportPlan({
            base: s2,
            incoming: parse('제1조(목적) 바뀐 본문 <개정 2024.3.1>'),
            mode: 'MERGE',
            anchorId: idOf(s2, '제1장'),
        });
        const note = parseRichNote(plan.rows.find((a) => a.number === '제1조')!.note);
        expect(note.ok && note.value.originalHistory).toEqual(['<개정 2020. 1. 1.>', '<개정 2024. 3. 1.>']);
    });

    it('mergeNotes: 입력에 표·비고가 없으면 기존 것을 유지, 연혁은 중복 제거', () => {
        const old = serializeRichNote({
            version: 1,
            tables: [{ caption: '표', rows: [[{ text: '셀', rowspan: 1, colspan: 1, header: false }]] }],
            plainNote: '서명 후 제출',
            originalHistory: ['<개정 2020. 1. 1.>'],
        });
        const incoming = serializeRichNote({ version: 1, tables: [], plainNote: '', originalHistory: ['<개정 2020. 1. 1.>'] });
        const merged = parseRichNote(mergeNotes(old, incoming));
        expect(merged.ok && merged.value).toMatchObject({
            plainNote: '서명 후 제출',
            originalHistory: ['<개정 2020. 1. 1.>'],
        });
        expect(merged.ok && merged.value.tables).toHaveLength(1);
        expect(mergeNotes('', '')).toBe('');
    });
});

describe('T25 REPLACE_SCOPED', () => {
    const TEXT_ART2_WITHOUT_P2 = `제2조(운영 원칙)
① 복지관은 다음 각 호의 원칙을 준수한다.
1. 이용자의 권리를 존중한다.
가. 이용자의 의견을 듣는다.
2. 개인정보를 보호한다.`;

    it('제2조 범위에서 ②만 삭제, 범위 밖은 유지, 경고 표시', async () => {
        const s2 = await stateS1();
        const plan = await buildImportPlan({
            base: s2,
            incoming: parse(TEXT_ART2_WITHOUT_P2),
            mode: 'REPLACE_SCOPED',
            anchorId: idOf(s2, '제1장'),
        });
        expect(plan.ok, JSON.stringify(plan.issues)).toBe(true);
        expect(plan.summary).toEqual({ added: 0, modified: 0, deleted: 1, moved: 0, unchanged: 5 });
        const del = plan.items.find((i) => i.status === '삭제')!;
        expect(del.articleId).toBe(idOf(s2, '②'));
        expect(del.path).toBe('장:제1장/조:제2조/항:②');
        expect(plan.issues).toContainEqual(expect.objectContaining({ level: 'warning', code: 'REPLACE_DELETES' }));
        expect(plan.scope.roots).toEqual(['장:제1장/조:제2조']);
        expect(plan.rows).toHaveLength(13);
    });

    it('같은 입력을 MERGE로 하면 아무것도 삭제하지 않는다', async () => {
        const s2 = await stateS1();
        const plan = await buildImportPlan({
            base: s2,
            incoming: parse(TEXT_ART2_WITHOUT_P2),
            mode: 'MERGE',
            anchorId: idOf(s2, '제1장'),
        });
        expect(plan.summary.deleted).toBe(0);
        expect(plan.rows).toHaveLength(14);
    });

    it('붙일 위치가 조이면 그 조가 범위가 된다 (항만 입력)', async () => {
        const s2 = await stateS1();
        const plan = await buildImportPlan({
            base: s2,
            incoming: parseRegulationText('① 복지관은 다음 각 호의 원칙을 준수한다.').rows,
            mode: 'REPLACE_SCOPED',
            anchorId: idOf(s2, '제2조'),
        });
        expect(plan.ok, JSON.stringify(plan.issues)).toBe(true);
        // ① 아래 호·목(3개)과 ②가 삭제된다
        expect(plan.summary).toMatchObject({ deleted: 4, unchanged: 1 });
        expect(plan.scope.roots).toEqual(['장:제1장/조:제2조']);
    });
});

describe('T26 반영 직전 서버 재검증', () => {
    async function preview() {
        const s2 = await stateS1();
        const input: ImportPlanInput = {
            regulationId: 'reg-1',
            base: s2,
            incoming: parse('제1조(목적) 바뀐 본문'),
            mode: 'MERGE',
            anchorId: idOf(s2, '제1장'),
        };
        const plan = await buildImportPlan(input);
        return { s2, input, expected: { draftHash: plan.draftHash, planHash: plan.planHash } };
    }

    it('변경 없으면 통과', async () => {
        const { input, expected } = await preview();
        expect((await verifyImportPlan(input, expected)).ok).toBe(true);
    });

    it('그 사이 다른 세션이 초안을 바꾸면 DRAFT_CHANGED', async () => {
        const { s2, input, expected } = await preview();
        const changed = s2.map((a) => (a.number === '제4조' ? { ...a, body: '다른 사람이 고침' } : a));
        const r = await verifyImportPlan({ ...input, base: changed }, expected);
        expect(r).toMatchObject({ ok: false, reason: 'DRAFT_CHANGED' });
    });

    it('모드·범위·입력·규정·planHash 중 하나라도 바뀌면 차단', async () => {
        const { s2, input, expected } = await preview();
        const tampered: [string, ImportPlanInput, typeof expected][] = [
            ['mode', { ...input, mode: 'REPLACE_SCOPED' }, expected],
            ['anchor', { ...input, anchorId: idOf(s2, '제2장') }, expected],
            ['incoming', { ...input, incoming: parse('제1조(목적) 몰래 바꾼 본문') }, expected],
            ['regulation', { ...input, regulationId: 'reg-2' }, expected],
            ['planHash', input, { ...expected, planHash: 'f'.repeat(64) }],
        ];
        for (const [what, i, e] of tampered) {
            const r = await verifyImportPlan(i, e);
            expect(r.ok, what).toBe(false);
        }
    });
});

describe('T27 서로 다른 장에 같은 번호', () => {
    const TEXT = `제1장 총칙
제1조(목적) 총칙의 목적
제2장 운영
제1조(운영 목적) 운영의 목적`;

    it('붙일 위치 없이 "제1조"만 넣으면 후보를 보여주고 거부, 초안 불변', async () => {
        const base = (await buildImportPlan({ base: [], incoming: parse(TEXT), mode: 'MERGE' })).rows;
        const plan = await buildImportPlan({ base, incoming: parse('제1조(목적) 덮어쓰기 시도'), mode: 'MERGE' });
        expect(plan.ok).toBe(false);
        expect(plan.issues[0]).toMatchObject({ code: 'CONTEXT_REQUIRED' });
        expect(plan.issues[0]!.message).toContain('장:제1장/조:제1조');
        expect(plan.issues[0]!.message).toContain('장:제2장/조:제1조');
        expect(plan.rows).toEqual(base);
        expect(plan.planHash).toBe('');
    });

    it('제2장을 지정하면 제2장의 제1조만 바뀐다', async () => {
        const base = (await buildImportPlan({ base: [], incoming: parse(TEXT), mode: 'MERGE' })).rows;
        const ch2 = base.find((a) => a.number === '제2장')!.id;
        const plan = await buildImportPlan({ base, incoming: parse('제1조(운영 목적) 새 본문'), mode: 'MERGE', anchorId: ch2 });
        expect(plan.ok).toBe(true);
        const changed = plan.items.filter((i) => i.status === '수정');
        expect(changed).toHaveLength(1);
        expect(changed[0]!.path).toBe('장:제2장/조:제1조');
    });

    it('부모 없는 항만 넣으면 위치를 요구한다', async () => {
        const s1 = await stateS1();
        const plan = await buildImportPlan({ base: s1, incoming: parseRegulationText('③ 새 항').rows, mode: 'MERGE' });
        expect(plan.issues[0]).toMatchObject({ code: 'CONTEXT_REQUIRED' });
    });

    it('없는 위치를 지정하면 ANCHOR_NOT_FOUND', async () => {
        const s1 = await stateS1();
        const plan = await buildImportPlan({ base: s1, incoming: parse('제9조(신설) 본문'), mode: 'MERGE', anchorId: 'nope' });
        expect(plan.issues[0]).toMatchObject({ code: 'ANCHOR_NOT_FOUND' });
    });
});

describe('경로·기타', () => {
    it('부칙이 여러 개면 #2로 구분하고 다시 가져와도 ID가 유지된다', async () => {
        const text = `제1조(목적) 본문
부칙 <제정 2010.1.1>
이 규정은 2010년 1월 1일부터 시행한다.
부칙 <개정 2020.1.1>
이 규정은 2020년 1월 1일부터 시행한다.`;
        const p1 = await buildImportPlan({ base: [], incoming: parse(text), mode: 'MERGE' });
        expect(p1.ok, JSON.stringify(p1.issues)).toBe(true);
        expect([...buildPaths(p1.rows).values()]).toEqual(['조:제1조', '부칙:부칙', '부칙:부칙#2']);

        const p2 = await buildImportPlan({ base: p1.rows, incoming: parse(text), mode: 'MERGE' });
        expect(p2.summary.unchanged).toBe(3);
        expect(p2.rows.map((a) => a.id)).toEqual(p1.rows.map((a) => a.id));
    });

    it('새 조문은 번호에 맞는 자리로 들어간다', async () => {
        const s1 = await stateS1();
        const plan = await buildImportPlan({
            base: s1,
            incoming: parse('제3조의2(취소) 참여자는 취소 의사를 담당자에게 알린다.'),
            mode: 'MERGE',
            anchorId: idOf(s1, '제1절'),
        });
        const numbers = plan.rows.map((a) => a.number);
        expect(numbers.indexOf('제3조의2')).toBe(numbers.indexOf('제3조') + 1);
        expect(plan.summary).toMatchObject({ added: 1, unchanged: 0 });
    });

    it('지원하지 않는 모드·빈 입력은 거부', async () => {
        expect((await buildImportPlan({ base: [], incoming: parse(TEXT_FA), mode: 'REPLACE_ALL' as never })).issues[0]!.code).toBe('INVALID_MODE');
        expect((await buildImportPlan({ base: [], incoming: [], mode: 'MERGE' })).issues[0]!.code).toBe('INVALID_INCOMING');
    });

    it('깨진 리치 비고가 들어오면 계획 단계에서 거부 (T31)', async () => {
        const rows = parse('별표1 서식\n내용');
        rows[0]!.note = RICH_NOTE_PREFIX + '{broken';
        const plan = await buildImportPlan({ base: [], incoming: rows, mode: 'MERGE' });
        expect(plan.ok).toBe(false);
        expect(plan.planHash).toBe('');
    });
});
