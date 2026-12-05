import type { DataError, DataNode } from './data-types.ts';

const xmlErrorNamespace = 'http://www.mozilla.org/newlayout/xml/parsererror.xml';
const htmlNamespace = 'http://www.w3.org/1999/xhtml';
export function xmlDocument(text: string): { document: XMLDocument; error?: never } | { error: DataError; document?: never } {
  const document = new DOMParser().parseFromString(text, 'application/xml');
  const error = document.getElementsByTagNameNS(xmlErrorNamespace, 'parsererror')[0] ??
    [...document.getElementsByTagNameNS(htmlNamespace, 'parsererror')].find(element =>
      element.querySelector('h3') && element.querySelector('div') &&
      /white-space:\s*pre/.test(element.getAttribute('style') ?? ''));
  if (!error) return { document };
  const message = error.querySelector('div')?.textContent ?? error.textContent ?? '';
  const position = /(?:line|línea)\s+(\d+)\s+(?:(?:at|en)\s+)?(?:column|columna)\s+(\d+)/i.exec(message);
  const textError = /opening and ending tag mismatch|unexpected closing tag|expected '>'/i.test(message) ? 'Las etiquetas de apertura y cierre no coinciden.'
    : /premature end|document is empty|expected '</i.test(message) ? 'El documento XML está incompleto.'
      : /entity/i.test(message) ? 'Entidad XML inválida o no declarada.'
        : /namespace/i.test(message) ? 'Espacio de nombres XML inválido o sin declarar.'
          : /attribute/i.test(message) ? 'Atributo XML inválido o duplicado.'
            : /extra content/i.test(message) ? 'Solo puede haber un elemento raíz.' : 'La sintaxis XML no es válida en esta posición.';
  return { error: { line: Number(position?.[1] ?? 1), column: Number(position?.[2] ?? 1), text: textError } };
}

export function xmlTree(document: XMLDocument): DataNode {
  const serializer = new XMLSerializer();
  function elementTree(element: Element, path: string, key: string): DataNode {
    const children = [...element.childNodes].filter(node => node.nodeType !== Node.TEXT_NODE || !!node.textContent?.trim());
    const attributes = [...element.attributes];
    return {
      key, path, type: 'element', label: '<' + element.tagName + '>',
      count: attributes.length + children.length,
      copy: () => serializer.serializeToString(element),
      children: () => {
        const totals = new Map<string, number>();
        const keys = new Map<string, number>();
        function category(child: ChildNode) {
          if (child.nodeType === Node.ELEMENT_NODE) return (child as Element).tagName;
          if (child.nodeType === Node.COMMENT_NODE) return 'comment()';
          if (child.nodeType === Node.PROCESSING_INSTRUCTION_NODE) return 'processing-instruction()';
          return 'text()';
        }
        for (const child of children) {
          const key = category(child);
          totals.set(key, (totals.get(key) ?? 0) + 1);
        }
        return [
          ...attributes.map((attribute): DataNode => ({
            key: '@' + attribute.name, path: path + '/@' + attribute.name,
            type: 'attribute', label: JSON.stringify(attribute.value), copy: () => attribute.value,
          })),
          ...children.map((child): DataNode => {
            const key = category(child), index = (keys.get(key) ?? 0) + 1;
            keys.set(key, index);
            const nextPath = path + '/' + key + ((totals.get(key) ?? 0) > 1 ? '[' + index + ']' : '');
            if (child.nodeType === Node.ELEMENT_NODE) return elementTree(child as Element, nextPath, key);
            const text = child.textContent ?? '';
            return {
              key: child.nodeType === Node.CDATA_SECTION_NODE ? 'CDATA' : key, path: nextPath,
              type: child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE ? 'string' : 'meta',
              label: JSON.stringify(text), copy: () => text,
            };
          }),
        ];
      },
    };
  }
  return elementTree(document.documentElement, '/' + document.documentElement.tagName, document.documentElement.tagName);
}

type TokenKind = 'open' | 'close' | 'single' | 'text' | 'cdata' | 'markup';
interface Part { start: number; end: number; kind: TokenKind; children?: Part[]; closeStart?: number; preserve?: boolean }
function markupEnd(text: string, start: number, doctype: boolean) {
  let quote = '', brackets = 0;
  for (let i = start + 1; i < text.length; i++) {
    const char = text[i];
    if (quote) { if (char === quote) quote = ''; continue; }
    if (doctype && text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      if (end < 0) return text.length;
      i = end + 2;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === '[' && doctype) brackets++;
    else if (char === ']' && doctype) brackets--;
    else if (char === '>' && !brackets) return i + 1;
  }
  return text.length;
}
function tokenize(text: string): Part[] {
  const roots: Part[] = [];
  const parents: Part[] = [];
  for (let start = 0; start < text.length;) {
    let kind: TokenKind = 'markup', end: number;
    const findEnd = (pattern: string, offset: number) => {
      const match = text.indexOf(pattern, start + offset);
      return match < 0 ? text.length : match + pattern.length;
    };
    if (text.startsWith('<!--', start)) end = findEnd('-->', 4);
    else if (text.startsWith('<![CDATA[', start)) { end = findEnd(']]>', 9); kind = 'cdata'; }
    else if (text.startsWith('<?', start)) end = findEnd('?>', 2);
    else if (text.startsWith('<!', start)) end = markupEnd(text, start, true);
    else if (text[start] === '<') {
      end = markupEnd(text, start, false);
      kind = text[start + 1] === '/' ? 'close' : text[end - 2] === '/' ? 'single' : 'open';
    } else {
      const next = text.indexOf('<', start);
      end = next < 0 ? text.length : next;
      kind = 'text';
    }
    const parent = parents.at(-1);
    if (kind === 'close' && parent) {
      parent.closeStart = start;
      parent.end = end;
      parents.pop();
    } else if (kind === 'open') {
      const opening = text.slice(start, end);
      const part: Part = { kind, start, end, children: [],
        preserve: /\sxml:space\s*=\s*(["'])preserve\1/.test(opening),
      };
      (parent?.children ?? roots).push(part);
      parents.push(part);
    } else {
      (parent?.children ?? roots).push({ kind, start, end });
    }
    start = end;
  }
  return roots;
}

/** Reordena solo la sangría del marcado. Conserva el contenido mixto y sus delimitadores originales. */
export function formatXml(text: string, minify = false) {
  const roots = tokenize(text);
  const output: string[] = [];
  const lines = (parts: Part[]) => parts.filter(part => part.kind !== 'text' || !!text.slice(part.start, part.end).trim());
  const pending: { part: Part; level: number; close?: true }[] = lines(roots).reverse().map(part => ({ part, level: 0 }));
  while (pending.length) {
    const { part, level, close } = pending.pop()!;
    const indent = minify ? '' : '  '.repeat(level);
    if (close) { output.push(indent + text.slice(part.closeStart!, part.end)); continue; }
    const children = part.children;
    if (!children || part.closeStart === undefined || part.preserve || children.some(child => child.kind === 'cdata' ||
      (child.kind === 'text' && text.slice(child.start, child.end).trim()))) {
      output.push(indent + text.slice(part.start, part.end));
      continue;
    }
    const elements = lines(children);
    const openEnd = children[0]?.start ?? part.closeStart;
    if (!elements.length) {
      output.push(indent + text.slice(part.start, part.end));
      continue;
    }
    output.push(indent + text.slice(part.start, openEnd));
    pending.push({ part, level, close: true });
    for (let i = elements.length - 1; i >= 0; i--) pending.push({ part: elements[i], level: level + 1 });
  }
  return output.join(minify ? '' : '\n') + (!minify && text.endsWith('\n') ? '\n' : '');
}
export function validateXml(text: string): import('./data-types.ts').DataResult {
  const parsed = xmlDocument(text);
  return parsed.error ? { error: parsed.error } : { root: xmlTree(parsed.document) };
}

export function formatXmlData(text: string, minify: boolean) {
  const parsed = xmlDocument(text);
  if (parsed.error) throw new Error(parsed.error.text);
  return formatXml(text, minify);
}
