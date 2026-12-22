/**
 * guard.mjs 시험 — node .claude/hooks/guard.test.mjs (verify:quick에도 들어 있다, 2026-11-15)
 * 막아야 할 것은 막고, 평소 작업(빌드·배포 스크립트·예시 파일 읽기)은 막지 않는지 본다.
 */
import assert from 'node:assert/strict';
import { check } from './guard.mjs';

const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const ps = (command) => ({ tool_name: 'PowerShell', tool_input: { command } });
const read = (file_path) => ({ tool_name: 'Read', tool_input: { file_path } });

const blocked = [
    read('D:\\apps\\운영규정관리\\.env.local'),
    read('D:/apps/운영규정관리/functions/.env'),
    read('functions/.secret.local'),
    read('.env.production'),
    read('.env.production.local'),
    read('.env'),
    { tool_name: 'Edit', tool_input: { file_path: '.env.local', old_string: 'a', new_string: 'b' } },
    { tool_name: 'Write', tool_input: { file_path: 'functions/.env', content: 'X=1' } },
    { tool_name: 'Grep', tool_input: { pattern: 'KEY', path: 'functions/.env.local' } },
    { tool_name: 'Grep', tool_input: { pattern: 'KEY', glob: '**/.env*' } },
    bash('cat .env.local'),
    bash('cd functions && cat .env'),
    bash('head -3 functions/.secret.local'),
    bash('cat .env*'),
    bash('grep KEY ".env.local"'),
    bash('ls $(cat .env.local)'),
    bash('git diff functions/.env'),
    bash('cp .env.local /tmp/x'),
    ps('Get-Content .env.local'),
    ps('type functions\\.env'),
    bash('firebase deploy --only functions --force'),
    bash('FUNCTIONS_DISCOVERY_TIMEOUT=60 npx firebase deploy --only functions:default -f'),
    bash('npx firebase-tools deploy --force --non-interactive'),
    // 배포 스크립트를 거치지 않는 배포, 확인 없는 운영 삭제, 비밀값 출력(2026-12-22)
    bash('npx firebase deploy --only functions'),
    bash('FUNCTIONS_DISCOVERY_TIMEOUT=60 npx firebase deploy --only functions:default --non-interactive'),
    bash('npm run build && firebase deploy --only hosting'),
    ps('firebase deploy --only hosting --project regulation-socialprism'),
    bash('firebase functions:delete syncX --region asia-northeast3 --force'),
    bash('npx firebase firestore:delete --all-collections --force'),
    bash('firebase firestore:delete organizations -r -f --project regulation-socialprism'),
    bash('firebase functions:secrets:access GEMINI_API_KEY'),
    bash('gcloud secrets versions access latest --secret=GEMINI_API_KEY'),
    bash('echo "$(firebase functions:secrets:access GEMINI_API_KEY)"'),
    bash('gcloud secrets versions access latest --secret=X | head -c 5'),
    { tool_name: 'Edit', tool_input: { file_path: 'shared/legal/versions.ts', old_string: "export const TERMS_VERSION = '0000-00-00';", new_string: "export const TERMS_VERSION = '2026-12-01';" } },
    { tool_name: 'Edit', tool_input: { file_path: 'D:\\apps\\운영규정관리\\shared\\legal\\versions.ts', old_string: "TERMS_VERSION = '0000-00-00';\nexport const PRIVACY_VERSION = '0000-00-00';", new_string: "TERMS_VERSION = '0000-00-00';" } },
    { tool_name: 'Write', tool_input: { file_path: 'shared/legal/versions.ts', content: "export const TERMS_VERSION = '2026-01-01';\nexport const PRIVACY_VERSION = '0000-00-00';\n" } },
    bash("sed -i 's/0000-00-00/2026-12-01/' shared/legal/versions.ts"),
    bash('echo x > shared/legal/versions.ts'),
    bash('git checkout -- shared/legal/versions.ts'),
    // heredoc: 여는 줄의 리다이렉트, 본문 뒤의 명령, 실행되는 본문은 계속 검사한다
    bash("cat <<'EOF' > .env.local\nKEY=1\nEOF"),
    bash("cat <<'EOF'\nhello\nEOF\ncat .env.local"),
    bash("node <<'EOF'\nconsole.log(require('fs').readFileSync('.env.local','utf8'))\nEOF"),
    bash("python - <<EOF\nprint(open('functions/.secret.local').read())\nEOF"),
    bash("cat <<'EOF' | bash\ncat .env.local\nEOF"),
    bash("bash <<EOF\nfirebase deploy --only functions --force\nEOF"),
];

const allowed = [
    read('.env.example'),
    read('.env.emulator'),
    read('functions/.env.example'),
    read('src/lib/env.ts'),
    read('shared/legal/versions.ts'),
    { tool_name: 'Glob', tool_input: { pattern: '**/.env*' } },
    { tool_name: 'Grep', tool_input: { pattern: 'VITE_', path: 'src' } },
    { tool_name: 'Grep', tool_input: { pattern: 'X', glob: '**/.env.example' } },
    bash('npm run build'),
    bash('npm run deploy -- --dry-run'),
    bash('npm run deploy -- --only hosting,functions'),
    bash('npm run deploy -- --allow-new-functions > deploy.log 2>&1'),
    bash('npm run deploy -- --dry-run && git push -f origin feature'),
    bash('firebase functions:list --project regulation-socialprism'),
    bash('git grep -n "firebase deploy"'),
    bash('grep -rn "functions:secrets:access" scripts'),
    bash('git commit -m "docs: firebase deploy 직접 실행 안내를 뺀다"'),
    bash('GEMINI_API_KEY="$(firebase functions:secrets:access GEMINI_API_KEY --project regulation-socialprism)" node scripts/eval-ai.mjs'),
    bash('ls -la .env.local functions/.env'),
    bash('git check-ignore -v .env.local'),
    bash('git status'),
    bash('test -f .env.local && echo yes'),
    bash('cat .env.example'),
    bash('grep -n "\\.env" .gitignore'),
    bash('vite build --mode production'),
    bash('cat shared/legal/versions.ts'),
    bash('git diff shared/legal/versions.ts'),
    ps('Test-Path .env.local'),
    // heredoc 본문이 그냥 글(커밋 메시지·파일 내용)이면 그 안의 파일 이름·명령은 보지 않는다
    bash("git add vitest.config.ts && git commit -q -F - <<'EOF'\nfix: 테스트가 .env.local 대신 가짜 값을 쓰게\n\n.env.local이 CI에 없어서 실패했다\nEOF\ngit push"),
    bash('cat > notes.md <<EOF\nfirebase deploy --force 는 쓰지 않는다\nEOF'),
    bash("gh pr create --body-file - <<'EOF'\nfunctions/.secret.local 은 건드리지 않음\nEOF"),
    { tool_name: 'Edit', tool_input: { file_path: 'shared/legal/versions.ts', old_string: '시행일(YYYY-MM-DD)로 바꿔야 한다', new_string: '시행일(YYYY-MM-DD)로 바꾼다' } },
    { tool_name: 'Edit', tool_input: { file_path: 'shared/legal/versions.ts', old_string: "export const TERMS_VERSION = '0000-00-00';\n", new_string: "/** 이용약관 */\nexport const TERMS_VERSION = '0000-00-00';\n" } },
    { tool_name: 'TodoWrite', tool_input: {} },
    {},
];

let fail = 0;
for (const c of blocked) {
    if (!check(c)) {
        fail++;
        console.error('막아야 하는데 통과:', JSON.stringify(c.tool_input));
    }
}
for (const c of allowed) {
    const r = check(c);
    if (r) {
        fail++;
        console.error('통과해야 하는데 막힘:', JSON.stringify(c.tool_input), '→', r);
    }
}
assert.equal(fail, 0, `guard 시험 실패 ${fail}건`);
console.log(`guard 시험 통과: 막음 ${blocked.length}건, 통과 ${allowed.length}건`);
