/**
 * 비고 속 그림(2026-11-26, 원본 명세에 없는 결정) — 형식 검사·한도·기존 비고와 같은 직렬화(=해시)·병합에서 유지.
 */
import { describe, expect, it } from 'vitest';
import {
    imageFingerprint,
    keepOriginalHistory,
    LIMITS,
    mergeNotes,
    noteToLines,
    parseRichNote,
    RICH_NOTE_PREFIX,
    richNoteTextLength,
    serializeRichNote,
    validateArticles,
    type Article,
    type RichImage,
    type RichNote,
} from '..';

const PNG1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const img = (over: Partial<RichImage> = {}): RichImage => ({ mime: 'image/png', data: PNG1x1, width: 1, height: 1, caption: '', ...over });
const note = (over: Partial<RichNote> = {}): RichNote => ({ version: 1, tables: [], plainNote: '', originalHistory: [], ...over });
const art = (id: string, n: string, order: number): Article => ({ id, order, type: '조', number: `제${order}조`, title: '목적', body: '본문', note: n, parent: '' });

describe('직렬화', () => {
    it('그림이 없으면 그림 기능 전과 똑같은 문자열(키 순서·images 키 없음)', () => {
        const before = note({ originalHistory: ['<개정 2020. 1. 1.>'] });
        const legacy = RICH_NOTE_PREFIX + JSON.stringify({ version: 1, tables: [], plainNote: '', originalHistory: ['<개정 2020. 1. 1.>'] });
        expect(serializeRichNote(before)).toBe(legacy);
        expect(serializeRichNote({ ...before, images: [] })).toBe(legacy);
        expect(serializeRichNote(note({ plainNote: '일반 비고', images: [] }))).toBe('일반 비고');
        // 읽고 다시 써도 그대로
        const r = parseRichNote(legacy);
        expect(r.ok && serializeRichNote(r.value)).toBe(legacy);
        expect(r.ok && 'images' in r.value).toBe(false);
    });

    it('그림만 있어도 리치 비고로 저장하고, 읽으면 그대로 돌아온다', () => {
        const s = serializeRichNote(note({ images: [img({ caption: '조직도' })] }));
        expect(s.startsWith(RICH_NOTE_PREFIX)).toBe(true);
        const r = parseRichNote(s);
        expect(r.ok && r.value.images).toEqual([img({ caption: '조직도' })]);
    });
});

describe('형식 검사·한도', () => {
    const bad = (images: unknown) => parseRichNote(RICH_NOTE_PREFIX + JSON.stringify({ ...note(), images }));
    it('PNG·JPEG·Base64·크기를 하나하나 확인한다', () => {
        expect(bad('x').ok).toBe(false);
        expect(bad([{ ...img(), mime: 'image/svg+xml' }]).ok).toBe(false); // 스크립트가 들 수 있는 형식은 받지 않는다
        expect(bad([{ ...img(), data: 'not base64!' }]).ok).toBe(false);
        expect(bad([{ ...img(), width: 0 }]).ok).toBe(false);
        expect(bad([{ ...img(), height: LIMITS.maxImageSide + 1 }]).ok).toBe(false);
        expect(bad([{ ...img(), caption: 3 }]).ok).toBe(false);
        expect(bad([img(), img({ mime: 'image/jpeg' })]).ok).toBe(true);
    });

    it('그림 하나·비고 하나·개수 한도', () => {
        const big = 'A'.repeat(LIMITS.maxImageChars + 4);
        const r1 = bad([img({ data: big })]);
        expect(!r1.ok && r1.issues[0]!.code).toBe('RICH_NOTE_LIMIT');
        const half = 'A'.repeat(Math.ceil(LIMITS.maxNoteImageChars / 2 / 4) * 4 + 4);
        expect(bad([img({ data: half }), img({ data: half })]).ok).toBe(false);
        expect(bad(Array.from({ length: LIMITS.maxImagesPerNote + 1 }, () => img())).ok).toBe(false);
    });

    it('비고 글자 수 한도는 그림 데이터를 빼고 세고, 규정 전체 그림 합계는 따로 막는다', () => {
        const data = 'A'.repeat(300_000);
        const n = serializeRichNote(note({ plainNote: '짧은 비고', images: [img({ data })] }));
        expect(n.length).toBeGreaterThan(LIMITS.maxNoteChars);
        expect(richNoteTextLength(n)).toBeLessThan(LIMITS.maxNoteChars);
        expect(validateArticles([art('a', n, 10)])).toEqual([]);
        const many = Array.from({ length: Math.ceil(LIMITS.maxRegulationImageChars / data.length) + 1 }, (_, i) => art(`a${i}`, n, (i + 1) * 10));
        expect(validateArticles(many).map((i) => i.code)).toContain('IMAGES_TOO_LARGE');
    });
});

describe('다른 기능에서 그림 유지', () => {
    it('가져오기 병합: 새 입력에 그림이 없으면 기존 그림을 남긴다', () => {
        const old = serializeRichNote(note({ images: [img({ caption: '옛 그림' })] }));
        const merged = parseRichNote(mergeNotes(old, serializeRichNote(note({ originalHistory: ['<개정 2024. 1. 1.>'] }))));
        expect(merged.ok && merged.value.images?.[0]!.caption).toBe('옛 그림');
        const replaced = parseRichNote(mergeNotes(old, serializeRichNote(note({ images: [img({ caption: '새 그림' })] }))));
        expect(replaced.ok && replaced.value.images?.map((g) => g.caption)).toEqual(['새 그림']);
    });

    it('원문 연혁 유지(keepOriginalHistory)에서도 새 비고의 그림을 지우지 않는다', () => {
        const old = serializeRichNote(note({ originalHistory: ['<개정 2020. 1. 1.>'] }));
        const r = parseRichNote(keepOriginalHistory(old, serializeRichNote(note({ images: [img()] }))));
        expect(r.ok && r.value.images).toHaveLength(1);
        expect(r.ok && r.value.originalHistory).toEqual(['<개정 2020. 1. 1.>']);
    });

    it('신구대비 줄에는 데이터 대신 크기·지문이 나와, 그림이 바뀌면 줄이 달라진다', () => {
        const a = noteToLines(serializeRichNote(note({ images: [img({ caption: '조직도' })] })));
        expect(a).toEqual([`[그림 1 조직도] 1×1 #${imageFingerprint(PNG1x1)}`]);
        const b = noteToLines(serializeRichNote(note({ images: [img({ caption: '조직도', data: PNG1x1.replace('A', 'B') })] })));
        expect(b).not.toEqual(a);
    });
});

describe('가져오기 분석기 — [그림 n] 자리의 그림을 바로 앞 조문 비고에 붙인다', () => {
    it('조문에 붙이고, 못 꺼낸 그림·첫 조문 앞 그림·한도 넘는 그림은 알린다', async () => {
        const { parseRegulationText, splitRegulationBook } = await import('..');
        const text = ['[그림 1]', '제1조(조직) 조직은 다음과 같다.', '[그림 2]', '제2조(서식) 서식은 별지와 같다.', '[그림 3]'].join('\n');
        const r = parseRegulationText(text, { preamble: 'exclude', images: [img({ caption: '표지' }), img({ caption: '조직도' }), null] });
        const first = parseRichNote(r.rows[0]!.note);
        expect(first.ok && first.value.images?.map((g) => g.caption)).toEqual(['조직도']);
        expect(r.rows[0]!.body).toBe('조직은 다음과 같다.');
        expect(r.rows[1]!.note).toBe('');
        const msgs = r.issues.filter((i) => i.code === 'IMAGE_NOT_IMPORTED').map((i) => `${i.line}:${i.message.slice(0, 22)}`);
        expect(msgs).toEqual(['1:그림 1은(는) 첫 조문 앞에 있어 붙일', '5:그림 3은(는) 형식(EMF·WMF 등)']);
        expect(r.ok).toBe(true);

        const many = ['제1조(조직) 조직', ...Array.from({ length: LIMITS.maxImagesPerNote + 1 }, (_, i) => `[그림 ${i + 1}]`)].join('\n');
        const r2 = parseRegulationText(many, { images: Array.from({ length: LIMITS.maxImagesPerNote + 1 }, () => img()) });
        const n2 = parseRichNote(r2.rows[0]!.note);
        expect(n2.ok && n2.value.images).toHaveLength(LIMITS.maxImagesPerNote);
        expect(r2.issues.some((i) => i.message.includes('한도'))).toBe(true);
        expect(r2.ok).toBe(true);

        // 규정집 나누기 — 그림 번호를 규정마다 1부터, 그림도 따라간다
        const book = ['운영규정', '제1조(목적) 목적', '[그림 1]', '부칙', '이 규정은 시행한다.', '인사규정', '제1조(목적) 인사', '[그림 2]'].join('\n');
        const parts = splitRegulationBook(book, [], [img({ caption: 'A' }), img({ caption: 'B' })]);
        expect(parts[1]!.text).toContain('[그림 1]');
        expect(parts[1]!.images.map((g) => g?.caption)).toEqual(['B']);
        expect(parts[0]!.images.map((g) => g?.caption)).toEqual(['A']);
    });
});
