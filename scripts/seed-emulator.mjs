/**
 * 에뮬레이터 테스트 데이터 — 승인된 테스트 기관 1곳과 Google 로그인용 테스트 계정 3개.
 *
 * 쓰는 법: `npm run emulators`로 에뮬레이터를 띄운 뒤 `npm run seed:emulator`.
 * 여러 번 돌려도 같은 결과가 된다(같은 uid·문서 ID에 덮어쓴다).
 *
 * 로그인: 웹(`npm run dev:emulator`)에서 "Google로 로그인" → 에뮬레이터 계정 선택 창에서 아래 계정을 고른다.
 * 비밀번호는 없다(에뮬레이터 전용 가짜 Google 계정).
 *
 *   super@test.local   시스템관리자 (신청·기관 관리)
 *   admin@test.local   테스트복지관 기관관리자
 *   staff@test.local   테스트복지관 직원
 *
 * 실제 프로젝트에 붙지 않도록 demo- 프로젝트와 에뮬레이터 주소만 쓴다.
 */
import { createRequire } from 'node:module';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const PROJECT_ID = 'demo-regulation';
const AUTH_HOST = '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;
process.env.GCLOUD_PROJECT = PROJECT_ID;

const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

initializeApp({ projectId: PROJECT_ID });
const auth = getAuth();
const db = getFirestore();

const ORG_ID = 'test-org';
const ORG = {
    name: '테스트복지관',
    status: 'approved',
    inviteCode: 'TEST01',
    applicantName: '김관리',
    applicantEmail: 'admin@test.local',
    applicantPhone: '010-0000-0000',
    applicantUid: 'test-admin',
    message: '에뮬레이터 테스트 기관',
    aiVerified: true,
};

const USERS = [
    { uid: 'test-super', email: 'super@test.local', name: '시스템관리자', role: 'superAdmin', organizationId: null },
    { uid: 'test-admin', email: 'admin@test.local', name: '김관리', role: 'admin', organizationId: ORG_ID },
    { uid: 'test-staff', email: 'staff@test.local', name: '이직원', role: 'employee', organizationId: ORG_ID },
];

/**
 * Google 제공자가 붙은 계정을 만든다 — 에뮬레이터 로그인 창에 이 계정이 뜬다.
 * 이미 있으면 지우지 않고 그대로 쓴다. 지웠다 다시 만들면 계정 삭제 정리(예전 onUserDelete 트리거,
 * 2026-12-10부터 매일 대조)가 방금 쓴 users 문서를 "탈퇴된 사용자"로 덮어쓸 수 있다.
 */
async function ensureGoogleUser({ uid, email, name }) {
    let user;
    try {
        user = await auth.getUser(uid);
    } catch (e) {
        if (e.code !== 'auth/user-not-found') throw e;
        user = await auth.createUser({ uid, email, displayName: name, emailVerified: true });
    }
    if (!user.providerData.some((p) => p.providerId === 'google.com')) {
        await auth.updateUser(uid, {
            providerToLink: { providerId: 'google.com', uid: `google-${uid}`, email, displayName: name },
        });
    }
}

async function main() {
    // 에뮬레이터가 떠 있는지 먼저 확인 — 실제 프로젝트로 새는 일을 막는다
    const ping = await fetch(`http://${AUTH_HOST}/`).catch(() => null);
    if (!ping) throw new Error('Auth 에뮬레이터(9099)가 응답하지 않습니다. npm run emulators를 먼저 실행하세요.');

    const now = FieldValue.serverTimestamp();
    await db.doc(`organizations/${ORG_ID}`).set({ ...ORG, createdAt: now, approvedAt: now });
    // 직원용 공개 정보 — 원래 트리거(syncOrgPublicInfo)가 만들지만, 에뮬레이터를 켠 직후에는 트리거 등록 전에
    // 이 쓰기가 끝나 빠질 수 있다(2026-11-14 겪음). 시드에서도 같은 모양으로 써 둔다.
    await db.doc(`organizations/${ORG_ID}/public/info`).set({
        name: ORG.name,
        status: ORG.status ?? null,
        deletedBy: null,
        features: Object.fromEntries(Object.entries(ORG.features ?? {}).filter(([, v]) => typeof v === 'boolean')),
    });

    for (const u of USERS) {
        await ensureGoogleUser(u);
        await db.doc(`users/${u.uid}`).set({
            email: u.email,
            name: u.name,
            role: u.role,
            organizationId: u.organizationId,
            phone: '',
            status: 'active',
            consent: { terms: true, termsVersion: '0000-00-00' /* src/lib/legal.ts TERMS_VERSION */, agreedAt: now },
            createdAt: now,
        });
        // 트리거(setCustomClaims)를 기다리지 않고 바로 클레임을 맞춘다
        await auth.setCustomUserClaims(u.uid, { role: u.role, orgId: u.organizationId });
        console.log(`계정 준비: ${u.email} (${u.role})`);
    }
    console.log(`기관 준비: ${ORG.name} (초대 코드 ${ORG.inviteCode})`);
}

main().then(
    () => process.exit(0),
    (e) => {
        console.error(e.message ?? e);
        process.exit(1);
    },
);
