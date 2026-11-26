/**
 * HWP 읽기 — 입력 검사·사용 한도·손상 파일 (2026-11-15)
 *  - Base64를 풀기 전에 길이로 자르고, Base64·OLE 머리를 확인한다
 *  - 한도를 넘거나 확인할 수 없으면 파싱을 시작하지 않는다
 *  - 손상 파일은 안내 문구로, 본문은 기록에 남기지 않는다
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assembleImport, parseRegulationText, reflowPdfText, splitRegulationBook } from '../../../shared/regulation';
import { checkHwpInput, hwpLimitPlan, MAX_BASE64_CHARS, MAX_BYTES } from '../validate';
import { handleReadHwp } from '../index';
import { LimitError } from '../limits';

const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
const b64 = (b: Buffer) => b.toString('base64');
const AUTH = { uid: 'u1', token: { orgId: 'o1' } };
const okParse = async () => ({ success: true, fileType: 'hwp', blocks: [{ type: 'paragraph', text: '제1조(목적) 비밀 본문' }] });

afterEach(() => vi.restoreAllMocks());

describe('checkHwpInput', () => {
    it('빈 값·너무 긴 문자열·Base64가 아닌 값·HWP가 아닌 파일을 거른다', () => {
        expect(checkHwpInput(undefined)).toMatchObject({ ok: false, code: 'empty' });
        expect(checkHwpInput('A'.repeat(MAX_BASE64_CHARS + 4))).toMatchObject({ ok: false, code: 'too-large' });
        expect(checkHwpInput('@@@@')).toMatchObject({ ok: false, code: 'not-base64' });
        expect(checkHwpInput('data:application/x-hwp;base64,AAAA')).toMatchObject({ ok: false, code: 'not-base64' });
        expect(checkHwpInput(b64(Buffer.from('PK\x03\x04 hwpx는 zip')))).toMatchObject({ ok: false, code: 'not-hwp' });
        const ok = checkHwpInput(b64(OLE));
        expect(ok.ok && ok.buf.length).toBe(OLE.length);
    });

    it('길이 제한은 7MB 파일의 Base64 길이와 맞다', () => {
        expect(MAX_BASE64_CHARS).toBe(Math.ceil(MAX_BYTES / 3) * 4);
    });
});

describe('hwpLimitPlan', () => {
    it('사람(시간)·기관(하루)·전체(하루) — 기관이 없는 시스템관리자는 기관 한도를 건너뛴다', () => {
        expect(hwpLimitPlan('u1', 'o1').map((l) => `${l.name}:${l.subject}`)).toEqual(['hwpUserHour:u1', 'hwpOrgDay:o1', 'hwpGlobalDay:__global__']);
        expect(hwpLimitPlan('s1', null).map((l) => l.name)).toEqual(['hwpUserHour', 'hwpGlobalDay']);
    });
});

describe('handleReadHwp', () => {
    it('비활성 사용자·삭제된 기관은 한도를 세거나 파싱하기 전에 막는다', async () => {
        const checkLimits = vi.fn().mockResolvedValue(undefined);
        const parse = vi.fn(okParse);
        await expect(handleReadHwp(AUTH, { file: b64(OLE) }, { checkLimits, parse, checkMember: vi.fn().mockResolvedValue('inactive') })).rejects.toMatchObject({ code: 'permission-denied' });
        await expect(handleReadHwp(AUTH, { file: b64(OLE) }, { checkLimits, parse, checkMember: vi.fn().mockResolvedValue('orgDeleted') })).rejects.toMatchObject({ code: 'failed-precondition' });
        await expect(handleReadHwp(AUTH, { file: b64(OLE) }, { checkLimits, parse, checkMember: vi.fn().mockRejectedValue(new Error('down')) })).rejects.toMatchObject({ code: 'unavailable' });
        expect(checkLimits).not.toHaveBeenCalled();
        expect(parse).not.toHaveBeenCalled();
        const checkMember = vi.fn().mockResolvedValue('ok');
        await expect(handleReadHwp(AUTH, { file: b64(OLE) }, { checkLimits, parse, checkMember })).resolves.toBeTruthy();
        expect(checkMember).toHaveBeenCalledWith('u1', 'o1');
    });

    it('정상 파일: 한도를 센 뒤 읽고, 기록에는 크기·개수만 남긴다', async () => {
        const logs: string[] = [];
        vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')));
        const checkLimits = vi.fn().mockResolvedValue(undefined);
        const r = await handleReadHwp(AUTH, { file: b64(OLE) }, { checkLimits, parse: okParse });
        expect(checkLimits).toHaveBeenCalledWith(hwpLimitPlan('u1', 'o1'));
        expect(r.items).toEqual([{ text: '제1조(목적) 비밀 본문' }]);
        expect(logs.join('\n')).not.toContain('비밀 본문');
    });

    it('한도를 넘으면 파싱하지 않는다(resource-exhausted)', async () => {
        const parse = vi.fn(okParse);
        const checkLimits = vi.fn().mockRejectedValue(new LimitError('너무 자주', 'exceeded'));
        await expect(handleReadHwp(AUTH, { file: b64(OLE) }, { checkLimits, parse })).rejects.toMatchObject({ code: 'resource-exhausted' });
        expect(parse).not.toHaveBeenCalled();
    });

    it('한도를 확인할 수 없으면 파싱하지 않는다(fail-closed)', async () => {
        const parse = vi.fn(okParse);
        const checkLimits = vi.fn().mockRejectedValue(new LimitError('확인 불가', 'unavailable'));
        await expect(handleReadHwp(AUTH, { file: b64(OLE) }, { checkLimits, parse })).rejects.toMatchObject({ code: 'unavailable' });
        expect(parse).not.toHaveBeenCalled();
    });

    it('입력이 잘못되면 한도도 세지 않는다', async () => {
        const checkLimits = vi.fn();
        await expect(handleReadHwp(AUTH, { file: '@@@@' }, { checkLimits, parse: okParse })).rejects.toMatchObject({ code: 'invalid-argument' });
        expect(checkLimits).not.toHaveBeenCalled();
    });

    it('로그인·기관 없음은 거부', async () => {
        await expect(handleReadHwp(undefined, { file: b64(OLE) }, { checkLimits: vi.fn(), parse: okParse })).rejects.toMatchObject({ code: 'unauthenticated' });
        await expect(handleReadHwp({ uid: 'u', token: {} }, { file: b64(OLE) }, { checkLimits: vi.fn(), parse: okParse })).rejects.toMatchObject({ code: 'permission-denied' });
    });

    it('손상 파일(OLE 머리만 맞는 깨진 파일)은 실제 kordoc에서 안내 문구로 끝난다', async () => {
        const kordoc = (await import('kordoc')) as unknown as { parse: (b: ArrayBuffer) => Promise<{ success: boolean; fileType?: string }> };
        const broken = Buffer.concat([OLE, Buffer.alloc(600, 7)]);
        vi.spyOn(console, 'error').mockImplementation(() => {});
        await expect(
            handleReadHwp(AUTH, { file: b64(broken) }, { checkLimits: vi.fn().mockResolvedValue(undefined), parse: (b) => kordoc.parse(b) as never }),
        ).rejects.toMatchObject({ code: 'invalid-argument', message: expect.stringContaining('손상') });
    });
});

// 2026-11-26 PDF도 같은 함수로 — 시험 PDF 두 개는 한컴오피스(HWPFrame.HwpObject)로 글·표를 넣어 PDF로 저장했다
describe('PDF 읽기', () => {
    const PDF = Buffer.from('%PDF-1.7\n%âãÏÓ\n');
    const fixture = (name: string) => readFileSync(resolve(__dirname, 'fixtures', name));
    const kordocParse = async (b: ArrayBuffer) => ((await import('kordoc')) as unknown as { parse: (b: ArrayBuffer) => Promise<never> }).parse(b);

    it('입력 검사는 PDF 머리를 받고 형식을 알려 준다', () => {
        expect(checkHwpInput(b64(PDF))).toMatchObject({ ok: true, kind: 'pdf' });
        expect(checkHwpInput(b64(OLE))).toMatchObject({ ok: true, kind: 'hwp' });
        expect(checkHwpInput(b64(Buffer.from('PK\x03\x04 zip')))).toMatchObject({ ok: false, message: expect.stringContaining('PDF') });
    });

    it('PDF 머리인데 kordoc이 다른 형식으로 읽으면 받지 않고, 스캔본은 따로 안내한다', async () => {
        const checkLimits = vi.fn().mockResolvedValue(undefined);
        await expect(handleReadHwp(AUTH, { file: b64(PDF) }, { checkLimits, parse: okParse })).rejects.toMatchObject({ code: 'invalid-argument', message: expect.stringContaining('PDF를 읽지 못했습니다') });
        const scanned = async () => ({ success: false, fileType: 'pdf', isImageBased: true, error: 'no text' });
        await expect(handleReadHwp(AUTH, { file: b64(PDF) }, { checkLimits, parse: scanned })).rejects.toMatchObject({ message: expect.stringContaining('스캔') });
        const locked = async () => ({ success: false, fileType: 'pdf', error: 'PasswordException' });
        await expect(handleReadHwp(AUTH, { file: b64(PDF) }, { checkLimits, parse: locked })).rejects.toMatchObject({ message: expect.stringContaining('암호가 걸린 PDF') });
    });

    it('실제 kordoc: 낱자 단위로 넘어간 긴 조문이 한 줄로, 규정집 두 개로 나뉘고 분석 오류가 없다', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const r = await handleReadHwp(AUTH, { file: b64(fixture('regulation-sample.pdf')) }, { checkLimits: vi.fn().mockResolvedValue(undefined), parse: kordocParse });
        const { text, tables } = assembleImport(r.items);
        expect(text.split('\n')).toContain(
            '제1조(목적) 이 규정은 사회복지법인 테스트복지관의 조직과 운영에 관하여 필요한 사항을 정함으로써 기관 운영의 효율성과 투명성을 높이고 이용자의 권리를 보장하는 것을 목적으로 한다.',
        );
        const parts = splitRegulationBook(text, tables);
        expect(parts.map((p) => p.name)).toEqual(['운영규정', '인사규정']);
        const parsed = parseRegulationText(parts[0]!.text, { preamble: 'exclude' });
        expect(parsed.issues.filter((i) => i.level === 'error')).toEqual([]);
        expect(parsed.rows.filter((a) => a.type === '호').map((a) => a.number)).toEqual(['1.', '2.', '1.']);
    }, 60000);

    it('실제 kordoc: 낱말 경계 띄어쓰기를 지키고, 별표의 표를 표로 붙인다', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const r = await handleReadHwp(AUTH, { file: b64(fixture('table-sample.pdf')) }, { checkLimits: vi.fn().mockResolvedValue(undefined), parse: kordocParse });
        const { text, tables } = assembleImport(r.items);
        expect(text).toContain('공정하고 투명한 여비 집행');
        expect(tables).toHaveLength(1);
        expect(tables[0]!.rows.map((row) => row.map((c) => c.text))).toEqual([
            ['구분', '일비', '숙박비'],
            ['관장', '30,000원', '실비'],
            ['직원', '20,000원', '70,000원'],
        ]);
        const parsed = parseRegulationText(text, { preamble: 'exclude', tables });
        expect(parsed.issues.filter((i) => i.level === 'error')).toEqual([]);
        expect(parsed.rows.find((a) => a.type === '별표')!.note).toContain('70,000원');
    }, 60000);

    // 2026-11-26 그림 — 서버는 운영과 같이 images: true로 읽고, 그림 바이트를 자리와 함께 넘긴다
    const kordocWithImages = async (b: ArrayBuffer) => ((await import('kordoc')) as unknown as { parse: (b: ArrayBuffer, o: object) => Promise<never> }).parse(b, { images: true });
    it('실제 kordoc: 그림이 든 HWP는 그 자리에 [그림 1] 줄과 PNG 바이트, 분석하면 제2조 비고에 붙는다', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const r = await handleReadHwp(AUTH, { file: b64(fixture('image-sample.hwp')) }, { checkLimits: vi.fn().mockResolvedValue(undefined), parse: kordocWithImages });
        const { text } = assembleImport(r.items);
        const lines = text.split('\n');
        expect(lines.indexOf('[그림 1]')).toBe(lines.findIndex((l) => l.startsWith('제2조(조직)')) + 1);
        const { images } = assembleImport(r.items);
        expect(images).toHaveLength(1);
        expect(images[0]?.mime).toBe('image/png');
        // 화면이 줄인 뒤(여기서는 그대로) 분석기에 넘기면 제2조 비고에 붙는다
        const rich = images.map((g) => (g ? { mime: 'image/png' as const, data: g.data, width: 200, height: 100, caption: '' } : null));
        const parsed = parseRegulationText(text, { preamble: 'exclude', images: rich });
        expect(parsed.issues.filter((i) => i.code === 'IMAGE_NOT_IMPORTED')).toHaveLength(0);
        expect(parsed.rows.map((a) => a.type)).toEqual(['조', '조', '조', '부칙']);
        expect(parsed.rows[1]!.note).toContain('"images"');
    }, 60000);

    it('실제 kordoc: 그림이 든 PDF도 그림 바이트를 넘기고(그림 목록의 파일 이름으로 이음), 앞 조문에 붙은 부칙은 줄 보정으로 되살린다', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const r = await handleReadHwp(AUTH, { file: b64(fixture('image-sample.pdf')) }, { checkLimits: vi.fn().mockResolvedValue(undefined), parse: kordocWithImages });
        const { text } = assembleImport(r.items);
        expect(text).toContain('[그림 1]');
        expect(assembleImport(r.items).images[0]?.mime).toBe('image/png');
        expect(text).toMatch(/둔다\. 부칙/); // kordoc이 붙여 낸 그대로
        const fixed = reflowPdfText(text);
        const parsed = parseRegulationText(fixed, { preamble: 'exclude' });
        expect(parsed.rows.map((a) => a.type)).toEqual(['조', '조', '조', '부칙']);
        expect(parsed.rows[2]!.body).toBe('부서는 기획팀과 운영팀으로 둔다.');
    }, 60000);
});

// 2026-11-16 운영 503 — firebase-functions가 만든 이름 붙은 앱이 있어도 기본 앱을 만든다
describe('ensureDefaultApp', () => {
    it('이름 붙은 앱만 있으면 기본 앱을 새로 만들어 getFirestore가 동작한다', async () => {
        const { getApp, getApps, initializeApp, deleteApp } = await import('firebase-admin/app');
        const { getFirestore } = await import('firebase-admin/firestore');
        const { ensureDefaultApp } = await import('../limits');
        for (const a of getApps()) await deleteApp(a);
        initializeApp({ projectId: 'demo-test' }, '__FIREBASE_FUNCTIONS_SDK__');
        expect(() => getApp()).toThrow();
        ensureDefaultApp();
        expect(getApp().name).toBe('[DEFAULT]');
        expect(() => getFirestore()).not.toThrow();
        ensureDefaultApp(); // 두 번 불러도 그대로
        expect(getApps().filter((a) => a.name === '[DEFAULT]')).toHaveLength(1);
        for (const a of getApps()) await deleteApp(a);
    });
});

