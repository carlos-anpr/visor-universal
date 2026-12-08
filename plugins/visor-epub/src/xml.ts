import type { DOMParserCtor } from './types.js';

/** Nombre local en minúsculas (`dc:title` → `title`), funciona con o sin soporte de namespaces. */
export function localName(node: Element): string {
  const name = (node.localName || node.tagName || '').toLowerCase();
  const colon = name.indexOf(':');
  return colon >= 0 ? name.slice(colon + 1) : name;
}

/** Todos los descendientes con ese nombre local (orden de documento). */
export function byLocal(root: Element | Document, name: string): Element[] {
  const wanted = name.toLowerCase();
  const out: Element[] = [];
  const all = root.querySelectorAll('*');
  for (let index = 0; index < all.length; index += 1) {
    const element = all[index]!;
    if (localName(element) === wanted) {
      out.push(element);
    }
  }
  return out;
}

export function firstLocal(root: Element | Document, name: string): Element | null {
  return byLocal(root, name)[0] ?? null;
}

/** Hijos directos con ese nombre local. */
export function childrenLocal(root: Element, name?: string): Element[] {
  const wanted = name?.toLowerCase();
  const out: Element[] = [];
  for (let child = root.firstElementChild; child; child = child.nextElementSibling) {
    if (!wanted || localName(child) === wanted) {
      out.push(child);
    }
  }
  return out;
}

/** Atributo por nombre local (`xlink:href`, `l:href`, `href` → `href`). */
export function attrLocal(element: Element, name: string): string | null {
  const wanted = name.toLowerCase();
  const attrs = element.attributes;
  for (let index = 0; index < attrs.length; index += 1) {
    const attr = attrs[index]!;
    const full = attr.name.toLowerCase();
    const local = full.includes(':') ? full.slice(full.indexOf(':') + 1) : full;
    if (local === wanted) {
      return attr.value;
    }
  }
  return null;
}

export function textOf(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function hasParserError(doc: Document): boolean {
  return doc.getElementsByTagName('parsererror').length > 0;
}

export function parseXml(text: string, Parser: DOMParserCtor): Document {
  const doc = new Parser().parseFromString(text, 'application/xml');
  if (hasParserError(doc) || !doc.documentElement) {
    throw new Error('XML no válido');
  }
  return doc;
}

/** Parsea XHTML; si no es XML bien formado, recurre al parser HTML tolerante. */
export function parseXhtml(text: string, Parser: DOMParserCtor): Document {
  try {
    const doc = new Parser().parseFromString(text, 'application/xhtml+xml');
    if (!hasParserError(doc) && doc.documentElement) {
      return doc;
    }
  } catch {
    // Continúa con el parser HTML.
  }
  return new Parser().parseFromString(text, 'text/html');
}
