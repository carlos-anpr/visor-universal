import { button, element, select } from './dom.ts';

export function webPreview(assetBase: string) {
  const pane = element('section', 'web');
  pane.setAttribute('aria-label', 'Vista previa web');
  const toolbar = element('div', 'web-tools');
  const viewport = select('Tamaño de vista previa', ['Escritorio (100 %)', 'Tablet (768 px)', 'Móvil (390 px)']);
  const reload = button('Recargar', 'reload');
  const scriptToggle = button('Scripts');
  scriptToggle.title = 'Permite ejecutar scripts locales en una vista aislada sin acceso al visor ni a la red';
  scriptToggle.setAttribute('aria-pressed', 'false');
  const svgBar = element('div', 'svg-tools');
  const minus = button('Reducir zoom del SVG', 'minus');
  const plus = button('Ampliar zoom del SVG', 'plus');
  const reset = button('Restablecer zoom del SVG', undefined, '100 %');
  const dimensions = element('output', 'dimensions');
  svgBar.append(minus, reset, plus, dimensions);
  toolbar.append(viewport, reload, scriptToggle, svgBar);
  const canvas = element('div', 'web-canvas');
  const surround = element('div', 'web-frame');
  canvas.append(surround); pane.append(toolbar, canvas);
  let frame: HTMLIFrameElement | undefined;
  let request = 0;
  let renderer: typeof import('./web-document.ts') | undefined;
  let html = '', svg = false, dark = false, active = false, scripts = false, scale = 1;

  function layout() {
    const sizes = ['', '768px', '390px'];
    surround.style.inlineSize = sizes[viewport.selectedIndex] || '100%';
    canvas.classList.toggle('uvcode-transparency', svg);
    viewport.hidden = scriptToggle.hidden = svg;
    svgBar.hidden = !svg;
    dimensions.value = svg ? renderer?.svgSize(html) ?? '' : '';
  }
  function redraw() {
    if (!active) return;
    const current = ++request;
    if (!renderer) {
      void import('./web-document.ts').then(module => {
        renderer = module;
        if (active && current === request) redraw();
      }, () => {
        if (active && current === request) surround.textContent = 'No se pudo cargar la vista previa.';
      });
      return;
    }
    layout();
    const iframe = element('iframe', 'iframe');
    iframe.title = svg ? 'Vista previa SVG' : 'Vista previa HTML';
    const allow = scripts && !svg;
    iframe.setAttribute('sandbox', allow ? 'allow-scripts' : '');
    iframe.referrerPolicy = 'no-referrer';
    iframe.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'");
    const content = renderer.secureDocument(html, allow, svg, scale, dark);
    if (allow) {
      iframe.addEventListener('load', () => {
        if (iframe === frame) iframe.contentWindow?.postMessage({ type: 'uvcode-preview', html: content }, '*');
      }, { once: true });
      iframe.src = new URL('preview-shell.html', assetBase).href;
    } else iframe.srcdoc = content;
    frame = iframe;
    surround.replaceChildren(iframe);
  }
  function setZoom(value: number) {
    scale = Math.max(.25, Math.min(4, value));
    reset.textContent = Math.round(scale * 100) + ' %';
    redraw();
  }
  viewport.addEventListener('change', layout);
  reload.addEventListener('click', redraw);
  scriptToggle.addEventListener('click', () => {
    scripts = !scripts;
    scriptToggle.setAttribute('aria-pressed', String(scripts));
    redraw();
  });
  minus.addEventListener('click', () => setZoom(scale - .25));
  plus.addEventListener('click', () => setZoom(scale + .25));
  reset.addEventListener('click', () => setZoom(1));
  return {
    pane,
    update(next: string, drawing: boolean, theme: 'light' | 'dark', enabled: boolean) {
      const changed = next !== html || svg !== drawing || dark !== (theme === 'dark') || active !== enabled;
      if (svg !== drawing) {
        scripts = false;
        scriptToggle.setAttribute('aria-pressed', 'false');
        viewport.selectedIndex = 0;
      }
      html = next; svg = drawing; dark = theme === 'dark'; active = enabled;
      if (!active) { frame?.remove(); frame = undefined; }
      else if (changed || !frame) redraw();
    },
    destroy() { active = false; request++; frame?.remove(); pane.remove(); },
  };
}
