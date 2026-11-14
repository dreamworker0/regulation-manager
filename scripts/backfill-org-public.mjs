/**
 * backfill-org-public.mjs — 기존 기관마다 직원용 공개 정보(organizations/{orgId}/public/info)를 만든다(2026-11-14).
 *
 * 새로 바뀌는 기관은 트리거(syncOrgPublicInfo)가 맞추지만, 트리거를 배포하기 전부터 있던 기관은 한 번 채워야 한다.
 * 내용은 트리거와 같은 함수(functions/lib의 orgPublicInfo)로 만든다 — 먼저 functions에서 npm run build.
 *
 * 쓰기 전에 보기(기본):  node scripts/backfill-org-public.mjs --project regulation-socialprism
 * 실제로 쓰기:            node scripts/backfill-org-public.mjs --project regulation-socialprism --apply
 * 에뮬레이터:            FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/backfill-org-public.mjs --project demo-regulation --apply
 *
 * 운영 접근은 이 PC의 Application Default Credentials(gcloud auth application-default login)를 쓴다.
 * 여러 번 돌려도 같은 결과다(내용이 같으면 쓰지 않는다).
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'functions/package.json'));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { orgPublicInfo, samePublicInfo, ORG_PUBLIC_DOC } = require(path.join(root, 'functions/lib/functions/src/services/organization/orgPublicInfo.js'));

const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
};
const projectId = arg('--project');
const apply = process.argv.includes('--apply');
if (!projectId) {
    console.error('--project <프로젝트 ID>가 필요합니다.');
    process.exit(1);
}

initializeApp({ projectId });
const db = getFirestore();

const orgs = await db.collection('organizations').get();
let created = 0;
let updated = 0;
let same = 0;
for (const org of orgs.docs) {
    const ref = db.doc(`organizations/${org.id}/public/${ORG_PUBLIC_DOC}`);
    const next = orgPublicInfo(org.data());
    const cur = await ref.get();
    if (cur.exists && samePublicInfo(orgPublicInfo(cur.data()), next)) {
        same++;
        continue;
    }
    if (cur.exists) updated++;
    else created++;
    if (apply) await ref.set(next);
}
console.log(`${apply ? '반영' : '미리 보기'} — 기관 ${orgs.size}곳: 새로 만듦 ${created}, 고침 ${updated}, 이미 같음 ${same}`);
if (!apply && created + updated > 0) console.log('실제로 쓰려면 --apply를 붙여 다시 실행하세요.');
process.exit(0);
