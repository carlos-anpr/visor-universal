import { icon, type Icon } from './icons';

export function button(text: string, title: string, action: () => void, glyph?: Icon) {
  const element = document.createElement('button');
  element.type = 'button';
  if (glyph) {
    element.className = text ? 'uvpdf-control' : 'uvpdf-control uvpdf-icon-button';
    element.append(icon(glyph));
  }
  if (text) element.append(text);
  element.title = title;
  element.setAttribute('aria-label', title);
  element.addEventListener('click', action);
  return element;
}

export function outlineTree<T extends { title: string; items: T[] }>(
  entries: T[], jump: (entry: T) => void,
): HTMLElement {
  const list = document.createElement('ul');
  for (const entry of entries) {
    const item = document.createElement('li');
    item.append(button(entry.title, entry.title, () => jump(entry)));
    if (entry.items.length) item.append(outlineTree(entry.items, jump));
    list.append(item);
  }
  return list;
}
