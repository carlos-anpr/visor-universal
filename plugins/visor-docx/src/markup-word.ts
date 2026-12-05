import { appendRun, paragraph, safeLink, type Block, type Paragraph, type RunFormat, type Table } from './legacy-model';
import { asByteString } from './rtf-word';

const OLD_WORD = 'http://schemas.microsoft.com/office/word/2003/wordml';
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const doNotRead = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'head',
  'link', 'meta', 'title', 'template', 'noscript', 'form', 'button', 'input']);

export function textEncoding(bytes: Uint8Array) {
  if (bytes[0] === 255 && bytes[1] === 254) return 'utf-16le';
  if (bytes[0] === 254 && bytes[1] === 255) return 'utf-16be';
  if (bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) return 'utf-8';
  // Word 2003 XML or HTML may contain UTF-16 markup without a BOM.
  if ([0x3c, 0x7b].includes(bytes[0]) && bytes[1] === 0) return 'utf-16le';
  if (bytes[0] === 0 && [0x3c, 0x7b].includes(bytes[1])) return 'utf-16be';
}

function decode(bytes: Uint8Array, charset?: string) {
  const declaration = asByteString(bytes.subarray(0, 4096));
  const label = textEncoding(bytes) ?? charset ??
    /(?:encoding|charset)\s*=\s*["']?([\w.-]+)/i.exec(declaration)?.[1];
  if (label) {
    try { return new TextDecoder(label).decode(bytes); } catch { /* Fall back to detection. */ }
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function align(value: string | null | undefined): Paragraph['align'] {
  if (value === 'justify' || value === 'both') return 'both';
  if (value === 'center' || value === 'right' || value === 'left') return value;
}

function readColor(source: string | undefined) {
  if (!source) return;
  const hex = /^#?([a-f\d]{6})$/i.exec(source)?.[1];
  if (hex) return hex;
  const short = /^#([a-f\d]{3})$/i.exec(source)?.[1];
  if (short) return [...short].map(c => c + c).join('');
  const rgb = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/i.exec(source);
  if (rgb) return rgb.slice(1).map(n => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
}

function wordml(xml: Document): Block[] {
  const ns = xml.documentElement.namespaceURI === OLD_WORD ? OLD_WORD : WORD;
  const child = (node: Element | undefined, name: string) =>
    node && Array.from(node.children).find(item => item.namespaceURI === ns && item.localName === name);
  const attr = (node: Element | undefined, name = 'val') =>
    node?.getAttributeNS(ns, name) ?? node?.getAttribute(name) ?? undefined;
  const yes = (node: Element | undefined) => node ? !['0', 'false', 'off', 'none'].includes(attr(node) ?? '1') : undefined;
  const styles = new Map(Array.from(xml.getElementsByTagNameNS(ns, 'style'), style => [attr(style, 'styleId'), style]));

  function readRuns(parent: Element, p: Paragraph, href?: string) {
    for (const item of parent.children) {
      if (item.namespaceURI !== ns && item.localName !== 'hlink') continue;
      if (item.localName === 'hlink' || item.localName === 'hyperlink') {
        readRuns(item, p, safeLink(attr(item, 'dest')));
      } else if (item.localName === 'r') {
        const props = child(item, 'rPr');
        const size = Number(attr(child(props, 'sz')));
        const format = { bold: yes(child(props, 'b')), italic: yes(child(props, 'i')),
          underline: yes(child(props, 'u')), strike: yes(child(props, 'strike')),
          color: readColor(attr(child(props, 'color'))), size: size > 0 ? size : undefined, href };
        for (const part of item.children) {
          if (part.namespaceURI !== ns) continue;
          if (part.localName === 't') appendRun(p.runs, part.textContent ?? '', format);
          if (part.localName === 'br') appendRun(p.runs, attr(part, 'type') === 'page' ? '\x0c' : '\n', format);
          if (part.localName === 'tab') appendRun(p.runs, '\t', format);
        }
      } else if (['fldSimple', 'smartTag', 'sdt', 'sdtContent', 'ins'].includes(item.localName)) readRuns(item, p, href);
    }
  }

  function blocks(parent: Element): Block[] {
    const result: Block[] = [];
    for (const item of parent.children) {
      if (item.namespaceURI !== ns) continue;
      if (item.localName === 'p') {
        const p = paragraph();
        const props = child(item, 'pPr');
        const styleId = attr(child(props, 'pStyle'));
        const style = styles.get(styleId);
        const outline = Number(attr(child(props, 'outlineLvl')) ?? attr(child(child(style, 'pPr'), 'outlineLvl')));
        const level = Number(/(?:heading|t[ií]tulo)[ _-]*([1-9])$/i.exec(attr(child(style, 'name')) ?? styleId ?? '')?.[1]);
        if (outline >= 0 && outline < 9) p.heading = outline + 1;
        else if (level) p.heading = level;
        p.align = align(attr(child(props, 'jc')) ?? attr(child(child(style, 'pPr'), 'jc')));
        const list = child(props, 'numPr') ?? child(props, 'listPr');
        if (list) {
          p.list = 'bullet';
          p.level = Number(attr(child(list, 'ilvl'))) || 0;
        }
        readRuns(item, p);
        result.push(p);
      } else if (item.localName === 'tbl') {
        const table: Table = { kind: 'table', rows: [] };
        for (const row of item.children) {
          if (row.namespaceURI !== ns || row.localName !== 'tr') continue;
          table.rows.push([...row.children].filter(cell => cell.namespaceURI === ns && cell.localName === 'tc').map(blocks));
        }
        result.push(table);
      } else if (['body', 'sect', 'sdt', 'sdtContent', 'customXml', 'ins'].includes(item.localName)) result.push(...blocks(item));
    }
    return result;
  }

  const root = xml.documentElement.namespaceURI === ns ? xml.documentElement : xml.getElementsByTagNameNS(ns, 'document')[0];
  const body = child(root, 'body');
  if (!body) throw new Error('El XML no contiene el cuerpo de un documento Word.');
  return blocks(body);
}

function html(source: string): Block[] {
  // Template content stays inert, including resource elements, throughout the conversion.
  const template = document.createElement('template');
  template.innerHTML = source;
  const blockTags = new Set(['p', 'div', 'section', 'article', 'main', 'blockquote', 'pre', 'address']);

  function readInline(node: Node, p: Paragraph, format: RunFormat, pre: boolean) {
    if (node.nodeType === Node.TEXT_NODE) {
      appendRun(p.runs, pre ? node.textContent ?? '' : (node.textContent ?? '').replace(/[\t\r\n\f ]+/g, ' '), format);
      return;
    }
    if (!(node instanceof HTMLElement) || doNotRead.has(node.localName) || node.hidden) return;
    const tag = node.localName;
    if (tag === 'br') { appendRun(p.runs, '\n', format); return; }
    if (tag === 'img') {
      const alt = node.getAttribute('alt');
      if (alt) appendRun(p.runs, alt, format);
      return;
    }
    const styles = node.style;
    if (styles.display === 'none' || styles.visibility === 'hidden') return;
    const next = { ...format };
    if (tag === 'b' || tag === 'strong' || /^(bold|[6-9]00)$/.test(styles.fontWeight)) next.bold = true;
    if (tag === 'i' || tag === 'em' || /^(italic|oblique)$/.test(styles.fontStyle)) next.italic = true;
    if (tag === 'u' || styles.textDecoration.includes('underline')) next.underline = true;
    if (['s', 'strike', 'del'].includes(tag) || styles.textDecoration.includes('line-through')) next.strike = true;
    if (tag === 'a') next.href = safeLink(node.getAttribute('href'));
    const size = /^(\d+(?:\.\d+)?)(pt|px)$/.exec(styles.fontSize);
    if (size) next.size = Number(size[1]) * (size[2] === 'pt' ? 2 : 1.5);
    next.color = readColor(styles.color || node.getAttribute('color') || undefined) ?? next.color;
    for (const child of node.childNodes) readInline(child, p, next, pre || tag === 'pre');
  }

  function trim(p: Paragraph) {
    while (p.runs.length && !p.runs[0].text.replace(/^ +/, '')) p.runs.shift();
    while (p.runs.length && !p.runs.at(-1)!.text.replace(/ +$/, '')) p.runs.pop();
    if (p.runs.length) {
      p.runs[0].text = p.runs[0].text.replace(/^ +/, '');
      p.runs.at(-1)!.text = p.runs.at(-1)!.text.replace(/ +$/, '');
    }
  }

  function convert(parent: ParentNode, list?: 'bullet' | 'number', depth = 0): Block[] {
    const result: Block[] = [];
    let pending = paragraph();
    function flush() {
      trim(pending);
      if (pending.runs.length) result.push(pending);
      pending = paragraph();
    }
    for (const node of parent.childNodes) {
      if (!(node instanceof HTMLElement)) { readInline(node, pending, {}, false); continue; }
      const tag = node.localName;
      if (doNotRead.has(tag) || node.hidden || node.style.display === 'none' || node.style.visibility === 'hidden') continue;
      if (tag === 'table' && node instanceof HTMLTableElement) {
        flush();
        const table: Table = { kind: 'table', rows: [...node.rows].map(row => [...row.cells].map(cell => convert(cell))) };
        result.push(table);
      } else if (tag === 'ol' || tag === 'ul') {
        flush();
        result.push(...convert(node, tag === 'ol' ? 'number' : 'bullet', list ? depth + 1 : depth));
      } else if (tag === 'li') {
        flush();
        const parts = convert(node, list, depth);
        const item = parts[0];
        if (item?.kind === 'paragraph' && !item.list) { item.list = list ?? 'bullet'; item.level = depth; }
        result.push(...parts);
      } else if (blockTags.has(tag) || /^h[1-6]$/.test(tag)) {
        flush();
        if (Array.from(node.children).some(child => blockTags.has(child.localName) || /^(?:h[1-6]|table|[ou]l)$/.test(child.localName))) {
          result.push(...convert(node, list, depth));
          continue;
        }
        const p = paragraph();
        const outline = /\bmso-outline-level\s*:\s*([1-9])\b/i.exec(node.getAttribute('style') ?? '');
        const heading = /^h([1-6])$/.exec(tag) ?? /\bMsoHeading([1-9])\b/i.exec(node.className) ?? outline;
        if (heading) p.heading = Number(heading[1]);
        p.align = align(node.style.textAlign || node.getAttribute('align'));
        readInline(node, p, {}, tag === 'pre');
        if (tag !== 'pre') trim(p);
        if (node.style.breakBefore === 'page' || node.style.pageBreakBefore === 'always') p.runs.unshift({ text: '\x0c' });
        result.push(p);
      } else if (tag === 'html' || tag === 'body') result.push(...convert(node, list, depth));
      else readInline(node, pending, {}, false);
    }
    flush();
    return result;
  }

  return convert(template.content);
}

interface MimePart { type: string; params: Map<string, string>; headers: Map<string, string>; body: string }
function mimePart(value: string): MimePart | undefined {
  const split = /\r?\n\r?\n/.exec(value);
  if (!split) return;
  const headers = new Map<string, string>();
  for (const line of value.slice(0, split.index).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const cut = line.indexOf(':');
    if (cut > 0) headers.set(line.slice(0, cut).trim().toLowerCase(), line.slice(cut + 1).trim());
  }
  const content = headers.get('content-type') ?? 'text/plain';
  const params = new Map(Array.from(content.matchAll(/;\s*([^=;\s]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]*))/g),
    match => [match[1].toLowerCase(), (match[2] ?? match[3]).replace(/\\(.)/g, '$1')]));
  return { type: content.split(';', 1)[0].trim().toLowerCase(), params, headers, body: value.slice(split.index + split[0].length) };
}

function multipart(part: MimePart, depth = 0): MimePart[] {
  if (!part.type.startsWith('multipart/')) return [part];
  const boundary = part.params.get('boundary');
  if (!boundary || depth > 12) return [];
  const literal = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const delimiters = [...part.body.matchAll(new RegExp('^--' + literal + '(--)?[ \\t]*(?:\\r?\\n|$)', 'gm'))];
  const nested = delimiters.slice(0, -1).flatMap((marker, index) => {
    if (marker[1]) return [];
    const next = delimiters[index + 1].index!;
    const child = mimePart(part.body.slice(marker.index! + marker[0].length, next).replace(/\r?\n$/, ''));
    return child ? [child] : [];
  });
  const start = part.params.get('start');
  if (start) {
    const index = nested.findIndex(child => child.headers.get('content-id') === start);
    if (index > 0) nested.unshift(...nested.splice(index, 1));
  }
  return nested.flatMap(child => multipart(child, depth + 1));
}

function multipartBody(part: MimePart) {
  const transfer = part.headers.get('content-transfer-encoding')?.toLowerCase();
  if (transfer === 'base64') return Uint8Array.from(atob(part.body.replace(/\s/g, '')), char => char.charCodeAt(0));
  const text = transfer === 'quoted-printable'
    ? part.body.replace(/=\r?\n/g, '').replace(/=([\da-f]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    : part.body;
  return Uint8Array.from(text, char => char.charCodeAt(0));
}

export function parseMarkup(bytes: Uint8Array): { format: 'html' | 'mhtml' | 'wordml'; blocks: Block[] } {
  const raw = asByteString(bytes);
  if (/^(?:\xef\xbb\xbf)?\s*(?:MIME-Version:|Content-Type:\s*(?:multipart\/|text\/(?:html|plain))|From:\s|Subject:\s|Date:\s|X-MimeOLE:)/i.test(raw)) {
    const mime = mimePart(raw.replace(/^\xef\xbb\xbf/, '').trimStart());
    const parts = mime ? multipart(mime) : [];
    const selected = parts.find(part => part.type === 'text/html' || /(?:xml|wordml)$/.test(part.type)) ??
      parts.find(part => part.type === 'text/plain');
    if (!selected) throw new Error('El archivo MHTML no contiene una parte de texto compatible.');
    const data = decode(multipartBody(selected), selected.params.get('charset'));
    const blocks = selected.type === 'text/plain'
      ? data.split(/\r\n|\n|\r/).map(text => paragraph([{ text }]))
      : parseTextMarkup(data).blocks;
    return { format: 'mhtml', blocks };
  }
  return parseTextMarkup(decode(bytes));
}

function parseTextMarkup(text: string): { format: 'html' | 'wordml'; blocks: Block[] } {
  const source = text.trimStart();
  if (/^<\?xml\b|^<\?mso-application\b|^<(?:[\w.-]+:)?wordDocument\b/i.test(source)) {
    const xml = new DOMParser().parseFromString(source, 'application/xml');
    const root = xml.documentElement;
    if (!xml.doctype && !xml.querySelector('parsererror') &&
        (root.namespaceURI === OLD_WORD || root.namespaceURI === WORD ||
          root.namespaceURI === 'http://schemas.microsoft.com/office/2006/xmlPackage')) {
      return { format: 'wordml', blocks: wordml(xml) };
    }
  }
  if (/^(?:<\?xml[^?]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<(?:!doctype\s+html\b|html\b|head\b|body\b|p\b|div\b|table\b|h[1-6]\b)/i.test(source)) {
    return { format: 'html', blocks: html(source) };
  }
  throw new Error('El contenido no coincide con un documento DOCX, DOC, RTF, WordML o HTML compatible.');
}
