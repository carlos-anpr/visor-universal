/**
 * Aplica el tema cacheado antes del primer pintado para evitar fogonazos.
 * Script clásico externo (permitido por la CSP `script-src 'self'`).
 */
(() => {
  try {
    const cached = localStorage.getItem('uv_theme');
    const mode = cached === 'light' || cached === 'dark' || cached === 'system' ? cached : 'system';
    const dark =
      mode === 'dark' ||
      (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    document.documentElement.style.backgroundColor = dark ? '#1f1f1f' : '#f3f3f3';
  } catch {
    // Si localStorage no está disponible, el shell aplicará el tema en boot().
  }
})();
