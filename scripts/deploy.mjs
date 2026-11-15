// 운영 배포 한 번에(2026-11-15) — 사람·에이전트 모두 이것으로 배포한다(AGENTS.md "배포").
//   npm run deploy                              → 전부
//   npm run deploy -- --only hosting,functions  → 일부만(순서는 항상 아래 순서)
//   npm run deploy -- --dry-run                 → 할 일·함수 생성/삭제 여부만 보여 주고 끝(아무것도 바꾸지 않음)
//
// 순서: 커밋 확인 → 검사(verify:quick) → 함수 생성·삭제 사전 확인 → hosting → 규칙·색인·Storage 규칙 → 함수(default) → 함수(doc) → 운영 확인
//  - 웹(hosting) 먼저, 함수 나중: 화면이 서버보다 먼저 새 형식을 읽을 수 있어야 한다(예: 규정 묶음 itemsJson 전환).
//  - 커밋하지 않은 변경이 있으면 멈춘다(배포본 = 커밋). --allow-dirty로만 넘긴다.
//  - 운영에 없는 함수가 새로 생기면 멈춘다(--allow-new-functions로 넘긴다). 운영 함수가 소스에서 사라졌으면 항상 멈춘다
//    — 지우는 일은 사람이 `firebase functions:delete`로 직접 한다. --force는 절대 붙이지 않는다.
//  - 함수 배포는 코드 읽기가 느려 FUNCTIONS_DISCOVERY_TIMEOUT=60을 붙인다.
//  - 단계가 실패하면 거기서 멈추고 남은 단계를 이어서 하는 명령을 알려 준다.
// 기타: --full(검사를 에뮬레이터 포함 전체로), --skip-verify(바로 앞에서 검사를 통과한 뒤 실패 단계만 다시 할 때)
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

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

console.log(`\n할 일: ${steps.map((s) => s.name).join(' → ')} → 운영 확인`);
console.log(`검사: ${flag('--skip-verify') ? '건너뜀(--skip-verify)' : flag('--full') ? 'npm run verify(전체)' : 'npm run verify:quick'}`);

// ── 2. 검사 ──
if (!dryRun && !flag('--skip-verify')) {
    title('검사');
    if (!run(`node scripts/verify.mjs${flag('--full') ? '' : ' --quick'}`)) fail('검사 실패 — 배포하지 않았습니다.');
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
