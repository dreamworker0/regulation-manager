/**
 * 설명서 누락 막기 (2026-11-15)
 * 새 기능을 넣고 사용법 도우미 설명서(shared/help/guide.ts)를 고치지 않아, 도우미가 하루 동안 옛 화면으로 안내하던 일이 있었다.
 * 설정 › 기능 사용의 토글 이름이 도우미 설명서와 사용 안내 화면(HelpPage) 양쪽에 다 있는지 확인한다.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HELP_GUIDE, HELP_SECTIONS } from '../guide';

// 저장소 뿌리에서 vitest를 돌린다(verify·CI). import.meta는 서버 tsc(module commonjs)가 shared까지 검사해 쓰지 않는다
const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const settings = read('src/pages/admin/AdminSettingsPage.tsx');
const helpPage = read('src/pages/HelpPage.tsx');

/** 설정 화면의 기능 토글 — field와 화면 제목 */
const toggles = [...settings.matchAll(/<FeatureToggle[\s\S]*?field="(\w+)"[\s\S]*?title="([^"]+)"/g)].map((m) => ({ field: m[1]!, title: m[2]! }));

describe('설명서 누락 막기', () => {
    it('설정의 기능 토글을 읽었다(토글 모양이 바뀌면 이 시험도 고친다)', () => {
        expect(toggles.length).toBeGreaterThanOrEqual(6);
        expect(toggles.map((t) => t.field)).toContain('aiDraftConsult');
    });

    it.each(toggles)('기능 토글 \'$title\'이 도우미 설명서와 사용 안내에 다 있다', ({ title }) => {
        expect(HELP_GUIDE).toContain(title);
        expect(helpPage).toContain(title);
    });

    it('설명서 절 id는 사용 안내의 앵커와 맞다', () => {
        for (const id of HELP_SECTIONS) {
            expect(HELP_GUIDE).toContain(`[#${id}]`);
            expect(helpPage).toContain(`id="${id}"`);
        }
    });
});
