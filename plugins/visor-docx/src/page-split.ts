/** Trozo siguiente de un párrafo partido entre páginas; la búsqueda lo recorre como si fuera uno solo. */
export const continuations = new WeakMap<HTMLElement, HTMLElement>();
export function chain(node: HTMLElement) {
  const result = [node];
  for (let next = continuations.get(node); next && !result.includes(next); next = continuations.get(next)) result.push(next);
  return result;
}

const textNodes = (root: HTMLElement) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent) nodes.push(node as Text);
  return nodes;
};
const boxOf = (node: Text, at: number) => {
  const range = document.createRange();
  range.setStart(node, at); range.setEnd(node, at + 1);
  return range.getClientRects()[0];
};

/** Parte `p` por la última línea que cabe sobre `limit`, dejando al menos dos líneas a cada lado como Word. */
export function splitParagraph(p: HTMLElement, limit: number): HTMLElement | undefined {
  if (p.dataset.uvWhole || p.querySelector('table,canvas')) return;
  const nodes = textNodes(p), rects: { top: number; bottom: number }[] = [];
  for (const node of nodes) {
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) if (rect.height) rects.push(rect);
  }
  const lines: { top: number; bottom: number }[] = [];
  for (const rect of rects.sort((a, b) => a.top + a.bottom - b.top - b.bottom)) {
    const last = lines.at(-1), middle = (rect.top + rect.bottom) / 2;
    if (last && middle < last.bottom && middle > last.top) { last.top = Math.min(last.top, rect.top); last.bottom = Math.max(last.bottom, rect.bottom); }
    else lines.push({ top: rect.top, bottom: rect.bottom });
  }
  let keep = lines.filter(line => line.bottom <= limit).length;
  if (lines.length - keep === 1) keep--;
  if (keep < 2 || keep >= lines.length) return;
  const edge = (lines[keep - 1].bottom + lines[keep].top) / 2;
  const beyond = (node: Text, at: number) => { const box = boxOf(node, at); return !!box && (box.top + box.bottom) / 2 > edge; };
  for (const node of nodes) {
    const length = node.data.length;
    if (!beyond(node, length - 1)) continue;
    let low = 0, high = length - 1;
    while (low < high) { const middle = (low + high) >>> 1; if (beyond(node, middle)) high = middle; else low = middle + 1; }
    const range = document.createRange();
    range.setStart(node, low); range.setEnd(p, p.childNodes.length);
    const rest = p.cloneNode(false) as HTMLElement;
    rest.removeAttribute('id');
    rest.append(range.extractContents());
    rest.style.marginTop = '0'; rest.style.textIndent = '0';
    p.style.marginBottom = '0';
    if (getComputedStyle(p).textAlign === 'justify') p.style.textAlignLast = 'justify';
    const following = continuations.get(p);
    if (following) continuations.set(rest, following);
    continuations.set(p, rest);
    return rest;
  }
}

/** Pasa a una fila nueva lo que no cabe de cada celda. */
export function splitRow(row: HTMLTableRowElement, limit: number): HTMLTableRowElement | undefined {
  if (row.dataset.uvWhole || row.getBoundingClientRect().top > limit - 24) return;
  const rest = row.cloneNode(false) as HTMLTableRowElement;
  let moved = false, stayed = false;
  for (const cell of row.cells) {
    if (cell.rowSpan > 1) return;
    const next = cell.cloneNode(false) as HTMLTableCellElement;
    next.removeAttribute('id');
    rest.append(next);
    const inner = limit - (Number.parseFloat(getComputedStyle(cell).paddingBottom) || 0);
    const blocks = [...cell.children] as HTMLElement[];
    const at = blocks.findIndex(block => block.getBoundingClientRect().bottom > inner);
    if (at < 0) { stayed ||= !!cell.textContent?.trim(); continue; }
    const part = blocks[at].tagName === 'P' ? splitParagraph(blocks[at], inner) : undefined;
    if (part) next.append(part);
    next.append(...blocks.slice(part ? at + 1 : at));
    moved ||= next.childNodes.length > 0;
    stayed ||= !!cell.textContent?.trim() || !!cell.querySelector('img');
  }
  if (moved && stayed) return rest;
  [...rest.cells].forEach((cell, i) => row.cells[i].append(...cell.childNodes));
}
