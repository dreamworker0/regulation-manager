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
import { doc, getDoc, getDocs, setDoc, deleteDoc, collection, query, where, serverTimestamp } from 'firebase/firestore';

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
        await setDoc(doc(db, `${REG}/approvalDocs/A-1`), { issuer: '법인 이사회' });
        await setDoc(doc(db, `organizations/${ORG}/approvalUsage/total`), { bytes: 1 });
        await setDoc(doc(db, `users/emp-1`), { email: 'e@test', organizationId: ORG, role: 'employee' });
        // 관리자 쓰기는 사용자 문서의 지금 역할도 본다(2026-12-13) — 테스트의 관리자 계정도 문서를 둔다
        await setDoc(doc(db, `users/admin-1`), { email: 'a@test', organizationId: ORG, role: 'admin' });
        await setDoc(doc(db, `users/admin-x`), { email: 'x@test', organizationId: 'org-b', role: 'admin' });
        await setDoc(doc(db, `users/sup-1`), { email: 's1@test', organizationId: null, role: 'superAdmin' });
        await setDoc(doc(db, `users/super-1`), { email: 's@test', organizationId: null, role: 'superAdmin' });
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
    it('승인 공문 정보는 기관관리자·편집자만 읽고, 쓰기·용량 문서는 아무도', async () => {
        await assertSucceeds(getDoc(doc(admin(), `${REG}/approvalDocs/A-1`)));
        await assertSucceeds(getDocs(collection(editor(), `${REG}/approvalDocs`)));
        await assertFails(getDoc(doc(employee(), `${REG}/approvalDocs/A-1`)));
        await assertFails(getDoc(doc(otherOrg(), `${REG}/approvalDocs/A-1`)));
        await assertFails(setDoc(doc(admin(), `${REG}/approvalDocs/A-2`), { issuer: 'x' }));
        await assertFails(deleteDoc(doc(admin(), `${REG}/approvalDocs/A-1`)));
        await assertFails(getDoc(doc(admin(), `organizations/${ORG}/approvalUsage/total`)));
    });
    it('정의되지 않은 경로는 거부', async () => {
        await assertFails(getDoc(doc(admin(), 'anything/else')));
        await assertFails(setDoc(doc(admin(), '_rateLimits/x'), { n: 1 }));
    });
    it('사용자: 본인은 role·organizationId를 스스로 정할 수 없다', async () => {
        const me = () => env.authenticatedContext('new-1', { role: 'employee', orgId: '', email: 'n@test' }).firestore();
        await assertFails(setDoc(doc(me(), 'users/new-1'), { email: 'n@test', role: 'admin' }));
        await assertSucceeds(setDoc(doc(me(), 'users/new-1'), { email: 'n@test' }));
    });
    it('사용자: email은 로그인한 계정의 이메일만 — 남의 이메일로 만들거나 바꿀 수 없다 (2026-11-14)', async () => {
        const me = () => env.authenticatedContext('new-2', { role: 'employee', orgId: '', email: 'me@test' }).firestore();
        await assertFails(setDoc(doc(me(), 'users/new-2'), { email: 'boss@test' }));
        await assertSucceeds(setDoc(doc(me(), 'users/new-2'), { email: 'me@test' }));
        await assertFails(setDoc(doc(me(), 'users/new-2'), { email: 'boss@test' }, { merge: true }));
        // 기관관리자도 직원의 email은 못 바꾼다
        await assertFails(setDoc(doc(admin(), 'users/emp-1'), { email: 'boss@test' }, { merge: true }));
    });
});

describe('기관 문서 읽기 — 신청 정보는 기관관리자·시스템관리자만, 직원은 공개 정보만 (2026-11-14)', () => {
    const ORG_DOC = `organizations/${ORG}`;
    const PUBLIC = `${ORG_DOC}/public/info`;
    beforeEach(() =>
        env.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), ORG_DOC), { name: '행복복지관', status: 'approved', applicantPhone: '010-1234-5678', uniqueNumber: '123-82-00000' });
            await setDoc(doc(ctx.firestore(), PUBLIC), { name: '행복복지관', status: 'approved', deletedBy: null, features: {} });
        }),
    );
    it('직원은 기관 문서(신청자 연락처·고유번호)를 읽지 못하고 공개 정보는 읽는다', async () => {
        await assertFails(getDoc(doc(employee(), ORG_DOC)));
        await assertSucceeds(getDoc(doc(employee(), PUBLIC)));
    });
    it('기관관리자·시스템관리자는 기관 문서를 읽는다, 다른 기관은 둘 다 못 읽는다', async () => {
        await assertSucceeds(getDoc(doc(admin(), ORG_DOC)));
        await assertSucceeds(getDoc(doc(as('sup-1', 'superAdmin', ''), ORG_DOC)));
        await assertFails(getDoc(doc(otherOrg(), ORG_DOC)));
        await assertFails(getDoc(doc(otherOrg(), PUBLIC)));
        await assertFails(getDoc(doc(anon(), PUBLIC)));
    });
    it('공개 정보는 누구도 직접 쓰지 못한다(서버 트리거만)', async () => {
        await assertFails(setDoc(doc(admin(), PUBLIC), { name: '바꿈' }, { merge: true }));
        await assertFails(setDoc(doc(as('sup-1', 'superAdmin', ''), PUBLIC), { name: '바꿈' }, { merge: true }));
    });
});

describe('기관 문서 — 기관관리자는 설정 화면 필드만 (2026-11-14)', () => {
    const ORG_DOC = `organizations/${ORG}`;
    const seedOrg = (data: Record<string, unknown>) =>
        env.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), ORG_DOC), { name: '행복복지관', status: 'approved', inviteCode: 'ABC123', ...data });
        });
    it('연락처·이메일·기능 토글은 바꾼다', async () => {
        await seedOrg({ address: '서울' });
        await assertSucceeds(setDoc(doc(admin(), ORG_DOC), { adminEmail: 'a@test', phone: '010' }, { merge: true }));
        await assertSucceeds(setDoc(doc(admin(), ORG_DOC), { features: { googleDocsExport: true } }, { merge: true }));
        await assertSucceeds(setDoc(doc(admin(), ORG_DOC), { features: { aiRevisionSummary: true } }, { merge: true }));
        await assertSucceeds(setDoc(doc(admin(), ORG_DOC), { features: { aiRegulationQa: true } }, { merge: true }));
        await assertSucceeds(setDoc(doc(admin(), ORG_DOC), { features: { aiImportCleanup: true } }, { merge: true }));
        await assertSucceeds(setDoc(doc(admin(), ORG_DOC), { features: { lawReview: true } }, { merge: true }));
        await assertSucceeds(setDoc(doc(admin(), ORG_DOC), { features: { aiDraftConsult: true } }, { merge: true }));
    });
    it('이름·초대코드·상태·다른 기능 값은 못 바꾼다', async () => {
        await seedOrg({ address: '서울' });
        await assertFails(setDoc(doc(admin(), ORG_DOC), { name: '다른 이름' }, { merge: true }));
        await assertFails(setDoc(doc(admin(), ORG_DOC), { inviteCode: 'ZZZ999' }, { merge: true }));
        await assertFails(setDoc(doc(admin(), ORG_DOC), { status: 'pending' }, { merge: true }));
        await assertFails(setDoc(doc(admin(), ORG_DOC), { features: { somethingElse: true } }, { merge: true }));
        await assertFails(setDoc(doc(admin(), ORG_DOC), { memo: 'x' }, { merge: true }));
    });
    it('주소는 비어 있을 때 한 번만 채운다', async () => {
        await seedOrg({ address: '서울' });
        await assertFails(setDoc(doc(admin(), ORG_DOC), { address: '부산' }, { merge: true }));
        await seedOrg({ address: '' });
        await assertSucceeds(setDoc(doc(admin(), ORG_DOC), { address: '부산' }, { merge: true }));
    });
    it('직원·다른 기관은 못 바꾸고, 시스템관리자는 이름을 바꾼다', async () => {
        await seedOrg({});
        await assertFails(setDoc(doc(employee(), ORG_DOC), { phone: '010' }, { merge: true }));
        await assertFails(setDoc(doc(otherOrg(), ORG_DOC), { phone: '010' }, { merge: true }));
        await assertSucceeds(setDoc(doc(as('sup-1', 'superAdmin', ''), ORG_DOC), { name: '새 이름' }, { merge: true }));
    });
});

describe('의견·전체 공지 (시스템관리자 메뉴)', () => {
    const superAdmin = () => env.authenticatedContext('super-1', { role: 'superAdmin' }).firestore();
    const withEmail = (uid: string, email: string) => env.authenticatedContext(uid, { role: 'employee', orgId: ORG, email }).firestore();
    const feedback = (over: Record<string, unknown> = {}) => ({
        message: '규정 비교 화면이 좋아요',
        userName: '이직원',
        userEmail: 'e@test',
        organizationId: ORG,
        organizationName: '테스트복지관',
        authorUid: 'emp-1',
        status: 'unread',
        createdAt: serverTimestamp(),
        ...over,
    });

    it('기관 사용자는 자기 이름으로만 의견을 쓴다', async () => {
        await assertSucceeds(setDoc(doc(withEmail('emp-1', 'e@test'), 'feedbacks/f1'), feedback()));
        await assertFails(setDoc(doc(withEmail('emp-1', 'e@test'), 'feedbacks/f2'), feedback({ authorUid: 'someone' })));
        await assertFails(setDoc(doc(withEmail('emp-1', 'e@test'), 'feedbacks/f3'), feedback({ organizationId: 'org-b' })));
        await assertFails(setDoc(doc(withEmail('emp-1', 'e@test'), 'feedbacks/f4'), feedback({ reply: '스스로 답변' })));
        await assertFails(setDoc(doc(withEmail('emp-1', 'e@test'), 'feedbacks/f5'), feedback({ status: 'resolved' })));
    });
    it('사진 경로는 3개 이하, 모두 작성자 본인 폴더의 파일만', async () => {
        const me = withEmail('emp-1', 'e@test');
        await assertSucceeds(setDoc(doc(me, 'feedbacks/p1'), feedback({ imagePaths: ['feedbacks/emp-1/1_1.jpg', 'feedbacks/emp-1/1_2.jpg', 'feedbacks/emp-1/1_3.jpg'] })));
        await assertFails(setDoc(doc(me, 'feedbacks/p2'), feedback({ imagePaths: ['feedbacks/emp-1/a.jpg', 'feedbacks/emp-1/b.jpg', 'feedbacks/emp-1/c.jpg', 'feedbacks/emp-1/d.jpg'] })));
        await assertFails(setDoc(doc(me, 'feedbacks/p3'), feedback({ imagePaths: ['feedbacks/someone/a.jpg'] })));
        await assertFails(setDoc(doc(me, 'feedbacks/p4'), feedback({ imagePaths: ['https://evil.example/track.png'] })));
        await assertFails(setDoc(doc(me, 'feedbacks/p5'), feedback({ imagePaths: ['feedbacks/emp-1/sub/a.jpg'] })));
        await assertFails(setDoc(doc(me, 'feedbacks/p6'), feedback({ imagePaths: 'feedbacks/emp-1/a.jpg' })));
    });
    it('의견은 시스템관리자만 읽고, 상태만 바꿀 수 있다', async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), 'feedbacks/f1'), { message: 'x', status: 'unread', authorUid: 'emp-1' });
        });
        await assertFails(getDoc(doc(employee(), 'feedbacks/f1')));
        await assertSucceeds(getDoc(doc(superAdmin(), 'feedbacks/f1')));
        await assertSucceeds(setDoc(doc(superAdmin(), 'feedbacks/f1'), { status: 'resolved' }, { merge: true }));
        await assertFails(setDoc(doc(superAdmin(), 'feedbacks/f1'), { reply: '화면에서 직접' }, { merge: true }));
    });
    it('공지는 로그인 사용자가 읽고, 쓰기는 서버만 — 시스템관리자는 내리기만', async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), 'broadcasts/n1'), { title: 't', message: 'm', endedAt: null });
        });
        await assertSucceeds(getDoc(doc(employee(), 'broadcasts/n1')));
        await assertFails(getDoc(doc(anon(), 'broadcasts/n1')));
        await assertFails(setDoc(doc(superAdmin(), 'broadcasts/n2'), { title: 't', message: 'm' }));
        await assertFails(setDoc(doc(superAdmin(), 'broadcasts/n1'), { title: '고침' }, { merge: true }));
        await assertSucceeds(setDoc(doc(superAdmin(), 'broadcasts/n1'), { endedAt: serverTimestamp(), endedBy: 'super-1' }, { merge: true }));
    });
});

describe('출력 로고 (organizations/{orgId}/branding/logo)', () => {
    const LOGO = `organizations/${ORG}/branding/logo`;
    const as2 = (uid: string, role: string, orgId = ORG) => env.authenticatedContext(uid, { role, orgId }).firestore();
    const logo = (over: Record<string, unknown> = {}) => ({
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        width: 600,
        height: 200,
        updatedAt: serverTimestamp(),
        updatedBy: 'admin-1',
        ...over,
    });

    it('기관관리자만 저장하고, 같은 기관 직원은 읽기만, 다른 기관은 읽지 못한다', async () => {
        await assertSucceeds(setDoc(doc(admin(), LOGO), logo()));
        await assertSucceeds(getDoc(doc(employee(), LOGO)));
        await assertFails(setDoc(doc(employee(), LOGO), logo({ updatedBy: 'emp-1' })));
        await assertFails(getDoc(doc(otherOrg(), LOGO)));
    });
    it('실제 크기(약 30만 자)의 로고도 저장되고, 그보다 크거나 그림이 아니면 거부한다', async () => {
        const big = 'data:image/png;base64,' + 'A'.repeat(380_000);
        await assertSucceeds(setDoc(doc(admin(), LOGO), logo({ dataUrl: big })));
        await assertFails(setDoc(doc(admin(), LOGO), logo({ dataUrl: 'data:image/png;base64,' + 'A'.repeat(400_001) })));
        await assertFails(setDoc(doc(admin(), LOGO), logo({ dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' })));
        await assertFails(setDoc(doc(admin(), LOGO), logo({ dataUrl: 'javascript:alert(1)' })));
        await assertFails(setDoc(doc(admin(), LOGO), logo({ width: 601 })));
        await assertFails(setDoc(doc(admin(), LOGO), logo({ extra: 'x' })));
        await assertFails(setDoc(doc(admin(), `organizations/${ORG}/branding/other`), logo()));
    });
    it('남의 이름으로 저장할 수 없고, 지우기는 기관관리자만', async () => {
        await assertFails(setDoc(doc(admin(), LOGO), logo({ updatedBy: 'someone' })));
        await env.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), LOGO), { dataUrl: 'data:image/png;base64,AA==', width: 1, height: 1 });
        });
        await assertFails(deleteDoc(doc(employee(), LOGO)));
        await assertSucceeds(deleteDoc(doc(as2('admin-1', 'admin'), LOGO)));
    });
});

describe('규정 공개 범위 (지정한 직원만)', () => {
    const SECRET = `organizations/${ORG}/regulations/reg-secret`;
    const ctx = (uid: string, role = 'employee') => env.authenticatedContext(uid, { role, orgId: ORG }).firestore();

    beforeEach(async () => {
        await env.withSecurityRulesDisabled(async (c) => {
            const db = c.firestore();
            await setDoc(doc(db, SECRET), { orgId: ORG, name: '보수 세부 기준', status: 'active', editorUids: ['editor-s'], visibility: 'restricted', viewerUids: ['viewer-s'] });
            await setDoc(doc(db, `${SECRET}/commits/C-1`), { status: 'COMMITTED', sequence: 1 });
            await setDoc(doc(db, `${SECRET}/commits/C-1/snapshotChunks/0000`), { index: 0, items: [] });
            await setDoc(doc(db, `${SECRET}/corrections/R-1`), { seq: 1 });
            await setDoc(doc(db, `${SECRET}/views/C-1`), { rows: [] });
        });
    });

    it('지정되지 않은 직원은 확정본·본문·정정·보기 캐시를 읽지 못한다', async () => {
        const db = ctx('emp-x');
        await assertFails(getDoc(doc(db, `${SECRET}/commits/C-1`)));
        await assertFails(getDocs(query(collection(db, `${SECRET}/commits`), where('status', '==', 'COMMITTED'))));
        await assertFails(getDoc(doc(db, `${SECRET}/commits/C-1/snapshotChunks/0000`)));
        await assertFails(getDoc(doc(db, `${SECRET}/corrections/R-1`)));
        await assertFails(getDoc(doc(db, `${SECRET}/views/C-1`)));
    });

    it('지정 열람자·편집자·기관관리자는 읽는다', async () => {
        for (const db of [ctx('viewer-s'), ctx('editor-s'), ctx('admin-1', 'admin')]) {
            await assertSucceeds(getDocs(query(collection(db, `${SECRET}/commits`), where('status', '==', 'COMMITTED'))));
            await assertSucceeds(getDoc(doc(db, `${SECRET}/commits/C-1/snapshotChunks/0000`)));
        }
    });

    it('규정 목록 정보(이름 등)는 같은 기관 직원이 읽는다 — 화면이 숨긴다', async () => {
        await assertSucceeds(getDoc(doc(ctx('emp-x'), SECRET)));
        await assertFails(getDoc(doc(otherOrg(), SECRET)));
    });

    it('공개 범위 필드가 없는 기존 규정은 지금처럼 전체 직원이 본다', async () => {
        await assertSucceeds(getDoc(doc(employee(), `${REG}/commits/C-1/snapshotChunks/0000`)));
        await assertSucceeds(getDocs(query(collection(employee(), `${REG}/commits`), where('status', '==', 'COMMITTED'))));
    });
});

describe('접속기록 (auditLogs) — 서버만 쓰고, 기관관리자는 자기 기관 것만 읽는다', () => {
    const seed = () =>
        env.withSecurityRulesDisabled(async (ctx) => {
            const db = ctx.firestore();
            await setDoc(doc(db, 'auditLogs/session_emp-1_aaaaaaaa'), { organizationId: ORG, action: 'login', actorUid: 'emp-1', at: new Date() });
            await setDoc(doc(db, 'auditLogs/session_x_bbbbbbbb'), { organizationId: 'org-b', action: 'login', actorUid: 'x', at: new Date() });
        });
    it('기관관리자는 자기 기관 기록을 기관으로 걸러 조회한다', async () => {
        await seed();
        await assertSucceeds(getDocs(query(collection(admin(), 'auditLogs'), where('organizationId', '==', ORG))));
        await assertSucceeds(getDoc(doc(admin(), 'auditLogs/session_emp-1_aaaaaaaa')));
    });
    it('다른 기관 기록·거르지 않은 조회·직원·비로그인은 거부', async () => {
        await seed();
        await assertFails(getDoc(doc(admin(), 'auditLogs/session_x_bbbbbbbb')));
        await assertFails(getDocs(collection(admin(), 'auditLogs')));
        await assertFails(getDocs(query(collection(employee(), 'auditLogs'), where('organizationId', '==', ORG))));
        await assertFails(getDoc(doc(anon(), 'auditLogs/session_emp-1_aaaaaaaa')));
    });
    it('시스템관리자는 전체를 읽고, 누구도 직접 쓰지 못한다', async () => {
        await seed();
        await assertSucceeds(getDocs(collection(as('super-1', 'superAdmin', ''), 'auditLogs')));
        await assertFails(setDoc(doc(admin(), 'auditLogs/fake'), { organizationId: ORG, action: 'login' }));
        await assertFails(deleteDoc(doc(admin(), 'auditLogs/session_emp-1_aaaaaaaa')));
    });
});

describe('직원 관리 쓰기 — 접속기록용 수정자·서버 시각을 함께 남겨야 한다', () => {
    const emp = () => doc(admin(), 'users/emp-1');
    it('수정자·서버 시각이 있으면 기관관리자가 역할을 바꾼다', async () => {
        await assertSucceeds(setDoc(emp(), { role: 'admin', lastEditedByUid: 'admin-1', lastEditedAt: serverTimestamp() }, { merge: true }));
    });
    it('수정자나 서버 시각이 없거나, 남의 uid·임의 시각이면 거부', async () => {
        await assertFails(setDoc(emp(), { role: 'admin' }, { merge: true }));
        await assertFails(setDoc(emp(), { role: 'admin', lastEditedByUid: 'admin-1' }, { merge: true }));
        await assertFails(setDoc(emp(), { role: 'admin', lastEditedByUid: 'someone', lastEditedAt: serverTimestamp() }, { merge: true }));
        await assertFails(setDoc(emp(), { status: 'disabled', lastEditedByUid: 'admin-1', lastEditedAt: new Date(2020, 0, 1) }, { merge: true }));
        await assertFails(setDoc(emp(), { name: '바꿈', lastEditedByUid: 'admin-1' }, { merge: true }));
    });
});

describe('2026-11-15 규칙 보강 — 클레임 없는 새 계정·사용자 필드 허용 목록·사전 등록 읽기', () => {
    it('클레임(role·orgId)이 아직 없는 새 계정도 규칙 평가 오류 없이 본인 문서를 읽고 남의 것은 거부된다', async () => {
        const fresh = () => env.authenticatedContext('fresh-1', { email: 'f@test' }).firestore();
        await assertSucceeds(setDoc(doc(fresh(), 'users/fresh-1'), { email: 'f@test' }));
        await assertSucceeds(getDoc(doc(fresh(), 'users/fresh-1')));
        await assertFails(getDoc(doc(fresh(), 'users/emp-1')));
        await assertFails(getDoc(doc(fresh(), `organizations/${ORG}/public/info`)));
    });

    it('본인 사용자 문서에 정해지지 않은 필드를 심을 수 없다', async () => {
        const me = () => env.authenticatedContext('new-3', { email: 'n3@test' }).firestore();
        await assertFails(setDoc(doc(me(), 'users/new-3'), { email: 'n3@test', isVip: true }));
        await assertSucceeds(setDoc(doc(me(), 'users/new-3'), { email: 'n3@test', name: '새 사람' }));
        await assertFails(setDoc(doc(me(), 'users/new-3'), { plan: 'pro' }, { merge: true }));
        await assertSucceeds(setDoc(doc(me(), 'users/new-3'), { phone: '010' }, { merge: true }));
    });

    it('기관관리자는 직원 관리 필드만, 역할은 admin·employee만', async () => {
        const emp = () => doc(admin(), 'users/emp-1');
        await assertFails(setDoc(emp(), { role: 'owner', lastEditedByUid: 'admin-1', lastEditedAt: serverTimestamp() }, { merge: true }));
        await assertFails(setDoc(emp(), { salary: 1, lastEditedByUid: 'admin-1', lastEditedAt: serverTimestamp() }, { merge: true }));
        await assertSucceeds(setDoc(emp(), { status: 'disabled', disabledAt: serverTimestamp(), lastEditedByUid: 'admin-1', lastEditedAt: serverTimestamp() }, { merge: true }));
    });

    it('사전 등록 명단은 기관관리자·시스템관리자만 읽는다', async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), `organizations/${ORG}/preRegistered/p1`), { email: 'x@test', name: '가' });
        });
        await assertSucceeds(getDoc(doc(admin(), `organizations/${ORG}/preRegistered/p1`)));
        await assertFails(getDoc(doc(employee(), `organizations/${ORG}/preRegistered/p1`)));
        await assertFails(getDoc(doc(otherOrg(), `organizations/${ORG}/preRegistered/p1`)));
    });

    it('합류 잠금 문서(_internal)는 아무도 읽거나 쓰지 못한다', async () => {
        await assertFails(getDoc(doc(admin(), `organizations/${ORG}/_internal/joinLock`)));
        await assertFails(setDoc(doc(admin(), `organizations/${ORG}/_internal/joinLock`), { x: 1 }));
    });
});

describe('2026-12-13 보안 점검 — 권한을 빼면 남은 로그인으로 되돌리지 못한다', () => {
    const stamp = (uid: string) => ({ lastEditedByUid: uid, lastEditedAt: serverTimestamp() });
    const setUser = (uid: string, data: Record<string, unknown>) =>
        env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), `users/${uid}`), data); });
    const ORG_DOC_PATH = `organizations/${ORG}`;
    beforeEach(() =>
        env.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), ORG_DOC_PATH), { name: '행복복지관', status: 'approved', phone: '' });
        }));

    it('강등된 기관관리자(문서는 employee, 로그인은 아직 admin)는 자기 역할을 되돌리지 못한다', async () => {
        await setUser('admin-1', { email: 'a@test', organizationId: ORG, role: 'employee' });
        await assertFails(setDoc(doc(admin(), 'users/admin-1'), { role: 'admin', ...stamp('admin-1') }, { merge: true }));
        await assertFails(setDoc(doc(admin(), 'users/emp-1'), { status: 'disabled', ...stamp('admin-1') }, { merge: true }));
        await assertFails(setDoc(doc(admin(), ORG_DOC_PATH), { phone: '010' }, { merge: true }));
        await assertFails(setDoc(doc(admin(), `organizations/${ORG}/preRegistered/p9`), { email: 'z@test', name: '나' }));
    });

    it('사용 중지된 기관관리자는 자기 상태를 되돌리지 못한다', async () => {
        await setUser('admin-1', { email: 'a@test', organizationId: ORG, role: 'admin', status: 'disabled' });
        await assertFails(setDoc(doc(admin(), 'users/admin-1'), { status: 'active', ...stamp('admin-1') }, { merge: true }));
    });

    it('해제된 시스템관리자(문서는 employee)는 사용자·기관·공지를 고치지 못한다', async () => {
        await setUser('super-1', { email: 's@test', organizationId: null, role: 'employee' });
        const sup = () => env.authenticatedContext('super-1', { role: 'superAdmin' }).firestore();
        await assertFails(setDoc(doc(sup(), 'users/super-1'), { role: 'superAdmin', ...stamp('super-1') }, { merge: true }));
        await assertFails(setDoc(doc(sup(), ORG_DOC_PATH), { name: '바꿈' }, { merge: true }));
        await assertFails(deleteDoc(doc(sup(), 'users/emp-1')));
    });

    it('문서가 지금도 관리자면 그대로 쓸 수 있다', async () => {
        await assertSucceeds(setDoc(doc(admin(), 'users/emp-1'), { name: '바꿈', ...stamp('admin-1') }, { merge: true }));
        await assertSucceeds(setDoc(doc(admin(), ORG_DOC_PATH), { phone: '010' }, { merge: true }));
        await assertSucceeds(setDoc(doc(as('sup-1', 'superAdmin', ''), 'users/emp-1'), { name: '또 바꿈', ...stamp('sup-1') }, { merge: true }));
    });
});

describe('2026-12-13 보안 점검(낮음) — 직원끼리 개인정보·의견 남용', () => {
    it('같은 기관 직원은 다른 직원 문서(개인 Gmail·동의 기록)를 못 읽고, 관리자·본인은 읽는다', async () => {
        await assertFails(getDoc(doc(editor(), 'users/emp-1')));
        await assertFails(getDocs(query(collection(editor(), 'users'), where('organizationId', '==', ORG))));
        await assertSucceeds(getDoc(doc(employee(), 'users/emp-1')));
        await assertSucceeds(getDoc(doc(admin(), 'users/emp-1')));
        await assertSucceeds(getDocs(query(collection(admin(), 'users'), where('organizationId', '==', ORG))));
        await assertFails(getDoc(doc(otherOrg(), 'users/emp-1')));
    });

    const fb = (over: Record<string, unknown> = {}) => ({
        message: '의견', userName: '이직원', userEmail: 'n@test', organizationId: null, organizationName: '',
        authorUid: 'nobody-1', status: 'unread', createdAt: serverTimestamp(), ...over,
    });
    it('기관이 없는 계정은 의견을 못 보낸다', async () => {
        const noOrg = env.authenticatedContext('nobody-1', { email: 'n@test' }).firestore();
        await assertFails(setDoc(doc(noOrg, 'feedbacks/n1'), fb()));
    });
    it('이름 칸이 너무 길면 막는다', async () => {
        const me = env.authenticatedContext('emp-1', { role: 'employee', orgId: ORG, email: 'e@test' }).firestore();
        const ok = fb({ authorUid: 'emp-1', userEmail: 'e@test', organizationId: ORG, organizationName: '테스트복지관' });
        await assertSucceeds(setDoc(doc(me, 'feedbacks/l1'), ok));
        await assertFails(setDoc(doc(me, 'feedbacks/l2'), { ...ok, userName: '가'.repeat(101) }));
        await assertFails(setDoc(doc(me, 'feedbacks/l3'), { ...ok, organizationName: '가'.repeat(201) }));
    });
});
