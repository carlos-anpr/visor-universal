const paths = {
  sidebar: 'M9 4v16 M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1',
  first: 'M6 5v14 M17 6l-6 6 6 6',
  previous: 'm15 6-6 6 6 6',
  next: 'm9 6 6 6-6 6',
  last: 'M18 5v14 M7 6l6 6-6 6',
  single: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
  spread: 'M2 5h8v14H2z M14 5h8v14h-8z',
  reverse: 'M2 3h8v11H2z M14 3h8v11h-8z M18 19H6m3-3-3 3 3 3',
  coverPage: 'M9 2h6v8H9z M3 13h8v8H3z M13 13h8v8h-8z',
  minus: 'M5 12h14',
  plus: 'M5 12h14m-7-7v14',
  rotateLeft: 'M4 5v6h6 M4.5 11a8 8 0 1 1 2 7',
  rotateRight: 'M20 5v6h-6 M19.5 11a8 8 0 1 0-2 7',
  search: 'M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0z M15 15l5 5',
  pencil: 'm4 20 1-5L16 4l4 4L9 19l-5 1z M14 6l4 4',
  save: 'M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 3v6h8V3 M7 21v-8h10v8',
  saveAs: 'M13 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v5 M8 3v6h8V3 M7 21v-8h6 M18 15v6m-3-3h6',
  print: 'M7 8V3h10v5 M7 17H4V9h16v8h-3 M7 14h10v7H7z M16 11h1',
  select: 'm5 3 14 10-7 1-3 7L5 3z',
  text: 'M4 8V5h16v3m-8-3v14m-4 0h8',
  eraser: 'm4 13 9-9 7 7-9 9H8l-4-4a2 2 0 0 1 0-3z M8 9l8 8 M11 20h9',
  highlight: 'm4 18 2-4 9-9 4 4-9 9H4z M11 9l4 4 M3 21h16',
  signature: 'M3 16c3 0 5-11 8-11 3 0-2 13 0 13 1 0 3-5 5-5 1 0 0 4 2 4l3-1',
  note: 'M4 4h16v11l-5 5H4z M15 20v-5h5 M8 8h8m-8 4h5',
  trash: 'M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7',
  undo: 'M4 5v6h6m-6 0 2-2a7 7 0 1 1 9 10',
  redo: 'M20 5v6h-6m6 0-2-2a7 7 0 1 0-9 10',
  close: 'm6 6 12 12M18 6 6 18',
  up: 'M12 19V5m-6 6 6-6 6 6',
  down: 'M12 5v14m-6-6 6 6 6-6',
  attach: 'm8 13 6-6a3 3 0 0 1 4 4l-7 7a5 5 0 0 1-7-7l7-7',
} as const;

export type Icon = keyof typeof paths;

export function icon(name: Icon): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const path = document.createElementNS(ns, 'path');
  svg.setAttribute('class', 'uvpdf-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
