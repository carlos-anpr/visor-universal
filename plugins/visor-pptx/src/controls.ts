import { html } from './slide-renderer';

const icons: Record<string,string> = {
  play:'M8 5l12 7-12 7Z', pause:'M9 5v14m6-14v14', close:'m6 6 12 12M18 6 6 18',
  prev:'m15 6-6 6 6 6', next:'m9 6 6 6-6 6', up:'m6 15 6-6 6 6', down:'m6 9 6 6 6-6',
  plus:'M12 5v14M5 12h14', duplicate:'M8 8h12v12H8zM16 8V4H4v12h4',
  hide:'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9 5.5a11 11 0 0 1 3-.5c6 0 10 7 10 7a18 18 0 0 1-3.1 3.6m-2.6 2A11 11 0 0 1 12 19c-6 0-10-7-10-7a17 17 0 0 1 4.1-4.4',
  show:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z M15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  trash:'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 3v7m4-7v7',
  panel:'M3 5h18v14H3zM9 5v14', grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  edit:'m4 16 11-11 4 4L8 20H4zM13 7l4 4', notes:'M4 4h16v16H4zM8 9h8m-8 4h8m-8 4h4',
  find:'M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0Zm-2 4 6 6', save:'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
  print:'M7 8V4h10v4M7 16H4V8h16v8h-3M7 13h10v7H7zM16 10h1',
  export:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5', image:'M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M17 8h.01',
  undo:'M9 5 4 10l5 5m-5-5h10a5 5 0 0 1 0 10', redo:'m15 5 5 5-5 5m5-5H10a5 5 0 0 0 0 10',
  more:'M5 12h.01m7 0h.01m7 0h.01',
};
export function button(label: string, action: () => void, icon?: string, iconOnly = false) {
  const node = html('button','button');
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label',label);
  if (icon && Object.hasOwn(icons,icon)) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',icons[icon]);
    svg.append(path);
    node.append(svg);
  }
  if (!iconOnly) node.append(document.createTextNode(label));
  node.addEventListener('click',action);
  return node;
}

export function select(label: string, entries: [string,string][]) {
  const node = html('select','input');
  node.setAttribute('aria-label',label);
  node.title = label;
  for (const [value,name] of entries) {
    const option = html('option');
    option.value = value;
    option.textContent = name;
    node.append(option);
  }
  return node;
}

export function fitCanvas(frame: HTMLElement, canvas: HTMLElement, width: number, height: number, scale: number) {
  frame.style.width = width*scale+'px';
  frame.style.height = height*scale+'px';
  canvas.style.transform = 'scale('+scale+')';
}
