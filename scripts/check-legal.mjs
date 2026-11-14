// 약관·처리방침 버전이 아직 자리표시 값(0000-00-00)인지 검사한다(2026-11-15).
//   node scripts/check-legal.mjs           → 자리표시면 경고만(배포 전 검사 npm run verify에서 씀)
//   node scripts/check-legal.mjs --strict  → 자리표시면 실패(정식 공개 뒤에는 이것으로 막는다)
// 실제 시행일은 법무 검토 뒤 운영자가 shared/legal/versions.ts에 직접 적는다 — 이 스크립트는 날짜를 정하지 않는다.
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../shared/legal/versions.ts', import.meta.url), 'utf8');
const read = (name) => src.match(new RegExp(`export const ${name} = '([^']+)'`))?.[1] ?? '';
const versions = { 이용약관: read('TERMS_VERSION'), '개인정보 처리방침': read('PRIVACY_VERSION') };
const bad = Object.entries(versions).filter(([, v]) => !/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000-'));
const strict = process.argv.includes('--strict');

if (bad.length === 0) {
    console.log(`약관 버전 확인: ${Object.entries(versions).map(([k, v]) => `${k} ${v}`).join(', ')}`);
} else {
    const msg = `약관 버전이 아직 자리표시 값입니다: ${bad.map(([k, v]) => `${k} ${v || '(없음)'}`).join(', ')} — 법무 검토 뒤 shared/legal/versions.ts에 시행일을 적으세요.`;
    if (strict) {
        console.error(`✗ ${msg}`);
        process.exit(1);
    }
    console.warn(`⚠ ${msg}`);
}
