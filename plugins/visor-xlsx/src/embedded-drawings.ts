import type { Worksheet } from 'exceljs';
import type { ChartStyle } from '../../visor-pptx/src/chart.ts';
import { renderDrawingNode, type Context, type DrawingSource, type Layer } from '../../visor-pptx/src/slide-renderer.ts';
import { attr, child, children, descendants, emptyRelationships, emu, ns, num, relId, relationships, relPath, xml } from '../../visor-pptx/src/xml.ts';
import { fromAddress, rectangle } from './contract.ts';
import { defaultColumnPixels, defaultRowPixels, toBase64 } from './objects.ts';
import type { Spreadsheet } from './workbook.ts';
import { readDrawingParts } from './xlsx-source.ts';

export interface CellAnchorPoint {
  col: number;
  row: number;
  offsetX: number;
  offsetY: number;
}
export type DrawingAnchor =
  | { type: 'twoCell'; from: CellAnchorPoint; to: CellAnchorPoint; editAs: string }
  | { type: 'oneCell'; from: CellAnchorPoint; width: number; height: number }
  | { type: 'absolute'; x: number; y: number; width: number; height: number };
export type DrawingKind = 'chart' | 'shape' | 'connector' | 'group' | 'diagram' | 'picture' | 'graphic';

export interface SheetDrawingItem {
  order: number;
  kind: DrawingKind;
  anchor: DrawingAnchor;
  node: Element;
  drawingPath: string;
}
export interface GridMetrics {
  colStart(col: number): number;
  rowStart(row: number): number;
  rowVisible(row: number): boolean;
  scale: number;
  filtered: boolean;
}
export interface DrawingBox {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
}

const ANCHOR_TAGS = new Set(['twoCellAnchor', 'oneCellAnchor', 'absoluteAnchor']);
const OBJECT_TAGS = new Set(['sp', 'cxnSp', 'grpSp', 'graphicFrame', 'pic']);
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', jpe: 'image/jpeg',
  gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp',
};
const DEFAULT_MAP = new Map(Object.entries({ bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }));
const DEFAULT_DECK_XML = `<x xmlns:a="${ns.a}"><defaultTextStyle><a:defPPr><a:defRPr sz="1100"/></a:defPPr></defaultTextStyle></x>`;
const DEFAULT_THEME_XML = `<a:theme xmlns:a="${ns.a}"><a:themeElements>
  <a:clrScheme name="Office">
    <a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
    <a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>
    <a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2>
    <a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4>
    <a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6>
    <a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink>
  </a:clrScheme>
  <a:fontScheme name="Office">
    <a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont>
    <a:minorFont><a:latin typeface="Calibri"/></a:minorFont>
  </a:fontScheme>
  <a:fmtScheme name="Office">
    <a:fillStyleLst>
      <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
    </a:fillStyleLst>
    <a:lnStyleLst>
      <a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
      <a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
      <a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
    </a:lnStyleLst>
    <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
    <a:bgFillStyleLst>
      <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
    </a:bgFillStyleLst>
  </a:fmtScheme>
</a:themeElements></a:theme>`;

const normalizedSheet = (name: string) => name.toLocaleLowerCase('es');

function imageSize(bytes: Uint8Array): [number, number] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && view.getUint32(0) === 0x89504e47) return [view.getUint32(16), view.getUint32(20)];
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xff;) {
    const marker = bytes[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [view.getUint16(i + 7), view.getUint16(i + 5)];
    i += 2 + view.getUint16(i + 2);
  }
}

/** Extrae el contenido clásico (`Fallback`) o, si no hay ninguno utilizable, el primero de `Choice`. */
function unwrapAlternate(node: Element, allowed: Set<string>): Element[] {
  if (node.localName !== 'AlternateContent') return allowed.has(node.localName) ? [node] : [];
  const collect = (branch?: Element): Element[] => children(branch).flatMap(item => unwrapAlternate(item, allowed));
  // Los gráficos de Excel 2016 sólo dejan en `Fallback` un aviso; el motor sabe dibujar el original.
  const modern = children(node, 'Choice').find(choice => descendants(choice, 'graphicData').some(data => attr(data, 'uri').endsWith('/chartex')));
  if (modern) return collect(modern);
  const fallback = collect(child(node, 'Fallback'));
  if (fallback.length) return fallback;
  for (const choice of children(node, 'Choice')) {
    const items = collect(choice);
    if (items.length) return items;
  }
  return [];
}

function readCellPoint(node?: Element): CellAnchorPoint | undefined {
  if (!node) return undefined;
  const textNum = (tag: string) => {
    const value = Number(child(node, tag)?.textContent?.trim());
    return Number.isFinite(value) ? value : 0;
  };
  return {
    col: Math.max(1, Math.floor(textNum('col')) + 1),
    row: Math.max(1, Math.floor(textNum('row')) + 1),
    offsetX: emu(textNum('colOff')),
    offsetY: emu(textNum('rowOff')),
  };
}

function fallbackExtent(node: Element): { width: number; height: number } {
  const xfrm = child(child(node, 'spPr') ?? child(node, 'grpSpPr') ?? node, 'xfrm') ?? child(node, 'xfrm');
  const ext = child(xfrm, 'ext');
  return { width: Math.max(0, emu(num(ext, 'cx'))), height: Math.max(0, emu(num(ext, 'cy'))) };
}

function kindOf(node: Element): DrawingKind {
  switch (node.localName) {
    case 'sp': return 'shape';
    case 'cxnSp': return 'connector';
    case 'grpSp': return 'group';
    case 'pic': return 'picture';
    case 'graphicFrame': {
      const uri = attr(descendants(node, 'graphicData')[0], 'uri');
      if (uri.endsWith('/chart') || uri.endsWith('/chartex')) return 'chart';
      if (uri.endsWith('/diagram')) return 'diagram';
      return 'graphic';
    }
    default: return 'graphic';
  }
}

function isHiddenObject(node: Element): boolean {
  const nv = children(node).find(item => item.localName.startsWith('nv'));
  const flag = attr(child(nv, 'cNvPr'), 'hidden');
  return flag === '1' || flag === 'true' || flag === 'on';
}

function parseDrawingAnchors(doc: Document, drawingPath: string, startOrder: number): SheetDrawingItem[] {
  const items: SheetDrawingItem[] = [];
  let order = startOrder;
  for (const rootChild of children(doc.documentElement)) {
    for (const anchorNode of unwrapAlternate(rootChild, ANCHOR_TAGS)) {
      const objects = children(anchorNode).flatMap(item => unwrapAlternate(item, OBJECT_TAGS));
      for (const obj of objects) {
        if (isHiddenObject(obj)) continue;
        // Las imágenes en anclas de celda ya las pinta Grid a través de book.images.
        if (obj.localName === 'pic' && anchorNode.localName !== 'absoluteAnchor') continue;
        let anchor: DrawingAnchor | undefined;
        if (anchorNode.localName === 'twoCellAnchor') {
          const from = readCellPoint(child(anchorNode, 'from'));
          const to = readCellPoint(child(anchorNode, 'to'));
          if (from && to) anchor = { type: 'twoCell', from, to, editAs: attr(anchorNode, 'editAs', 'twoCell') };
        } else if (anchorNode.localName === 'oneCellAnchor') {
          const from = readCellPoint(child(anchorNode, 'from'));
          const ext = child(anchorNode, 'ext');
          const fallback = fallbackExtent(obj);
          const width = ext ? Math.max(0, emu(num(ext, 'cx'))) : fallback.width;
          const height = ext ? Math.max(0, emu(num(ext, 'cy'))) : fallback.height;
          if (from) anchor = { type: 'oneCell', from, width, height };
        } else if (anchorNode.localName === 'absoluteAnchor') {
          const pos = child(anchorNode, 'pos');
          const ext = child(anchorNode, 'ext');
          const fallback = fallbackExtent(obj);
          anchor = {
            type: 'absolute',
            x: emu(num(pos, 'x')),
            y: emu(num(pos, 'y')),
            width: ext ? Math.max(0, emu(num(ext, 'cx'))) : fallback.width,
            height: ext ? Math.max(0, emu(num(ext, 'cy'))) : fallback.height,
          };
        }
        if (!anchor) continue;
        items.push({ order: order++, kind: kindOf(obj), anchor, node: obj, drawingPath });
      }
    }
  }
  return items;
}

/** Celdas a las que apunta una fórmula de gráfico, directamente o a través de un nombre definido. */
function chartRange(formula: string, book: Spreadsheet, fallbackSheet: Worksheet, names: Map<string, string>) {
  const text = names.get(formula.toLowerCase()) ?? formula, bang = text.lastIndexOf('!');
  let sheet: Worksheet | undefined = fallbackSheet;
  if (bang >= 0) {
    const raw = text.slice(0, bang).trim();
    const name = raw.startsWith("'") && raw.endsWith("'") ? raw.slice(1, -1).replace(/''/g, "'") : raw;
    sheet = book.book.worksheets.find(ws => normalizedSheet(ws.name) === normalizedSheet(name));
  }
  const [a, b] = text.slice(bang + 1).trim().split(':'), from = fromAddress(a ?? ''), to = fromAddress(b ?? a ?? '');
  if (!sheet || !from || !to) return undefined;
  const rect = rectangle(from, to);
  // Una columna entera sólo cuenta hasta la última fila con datos.
  rect.bottom = Math.min(rect.bottom, Math.max(rect.top, sheet.rowCount ?? rect.bottom));
  return (rect.bottom - rect.top + 1) * (rect.right - rect.left + 1) > 50000 ? undefined : { sheet, rect };
}

/** Los gráficos de Excel 2016 guardan sólo la referencia a las celdas: aquí se copian sus valores. */
function hydrateModernChart(chartDoc: Document, book: Spreadsheet, fallbackSheet: Worksheet, names: Map<string, string>) {
  const space = chartDoc.documentElement.namespaceURI;
  const make = (tag: string, values: Record<string, string>, text = '') => {
    const node = chartDoc.createElementNS(space, 'cx:' + tag);
    for (const [key, value] of Object.entries(values)) node.setAttribute(key, value);
    if (text) node.textContent = text;
    return node;
  };
  for (const dim of [...descendants(chartDoc, 'strDim'), ...descendants(chartDoc, 'numDim')]) {
    if (children(dim, 'lvl').some(level => children(level, 'pt').length)) continue;
    const f = child(dim, 'f'), found = f && chartRange(f.textContent?.trim() ?? '', book, fallbackSheet, names);
    if (!found) continue;
    for (const old of children(dim, 'lvl')) old.remove();
    const { sheet, rect } = found, numeric = dim.localName === 'numDim', byRow = attr(f, 'dir') === 'row';
    const lines = byRow ? rect.bottom - rect.top + 1 : rect.right - rect.left + 1, length = byRow ? rect.right - rect.left + 1 : rect.bottom - rect.top + 1;
    // El nivel más profundo (la última columna) va primero.
    for (let line = lines - 1; line >= 0; line--) {
      const level = make('lvl', { ptCount: String(length) });
      for (let i = 0; i < length; i++) {
        const row = byRow ? rect.top + line : rect.top + i, col = byRow ? rect.left + i : rect.left + line;
        const value = numeric ? book.value(sheet, row, col) : undefined, text = numeric ? typeof value === 'number' && Number.isFinite(value) ? String(value) : '' : book.display(sheet, row, col);
        if (text) level.append(make('pt', { idx: String(i) }, text));
        if (numeric && i === 0) level.setAttribute('formatCode', sheet.getCell(row, col).numFmt || 'General');
      }
      dim.append(level);
    }
  }
  for (const data of descendants(chartDoc, 'txData')) {
    if (child(data, 'v')?.textContent) continue;
    const found = chartRange(child(data, 'f')?.textContent?.trim() ?? '', book, fallbackSheet, names);
    if (!found) continue;
    child(data, 'v')?.remove();
    data.append(make('v', {}, book.display(found.sheet, found.rect.top, found.rect.left)));
  }
}

/** Rellena cachés de series faltantes leyendo el rango `<c:f>` desde el libro. */
function hydrateChartCaches(chartDoc: Document, book: Spreadsheet, fallbackSheet: Worksheet) {
  const nsC = chartDoc.documentElement.namespaceURI ?? 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  for (const tag of ['numRef', 'strRef'] as const) {
    const cacheTag = tag === 'numRef' ? 'numCache' : 'strCache';
    for (const ref of descendants(chartDoc, tag)) {
      const existing = child(ref, cacheTag);
      if (existing && children(existing, 'pt').length) continue;
      const formula = child(ref, 'f')?.textContent?.trim();
      if (!formula) continue;
      const bang = formula.lastIndexOf('!');
      let sheet = fallbackSheet;
      let rangePart = formula;
      if (bang >= 0) {
        const rawName = formula.slice(0, bang).trim();
        const unquoted = rawName.startsWith("'") && rawName.endsWith("'") ? rawName.slice(1, -1).replace(/''/g, "'") : rawName;
        const found = book.book.worksheets.find(ws => normalizedSheet(ws.name) === normalizedSheet(unquoted));
        if (!found) continue;
        sheet = found;
        rangePart = formula.slice(bang + 1).trim();
      }
      const [aRaw, bRaw] = rangePart.split(':');
      const a = fromAddress(aRaw ?? ''), b = fromAddress(bRaw ?? aRaw ?? '');
      if (!a || !b) continue;
      const rect = rectangle(a, b);
      if ((rect.bottom - rect.top + 1) * (rect.right - rect.left + 1) > 10000) continue;
      const values: string[] = [];
      for (let r = rect.top; r <= rect.bottom; r++) {
        for (let c = rect.left; c <= rect.right; c++) {
          if (tag === 'numRef') {
            const v = book.value(sheet, r, c);
            values.push(typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
          } else {
            values.push(book.display(sheet, r, c));
          }
        }
      }
      if (existing) existing.remove();
      const cache = chartDoc.createElementNS(nsC, 'c:' + cacheTag);
      const count = chartDoc.createElementNS(nsC, 'c:ptCount');
      count.setAttribute('val', String(values.length));
      cache.append(count);
      values.forEach((text, idx) => {
        if (tag === 'numRef' && text === '') return;
        const pt = chartDoc.createElementNS(nsC, 'c:pt');
        pt.setAttribute('idx', String(idx));
        const v = chartDoc.createElementNS(nsC, 'c:v');
        v.textContent = text;
        pt.append(v);
        cache.append(pt);
      });
      ref.append(cache);
    }
  }
}

export class EmbeddedDrawings {
  private hydratedCharts = new WeakSet<Document>();
  private disposed = false;

  constructor(
    private bySheetId: Map<number, SheetDrawingItem[]>,
    private bySheetName: Map<string, SheetDrawingItem[]>,
    private deck: DrawingSource,
    private theme: Element,
    private chartStyles: Map<string, ChartStyle>,
    private objectUrls: string[],
    private names = new Map<string, string>(),
  ) {}

  forSheet(sheet: Worksheet): SheetDrawingItem[] {
    return this.bySheetId.get(sheet.id) ?? this.bySheetName.get(normalizedSheet(sheet.name)) ?? [];
  }

  renderItem(item: SheetDrawingItem, width: number, height: number, book: Spreadsheet, sheet: Worksheet): HTMLElement | undefined {
    const drawingDoc = this.deck.parts.get(item.drawingPath);
    if (!drawingDoc) return undefined;
    const drawingRels = this.deck.parts.get(relPath(item.drawingPath)) ?? emptyRelationships();
    const layer: Layer = { path: item.drawingPath, doc: drawingDoc, rels: drawingRels };
    if (item.kind === 'chart') {
      const data = descendants(item.node, 'graphicData')[0];
      const rid = relId(child(data, 'chart'));
      const target = relationships(drawingRels, item.drawingPath).find(rel => rel.id === rid)?.target;
      const chartDoc = target && this.deck.parts.get(target);
      if (chartDoc && !this.hydratedCharts.has(chartDoc)) {
        this.hydratedCharts.add(chartDoc);
        if (chartDoc.documentElement.namespaceURI?.endsWith('/chartex')) hydrateModernChart(chartDoc, book, sheet, this.names);
        else hydrateChartCaches(chartDoc, book, sheet);
      }
    }
    const ctx: Context = {
      deck: this.deck,
      slide: { path: item.drawingPath, rels: drawingRels },
      layers: [layer],
      theme: this.theme,
      map: new Map(DEFAULT_MAP),
      chartStyle: path => this.chartStyles.get(path) ?? { defaultBackground: true },
    };
    const w = item.kind === 'chart' ? Math.max(1, width) : Math.max(0, width);
    const h = item.kind === 'chart' ? Math.max(1, height) : Math.max(0, height);
    try {
      return renderDrawingNode(ctx, layer, item.node, { x: 0, y: 0, w, h });
    } catch {
      return undefined;
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const url of this.objectUrls) URL.revokeObjectURL(url);
    this.objectUrls.length = 0;
    this.deck.images.clear();
  }
}

export function computeDrawingBox(item: SheetDrawingItem, metrics: GridMetrics): DrawingBox {
  const { anchor } = item;
  if (anchor.type === 'twoCell') {
    const x1 = metrics.colStart(anchor.from.col) + anchor.from.offsetX * metrics.scale;
    const y1 = metrics.rowStart(anchor.from.row) + anchor.from.offsetY * metrics.scale;
    const x2 = metrics.colStart(anchor.to.col) + anchor.to.offsetX * metrics.scale;
    const y2 = metrics.rowStart(anchor.to.row) + anchor.to.offsetY * metrics.scale;
    const w = Math.max(0, x2 - x1), h = Math.max(0, y2 - y1);
    return { x: x1, y: y1, w, h, visible: !metrics.filtered || h > 0.5 || item.kind === 'connector' };
  }
  if (anchor.type === 'oneCell') {
    const visible = !metrics.filtered || metrics.rowVisible(anchor.from.row);
    const x = metrics.colStart(anchor.from.col) + anchor.from.offsetX * metrics.scale;
    const y = metrics.rowStart(anchor.from.row) + anchor.from.offsetY * metrics.scale;
    return { x, y, w: anchor.width * metrics.scale, h: anchor.height * metrics.scale, visible };
  }
  return {
    x: anchor.x * metrics.scale,
    y: anchor.y * metrics.scale,
    w: anchor.width * metrics.scale,
    h: anchor.height * metrics.scale,
    visible: true,
  };
}

export function drawingGridExtent(item: SheetDrawingItem, sheet: Worksheet): { row: number; col: number } {
  const { anchor } = item;
  if (anchor.type === 'twoCell') return { row: anchor.to.row + 2, col: anchor.to.col + 2 };
  const colPx = defaultColumnPixels(sheet), rowPx = defaultRowPixels(sheet);
  if (anchor.type === 'oneCell') {
    return {
      row: anchor.from.row + Math.ceil((anchor.from.offsetY + anchor.height) / rowPx) + 2,
      col: anchor.from.col + Math.ceil((anchor.from.offsetX + anchor.width) / colPx) + 2,
    };
  }
  return {
    row: Math.ceil((anchor.y + anchor.height) / rowPx) + 2,
    col: Math.ceil((anchor.x + anchor.width) / colPx) + 2,
  };
}

export async function loadEmbeddedDrawings(bytes?: Uint8Array): Promise<EmbeddedDrawings | undefined> {
  if (!bytes || typeof DOMParser === 'undefined') return undefined;
  let entries: Map<string, Uint8Array>;
  try { entries = await readDrawingParts(bytes); }
  catch { return undefined; }

  const decoder = new TextDecoder();
  const parts = new Map<string, Document>();
  const readXml = (path: string): Document | undefined => {
    const cached = parts.get(path);
    if (cached) return cached;
    const raw = entries.get(path.toLowerCase());
    if (!raw) return undefined;
    try {
      const doc = xml(decoder.decode(raw));
      parts.set(path, doc);
      return doc;
    } catch {
      return undefined;
    }
  };
  const readRels = (owner: string) => {
    const path = relPath(owner);
    const doc = readXml(path) ?? emptyRelationships();
    parts.set(path, doc);
    return { doc, links: relationships(doc, owner) };
  };

  const images = new Map<string, { blob?: Blob; url: string; size?: [number, number] }>();
  const objectUrls: string[] = [];
  const loadImage = (target: string) => {
    if (images.has(target)) return;
    const raw = entries.get(target.toLowerCase());
    if (!raw) return;
    const ext = target.split('.').pop()?.toLowerCase() ?? '';
    const mime = IMAGE_MIME[ext];
    if (!mime) return;
    const size = imageSize(raw);
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const blob = new Blob([Uint8Array.from(raw)], { type: mime });
      const url = URL.createObjectURL(blob);
      objectUrls.push(url);
      images.set(target, { blob, url, size });
    } else {
      images.set(target, { url: 'data:' + mime + ';base64,' + toBase64(raw), size });
    }
  };

  const rootRels = readRels('');
  const workbookPath = rootRels.links.find(rel => rel.type === 'officeDocument')?.target ?? 'xl/workbook.xml';
  const workbookDoc = readXml(workbookPath);
  if (!workbookDoc) return undefined;
  const workbookRels = readRels(workbookPath);

  const themePath = workbookRels.links.find(rel => rel.type === 'theme')?.target ?? 'xl/theme/theme1.xml';
  const themeDoc = readXml(themePath);
  const theme = child(themeDoc?.documentElement, 'themeElements') ?? child(xml(DEFAULT_THEME_XML).documentElement, 'themeElements')!;
  for (const rel of readRels(themePath).links) if (rel.type === 'image') loadImage(rel.target);

  const chartStyles = new Map<string, ChartStyle>();
  const bySheetId = new Map<number, SheetDrawingItem[]>();
  const bySheetName = new Map<string, SheetDrawingItem[]>();
  let totalItems = 0;

  for (const sheetNode of children(child(workbookDoc.documentElement, 'sheets'), 'sheet')) {
    const sheetId = num(sheetNode, 'sheetId');
    const sheetName = attr(sheetNode, 'name');
    const sheetPath = workbookRels.links.find(rel => rel.id === relId(sheetNode))?.target;
    if (!sheetPath) continue;
    const sheetDoc = readXml(sheetPath);
    if (!sheetDoc || sheetDoc.documentElement.localName !== 'worksheet') continue;
    const sheetRels = readRels(sheetPath);

    const drawingPaths: string[] = [];
    const seen = new Set<string>();
    const addDrawingPath = (target?: string) => {
      if (target && !seen.has(target)) { seen.add(target); drawingPaths.push(target); }
    };
    const drawingTags = new Set(['drawing']);
    for (const node of children(sheetDoc.documentElement).flatMap(item => unwrapAlternate(item, drawingTags))) {
      const target = sheetRels.links.find(rel => rel.id === relId(node))?.target;
      addDrawingPath(target);
    }
    for (const rel of sheetRels.links) if (rel.type === 'drawing') addDrawingPath(rel.target);

    const sheetItems: SheetDrawingItem[] = [];
    for (const drawingPath of drawingPaths) {
      const drawingDoc = readXml(drawingPath);
      if (!drawingDoc) continue;
      const drawingRels = readRels(drawingPath);
      for (const rel of drawingRels.links) {
        if (rel.type === 'chart' || rel.type === 'chartEx') {
          if (!readXml(rel.target)) continue;
          const chartRels = readRels(rel.target);
          let colors: Document | undefined, style: Document | undefined;
          for (const chartRel of chartRels.links) {
            if (chartRel.type === 'chartColorStyle') colors = readXml(chartRel.target);
            else if (chartRel.type === 'chartStyle') style = readXml(chartRel.target);
            else if (chartRel.type === 'image') loadImage(chartRel.target);
          }
          chartStyles.set(rel.target, { colors, style, defaultBackground: true });
        } else if (rel.type === 'diagramData' || rel.type === 'diagramDrawing') {
          if (readXml(rel.target)) {
            for (const dRel of readRels(rel.target).links) if (dRel.type === 'image') loadImage(dRel.target);
          }
        } else if (rel.type === 'image') {
          loadImage(rel.target);
        }
      }
      sheetItems.push(...parseDrawingAnchors(drawingDoc, drawingPath, sheetItems.length));
    }

    if (sheetItems.length) {
      if (sheetId) bySheetId.set(sheetId, sheetItems);
      if (sheetName) bySheetName.set(normalizedSheet(sheetName), sheetItems);
      totalItems += sheetItems.length;
    }
  }

  if (!totalItems) {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    return undefined;
  }

  const deck: DrawingSource = {
    main: workbookPath,
    doc: xml(DEFAULT_DECK_XML),
    rels: workbookRels.doc,
    parts,
    images,
  };
  const names = new Map(descendants(workbookDoc, 'definedName').map(node => [attr(node, 'name').toLowerCase(), node.textContent?.trim() ?? '']));
  return new EmbeddedDrawings(bySheetId, bySheetName, deck, theme, chartStyles, objectUrls, names);
}
