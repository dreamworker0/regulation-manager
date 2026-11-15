#!/usr/bin/env node
/**
 * Claude Code PreToolUse 훅 — 에이전트가 하면 안 되는 일을 도구 실행 전에 막는다(2026-11-15).
 * 규칙의 근거는 AGENTS.md "절대 하지 않는 것".
 *
 *  1. 비밀값 파일(.env·.env.local·.env.production*·functions/.env·.secret.local 등) 읽기·쓰기
 *     — .env.example·.env.emulator는 허용. 빌드·배포 명령이 내부에서 읽는 것은 막지 않는다(파일 이름이 명령에 없으므로).
 *  2. firebase deploy --force (소스에 없는 운영 함수를 묻지 않고 지운다)
 *  3. shared/legal/versions.ts의 약관·처리방침 시행일(*_VERSION 값) 바꾸기 — 법무 검토 후 운영자가 직접 넣는다
 *
 * 막을 때는 종료 코드 2와 이유(stderr)를 돌려준다 → 도구가 실행되지 않고 이유가 에이전트에게 전달된다.
 * 입력을 읽지 못하면 막지 않는다(훅 오류로 모든 작업이 멈추지 않게).
 * 시험: node .claude/hooks/guard.test.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALLOWED_ENV = new Set(['.env.example', '.env.emulator', '.env.sample']);

/** 파일 이름(마지막 조각)이 비밀값 파일인가 */
export function isSecretName(name) {
    const base = String(name).replace(/\\/g, '/').split('/').pop() ?? '';
    if (base === '.secret.local' || base.startsWith('.secret.local')) return true;
    if (base === '.env' || base.startsWith('.env.') || base.startsWith('.env*')) return !ALLOWED_ENV.has(base);
    return false;
}

/** heredoc 본문(<<EOF … EOF 사이)은 명령에 넘기는 글이지 파일 경로가 아니므로 뺀다 — 커밋 메시지에 비밀값 파일 이름을
 *  적는 경우 등(2026-11-15, 사용자 승인). 여는 줄(`cat <<EOF > .env.local`처럼 리다이렉트가 있는 줄)은 남겨 검사한다 */
const INTERPRETER = /(^|[\s|&;(])(node|nodejs|python3?|py|bash|sh|zsh|dash|pwsh|powershell|cmd|ruby|perl|php|deno|bun|npx|tsx|ts-node|eval|source|\.)(\s|$|<)/i;

function stripHeredocs(command) {
    const out = [];
    let end = null;
    for (const line of String(command).split(/\r?\n/)) {
        if (end !== null) {
            if (line.trim() === end) end = null;
            continue;
        }
        out.push(line);
        const m = line.match(/<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/);
        // 본문이 실행되는 코드(node·python·셸 등에 넘김)면 빼지 않는다 — 그 안에서 비밀값 파일을 읽을 수 있으므로
        if (m && !INTERPRETER.test(line)) end = m[2];
    }
    return out.join('\n');
}

/** 셸 명령을 한 줄 명령 단위로 나눈다(&&, ||, ;, |, 줄바꿈) */
function segments(command) {
    return stripHeredocs(command)
        .split(/&&|\|\||;|\||\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
}

/** 맨 앞 명령어(환경 변수 대입·sudo·env 등을 건너뛴 첫 낱말, 소문자) */
function firstWord(segment) {
    const words = segment.replace(/^[({\s]+/, '').split(/\s+/);
    let i = 0;
    while (i < words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]) || ['sudo', 'env', 'command', 'exec', 'call', '&'].includes(words[i].toLowerCase()))) i++;
    return { word: (words[i] ?? '').replace(/^["']|["']$/g, '').toLowerCase(), rest: words.slice(i + 1) };
}

/** 명령에 나온 비밀값 파일 이름들. 앞이 역슬래시면(정규식 속 \.env) 파일이 아니라고 본다 */
function secretTokens(segment) {
    const out = [];
    // 앞 글자: 공백·따옴표·/ 등, 또는 "폴더이름\"(Windows 경로). 맨 앞 역슬래시만 있는 \.env(정규식)는 제외
    const re = /(?:^|[\s"'=<>(/:]|(?<=[\w-])\\)((?:\.env|\.secret\.local)[\w.*?-]*)(?=$|[\s"';|&)<>,])/g;
    let m;
    while ((m = re.exec(segment))) if (isSecretName(m[1])) out.push(m[1]);
    return out;
}

/** 이름만 보거나 있는지만 확인하는 명령 — 내용을 읽지 않는다 */
function isNameOnlyCommand(word, rest) {
    if (['ls', 'dir', 'test', '[', 'stat', 'test-path', 'get-childitem', 'gci'].includes(word)) return true;
    if (word === 'git') return ['check-ignore', 'status', 'ls-files'].includes((rest[0] ?? '').toLowerCase());
    return false;
}

const DEPLOY_FORCE = /(^|\s)(--force|-f)(\s|=|$)/;

const VERSIONS_FILE = 'shared/legal/versions.ts';
const VERSION_ASSIGN = /\b([A-Z_]+_VERSION)\s*=\s*(['"`])([^'"`]*)\2/g;

function versionAssignments(text) {
    const found = [];
    let m;
    VERSION_ASSIGN.lastIndex = 0;
    while ((m = VERSION_ASSIGN.exec(String(text ?? '')))) found.push(`${m[1]}=${m[3]}`);
    return found.sort().join('\n');
}

const isVersionsFile = (p) => String(p ?? '').replace(/\\/g, '/').endsWith(VERSIONS_FILE);

const MSG = {
    secret: (what) =>
        `비밀값 파일(${what})은 읽거나 고치지 않습니다(AGENTS.md "절대 하지 않는 것"). 값이 필요하면 사용자에게 직접 확인해 달라고 요청하세요. ` +
        `.env.example·.env.emulator는 열어도 됩니다.`,
    force: '`firebase deploy`에 --force(-f)를 붙이지 않습니다 — 소스에 없는 운영 함수를 묻지 않고 지웁니다. `npm run deploy`를 쓰고, 함수 생성·삭제가 필요하면 사용자에게 먼저 물으세요.',
    legal: '약관·처리방침 시행일(shared/legal/versions.ts의 *_VERSION 값)은 법무 검토 후 운영자가 직접 넣습니다. 이 값을 바꾸지 마세요(주석·다른 줄은 고쳐도 됩니다).',
};

/** 도구 호출 하나를 보고 막을 이유를 돌려준다(없으면 null) */
export function check(input, { cwd = process.cwd() } = {}) {
    const tool = input?.tool_name ?? '';
    const ti = input?.tool_input ?? {};

    if (['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
        const p = ti.file_path ?? ti.notebook_path ?? '';
        if (isSecretName(p)) return MSG.secret(p);
        if (isVersionsFile(p)) {
            if (tool === 'Edit' && versionAssignments(ti.old_string) !== versionAssignments(ti.new_string)) return MSG.legal;
            if (tool === 'MultiEdit' && (ti.edits ?? []).some((e) => versionAssignments(e.old_string) !== versionAssignments(e.new_string))) return MSG.legal;
            if (tool === 'Write') {
                const abs = resolve(cwd, p);
                const before = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
                if (versionAssignments(before) !== versionAssignments(ti.content)) return MSG.legal;
            }
        }
        return null;
    }

    if (tool === 'Grep' || tool === 'Glob') {
        // 이름 찾기(Glob)는 괜찮다. Grep으로 비밀값 파일 내용을 훑는 것만 막는다
        if (tool === 'Grep' && (isSecretName(ti.path ?? '') || /(^|[/*{,])\.(env|secret)/.test(ti.glob ?? '') && !/\.env\.(example|emulator)$/.test(ti.glob ?? ''))) {
            return MSG.secret(ti.path || ti.glob);
        }
        return null;
    }

    if (tool === 'Bash' || tool === 'PowerShell') {
        for (const seg of segments(ti.command ?? '')) {
            const { word, rest } = firstWord(seg);
            if (/\bfirebase(-tools)?\b/.test(seg) && /\bdeploy\b/.test(seg) && DEPLOY_FORCE.test(seg)) return MSG.force;

            const secrets = secretTokens(seg);
            const nested = /\$\(|`|<\(/.test(seg);
            if (secrets.length && (nested || !isNameOnlyCommand(word, rest))) return MSG.secret(secrets.join(', '));

            if (seg.includes('legal/versions.ts')) {
                const writes =
                    (['sed', 'perl'].includes(word) && /(^|\s)(-i\S*|--in-place)(\s|$)/.test(seg)) ||
                    />{1,2}\s*["']?\S*legal\/versions\.ts/.test(seg) ||
                    ['tee', 'cp', 'mv', 'rm', 'set-content', 'out-file', 'add-content', 'copy-item', 'move-item', 'remove-item', 'python', 'python3', 'py', 'node'].includes(word) ||
                    (word === 'git' && ['checkout', 'restore', 'apply'].includes((rest[0] ?? '').toLowerCase()));
                if (writes) return MSG.legal;
            }
        }
    }
    return null;
}

// 훅으로 실행될 때만 stdin을 읽는다(시험에서 import할 때는 실행하지 않음)
const isMain = process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
    let raw = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (raw += c));
    process.stdin.on('end', () => {
        let input;
        try {
            input = JSON.parse(raw);
        } catch {
            process.exit(0);
        }
        const reason = check(input, { cwd: input?.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd() });
        if (reason) {
            process.stderr.write(`[guard] ${reason}\n`);
            process.exit(2);
        }
        process.exit(0);
    });
}
