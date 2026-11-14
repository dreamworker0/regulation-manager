// @vitest-environment jsdom
/**
 * 앱 안 이동 확인 — 어떤 클릭에 "버리고 이동할까요?"를 물을지 (2026-11-14)
 */
import { describe, expect, it } from 'vitest';
import { isInAppNavigation } from '../useUnsavedWarning';

const HERE = new URL('https://reg.test/app/r/reg-1/edit');

function clickOn(html: string, opts: Partial<MouseEvent> = {}) {
    document.body.innerHTML = html;
    const target = document.querySelector('[data-t]') ?? document.body.firstElementChild!;
    return { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, target, ...opts } as MouseEvent;
}

describe('isInAppNavigation', () => {
    it('앱 안 다른 화면으로 가는 링크(안쪽 아이콘을 눌러도)는 묻는다', () => {
        expect(isInAppNavigation(clickOn('<a href="/app/r/reg-1/commit">검토·확정</a>'), HERE)).toBe(true);
        expect(isInAppNavigation(clickOn('<a href="/app"><svg data-t></svg> 규정</a>'), HERE)).toBe(true);
        expect(isInAppNavigation(clickOn('<a href="/app/r/reg-1/edit?x=1">같은 화면 다른 조건</a>'), HERE)).toBe(true);
    });

    it('링크가 아닌 것·같은 화면의 #이동·새 탭·내려받기·다른 사이트는 묻지 않는다', () => {
        expect(isInAppNavigation(clickOn('<button data-t>저장</button>'), HERE)).toBe(false);
        expect(isInAppNavigation(clickOn('<a href="#f-body">본문으로</a>'), HERE)).toBe(false);
        expect(isInAppNavigation(clickOn('<a href="/app" target="_blank">새 탭</a>'), HERE)).toBe(false);
        expect(isInAppNavigation(clickOn('<a href="/app" download>받기</a>'), HERE)).toBe(false);
        expect(isInAppNavigation(clickOn('<a href="https://example.com/">밖</a>'), HERE)).toBe(false);
    });

    it('Ctrl·Cmd 클릭(새 탭), 가운데 버튼, 이미 처리된 클릭은 묻지 않는다', () => {
        expect(isInAppNavigation(clickOn('<a href="/app">규정</a>', { ctrlKey: true }), HERE)).toBe(false);
        expect(isInAppNavigation(clickOn('<a href="/app">규정</a>', { metaKey: true }), HERE)).toBe(false);
        expect(isInAppNavigation(clickOn('<a href="/app">규정</a>', { button: 1 }), HERE)).toBe(false);
        expect(isInAppNavigation(clickOn('<a href="/app">규정</a>', { defaultPrevented: true }), HERE)).toBe(false);
    });
});
