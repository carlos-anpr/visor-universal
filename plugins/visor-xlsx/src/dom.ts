export function element<K extends keyof HTMLElementTagNameMap>(tag: K, role: string, value?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = 'uvxls-' + role;
  if (value !== undefined) node.textContent = value;
  return node;
}
const paths: Record<string, string> = {
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2ZM7 3v6h9V3M7 21v-8h10v8',
  export: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  undo: 'M9 5 4 10l5 5m-5-5h10a5 5 0 1 1 0 10', redo: 'm15 5 5 5-5 5m5-5H10a5 5 0 1 0 0 10',
  bold: 'M8 5h5a3.5 3.5 0 1 1 0 7H8zm0 7h6a3.5 3.5 0 1 1 0 7H8z',
  italic: 'M11 5h8M5 19h8m2-14L9 19', underline: 'M6 4v7a6 6 0 0 0 12 0V4M4 21h16',
  fill: 'm4 12 8-8 7 7-8 8a2 2 0 0 1-3 0l-4-4a2 2 0 0 1 0-3Zm5-9 5 5M3 13h14m3 2c-2 2-3 4-1 5 2 1 4-1 1-5Z',
  text: 'm5 17 7-14 7 14M8 12h8M3 21h18', border: 'M4 4h16v16H4zm0 8h16m-8-8v16',
  left: 'M4 5h16M4 10h10M4 15h16M4 20h10', center: 'M4 5h16M7 10h10M4 15h16M7 20h10',
  right: 'M4 5h16M10 10h10M4 15h16m-10 5h10', wrap: 'M4 5h16M4 10h12a3 3 0 0 1 0 6h-5m3-3-3 3 3 3M4 20h4',
  merge: 'M3 5h18v14H3zm0 7h5m8 0h5m-13-3 3 3-3 3m8-6-3 3 3 3',
  groups: 'M3 4h8v7H3zm10 0h8v7h-8zM3 13h8v7H3zm10 0h8v7h-8z',
  filter: 'M3 5h18l-7 8v5l-4 2v-7z', ascending: 'M6 4v16m-3-3 3 3 3-3m3-12h5m-5 6h7m-7 6h9',
  descending: 'M6 20V4m-3 3 3-3 3 3m3-2h9m-9 6h7m-7 6h5',
  pin: 'M4 4h16v16H4zm0 5h16M9 4v16', find: 'M19 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-4 5 6 6',
  print: 'M7 8V3h10v5m-10 9H4V8h16v9h-3M7 14h10v7H7zm10-3h.01',
  more: 'M5 12h.01M12 12h.01M19 12h.01', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  pivot: 'M3 3h18v18H3zM3 9h18M9 3v18m4 3v0M13 13h5m-5 4h5', chart: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  dashboard: 'M3 3h8v10H3zm10 0h8v6h-8zM3 15h8v6H3zm10-4h8v10h-8z',
  close: 'm6 6 12 12m0-12L6 18', down: 'm6 9 6 6 6-6', up: 'm6 15 6-6 6 6', sheet: 'M5 3h10l4 4v14H5zm10 0v5h4M8 12h8m-8 5h8',
};
export function icon(name: string) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
export function button(label: string, image?: string, text?: string) {
  const node = element('button', 'button', text ?? (image ? undefined : label));
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  if (image) node.prepend(icon(image));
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
export function textArea(label: string, value = '') {
  const node = element('textarea', 'field');
  node.value = value;
  node.rows = 1;
  node.setAttribute('aria-label', label);
  node.spellcheck = false;
  return node;
}
export function select(label: string, values: readonly string[]) {
  const node = element('select', 'field');
  node.setAttribute('aria-label', label);
  for (const value of values) node.add(new Option(value));
  return node;
}
