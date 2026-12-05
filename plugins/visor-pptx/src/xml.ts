export const ns = {
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
};

export function xml(source: string): Document {
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.getElementsByTagNameNS('*', 'parsererror').length) {
    throw new Error('El archivo contiene XML de PowerPoint no válido.');
  }
  return doc;
}

export const serialize = (node: Node) => new XMLSerializer().serializeToString(node);
export const children = (node?: ParentNode | null, name?: string) =>
  Array.from(node?.children ?? []).filter(child => !name || child.localName === name);
export const child = (node: ParentNode | null | undefined, name: string) => children(node, name)[0];
export const descendants = (node: Element | Document | undefined, name: string) =>
  Array.from(node?.getElementsByTagNameNS('*', name) ?? []);
export const attr = (node: Element | undefined, name: string, fallback = '') =>
  node?.getAttribute(name) ?? fallback;
export function num(node: Element | undefined, name: string, fallback = 0): number {
  const value = Number(attr(node, name, String(fallback)));
  return Number.isFinite(value) ? value : fallback;
}
export const relId = (node: Element | undefined, name = 'id') =>
  Array.from(node?.attributes ?? []).find(a => a.localName === name && a.namespaceURI?.endsWith('/relationships'))?.value ?? '';
export const emu = (value: number) => value / 9525;
export const relPath = (path: string) => path ? path.replace(/(^|\/)([^/]+)$/, '$1_rels/$2.rels') : '_rels/.rels';
export const emptyRelationships = () => xml('<Relationships xmlns="' + ns.rel + '"/>');

export function element(parent: Element, qname: string, attrs: Record<string, string | number> = {}): Element {
  const [prefix] = qname.split(':');
  const namespace = qname.includes(':')
    ? parent.lookupNamespaceURI(prefix) ?? ns[prefix as keyof typeof ns]
    : parent.namespaceURI;
  const node = parent.ownerDocument.createElementNS(namespace, qname);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  parent.append(node);
  return node;
}

export interface Relationship { id: string; type: string; target: string }
export function relationships(doc: Document, owner: string): Relationship[] {
  return children(doc.documentElement, 'Relationship').flatMap(node => {
    const target = attr(node, 'Target');
    if (!target || attr(node, 'TargetMode').toLowerCase() === 'external' || /^[a-z][a-z\d+.-]*:|^\/\/|\\/i.test(target)) return [];
    try {
      const resolved = new URL(target, 'https://paquete.invalid/' + owner);
      if (resolved.host !== 'paquete.invalid') return [];
      return [{ id: attr(node, 'Id'), type: attr(node, 'Type').split('/').pop()!, target: decodeURIComponent(resolved.pathname.slice(1)) }];
    } catch { return []; }
  });
}

export function link(doc: Document, type: string, target: string): string {
  const root = doc.documentElement;
  const used = new Set(children(root).map(node => attr(node, 'Id')));
  let i = 1;
  while (used.has('rId' + i)) i++;
  const id = 'rId' + i;
  element(root, 'Relationship', { Id: id, Type: ns.r + '/' + type, Target: '/' + target });
  return id;
}
