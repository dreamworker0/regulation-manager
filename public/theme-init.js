// 첫 화면 번쩍임 방지 — src/lib/theme.ts와 같은 규칙.
// 인라인 스크립트였던 것을 파일로 뺐다(2026-11-15) — 콘텐츠 보안 정책(CSP)에서 인라인 스크립트를 허용하지 않아도 되게.
// <head>에서 동기로 불러 본문을 그리기 전에 실행된다. 바꾸면 index.html의 ?v= 숫자를 올린다(1년 캐시).
(function () {
  try {
    var m = localStorage.getItem('theme');
    var dark = m === 'dark' || (m !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  } catch (e) {}
})();
