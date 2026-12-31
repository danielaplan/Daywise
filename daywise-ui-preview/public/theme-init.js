// Apply the saved appearance before the application renders.
(function () {
  var preference = 'system';
  try {
    var saved = localStorage.getItem('daywise.appearance');
    if (saved === 'light' || saved === 'dark') preference = saved;
    if (localStorage.getItem('daywise.material') === 'glass') document.documentElement.dataset.material = 'glass';
  } catch { /* Storage may be unavailable. */ }
  var dark = preference === 'dark' || (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#141918' : '#F7F6F0');
})();
