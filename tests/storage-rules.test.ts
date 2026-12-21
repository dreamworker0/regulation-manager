/**
 * Storage 보안 규칙 테스트 (2026-11-15) — storage.rules
 * 실행: npm run test:rules (Firestore·Storage 에뮬레이터를 띄워 실행)
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';

let env: RulesTestEnvironment;
const IMG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]);

beforeAll(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-regulation-rules',
        storage: { rules: readFileSync('storage.rules', 'utf8'), host: '127.0.0.1', port: 9199 },
    });
});
afterAll(async () => {
    await env.cleanup();
});
beforeEach(async () => {
    await env.clearStorage();
    await env.withSecurityRulesDisabled(async (ctx) => {
        const s = ctx.storage();
        await uploadBytes(ref(s, 'organizations/org-a/cert.pdf'), new Uint8Array([1]), { contentType: 'application/pdf' });
        await uploadBytes(ref(s, 'feedbacks/u1/old.jpg'), IMG, { contentType: 'image/jpeg' });
        await uploadBytes(ref(s, 'backups/org-a/b1.json'), new Uint8Array([1]), { contentType: 'application/json' });
        await uploadBytes(ref(s, 'approvalUploads/u1/old-upload-1'), PDF, { contentType: 'application/pdf' });
        await uploadBytes(ref(s, 'organizations/org-a/approvals/reg-1/doc1'), PDF, { contentType: 'application/pdf' });
    });
});

const user = (uid: string, role?: string) => env.authenticatedContext(uid, role ? { role } : {}).storage();
const member = (uid: string, role = 'employee') => env.authenticatedContext(uid, { role, orgId: 'org-a' }).storage();

describe('승인 공문 — 임시 업로드는 본인 폴더에 PDF·JPG·PNG만, 보관 폴더는 아무도 직접 못 연다', () => {
    it('기관 사용자는 본인 폴더에 올리고 지울 수 있다', async () => {
        await assertSucceeds(uploadBytes(ref(member('u1'), 'approvalUploads/u1/new-upload-1'), PDF, { contentType: 'application/pdf' }));
        await assertSucceeds(uploadBytes(ref(member('u1'), 'approvalUploads/u1/new-upload-2'), IMG, { contentType: 'image/jpeg' }));
        await assertSucceeds(deleteObject(ref(member('u1'), 'approvalUploads/u1/old-upload-1')));
    });
    it('남의 폴더·기관 없는 계정·다른 형식·20MB 초과·덮어쓰기·읽기는 막힌다', async () => {
        await assertFails(uploadBytes(ref(member('u1'), 'approvalUploads/u2/new-upload-1'), PDF, { contentType: 'application/pdf' }));
        await assertFails(uploadBytes(ref(user('u1'), 'approvalUploads/u1/new-upload-1'), PDF, { contentType: 'application/pdf' }));
        await assertFails(uploadBytes(ref(member('u1'), 'approvalUploads/u1/new-upload-1'), PDF, { contentType: 'application/zip' }));
        await assertFails(uploadBytes(ref(member('u1'), 'approvalUploads/u1/big-upload-1'), new Uint8Array(20 * 1024 * 1024 + 1), { contentType: 'application/pdf' }));
        await assertFails(uploadBytes(ref(member('u1'), 'approvalUploads/u1/old-upload-1'), PDF, { contentType: 'application/pdf' }));
        await assertFails(uploadBytes(ref(member('u1'), 'approvalUploads/u1/x'), PDF, { contentType: 'application/pdf' }));
        await assertFails(getBytes(ref(member('u1'), 'approvalUploads/u1/old-upload-1')));
        await assertFails(deleteObject(ref(member('u2'), 'approvalUploads/u1/old-upload-1')));
    });
    it('보관된 공문은 기관관리자·시스템관리자도 직접 읽거나 쓰지 못한다(서명 URL로만)', async () => {
        await assertFails(getBytes(ref(member('a1', 'admin'), 'organizations/org-a/approvals/reg-1/doc1')));
        await assertFails(getBytes(ref(user('s1', 'superAdmin'), 'organizations/org-a/approvals/reg-1/doc1')));
        await assertFails(uploadBytes(ref(member('a1', 'admin'), 'organizations/org-a/approvals/reg-1/doc2'), PDF, { contentType: 'application/pdf' }));
    });
});

describe('기관 신청 서류 — 시스템관리자만 읽고, 아무도 직접 쓰지 않는다', () => {
    it('읽기', async () => {
        await assertSucceeds(getBytes(ref(user('s1', 'superAdmin'), 'organizations/org-a/cert.pdf')));
        await assertFails(getBytes(ref(user('a1', 'admin'), 'organizations/org-a/cert.pdf')));
        await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), 'organizations/org-a/cert.pdf')));
    });
    it('쓰기·지우기는 시스템관리자도 막힌다(서버만)', async () => {
        await assertFails(uploadBytes(ref(user('s1', 'superAdmin'), 'organizations/org-a/x.pdf'), new Uint8Array([1]), { contentType: 'application/pdf' }));
        await assertFails(deleteObject(ref(user('s1', 'superAdmin'), 'organizations/org-a/cert.pdf')));
    });
});

describe('의견 첨부 사진 — 본인 폴더, 2MB 미만 그림만, 덮어쓰기 금지', () => {
    it('본인 폴더에 그림을 올릴 수 있다', async () => {
        await assertSucceeds(uploadBytes(ref(user('u1'), 'feedbacks/u1/new.jpg'), IMG, { contentType: 'image/jpeg' }));
    });
    it('남의 폴더·그림이 아닌 파일·2MB 이상·덮어쓰기는 막힌다', async () => {
        await assertFails(uploadBytes(ref(user('u1'), 'feedbacks/u2/new.jpg'), IMG, { contentType: 'image/jpeg' }));
        await assertFails(uploadBytes(ref(user('u1'), 'feedbacks/u1/a.pdf'), IMG, { contentType: 'application/pdf' }));
        await assertFails(uploadBytes(ref(user('u1'), 'feedbacks/u1/big.jpg'), new Uint8Array(2 * 1024 * 1024), { contentType: 'image/jpeg' }));
        await assertFails(uploadBytes(ref(user('u1'), 'feedbacks/u1/old.jpg'), IMG, { contentType: 'image/jpeg' }));
    });
    it('보기는 본인·시스템관리자, 지우기는 시스템관리자만', async () => {
        await assertSucceeds(getBytes(ref(user('u1'), 'feedbacks/u1/old.jpg')));
        await assertSucceeds(getBytes(ref(user('s1', 'superAdmin'), 'feedbacks/u1/old.jpg')));
        await assertFails(getBytes(ref(user('u2'), 'feedbacks/u1/old.jpg')));
        await assertFails(deleteObject(ref(user('u1'), 'feedbacks/u1/old.jpg')));
        await assertSucceeds(deleteObject(ref(user('s1', 'superAdmin'), 'feedbacks/u1/old.jpg')));
    });
});

describe('규정 백업·그 밖의 경로 — 모두 막힌다', () => {
    it('백업은 시스템관리자도 직접 못 읽는다(서명 URL로만)', async () => {
        await assertFails(getBytes(ref(user('s1', 'superAdmin'), 'backups/org-a/b1.json')));
    });
    it('정해지지 않은 경로', async () => {
        await assertFails(uploadBytes(ref(user('u1'), 'anything/x.txt'), new Uint8Array([1]), { contentType: 'text/plain' }));
    });
});
