// 운영 배포 한 번에(2026-11-15) — 사람·에이전트 모두 이것으로 배포한다(AGENTS.md "배포").
//   npm run deploy                              → 전부
//   npm run deploy -- --only hosting,functions  → 일부만(순서는 항상 아래 순서)
//   npm run deploy -- --dry-run                 → 할 일·함수 생성/삭제 여부만 보여 주고 끝(아무것도 바꾸지 않음)
//
// 순서: 커밋 확인 → 비밀값 파일 확인 → 검사(verify:quick, 규칙을 올리면 보안 규칙 테스트도 — 2026-12-22) → 함수 생성·삭제 사전 확인 → hosting(올리기 전 빌드에 Firebase 설정이 들었는지 확인)
//       → 규칙·색인·Storage 규칙 → 함수(default) → 함수(doc) → 운영 확인
//  - 비밀값(.env.local·functions/.env)이 없으면 아무것도 올리지 않고 멈춘다(2026-12-09). 값은 화면에 찍지 않고 이름만 말한다.
//  - 웹(hosting) 먼저, 함수 나중: 화면이 서버보다 먼저 새 형식을 읽을 수 있어야 한다(예: 규정 묶음 itemsJson 전환).
//  - 커밋하지 않은 변경이 있으면 멈춘다(배포본 = 커밋). --allow-dirty로만 넘긴다.
//  - 운영에 없는 함수가 새로 생기면 멈춘다(--allow-new-functions로 넘긴다). 운영 함수가 소스에서 사라졌으면 항상 멈춘다
//    — 지우는 일은 사람이 `firebase functions:delete`로 직접 한다. --force는 절대 붙이지 않는다.
//  - 함수 배포는 코드 읽기가 느려 FUNCTIONS_DISCOVERY_TIMEOUT=60을 붙인다.
//  - 단계가 실패하면 거기서 멈추고 남은 단계를 이어서 하는 명령을 알려 준다.
// 기타: --full(검사를 에뮬레이터 포함 전체로), --skip-verify(바로 앞에서 검사를 통과한 뒤 실패 단계만 다시 할 때)
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { loadEnv } from 'vite';

const PROJECT = 'regulation-socialprism';
const SITE = 'https://regulation.socialprism.co.kr';
const REGION = 'asia-northeast3';

const STEPS = [
    { key: 'hosting', name: '웹(hosting)', only: 'hosting' },
    { key: 'rules', name: 'Firestore 규칙·색인·Storage 규칙', only: 'firestore:rules,firestore:indexes,storage' },
    { key: 'default', name: '함수(default)', only: 'functions:default', fn: { dir: 'functions', codebase: 'default' } },
    { key: 'doc', name: '함수(doc, 옛 한글 읽기)', only: 'functions:doc', fn: { dir: 'functions-doc', codebase: 'doc' } },
];
const ALIASES = { functions: ['default', 'doc'], all: STEPS.map((s) => s.key) };

// ── 인자 ──
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const onlyArg = (() => {
    const i = args.findIndex((a) => a === '--only' || a.startsWith('--only='));
    if (i < 0) return null;
    return (args[i].includes('=') ? args[i].split('=')[1] : args[i + 1]) ?? '';
})();
const known = new Set(['--only', '--dry-run', '--allow-dirty', '--allow-new-functions', '--full', '--skip-verify', '--help', '-h']);
const unknown = args.filter((a, i) => a.startsWith('-') && !known.has(a.split('=')[0]) && args[i - 1] !== '--only');
if (flag('--help') || flag('-h') || unknown.length) {
    if (unknown.length) console.error(`알 수 없는 옵션: ${unknown.join(' ')}`);
    const lines = readFileSync(new URL(import.meta.url), 'utf8').split('\n');
    console.log(lines.slice(0, lines.findIndex((l) => !l.startsWith('//'))).map((l) => l.slice(3)).join('\n'));
    process.exit(unknown.length ? 1 : 0);
}
if (args.includes('--force')) {
    console.error('✗ --force는 쓰지 않습니다(소스에 없는 운영 함수를 묻지 않고 지움).');
    process.exit(1);
}

let selected = STEPS.map((s) => s.key);
if (onlyArg !== null) {
    const want = new Set();
    for (const t of onlyArg.split(',').map((x) => x.trim()).filter(Boolean)) {
        const keys = ALIASES[t] ?? (STEPS.some((s) => s.key === t) ? [t] : null);
        if (!keys) {
            console.error(`✗ --only에 모르는 대상: ${t} (쓸 수 있는 것: hosting, rules, functions, default, doc)`);
            process.exit(1);
        }
        keys.forEach((k) => want.add(k));
    }
    selected = STEPS.map((s) => s.key).filter((k) => want.has(k));
}
if (!selected.length) {
    console.error('✗ 배포할 대상이 없습니다.');
    process.exit(1);
}
const steps = STEPS.filter((s) => selected.includes(s.key));
// 규칙은 깨져도 타입 검사·단위 테스트가 잡지 못한다 — 규칙을 올리는 배포는 규칙 테스트(에뮬레이터, 1분쯤)를 꼭 거친다(2026-12-22)
const verifyArgs = flag('--full') ? '' : ` --quick${selected.includes('rules') ? ' --rules' : ''}`;
const dryRun = flag('--dry-run');

// ── 도우미 ──
const sh = (cmd, opts = {}) => spawnSync(cmd, { shell: true, encoding: 'utf8', ...opts });
const run = (cmd, opts = {}) => {
    console.log(`$ ${cmd}`);
    return sh(cmd, { stdio: 'inherit', ...opts }).status === 0;
};
const title = (t) => console.log(`\n━━ ${t} ━━`);
const fail = (msg, resumeFrom) => {
    console.error(`\n✗ ${msg}`);
    if (resumeFrom) {
        const rest = steps.slice(steps.findIndex((s) => s.key === resumeFrom)).map((s) => s.key);
        console.error(`  원인을 고친 뒤 남은 단계만: npm run deploy -- --only ${rest.join(',')} --skip-verify`);
        console.error('  (코드를 고쳤다면 커밋하고 --skip-verify 없이 다시 돌리세요)');
    }
    process.exit(1);
};

// ── 1. 커밋 확인 ──
title('커밋 확인');
const head = sh('git log -1 --format="%h %s"').stdout.trim();
const dirty = sh('git status --porcelain').stdout.replace(/\s+$/, '');
console.log(`배포할 커밋: ${head}`);
if (dirty) {
    console.log(dirty.split('\n').slice(0, 15).join('\n'));
    if (!flag('--allow-dirty')) {
        if (!dryRun) fail('커밋하지 않은 변경이 있습니다 — 배포본은 커밋과 같아야 합니다. 커밋하거나 되돌린 뒤 다시 하세요(정말 필요하면 --allow-dirty).');
        console.log('⚠ 커밋하지 않은 변경이 있습니다 — 실제 배포라면 여기서 멈춥니다.');
    } else console.log('⚠ --allow-dirty: 커밋하지 않은 변경을 포함해 배포합니다.');
} else console.log('작업 트리 깨끗함');
const unpushed = sh('git rev-list --count @{u}..HEAD').stdout.trim();
if (unpushed && unpushed !== '0') console.log(`참고: 원격(백업)에 아직 올리지 않은 커밋 ${unpushed}개`);

// ── 1-1. 비밀값 파일 확인 ──
// 2026-12-08 사고: 공개 저장소 전환(12-05) 때 비밀값을 압축(regulation-secrets.zip)으로만 남긴 채 배포해
// 웹이 Firebase 설정 없이 빌드·배포됐다(운영 빈 화면 약 5분, 되돌려 복구). 검사·빌드는 설정값이 없어도 통과하고,
// 함수 단계는 hosting 뒤에 실패해서 아무도 미리 잡지 못했다. 그래서 무엇이든 올리기 전에 여기서 확인한다.
// 값은 절대 출력하지 않는다 — 빠진 이름만 말한다.
/** dotenv 파일에서 이름 → 값이 있는지(빈 값이면 false). 파일이 없으면 null */
function envKeys(file) {
    if (!existsSync(file)) return null;
    const keys = new Map();
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (m) keys.set(m[1], m[2].replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2').trim() !== '');
    }
    return keys;
}
/** 함수 묶음 소스가 define…("이름")으로 선언한 매개변수 — firebase deploy가 값을 요구한다(시크릿은 Secret Manager라 뺀다) */
function declaredParams(dir) {
    const names = new Set();
    const walk = (d) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
            if (e.isDirectory()) {
                if (e.name !== '__tests__' && e.name !== 'node_modules') walk(join(d, e.name));
            } else if (e.name.endsWith('.ts')) {
                for (const m of readFileSync(join(d, e.name), 'utf8').matchAll(/define(?:String|Int|Float|Boolean|List)\(\s*["'`]([A-Z0-9_]+)["'`]/g)) names.add(m[1]);
            }
        }
    };
    if (existsSync(resolve(dir, 'src'))) walk(resolve(dir, 'src'));
    return [...names];
}
// 웹: vite build가 읽는 것과 같은 방법(loadEnv, production 모드)으로 본다 — .env·.env.local·.env.production(.local)·셸 환경변수
const WEB_REQUIRED = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_STORAGE_BUCKET', 'VITE_FIREBASE_MESSAGING_SENDER_ID', 'VITE_FIREBASE_APP_ID', 'VITE_RECAPTCHA_SITE_KEY'];
// 함수: process.env로 읽어 없으면 조용히 기능이 멎는 값(알림톡·메일). ADMIN_NOTIFICATION_EMAIL은 비면 GMAIL_USER로 보내므로 선택(notifyNewApplication)
const FN_REQUIRED = { functions: ['GMAIL_USER', 'ALIMTALK_PROXY_URL'], 'functions-doc': [] };
const webEnv = selected.includes('hosting') ? loadEnv('production', process.cwd(), 'VITE_') : null;
{
    title('비밀값 파일 확인');
    const problems = [];
    if (!webEnv && !steps.some((x) => x.fn)) console.log('- 이번 대상(규칙)은 비밀값이 필요 없음');
    if (webEnv) {
        const missing = WEB_REQUIRED.filter((k) => !webEnv[k]);
        if (missing.length) problems.push(`웹 설정값이 없음: ${missing.join(', ')} — .env.local을 놓아 주세요(.env.example 참고)`);
        else if (webEnv.VITE_FIREBASE_PROJECT_ID !== PROJECT) problems.push(`웹 설정의 VITE_FIREBASE_PROJECT_ID가 ${PROJECT}가 아님(${webEnv.VITE_FIREBASE_PROJECT_ID}) — 다른 프로젝트 설정으로 빌드하게 됩니다`);
        else console.log(`- 웹: Firebase·App Check 설정 ${WEB_REQUIRED.length}개 있음`);
    }
    for (const s of steps.filter((x) => x.fn)) {
        // firebase CLI가 읽는 순서: .env → .env.<프로젝트 ID> → .env.<별칭(default)>
        const files = ['.env', `.env.${PROJECT}`, '.env.default'].map((f) => resolve(s.fn.dir, f));
        const keys = new Map();
        for (const f of files) for (const [k, v] of envKeys(f) ?? []) keys.set(k, v || keys.get(k) || false);
        const params = declaredParams(s.fn.dir);
        const noKey = params.filter((k) => !keys.has(k));
        const empty = (FN_REQUIRED[s.fn.dir] ?? []).filter((k) => !keys.get(k));
        if (!files.some(existsSync) && (params.length || FN_REQUIRED[s.fn.dir]?.length)) problems.push(`${s.fn.dir}/.env가 없음 — ${s.fn.dir}/.env.example을 참고해 놓아 주세요`);
        else {
            if (noKey.length) problems.push(`${s.fn.dir}/.env에 이름이 없음(값은 비어도 됨): ${noKey.join(', ')} — 없으면 firebase deploy가 멈춘다`);
            if (empty.length) problems.push(`${s.fn.dir}/.env에 값이 없음: ${empty.join(', ')} — 알림톡·메일이 멎는다`);
            if (!noKey.length && !empty.length) console.log(`- 함수(${s.fn.codebase}): 매개변수 ${params.length}개·필수 값 ${(FN_REQUIRED[s.fn.dir] ?? []).length}개 있음`);
        }
    }
    if (problems.length) {
        problems.forEach((p) => console.error(`  ✗ ${p}`));
        const msg = '비밀값 파일이 없거나 비었습니다 — 아무것도 배포하지 않았습니다. 비밀값 백업(regulation-secrets.zip 등)을 풀어 제자리에 둔 뒤 다시 하세요.';
        if (!dryRun) fail(msg);
        console.log(`⚠ ${msg}(미리 보기라 계속 보여 줍니다)`);
    }
}

console.log(`\n할 일: ${steps.map((s) => s.name).join(' → ')} → 운영 확인`);
console.log(`검사: ${flag('--skip-verify') ? '건너뜀(--skip-verify)' : flag('--full') ? 'npm run verify(전체)' : `npm run verify:quick${selected.includes('rules') ? ' + 보안 규칙 테스트' : ''}`}`);

// ── 2. 검사 ──
if (!dryRun && !flag('--skip-verify')) {
    title('검사');
    if (!run(`node scripts/verify.mjs${verifyArgs}`)) fail('검사 실패 — 배포하지 않았습니다.');
}

// ── 3. 함수 생성·삭제 사전 확인 ──
const fnSteps = steps.filter((s) => s.fn);
/** 빌드된 묶음이 내보내는 Cloud Functions 이름(일반 상수·도우미 export는 뺀다) */
function localFunctions(dir) {
    const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
    const main = resolve(dir, pkg.main);
    if (!existsSync(main)) return null;
    const code = `const m=require(${JSON.stringify(main)});console.log(JSON.stringify(Object.keys(m).filter(k=>m[k]&&m[k].__endpoint)))`;
    const r = sh(`node -e ${JSON.stringify(code)}`, { cwd: dir, env: { ...process.env, GCLOUD_PROJECT: PROJECT, FUNCTIONS_CONTROL_API: 'true' } });
    if (r.status !== 0) throw new Error(`${dir} 함수 목록을 읽지 못함: ${r.stderr.split('\n').slice(-5).join(' ')}`);
    return JSON.parse(r.stdout.trim().split('\n').pop());
}
function deployedFunctions() {
    const r = sh(`firebase functions:list --project ${PROJECT} --json`);
    const j = JSON.parse(r.stdout || '{}');
    if (j.status !== 'success') throw new Error(`운영 함수 목록을 읽지 못함: ${j.error ?? r.stderr}`);
    return j.result;
}

let deployedBefore = null;
if (fnSteps.length) {
    title('함수 생성·삭제 사전 확인');
    if (dryRun) {
        // 미리 보기에서는 빌드하지 않는다 — 지금 lib가 소스보다 오래됐으면 결과가 다를 수 있다
        console.log('(미리 보기: 이미 빌드된 lib 기준. 실제 배포 때는 검사 단계에서 새로 빌드한 뒤 다시 확인합니다)');
    } else if (flag('--skip-verify')) {
        for (const s of fnSteps) if (!run('npm run build', { cwd: s.fn.dir })) fail(`${s.fn.dir} 빌드 실패`);
    }
    try {
        deployedBefore = deployedFunctions();
    } catch (e) {
        fail(e.message);
    }
    let blocked = false;
    for (const s of fnSteps) {
        const local = localFunctions(s.fn.dir);
        if (!local) {
            console.log(`- ${s.fn.codebase}: 빌드 결과가 없어 비교를 건너뜀(실제 배포 때는 검사 단계가 빌드한다)`);
            continue;
        }
        const remote = deployedBefore.filter((f) => (f.codebase ?? 'default') === s.fn.codebase).map((f) => f.id);
        const added = local.filter((n) => !remote.includes(n));
        const removed = remote.filter((n) => !local.includes(n));
        console.log(`- ${s.fn.codebase}: 소스 ${local.length}개 / 운영 ${remote.length}개`);
        if (added.length) {
            console.log(`  새로 생김: ${added.join(', ')}`);
            if (!flag('--allow-new-functions')) blocked = true;
        }
        if (removed.length) {
            console.log(`  운영에만 있음(소스에서 사라짐): ${removed.join(', ')}`);
            blocked = true;
        }
    }
    if (blocked) {
        const msg =
            '함수가 새로 생기거나 사라집니다 — 사람이 확인해야 합니다.\n' +
            '  · 새 함수가 맞으면: npm run deploy -- --allow-new-functions (같은 옵션 그대로)\n' +
            `  · 사라진 함수는 이 스크립트가 지우지 않습니다. 의도한 삭제라면 먼저: firebase functions:delete <이름> --region ${REGION} --project ${PROJECT}`;
        if (dryRun) console.log(`⚠ ${msg}`);
        else fail(msg);
    } else console.log('생성·삭제 없음 — 기존 함수만 갱신');
}

if (dryRun) {
    console.log('\n미리 보기 끝 — 아무것도 바꾸지 않았습니다.');
    process.exit(0);
}

// ── 4. 배포 ──
const startedAt = Date.now();
for (const s of steps) {
    title(s.name);
    if (s.key === 'hosting' && flag('--skip-verify') && !run('npm run build')) fail('웹 빌드 실패', s.key);
    if (s.key === 'hosting') {
        // 올리기 직전, 빌드 결과에 Firebase 설정값이 실제로 들었는지 본다(2026-12-09, 12-08 빈 화면 사고).
        // 위 비밀값 확인을 통과해도 빌드가 다른 곳에서 돌았거나 옛 dist가 남았으면 어긋날 수 있다. 값은 출력하지 않는다.
        const assets = resolve('dist', 'assets');
        const js = existsSync(assets) ? readdirSync(assets).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(assets, f), 'utf8')).join('\n') : '';
        const absent = WEB_REQUIRED.filter((k) => k.startsWith('VITE_FIREBASE_') && !js.includes(webEnv[k]));
        if (!js) fail('dist/assets에 웹 빌드 결과가 없습니다 — 올리지 않았습니다.', s.key);
        if (absent.length) fail(`웹 빌드에 Firebase 설정이 빠져 있습니다(${absent.join(', ')}) — 올리면 운영이 빈 화면이 되므로 멈췄습니다.`, s.key);
        console.log('- 웹 빌드에 Firebase 설정 들어 있음');
    }
    const env = s.fn ? { ...process.env, FUNCTIONS_DISCOVERY_TIMEOUT: '60' } : process.env;
    if (!run(`firebase deploy --only ${s.only} --project ${PROJECT} --non-interactive`, { env })) fail(`${s.name} 배포 실패`, s.key);
}

// ── 5. 운영 확인 ──
title('운영 확인');
const problems = [];
if (selected.includes('hosting')) {
    try {
        const local = readFileSync('dist/index.html', 'utf8');
        const entry = (h) => (h.match(/<script[^>]+src="([^"]*\/assets\/[^"]+\.js)"/) ?? [])[1];
        // 배포 직후에는 CDN이 몇십 초 옛 화면을 줄 수 있다 — 새 빌드가 보일 때까지 10초 간격으로 1분쯤 다시 본다(2026-11-15,
        // 한 번만 보고 '아직 새 빌드가 아님' 헛경고를 냈다)
        let res, html;
        for (let i = 0; i < 7; i++) {
            if (i > 0) {
                console.log(`  새 빌드가 아직 안 보임 — 10초 뒤 다시 확인(${i}/6)`);
                await new Promise((r) => setTimeout(r, 10_000));
            }
            res = await fetch(`${SITE}/`, { headers: { 'cache-control': 'no-cache' } }).catch(() => null);
            html = res ? await res.text() : '';
            if (res?.status === 200 && (!entry(local) || entry(html) === entry(local))) break;
        }
        if (!res) throw new Error('응답 없음');
        const csp = res.headers.get('content-security-policy');
        console.log(`- ${SITE} → ${res.status}`);
        if (res.status !== 200) problems.push(`첫 화면 응답 ${res.status}`);
        if (!csp) problems.push('CSP 헤더(강제 적용)가 없음');
        else console.log('- CSP 헤더 있음(강제 적용)');
        if (entry(local) && entry(html) !== entry(local)) problems.push(`운영 화면이 아직 새 빌드가 아님(운영 ${entry(html)}, 로컬 ${entry(local)}) — CDN 반영을 몇 분 기다린 뒤 새로고침해 보세요`);
        else if (entry(local)) {
            const js = await fetch(new URL(entry(local), SITE));
            console.log(`- 새 빌드 반영 확인(${entry(local)} → ${js.status})`);
            if (js.status !== 200) problems.push(`화면 스크립트 응답 ${js.status}`);
        }
    } catch (e) {
        problems.push(`첫 화면 확인 실패: ${e.message}`);
    }
}
if (fnSteps.length) {
    try {
        const after = deployedFunctions();
        for (const s of fnSteps) {
            const mine = after.filter((f) => (f.codebase ?? 'default') === s.fn.codebase);
            const notActive = mine.filter((f) => f.state && f.state !== 'ACTIVE').map((f) => `${f.id}(${f.state})`);
            console.log(`- 함수 ${s.fn.codebase}: ${mine.length}개${notActive.length ? `, 활성 아님 ${notActive.join(', ')}` : ', 모두 활성'}`);
            if (notActive.length) problems.push(`활성이 아닌 함수: ${notActive.join(', ')}`);
            // 로그인 없이 부르면 401·403이 정상. 500이면 함수가 아예 뜨지 못하는 상태(2026-10 베이스 이미지 장애 때 모양)
            const probe = s.fn.codebase === 'doc' ? 'readHwpFile' : 'getVersionView';
            const res = await fetch(`https://${REGION}-${PROJECT}.cloudfunctions.net/${probe}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"data":{}}' });
            console.log(`- ${probe} 로그인 없이 호출 → ${res.status}${res.status < 500 ? ' (정상: 함수가 떠서 거절함)' : ''}`);
            if (res.status >= 500) problems.push(`${probe}가 ${res.status} — 함수가 뜨지 못하는 상태일 수 있음(Cloud Run 로그 확인)`);
        }
    } catch (e) {
        problems.push(`함수 확인 실패: ${e.message}`);
    }
}

const min = Math.round((Date.now() - startedAt) / 60000);
if (problems.length) {
    console.error(`\n⚠ 배포는 끝났지만 확인할 것이 있습니다(${min}분):`);
    problems.forEach((p) => console.error(`  - ${p}`));
    process.exit(1);
}
console.log(`\n✓ 배포 완료: ${head} (${min}분) — ${SITE}`);
