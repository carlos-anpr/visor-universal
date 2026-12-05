export const element = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string) => {
  const node = document.createElement(tag);
  node.className = 'uvmd-' + name;
  return node;
};

const icons = {
  index: 'M4 5h16M4 10h10M4 15h13M4 20h8',
  edit: 'm4 20 1-5L16 4l4 4L9 19l-5 1z M14 6l4 4',
  split: 'M3 5h18v14H3z M12 5v14',
  preview: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  format: 'M4 5h16M7 10h10M9 10v9m6-9v9',
  wrap: 'M3 5h18M3 10h14a4 4 0 0 1 0 8h-5m3-3-3 3 3 3M3 16h5',
  minus: 'M5 12h14', plus: 'M5 12h14m-7-7v14',
  find: 'M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0z M15 15l5 5',
  save: 'M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 3v6h8V3 M7 21v-8h10v8',
  export: 'M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5',
  print: 'M7 8V3h10v5 M7 17H4V9h16v8h-3 M7 14h10v7H7z M16 11h1',
  close: 'm6 6 12 12M18 6 6 18', prev: 'm15 6-6 6 6 6', next: 'm9 6 6 6-6 6',
  bold: 'M7 12h7a4 4 0 0 1 0 8H7V4h6a4 4 0 0 1 0 8',
  italic: 'M12 4h7M5 20h7m3-16L9 20', strike: 'M4 12h16M8 8c0-3 7-5 9-1M7 17c3 4 10 3 10-1',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18', block: 'M3 4h18v16H3z M9 9l-3 3 3 3m6-6 3 3-3 3',
  quote: 'M4 6h6v6H6v4H4z M14 6h6v6h-4v4h-2z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  ordered: 'M10 6h10M10 12h10M10 18h10M4 4h1v4M3 12c0-2 4-2 4 0 0 1-4 3-4 4h4',
  task: 'M3 4h18v16H3z m4 8 3 3 6-6',
  link: 'M9 15l6-6 M8 17l-2 2a3.5 3.5 0 0 1-5-5l5-5a3.5 3.5 0 0 1 5 0M16 7l2-2a3.5 3.5 0 0 1 5 5l-5 5a3.5 3.5 0 0 1-5 0',
  table: 'M3 4h18v16H3z M3 9h18M3 14h18M9 4v16m6-16v16',
  undo: 'M4 5v6h6m-6 0 2-2a7 7 0 1 1 9 10',
  redo: 'M20 5v6h-6m6 0-2-2a7 7 0 1 0-9 10',
} as const;
export type Icon = keyof typeof icons;

export function button(text: string, label: string, action: () => void, icon?: Icon) {
  const node = element('button', text ? 'button' : 'icon-button');
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  if (icon) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const path = document.createElementNS(ns, 'path');
    for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: '16', height: '16',
      fill: 'none', stroke: 'currentColor', 'stroke-width': '1.75', 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
    path.setAttribute('d', icons[icon]);
    svg.append(path);
    node.append(svg);
  }
  node.append(text);
  node.addEventListener('click', action);
  return node;
}

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]!));
