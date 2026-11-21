// 배포 전 검사 한 번에(2026-11-15) — 배포는 지금처럼 이 PC에서 firebase deploy로 하고, 그 전에 이것을 돌린다.
//   npm run verify        → 전부(에뮬레이터 검사 포함)
//   npm run verify:quick  → 에뮬레이터가 필요한 검사(규칙·통합·브라우저)는 건너뛴다
// 하나라도 실패하면 끝까지 돌린 뒤 실패 목록을 보여 주고 실패 코드(1)로 끝난다 — 성공으로 처리하지 않는다.
// 에뮬레이터 검사는 emulators:exec가 띄우고 끈다(8080·9099·5001·9199·5174 포트가 비어 있어야 한다).
import { spawnSync } from 'node:child_process';

const quick = process.argv.includes('--quick');
// 테스트 동시 작업 수(2026-11-21) — CI가 이 PC(WSL) 실행기에서 돌 때만 CI_MAX_WORKERS로 줄인다.
// 실행기 여러 개가 한 PC를 나눠 쓰므로 코어 수만큼 띄우면 메모리 부족으로 2~10배 느려진다(다른 리포 실측).
const maxWorkers = /^\d+$/.test(process.env.CI_MAX_WORKERS ?? '') ? ` --maxWorkers=${process.env.CI_MAX_WORKERS}` : '';
const steps = [
    { name: '약관 버전(자리표시면 경고)', cmd: 'node scripts/check-legal.mjs' },
    { name: '에이전트 안전 훅 시험', cmd: 'node .claude/hooks/guard.test.mjs' },
    { name: '웹 타입 검사', cmd: 'npm run type-check' },
    { name: '서버 함수 타입 검사', cmd: 'npx tsc --noEmit', cwd: 'functions' },
    { name: 'HWP 함수 타입 검사', cmd: 'npx tsc --noEmit', cwd: 'functions-doc' },
    { name: '웹·공용·HWP 단위 테스트', cmd: `npx vitest run${maxWorkers}` },
    { name: '서버 함수 단위 테스트', cmd: `npx jest --testPathIgnorePatterns=emulator --testPathIgnorePatterns=lib${maxWorkers}`, cwd: 'functions' },
    { name: '서버 함수 빌드', cmd: 'npm run build', cwd: 'functions' },
    { name: 'HWP 함수 빌드', cmd: 'npm run build', cwd: 'functions-doc' },
    { name: 'Firestore·Storage 보안 규칙 테스트', cmd: 'npm run test:rules', emulator: true },
    { name: '규정 저장 통합 테스트', cmd: 'npm run test:functions:emulator', emulator: true },
    { name: '핵심 흐름 브라우저 테스트(편집→확정→조회→신구대비)', cmd: 'npm run test:e2e', emulator: true },
    { name: '웹 빌드', cmd: 'npm run build' },
];

const results = [];
for (const s of steps) {
    if (quick && s.emulator) {
        results.push({ name: s.name, state: '건너뜀' });
        continue;
    }
    console.log(`\n━━ ${s.name} ━━`);
    const t = Date.now();
    const r = spawnSync(s.cmd, { cwd: s.cwd, shell: true, stdio: 'inherit' });
    results.push({ name: s.name, state: r.status === 0 ? '통과' : '실패', sec: Math.round((Date.now() - t) / 1000) });
}

console.log('\n━━ 결과 ━━');
for (const r of results) console.log(`${r.state === '통과' ? '✓' : r.state === '실패' ? '✗' : '-'} ${r.name}${r.sec !== undefined ? ` (${r.sec}초)` : ''}${r.state === '건너뜀' ? ' — 건너뜀(--quick)' : ''}`);
const failed = results.filter((r) => r.state === '실패');
if (failed.length) {
    console.error(`\n✗ ${failed.length}개 실패 — 배포하지 마세요.`);
    process.exit(1);
}
console.log(quick ? '\n✓ 빠른 검사 통과(에뮬레이터 검사는 건너뜀)' : '\n✓ 모든 검사 통과');
