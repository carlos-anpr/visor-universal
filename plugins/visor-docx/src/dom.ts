export const element = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string) => {
  const node = document.createElement(tag);
  node.className = 'uvdocx-' + name;
  return node;
};

const icons = {
  index: 'M4 5h16M4 10h10M4 15h13M4 20h8',
  edit: 'm4 20 1-5L16 4l4 4L9 19l-5 1z M14 6l4 4',
  minus: 'M5 12h14',
  plus: 'M5 12h14m-7-7v14',
  find: 'M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0z M15 15l5 5',
  save: 'M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 3v6h8V3 M7 21v-8h10v8',
  export: 'M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5',
  print: 'M7 8V3h10v5 M7 17H4V9h16v8h-3 M7 14h10v7H7z M16 11h1',
  close: 'm6 6 12 12M18 6 6 18',
  prev: 'm15 6-6 6 6 6',
  next: 'm9 6 6 6-6 6',
  bold: 'M7 12h7a4 4 0 0 1 0 8H7V4h6a4 4 0 0 1 0 8',
  italic: 'M12 4h7M5 20h7m3-16L9 20',
  strike: 'M4 12h16M8 8c0-3 7-5 9-1M7 17c3 4 10 3 10-1',
  underline: 'M6 4v7a6 6 0 0 0 12 0V4M5 21h14',
  left: 'M4 5h16M4 10h10M4 15h16M4 20h10',
  center: 'M4 5h16M7 10h10M4 15h16M7 20h10',
  right: 'M4 5h16M10 10h10M4 15h16M10 20h10',
  justify: 'M4 5h16M4 10h16M4 15h16M4 20h16',
  table: 'M3 4h18v16H3z M3 9h18M3 14h18M9 4v16m6-16v16',
  undo: 'M4 5v6h6m-6 0 2-2a7 7 0 1 1 9 10',
  redo: 'M20 5v6h-6m6 0-2-2a7 7 0 1 0-9 10',
  highlight: 'm4 18 2-4 9-9 4 4-9 9H4z M11 9l4 4 M3 21h16',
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


