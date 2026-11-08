/**
 * Firestore 보안 규칙 테스트 — 설계 04 §5.
 * 실행: npm run test:rules (Firestore 에뮬레이터를 띄워 실행)
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
    assertFails,
    assertSucceeds,
    initializeTestEnvironment,
    type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, collection, query, where } from 'firebase/firestore';

let env: RulesTestEnvironment;
const ORG = 'org-a';
const REG = `organizations/${ORG}/regulations/reg-1`;

beforeAll(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-regulation-rules',
        firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
    });
});
afterAll(async () => {
    await env.cleanup();
});

beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, REG), { orgId: ORG, name: '운영규정', editorUids: ['editor-1'], status: 'active' });
        await setDoc(doc(db, `${REG}/draftRevisions/rev-1`), { state: 'active' });
        await setDoc(doc(db, `${REG}/draftRevisions/rev-1/chunks/0000`), { index: 0, items: [] });
        await setDoc(doc(db, `${REG}/commits/C-1`), { status: 'COMMITTED', sequence: 1 });
        await setDoc(doc(db, `${REG}/commits/C-2`), { status: 'PREPARING', sequence: 2 });
        await setDoc(doc(db, `${REG}/commits/C-1/snapshotChunks/0000`), { index: 0, items: [] });
        await setDoc(doc(db, `${REG}/corrections/R-1`), { seq: 1 });
        await setDoc(doc(db, `${REG}/backups/B-1`), { id: 'B-1' });
        await setDoc(doc(db, `users/emp-1`), { email: 'e@test', organizationId: ORG, role: 'employee' });
    });
});

const as = (uid: string, role: string, orgId = ORG) => env.authenticatedContext(uid, { role, orgId }).firestore();
const admin = () => as('admin-1', 'admin');
const editor = () => as('editor-1', 'employee');
const employee = () => as('emp-1', 'employee');
const otherOrg = () => as('admin-x', 'admin', 'org-b');
const anon = () => env.unauthenticatedContext().firestore();

describe('규정 문서', () => {
    it('같은 기관 멤버는 읽기, 다른 기관·비로그인은 거부', async () => {
        await assertSucceeds(getDoc(doc(employee(), REG)));
        await assertFails(getDoc(doc(otherOrg(), REG)));
        await assertFails(getDoc(doc(anon(), REG)));
    });
    it('클라이언트 쓰기는 기관관리자도 거부 — 쓰기는 Cloud Functions만', async () => {
        await assertFails(setDoc(doc(admin(), REG), { name: '바꿈' }, { merge: true }));
        await assertFails(setDoc(doc(admin(), `${REG}/commits/C-9`), { status: 'COMMITTED' }));
        await assertFails(setDoc(doc(admin(), `${REG}/draftRevisions/rev-9`), { state: 'active' }));
    });
});

describe('초안 — 편집 권한자만 (D-10)', () => {
    it('기관관리자·지정 편집자는 읽기 가능', async () => {
        await assertSucceeds(getDoc(doc(admin(), `${REG}/draftRevisions/rev-1/chunks/0000`)));
        await assertSucceeds(getDoc(doc(editor(), `${REG}/draftRevisions/rev-1/chunks/0000`)));
    });
    it('일반 직원·다른 기관은 거부', async () => {
        await assertFails(getDoc(doc(employee(), `${REG}/draftRevisions/rev-1/chunks/0000`)));
        await assertFails(getDoc(doc(otherOrg(), `${REG}/draftRevisions/rev-1`)));
    });
    it('편집자는 다른 규정의 초안을 못 읽는다', async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
            const db = ctx.firestore();
            await setDoc(doc(db, `organizations/${ORG}/regulations/reg-2`), { orgId: ORG, editorUids: [] });
            await setDoc(doc(db, `organizations/${ORG}/regulations/reg-2/draftRevisions/rev-1`), { state: 'active' });
        });
        await assertFails(getDoc(doc(editor(), `organizations/${ORG}/regulations/reg-2/draftRevisions/rev-1`)));
    });
});

describe('확정본', () => {
    it('직원은 COMMITTED만, PREPARING은 거부', async () => {
        await assertSucceeds(getDoc(doc(employee(), `${REG}/commits/C-1`)));
        await assertFails(getDoc(doc(employee(), `${REG}/commits/C-2`)));
    });
    it('직원 목록 질의는 status 조건이 있어야 통과', async () => {
        await assertSucceeds(getDocs(query(collection(employee(), `${REG}/commits`), where('status', '==', 'COMMITTED'))));
        await assertFails(getDocs(collection(employee(), `${REG}/commits`)));
    });
    it('스냅샷·정정은 멤버 읽기, 다른 기관 거부', async () => {
        await assertSucceeds(getDoc(doc(employee(), `${REG}/commits/C-1/snapshotChunks/0000`)));
        await assertSucceeds(getDoc(doc(employee(), `${REG}/corrections/R-1`)));
        await assertFails(getDoc(doc(otherOrg(), `${REG}/commits/C-1/snapshotChunks/0000`)));
    });
});

describe('백업·기타', () => {
    it('백업 메타는 기관관리자만', async () => {
        await assertSucceeds(getDoc(doc(admin(), `${REG}/backups/B-1`)));
        await assertFails(getDoc(doc(editor(), `${REG}/backups/B-1`)));
    });
    it('정의되지 않은 경로는 거부', async () => {
        await assertFails(getDoc(doc(admin(), 'anything/else')));
        await assertFails(setDoc(doc(admin(), '_rateLimits/x'), { n: 1 }));
    });
    it('사용자: 본인은 role·organizationId를 스스로 정할 수 없다', async () => {
        await assertFails(setDoc(doc(as('new-1', 'employee', ''), 'users/new-1'), { email: 'n@test', role: 'admin' }));
        await assertSucceeds(setDoc(doc(as('new-1', 'employee', ''), 'users/new-1'), { email: 'n@test' }));
    });
});
