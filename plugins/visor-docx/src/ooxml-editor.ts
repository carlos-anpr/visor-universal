import JSZip from 'jszip';

const mainPart = 'word/document.xml';
export const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML = 'http://www.w3.org/XML/1998/namespace';
const serializer = new XMLSerializer();
const pOrder = 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange'.split(' ');
const rOrder = 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange'.split(' ');

export function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror') || doc.doctype) throw new Error('El XML del documento no es válido.');
  return doc;
}

export function parseDocument(xml: string) {
  const doc = parseXml(xml);
  if (doc.documentElement.namespaceURI !== WORD || doc.documentElement.localName !== 'document' ||
      !child(doc.documentElement, 'body')) throw new Error('El DOCX no contiene un documento Word compatible.');
  return doc;
}

export const printXml = (doc: Document) => serializer.serializeToString(doc);
export const child = (node: Element | undefined, name: string) =>
  node && Array.from(node.children).find(item => item.localName === name && item.namespaceURI === WORD);
export const val = (node: Element | undefined, attr = 'val') => node?.getAttributeNS(WORD, attr) ?? undefined;
export const wordElements = (node: Document | Element, name: string) => Array.from(node.getElementsByTagNameNS(WORD, name));
export const make = (node: Document | Element, local: string) =>
  (node instanceof Document ? node : node.ownerDocument).createElementNS(WORD, 'w:' + local);
export const wordBody = (doc: Document) => child(doc.documentElement, 'body')!;
export const paragraphs = (doc: Document) => wordElements(wordBody(doc), 'p');

export async function readDocx(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file(mainPart)?.async('string');
  if (!xml) throw new Error('No se encontró el contenido principal del DOCX.');
  const styles = await zip.file('word/styles.xml')?.async('string');
  return { zip, doc: parseDocument(xml), styles: styles ? new WordStyles(parseXml(styles)) : new WordStyles() };
}

export async function saveDocxEdits(originalBytes: Uint8Array, edited: Document | string): Promise<Uint8Array> {
  const xml = typeof edited === 'string' ? edited : printXml(edited);
  parseDocument(xml);
  const zip = await JSZip.loadAsync(originalBytes);
  if (!zip.file(mainPart)) throw new Error('El archivo original no contiene word/document.xml.');
  zip.file(mainPart, xml);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export function containing(node: Element, name: string): Element | undefined {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (parent.namespaceURI === WORD && parent.localName === name) return parent;
  }
}

export function textPieces(paragraph: Element) {
  let offset = 0;
  return wordElements(paragraph, 't').filter(node => containing(node, 'p') === paragraph && containing(node, 'r') &&
    !containing(node, 'del')).map(node => {
    const text = node.textContent ?? '';
    const from = offset;
    offset += text.length;
    return { node, text, from, to: offset };
  });
}
export const paragraphText = (paragraph: Element) => textPieces(paragraph).map(piece => piece.text).join('');

function writeText(node: Element, text: string) {
  node.textContent = text;
  node.setAttributeNS(XML, 'xml:space', 'preserve');
}

function ensureProperties(node: Element, name: 'pPr' | 'rPr') {
  const existing = child(node, name);
  if (existing) return existing;
  const properties = make(node, name);
  node.prepend(properties);
  return properties;
}

export function setProperty(properties: Element, name: string, value: string | null) {
  const current = child(properties, name);
  if (value === null) { current?.remove(); return; }
  const property = current ?? make(properties, name);
  property.setAttributeNS(WORD, 'w:val', value);
  if (!current) {
    const order = properties.localName === 'pPr' ? pOrder : rOrder;
    const index = order.indexOf(name);
    const next = Array.from(properties.children).find(item => order.indexOf(item.localName) > index);
    properties.insertBefore(property, next ?? null);
  }
}

export interface TextEdit { from: number; to: number; text: string }
export function replaceText(paragraph: Element, edit: TextEdit) {
  const pieces = textPieces(paragraph);
  const length = pieces.at(-1)?.to ?? 0;
  if (edit.from < 0 || edit.to > length || edit.to < edit.from) throw new RangeError('Selección de texto inválida.');
  if (edit.from === edit.to && !edit.text) return;
  if (!pieces.length) {
    const run = make(paragraph, 'r');
    const text = make(paragraph, 't');
    writeText(text, edit.text);
    run.append(text);
    paragraph.append(run);
    return;
  }
  let inserted = false;
  for (const piece of pieces) {
    if (edit.from === edit.to) {
      if (piece.from <= edit.from && piece.to >= edit.from) {
        const pos = edit.from - piece.from;
        writeText(piece.node, piece.text.slice(0, pos) + edit.text + piece.text.slice(pos));
        return;
      }
    } else if (piece.to > edit.from && piece.from < edit.to) {
      const insert = inserted ? '' : edit.text;
      writeText(piece.node, piece.text.slice(0, Math.max(0, edit.from - piece.from)) +
        insert + piece.text.slice(Math.min(piece.text.length, edit.to - piece.from)));
      inserted = true;
    }
  }
}

export type InlineProperty = 'b' | 'i' | 'u' | 'strike' | 'color' | 'highlight';
export function formatText(paragraph: Element, from: number, to: number, property: InlineProperty, value: string) {
  for (const piece of textPieces(paragraph)) {
    if (piece.to <= from || piece.from >= to) continue;
    const run = piece.node.parentElement;
    if (!run || run.namespaceURI !== WORD || run.localName !== 'r') continue;
    const start = Math.max(0, from - piece.from);
    const end = Math.min(piece.text.length, to - piece.from);
    if (start >= end) continue;
    const properties = child(run, 'rPr');
    const children = [...run.childNodes].filter(node => node !== properties);
    const position = children.indexOf(piece.node);
    const before = piece.text.slice(0, start);
    const selected = piece.text.slice(start, end);
    const after = piece.text.slice(end);
    if (!before && !after && children.length === 1) {
      setProperty(ensureProperties(run, 'rPr'), property, value);
      continue;
    }
    const splitRun = (nodes: Node[], formatted: boolean) => {
      if (!nodes.length) return;
      const split = run.cloneNode(false) as Element;
      if (properties) split.append(properties.cloneNode(true));
      split.append(...nodes);
      if (formatted) setProperty(ensureProperties(split, 'rPr'), property, value);
      run.before(split);
    };
    const cloneText = (text: string) => {
      const clone = piece.node.cloneNode(false) as Element;
      writeText(clone, text);
      return clone;
    };
    splitRun([...children.slice(0, position), ...(before ? [cloneText(before)] : [])], false);
    writeText(piece.node, selected);
    splitRun([piece.node], true);
    splitRun([...(after ? [cloneText(after)] : []), ...children.slice(position + 1)], false);
    run.remove();
  }
}

export class WordStyles {
  private readonly items = new Map<string, Element>();
  constructor(doc?: Document) {
    if (doc) for (const style of wordElements(doc, 'style')) {
      const key = val(style, 'styleId');
      if (key) this.items.set(key, style);
    }
  }
  private lineage(id: string | undefined) {
    const result: Element[] = [];
    const seen = new Set<string>();
    while (id && !seen.has(id)) {
      seen.add(id);
      const style = this.items.get(id);
      if (!style) break;
      result.push(style);
      id = val(child(style, 'basedOn'));
    }
    return result;
  }
  styleId(paragraph: Element) {
    const direct = val(child(child(paragraph, 'pPr'), 'pStyle'));
    if (direct) return direct;
    for (const [key, style] of this.items) if (val(style, 'type') === 'paragraph' && /^(?:1|true)$/.test(val(style, 'default') ?? '')) return key;
  }
  spacing(paragraph: Element, key: string) {
    for (const props of [child(paragraph, 'pPr'), ...this.lineage(this.styleId(paragraph)).map(style => child(style, 'pPr'))]) {
      const found = val(child(props, 'spacing'), key);
      if (found !== undefined) return found;
    }
  }
  flag(paragraph: Element, name: string) {
    for (const props of [child(paragraph, 'pPr'), ...this.lineage(this.styleId(paragraph)).map(style => child(style, 'pPr'))]) {
      const found = child(props, name);
      if (found) return !/^(?:0|false|off)$/.test(val(found) ?? '1');
    }
    return false;
  }
  private nameLevel(name: string | undefined) {
    return Number(/^(?:heading|t[ií]tulo)[ _-]*([1-9])$/i.exec(name ?? '')?.[1]) || 0;
  }
  heading(paragraph: Element) {
    const props = child(paragraph, 'pPr');
    const direct = val(child(props, 'outlineLvl'));
    if (direct !== undefined) return Number(direct) < 9 ? Number(direct) + 1 : 0;
    const id = val(child(props, 'pStyle'));
    for (const style of this.lineage(id)) {
      const outline = val(child(child(style, 'pPr'), 'outlineLvl'));
      if (outline !== undefined && Number(outline) < 9) return Number(outline) + 1;
      const level = this.nameLevel(val(child(style, 'name'))) || this.nameLevel(val(style, 'styleId'));
      if (level) return level;
    }
    return this.nameLevel(id);
  }
  setHeading(paragraph: Element, level: number) {
    const props = ensureProperties(paragraph, 'pPr');
    const id = [...this.items.entries()].find(([key, style]) =>
      val(style, 'type') === 'paragraph' && (level ? this.nameLevel(key) === level ||
        this.nameLevel(val(child(style, 'name'))) === level : /^(normal|default)$/i.test(key) ||
        val(style, 'default') === '1' || val(style, 'default') === 'true'))?.[0];
    setProperty(props, 'pStyle', id ?? null);
    setProperty(props, 'outlineLvl', level && !id ? String(level - 1) : null);
  }
  inline(paragraph: Element, run: Element, name: string, key = 'val') {
    const runProps = child(run, 'rPr');
    const paragraphProps = child(paragraph, 'pPr');
    const candidates = [
      runProps, ...this.lineage(val(child(runProps, 'rStyle'))).map(style => child(style, 'rPr')),
      child(paragraphProps, 'rPr'), ...this.lineage(val(child(paragraphProps, 'pStyle'))).map(style => child(style, 'rPr')),
    ];
    for (const props of candidates) {
      const property = child(props, name);
      if (property) return val(property,key) ?? (key === 'val' ? '1' : undefined);
    }
  }
}

export function setAlignment(paragraph: Element, align: string) {
  setProperty(ensureProperties(paragraph, 'pPr'), 'jc', align);
}

export function addParagraph(anchor: Element | undefined, doc: Document) {
  const paragraph = make(doc, 'p');
  if (anchor) anchor.after(paragraph);
  else {
    const body = wordBody(doc);
    body.insertBefore(paragraph, child(body, 'sectPr') ?? null);
  }
  return paragraph;
}

export function addTableRow(paragraph: Element): Element | undefined {
  const current = containing(paragraph, 'tr');
  if (!current) return;
  const row = current.cloneNode(false) as Element;
  const properties = child(current, 'trPr');
  if (properties) {
    const clone = properties.cloneNode(true) as Element;
    child(clone, 'tblHeader')?.remove();
    row.append(clone);
  }
  for (const cell of [...current.children].filter(node => node.namespaceURI === WORD && node.localName === 'tc')) {
    const copy = cell.cloneNode(false) as Element;
    const cellProps = child(cell, 'tcPr');
    if (cellProps) {
      const clone = cellProps.cloneNode(true) as Element;
      child(clone, 'vMerge')?.remove();
      child(clone, 'hMerge')?.remove();
      copy.append(clone);
    }
    copy.append(make(row, 'p'));
    row.append(copy);
  }
  if (!child(row, 'tc')) return;
  current.after(row);
  return child(child(row, 'tc'), 'p');
}

export function withBookmarks(doc: Document, prefix: string) {
  const copy = doc.cloneNode(true) as Document;
  const used = new Set(wordElements(copy, 'bookmarkStart').map(node => val(node, 'id')));
  let number = 0;
  for (const [index, paragraph] of paragraphs(copy).entries()) {
    while (used.has(String(number))) number++;
    const start = make(copy, 'bookmarkStart');
    const end = make(copy, 'bookmarkEnd');
    start.setAttributeNS(WORD, 'w:name', prefix + index);
    start.setAttributeNS(WORD, 'w:id', String(number));
    end.setAttributeNS(WORD, 'w:id', String(number++));
    const properties = child(paragraph, 'pPr');
    if (properties) properties.after(start, end);
    else paragraph.prepend(start, end);
  }
  return copy;
}

export function splitParagraph(paragraph: Element, edit: Pick<TextEdit, 'from' | 'to'>, doc: Document) {
  if (edit.to > edit.from) replaceText(paragraph, { ...edit, text: '' });
  const result = addParagraph(paragraph, doc);
  const props = child(paragraph, 'pPr');
  if (props) {
    const copy = props.cloneNode(true) as Element;
    child(copy, 'sectPr')?.remove();
    const section = child(props, 'sectPr');
    if (section) copy.append(section);
    result.append(copy);
  }
  const pivot = textPieces(paragraph).find(piece => piece.to >= edit.from);
  if (!pivot) return result;
  const offset = edit.from - pivot.from;
  const tail = pivot.text.slice(offset);
  let split: Element | undefined;
  if (tail) {
    split = pivot.node.cloneNode(false) as Element;
    writeText(split, tail);
    writeText(pivot.node, pivot.text.slice(0, offset));
  }
  // Split the inline hierarchy at the text boundary, preserving run styles and moving non-text children.
  let cursor = pivot.node;
  while (cursor.parentElement && cursor.parentElement !== paragraph) {
    const parent = cursor.parentElement;
    const clone = parent.cloneNode(false) as Element;
    if (split) clone.append(split);
    while (cursor.nextSibling) clone.append(cursor.nextSibling);
    const runProps = parent.localName === 'r' && child(parent, 'rPr');
    if (clone.childNodes.length && runProps) clone.prepend(runProps.cloneNode(true));
    split = clone.childNodes.length ? clone : undefined;
    cursor = parent;
  }
  if (split) result.append(split);
  while (cursor.nextSibling) result.append(cursor.nextSibling);
  return result;
}

