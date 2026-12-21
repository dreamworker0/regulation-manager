/**
 * approvalDocs.test.ts — 승인 공문 보관함 (2026-12-21)
 *
 * 고정하는 계약:
 *   - 기능 토글이 꺼져 있으면 아무것도 못 한다
 *   - 기관관리자·그 규정 편집자만(일반 직원은 막힘), 연습용 규정은 막힘
 *   - 파일은 앞부분으로 PDF·JPG·PNG인지 다시 본다 — 아니면 등록하지 않고 임시 파일을 지운다
 *   - 파일 크기·규정당 개수·기관 용량 한도
 *   - 등록하면 기관 폴더로 옮기고 정보 문서·용량을 쓴다. 지우기는 기관관리자 또는 올린 사람
 */
jest.mock('../utils/rateLimit', () => ({ checkRateLimitByUid: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../utils/constants', () => ({ getRateLimits: jest.fn().mockResolvedValue({ max: 120, windowSec: 3600 }) }));
jest.mock('../core/sentry', () => ({ captureError: jest.fn(), flushSentry: jest.fn().mockResolvedValue(undefined) }));
jest.mock('firebase-admin/auth', () => ({ getAuth: jest.fn() }));
jest.mock('../core/appCheck', () => ({ ENFORCE_APP_CHECK: false }));
const mockChange = jest.fn().mockResolvedValue(undefined);
jest.mock('../services/audit/changeAudit', () => ({ writeChangeEntries: (...a: unknown[]) => mockChange(...a) }));

let role = 'admin';
jest.mock('../regulation/access', () => ({
    actorOf: (req: { auth: { uid: string } }) => ({ uid: req.auth.uid, name: '박관리', email: '', orgId: 'org1', role: 'employee' }),
    requireOrgMember: () => undefined,
    requireActiveMember: async (actor: { role: string }) => {
        actor.role = role;
    },
}));

let reg: Record<string, unknown>;
jest.mock('../regulation/store', () => ({ getRegulation: async () => ({ ref: {}, reg }) }));

// ── Storage 흉내 ──
let files: Map<string, { bytes: Buffer }>;
const bucket = {
    name: 'demo-bucket',
    file: (path: string) => ({
        exists: async () => [files.has(path)],
        getMetadata: async () => [{ size: String(files.get(path)?.bytes.length ?? 0) }],
        download: async ({ end }: { end: number }) => [files.get(path)!.bytes.subarray(0, end + 1)],
        move: async (to: string) => {
            files.set(to, files.get(path)!);
            files.delete(path);
        },
        setMetadata: async () => undefined,
        delete: async () => {
            files.delete(path);
        },
        getSignedUrl: async () => ['https://signed.example/x'],
    }),
    deleteFiles: jest.fn(),
};

// ── Firestore 흉내 ──
let docs: Map<string, Record<string, unknown>>;
let org: Record<string, unknown>;
const get = (path: string) => {
    const d = path === 'organizations/org1' ? org : docs.get(path);
    return { exists: !!d, data: () => d, get: (k: string) => k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown> | undefined)?.[p], d) };
};
const docRef = (path: string) => ({ path, get: async () => get(path), set: jest.fn() });
const db = {
    doc: (path: string) => docRef(path),
    collection: (path: string) => ({
        doc: (id: string) => docRef(`${path}/${id}`),
        count: () => ({ get: async () => ({ data: () => ({ count: [...docs.keys()].filter((k) => k.startsWith(path + '/')).length }) }) }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
            get: async (ref: { path: string }) => get(ref.path),
            set: (ref: { path: string }, v: Record<string, unknown>) => {
                // FieldValue.increment 흉내({ inc: n })는 더한다
                const cur = { ...(docs.get(ref.path) ?? {}) };
                for (const [k, x] of Object.entries(v)) cur[k] = x && typeof x === 'object' && 'inc' in x ? Number(cur[k] ?? 0) + (x as { inc: number }).inc : x;
                docs.set(ref.path, cur);
            },
            create: (ref: { path: string }, v: Record<string, unknown>) => docs.set(ref.path, v),
            delete: (ref: { path: string }) => docs.delete(ref.path),
        }),
};
jest.mock('../core/firebase', () => ({ db, storage: { bucket: () => bucket } }));
jest.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'TS', increment: (n: number) => ({ inc: n }) } }));
jest.mock('firebase-functions/v2/https', () => ({
    onCall: (_opts: unknown, handler: (req: unknown) => unknown) => handler,
    HttpsError: class HttpsError extends Error {
        code: string;
        constructor(code: string, message: string) {
            super(message);
            this.code = code;
        }
    },
}));

import { registerApprovalDoc, getApprovalDocUrl, deleteApprovalDoc } from '../regulation/approvalDocs';

type H = (req: Record<string, unknown>) => Promise<Record<string, unknown>>;
const register = registerApprovalDoc as unknown as H;
const getUrl = getApprovalDocUrl as unknown as H;
const remove = deleteApprovalDoc as unknown as H;
const auth = (uid = 'u1') => ({ uid, token: {} });
const PDF = Buffer.from('%PDF-1.7\n...본문');
const meta = { issuer: '법인 이사회', docNumber: '법인-2026-12', approvedOn: '2026-12-01', commitId: '', memo: '', fileName: '승인공문.pdf' };
const DOCS = 'organizations/org1/regulations/r1/approvalDocs';
const call = (h: H, data: Record<string, unknown>, uid = 'u1') => h({ auth: auth(uid), data: { orgId: 'org1', regId: 'r1', ...data } });

beforeEach(() => {
    jest.clearAllMocks();
    role = 'admin';
    reg = { name: '인사규정', status: 'active', editorUids: ['ed1'] };
    org = { features: { approvalArchive: true } };
    files = new Map([['approvalUploads/u1/upload-0001', { bytes: PDF }]]);
    docs = new Map();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('registerApprovalDoc', () => {
    it('PDF를 기관 폴더로 옮기고 정보 문서·기관 용량을 쓴다', async () => {
        const { docId } = await call(register, { uploadId: 'upload-0001', meta });
        expect(files.has('approvalUploads/u1/upload-0001')).toBe(false);
        expect(files.has(`organizations/org1/approvals/r1/${docId}`)).toBe(true);
        expect(docs.get(`${DOCS}/${docId}`)).toMatchObject({ issuer: '법인 이사회', contentType: 'application/pdf', size: PDF.length, fileName: '승인공문.pdf', uploadedBy: { uid: 'u1' } });
        expect(docs.get('organizations/org1/approvalUsage/total')).toMatchObject({ bytes: PDF.length, count: 1 });
        expect(mockChange).toHaveBeenCalledWith([expect.objectContaining({ action: 'regulation.approvalDoc.add', regTitle: '인사규정' })]);
    });

    it('기능 토글이 꺼져 있으면 막는다', async () => {
        org = { features: {} };
        await expect(call(register, { uploadId: 'upload-0001', meta })).rejects.toMatchObject({ code: 'failed-precondition' });
    });

    it('편집자가 아닌 직원은 막고, 그 규정 편집자는 된다', async () => {
        role = 'employee';
        await expect(call(register, { uploadId: 'upload-0001', meta })).rejects.toMatchObject({ code: 'permission-denied' });
        files.set('approvalUploads/ed1/upload-0002', { bytes: PDF });
        await expect(call(register, { uploadId: 'upload-0002', meta }, 'ed1')).resolves.toHaveProperty('docId');
    });

    it('연습용 규정은 막는다', async () => {
        reg = { ...reg, practice: true };
        await expect(call(register, { uploadId: 'upload-0001', meta })).rejects.toMatchObject({ code: 'failed-precondition' });
    });

    it('PDF·JPG·PNG가 아니면 등록하지 않고 임시 파일을 지운다', async () => {
        files.set('approvalUploads/u1/upload-0001', { bytes: Buffer.from('MZ\x90\x00 실행 파일') });
        await expect(call(register, { uploadId: 'upload-0001', meta })).rejects.toThrow('PDF·JPG·PNG');
        expect(files.size).toBe(0);
        expect(docs.size).toBe(0);
    });

    it('승인 기관이 비면 막는다', async () => {
        await expect(call(register, { uploadId: 'upload-0001', meta: { ...meta, issuer: ' ' } })).rejects.toMatchObject({ code: 'invalid-argument' });
    });

    it('파일 크기·기관 용량 한도', async () => {
        files.set('approvalUploads/u1/upload-0001', { bytes: Buffer.concat([PDF, Buffer.alloc(20 * 1024 * 1024)]) });
        await expect(call(register, { uploadId: 'upload-0001', meta })).rejects.toThrow('너무 큽니다');
        files.set('approvalUploads/u1/upload-0001', { bytes: PDF });
        docs.set('organizations/org1/approvalUsage/total', { bytes: 500 * 1024 * 1024 - 5, count: 300 });
        await expect(call(register, { uploadId: 'upload-0001', meta })).rejects.toMatchObject({ code: 'resource-exhausted' });
        // 옮겼던 파일도 남기지 않는다
        expect([...files.keys()].filter((k) => k.startsWith('organizations/'))).toEqual([]);
    });

    it('고른 판이 확정본이 아니면 막고, 확정본이면 판 이름을 적는다', async () => {
        await expect(call(register, { uploadId: 'upload-0001', meta: { ...meta, commitId: 'c9' } })).rejects.toThrow('고른 판');
        files.set('approvalUploads/u1/upload-0001', { bytes: PDF });
        docs.set('organizations/org1/regulations/r1/commits/c1', { status: 'COMMITTED', version: 'v1.2', effective: '2026-12-01' });
        const { docId } = await call(register, { uploadId: 'upload-0001', meta: { ...meta, commitId: 'c1' } });
        expect(docs.get(`${DOCS}/${docId}`)).toMatchObject({ commitId: 'c1', version: { version: 'v1.2', effective: '2026-12-01' } });
    });
});

describe('보기·지우기', () => {
    beforeEach(() => {
        docs.set(`${DOCS}/d1`, { issuer: '화성시', size: 100, fileName: '시 승인.pdf', uploadedBy: { uid: 'ed1' } });
        docs.set('organizations/org1/approvalUsage/total', { bytes: 100, count: 1 });
        files.set('organizations/org1/approvals/r1/d1', { bytes: PDF });
    });

    it('서명 URL을 주고 열람을 기록한다', async () => {
        await expect(call(getUrl, { docId: 'd1' })).resolves.toEqual({ url: 'https://signed.example/x' });
        expect(mockChange).toHaveBeenCalledWith([expect.objectContaining({ action: 'regulation.approvalDoc.view', targetName: '화성시' })]);
    });

    it('올린 사람이 아닌 편집자는 지우지 못하고, 기관관리자·올린 사람은 지운다', async () => {
        role = 'employee';
        reg = { ...reg, editorUids: ['ed1', 'ed2'] };
        await expect(call(remove, { docId: 'd1' }, 'ed2')).rejects.toMatchObject({ code: 'permission-denied' });
        await call(remove, { docId: 'd1' }, 'ed1');
        expect(docs.has(`${DOCS}/d1`)).toBe(false);
        expect(files.has('organizations/org1/approvals/r1/d1')).toBe(false);
        expect(docs.get('organizations/org1/approvalUsage/total')).toMatchObject({ bytes: 0, count: 0 });
    });
});
