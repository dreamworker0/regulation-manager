/**
 * 화면 테스트(jsdom) 공통 준비 — 나중에 뜨는 화면을 기다리는 시간(findBy·waitFor)을 기본 1초에서 5초로 늘린다(2026-12-22).
 * 탭을 lazy로 불러오는 화면이, 배포 검사로 PC가 바쁠 때 1초를 넘겨 멀쩡한 코드인데도 배포가 멈췄다.
 * 뜨는 즉시 넘어가므로 평소 속도는 그대로다.
 */
if (typeof document !== 'undefined') {
    const { configure } = await import('@testing-library/react');
    configure({ asyncUtilTimeout: 5_000 });
}

export {};
