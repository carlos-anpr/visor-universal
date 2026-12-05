const icons = {
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', minus: 'M5 12h14', plus: 'M5 12h14M12 5v14',
  fit: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M8 8h8v8H8z',
  strip: 'M3 5h18v14H3zM3 14h18m-12 0v5m6-5v5',
  pen: 'M4 20l5-1L20 8l-4-4L5 15zM13 7l4 4',
  copy: 'M8 8h12v12H8zM16 4H4v12',
  close: 'M6 6l12 12M18 6L6 18',
  rotateLeft: 'M4 11V5m0 6h6M4 11a8 8 0 1 1 1 6',
  rotateRight: 'M20 11V5m0 6h-6m6 0a8 8 0 1 0-1 6',
  flipX: 'M12 3v18M9 6v12H3zm6 0v12h6z',
  flipY: 'M3 12h18M6 9h12l-6-6zm0 6h12l-6 6z',
  crop: 'M7 3v14h14M3 7h14v14',
  resize: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6m4 2l8-8',
  arrow: 'M4 20L20 4m-9 0h9v9',
  rectangle: 'M4 6h16v12H4z', text: 'M4 7V4h16v3M12 4v16m-4 0h8',
  undo: 'M9 6l-5 5 5 5m-5-5h11a5 5 0 0 1 5 5v3',
  redo: 'M15 6l5 5-5 5m5-5H9a5 5 0 0 0-5 5v3',
};

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, role: string, value?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = 'uvimg-' + role;
  if (value) node.textContent = value;
  return node;
}

export function button(label: string, icon?: keyof typeof icons, visible = !icon) {
  const node = el('button', 'button');
  node.type = 'button';
  node.title = label;
  node.setAttribute('aria-label', label);
  if (icon) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', icons[icon]);
    svg.append(path);
    node.append(svg);
  }
  if (visible) node.append(document.createTextNode(label));
  return node;
}

export function group(...controls: HTMLElement[]) {
  const node = el('div', 'group');
  node.append(...controls);
  return node;
}

export function select(label: string, options: Record<string, string>) {
  const node = el('select', 'input');
  node.setAttribute('aria-label', label);
  node.title = label;
  for (const [value, text] of Object.entries(options)) node.add(new Option(text, value));
  return node;
}

export function field(label: string, input: HTMLElement) {
  const node = el('label', 'field');
  node.append(document.createTextNode(label), input);
  return node;
}
