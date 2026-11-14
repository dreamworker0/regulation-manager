/**
 * 배포 뒤 옛 화면의 조각 파일 실패 → 한 번 새로고침해 새 판을 받는다(2026-11-14).
 *
 * 화면을 연 채로 새 판이 배포되면, 열려 있던 화면은 사라진 옛 조각 파일(assets/exportHwpx-옛이름.js 등)을 부른다.
 * 호스팅은 없는 주소에 index.html을 돌려줘 "Failed to fetch dynamically imported module"이 난다(HWPX 저장 등에서 실제로 남).
 * Vite는 이때 window에 'vite:preloadError'를 보내 준다 — 받으면 새로고침한다.
 * 새로고침 뒤에도 또 실패하면(진짜 네트워크 문제 등) 되풀이하지 않고 원래 오류를 그대로 보여 준다(1분에 한 번만).
 */
const KEY = 'staleChunkReloadAt';
const GAP_MS = 60_000;

export function shouldReload(lastAt: number, now: number): boolean {
    return !(lastAt > 0 && now - lastAt < GAP_MS);
}

export function installStaleChunkReload(): void {
    window.addEventListener('vite:preloadError', (event) => {
        let last = 0;
        try {
            last = Number(sessionStorage.getItem(KEY)) || 0;
        } catch {
            /* 저장소를 못 쓰면 매번 새로고침 대상 — 그래도 1번은 시도 */
        }
        const now = Date.now();
        if (!shouldReload(last, now)) return; // 원래 오류를 보여 준다
        try {
            sessionStorage.setItem(KEY, String(now));
        } catch {
            return; // 기록을 못 남기면 되풀이될 수 있어 새로고침하지 않는다
        }
        event.preventDefault();
        window.location.reload();
    });
}
