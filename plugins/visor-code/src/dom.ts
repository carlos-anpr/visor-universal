export function element<K extends keyof HTMLElementTagNameMap>(tag: K, role: string, value?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = 'uvcode-' + role;
  if (value !== undefined) node.textContent = value;
  return node;
}
const icons: Record<string, string> = {
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2ZM7 3v6h9V3M7 21v-8h10v8',
  undo: 'M9 5 4 10l5 5m-5-5h10a5 5 0 1 1 0 10', redo: 'm15 5 5 5-5 5m5-5H10a5 5 0 1 0 0 10',
  find: 'M19 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-4 5 6 6', goto: 'm6 7 5 5-5 5m7 0h6M3 4h18v16H3z',
  format: 'M4 5h16M8 10h10M8 15h10M4 20h16', min: 'M5 5h14m-14 7h14m-14 7h14',
  wrap: 'M4 5h16M4 10h12a3 3 0 0 1 0 6h-5m3-3-3 3 3 3M4 20h4',
  print: 'M7 8V3h10v5m-10 9H4V8h16v9h-3M7 14h10v7H7zm10-3h.01',
  more: 'M5 12h.01M12 12h.01M19 12h.01', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  close: 'm6 6 12 12m0-12L6 18', down: 'm6 9 6 6 6-6', up: 'm6 15 6-6 6 6',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18', split: 'M3 4h18v16H3zm9 0v16',
  tree: 'M6 4v15h5m-5-9h5m0-3h8v6h-8zm0 9h8v6h-8zM3 4h6',
  preview: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  copyPath: 'M4 19h8m-8 0V5m8 9h8v5h-8zm0-12h8v5h-8zM4 5h8',
  reload: 'M20 5v6h-6m6 0a8 8 0 1 0-2 7', check: 'm5 12 4 4 10-10',
  alert: 'M12 3 2 20h20zm0 6v5m0 3h.01',
};
export function icon(name: string) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', icons[name]);
  svg.append(path);
  return svg;
}
export function button(label: string, glyph?: string, value?: string) {
  const node = element('button', 'button', value ?? (glyph ? undefined : label));
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  if (glyph) node.prepend(icon(glyph));
  return node;
}
export function field(label: string, value = '') {
  const node = element('input', 'field');
  node.value = value;
  node.setAttribute('aria-label', label);
  node.placeholder = label;
  node.spellcheck = false;
  return node;
}
export function parseZoomPercent(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/\s*%$/, '').replace(',', '.');
  if (!cleaned) return undefined;
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;
}
export function zoomField(label: string, initial: number, apply: (percent: number) => void, current: () => number) {
  const input = field(label, initial + ' %');
  input.classList.add('uvcode-zoom');
  input.inputMode = 'decimal';
  input.title = label + ' (escribe un número y pulsa Intro)';
  const commit = () => {
    const parsed = parseZoomPercent(input.value);
    if (parsed !== undefined) apply(parsed);
    input.value = current() + ' %';
  };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
      input.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      input.value = current() + ' %';
      input.blur();
    }
  });
  input.addEventListener('blur', commit);
  return input;
}
export function select(label: string, values: readonly string[]) {
  const node = element('select', 'field');
  node.setAttribute('aria-label', label);
  for (const value of values) node.add(new Option(value));
  return node;
}
export async function clipboard(value: string, parent: HTMLElement) {
  if (navigator.clipboard) {
    try { await navigator.clipboard.writeText(value); return; } catch { /* Usa la acción de copiado del navegador. */ }
  }
  const input = element('textarea', 'clipboard');
  input.value = value;
  const previous = document.activeElement;
  parent.append(input);
  try {
    input.select();
    if (!document.execCommand('copy')) throw new Error('El portapapeles no está disponible.');
  } finally {
    input.remove();
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  }
}
