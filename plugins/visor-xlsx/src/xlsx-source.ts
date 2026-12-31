import {
  DEFAULT_THEME, INDEXED_COLORS, childrenLocal, dxfFromNode, findLocal, parseXml, themeFromXml,
} from './xml.ts';
import type { DxfStyle, XmlNode } from './xml.ts';
import type { StyleDefinition, StyleElement, TableLike } from './table-styles.ts';

export interface SourceSheet {
  conditionals: XmlNode[];
  extensions: XmlNode[];
  sparklines: XmlNode[];
  tables: TableLike[];
}

export interface WorkbookSource {
  sheets: Map<number, SourceSheet>;
  theme: string[];
  indexed: string[];
  dxfs: DxfStyle[];
  /** Fuente del estilo Normal del libro. */
  normal?: { name?: string; size?: number };
  styles: Record<string, StyleDefinition>;
}

interface ZipEntry { name: string; method: number; compressedSize: number; offset: number }

function centralDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Paquete ZIP no válido.');
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, ZipEntry>();
  for (let n = 0; n < count && offset + 46 <= bytes.length; n++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    entries.set(name, { name, method, compressedSize, offset: localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const Stream = (globalThis as unknown as { DecompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array> }).DecompressionStream;
  if (!Stream) throw new Error('DecompressionStream no disponible.');
  const stream = new Blob([data as unknown as BlobPart]).stream().pipeThrough(new Stream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readBytes(bytes: Uint8Array, view: DataView, entry: ZipEntry): Promise<Uint8Array> {
  const offset = entry.offset;
  if (view.getUint32(offset, true) !== 0x04034b50) throw new Error('Entrada ZIP no válida.');
  const nameLength = view.getUint16(offset + 26, true);
  const extraLength = view.getUint16(offset + 28, true);
  const start = offset + 30 + nameLength + extraLength;
  const data = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return data;
  if (entry.method === 8) return inflateRaw(data);
  throw new Error('Compresión ZIP no admitida.');
}

async function readEntry(bytes: Uint8Array, view: DataView, entry: ZipEntry): Promise<string> {
  return new TextDecoder('utf-8').decode(await readBytes(bytes, view, entry));
}

/** Partes del paquete por ruta en minúsculas; vacío si el libro no contiene dibujos. */
export async function readDrawingParts(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const entries = [...centralDirectory(bytes).values()].filter(entry => !entry.name.endsWith('/'));
  const parts = new Map<string, Uint8Array>();
  if (!entries.some(entry => /^\/?xl\/drawings\//i.test(entry.name))) return parts;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  await Promise.all(entries.map(async entry => {
    parts.set(entry.name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase(), await readBytes(bytes, view, entry));
  }));
  return parts;
}

function resolvePath(baseDir: string, target: string): string {
  const parts: string[] = [];
  const raw = target.replace(/\\/g, '/');
  const full = raw.startsWith('/') ? raw.slice(1) : baseDir + raw;
  for (const segment of full.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') parts.pop();
    else parts.push(segment);
  }
  return parts.join('/');
}

function extractExtensions(xml: string, cfGuid: string, sparkGuid: string) {
  const conditionals: XmlNode[] = [], sparklines: XmlNode[] = [];
  const re = /<((?:[A-Za-z_][\w.-]*:)?ext)(?=[\s/>])[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    const open = match[0], tag = match[1], lower = open.toLowerCase();
    const hasCf = lower.includes(cfGuid), hasSpark = lower.includes(sparkGuid);
    if (!hasCf && !hasSpark) continue;
    if (open.endsWith('/>')) continue;
    const close = '</' + tag + '>';
    const end = xml.indexOf(close, match.index + open.length);
    if (end < 0) continue;
    re.lastIndex = end + close.length;
    try {
      const block = parseXml(xml.slice(match.index, end + close.length)).children[0];
      if (!block) continue;
      if (hasCf) { const group = findLocal(block, 'conditionalFormattings'); if (group) conditionals.push(group); }
      if (hasSpark) { const group = findLocal(block, 'sparklineGroups'); if (group) sparklines.push(group); }
    } catch { /* bloque XML ajeno o dañado */ }
  }
  return { conditionals, sparklines };
}

function extractBaseConditionals(xml: string): XmlNode[] {
  const nodes: XmlNode[] = [];
  const open = '<conditionalFormatting', close = '</conditionalFormatting>';
  let position = 0;
  while ((position = xml.indexOf(open, position)) >= 0) {
    const boundary = xml[position + open.length] ?? '';
    if (!/[\s/>]/.test(boundary)) { position += open.length; continue; }
    const end = xml.indexOf(close, position + open.length);
    if (end < 0) break;
    try {
      const node = parseXml(xml.slice(position, end + close.length)).children[0];
      if (node) nodes.push(node);
    } catch { /* se omite el bloque dañado */ }
    position = end + close.length;
  }
  return nodes;
}

export async function readWorkbookSource(bytes: Uint8Array, sheets: { id: number; name: string }[]): Promise<WorkbookSource> {
  const entries = centralDirectory(bytes);
  const lowerEntries = new Map<string, ZipEntry>();
  for (const [name, entry] of entries) lowerEntries.set(name.toLowerCase(), entry);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const findEntry = (path: string) => entries.get(path) ?? lowerEntries.get(path.toLowerCase());
  const read = async (path: string) => {
    const entry = findEntry(path);
    return entry ? readEntry(bytes, view, entry) : undefined;
  };
  const workbookPath = findEntry('xl/workbook.xml') ? 'xl/workbook.xml'
    : [...entries.keys()].find(name => /(^|\/)workbook\.xml$/i.test(name)) ?? 'xl/workbook.xml';
  const workbookXml = await read(workbookPath);
  if (!workbookXml) throw new Error('Falta xl/workbook.xml.');
  const baseDir = workbookPath.includes('/') ? workbookPath.slice(0, workbookPath.lastIndexOf('/') + 1) : '';
  const relsPath = baseDir + '_rels/' + workbookPath.slice(baseDir.length) + '.rels';
  const relsXml = await read(relsPath);
  const rels = new Map<string, { target: string; type: string }>();
  if (relsXml) {
    for (const node of parseXml(relsXml).children.flatMap(collectLocal('Relationship'))) {
      if (!node.attrs.Id || !node.attrs.Target) continue;
      rels.set(node.attrs.Id, {
        target: resolvePath(baseDir, node.attrs.Target),
        type: node.attrs.Type ?? '',
      });
    }
  }
  const relByType = (suffix: string) => [...rels.values()].find(rel => rel.type.toLowerCase().endsWith(suffix.toLowerCase()))?.target;
  const themePath = relByType('/theme') ?? 'xl/theme/theme1.xml';
  const theme = themeFromXml(await read(themePath).catch(() => undefined));
  const stylesPath = relByType('/styles') ?? 'xl/styles.xml';
  const dxfs: DxfStyle[] = [], styles: Record<string, StyleDefinition> = {};
  let normal: WorkbookSource['normal'];
  const stylesXml = await read(stylesPath).catch(() => undefined);
  if (stylesXml) {
    try {
      const container = findLocal(parseXml(stylesXml), 'dxfs');
      for (const dxf of childrenLocal(container, 'dxf')) dxfs.push(dxfFromNode(dxf, theme, INDEXED_COLORS));
      const root = parseXml(stylesXml);
      const fontId = Number(childrenLocal(findLocal(root, 'cellStyleXfs'), 'xf')[0]?.attrs.fontId ?? 0);
      const font = childrenLocal(findLocal(root, 'fonts'), 'font')[fontId];
      if (font) normal = { name: findLocal(font, 'name')?.attrs.val, size: Number(findLocal(font, 'sz')?.attrs.val) || undefined };
      for (const style of childrenLocal(findLocal(root, 'tableStyles'), 'tableStyle')) if (style.attrs.name) styles[style.attrs.name] = customStyle(style, dxfs);
    } catch { /* estilos no legibles */ }
  }
  const wbRoot = parseXml(workbookXml);
  const declared: { name: string; rId?: string }[] = [];
  const collectSheets = (node: XmlNode) => {
    for (const child of node.children) {
      if (child.local === 'sheet') {
        const rIdKey = Object.keys(child.attrs).find(key => key === 'r:id' || key.endsWith(':id'));
        declared.push({ name: child.attrs.name ?? '', rId: rIdKey ? child.attrs[rIdKey] : undefined });
      } else collectSheets(child);
    }
  };
  collectSheets(wbRoot);
  const normalized = (name: string) => name.toLocaleLowerCase('es');
  const byName = new Map(sheets.map(sheet => [normalized(sheet.name), sheet]));
  /** Tablas y tablas dinámicas que cuelgan de una hoja. */
  const sheetTables = async (path: string) => {
    const slash = path.lastIndexOf('/') + 1, folder = path.slice(0, slash), tables: TableLike[] = [];
    const xml = await read(folder + '_rels/' + path.slice(slash) + '.rels').catch(() => undefined);
    if (!xml) return tables;
    for (const rel of parseXml(xml).children.flatMap(collectLocal('Relationship'))) {
      const kind = /\/(table|pivotTable)$/i.exec(rel.attrs.Type ?? '')?.[1];
      if (!kind || !rel.attrs.Target) continue;
      try {
        const part = await read(resolvePath(folder, rel.attrs.Target));
        const root = part ? parseXml(part).children.find(node => /^(?:table|pivotTableDefinition)$/.test(node.local)) : undefined;
        const table = root && (kind === 'table' ? tableFrom(root) : pivotFrom(root));
        if (table) tables.push(table);
      } catch { /* tabla no legible */ }
    }
    return tables;
  };
  const cfGuid = '78c0d931-6437-407d-a8ee-f0aad7539e65';
  const sparkGuid = '05c60535-1f16-4fd2-b633-f4f36f0b64e0';
  const result: WorkbookSource = { sheets: new Map(), theme, indexed: INDEXED_COLORS, dxfs, normal, styles };
  for (let index = 0; index < declared.length; index++) {
    const sheet = declared[index];
    const target = byName.get(normalized(sheet.name)) ?? sheets[index];
    if (!target) continue;
    const rel = sheet.rId ? rels.get(sheet.rId) : undefined;
    const path = rel?.target ?? baseDir + 'worksheets/sheet' + (index + 1) + '.xml';
    const xml = entries.has(path) || lowerEntries.has(path.toLowerCase()) ? await read(path) : undefined;
    if (!xml) continue;
    const ext = extractExtensions(xml, cfGuid, sparkGuid);
    result.sheets.set(target.id, {
      conditionals: extractBaseConditionals(xml),
      extensions: ext.conditionals,
      sparklines: ext.sparklines,
      tables: await sheetTables(path),
    });
  }
  return result;
}

const on = (value: string | undefined, fallback = false) => value === undefined ? fallback : value === '1' || value === 'true';

function tableFrom(root: XmlNode): TableLike {
  const info = findLocal(root, 'tableStyleInfo')?.attrs ?? {};
  return {
    tableRef: root.attrs.ref, headerRow: root.attrs.headerRowCount !== '0', totalsRow: Number(root.attrs.totalsRowCount ?? 0) > 0,
    style: { theme: info.name, showFirstColumn: on(info.showFirstColumn), showLastColumn: on(info.showLastColumn),
      showRowStripes: on(info.showRowStripes), showColumnStripes: on(info.showColumnStripes) },
  };
}

function pivotFrom(root: XmlNode): TableLike | undefined {
  const location = findLocal(root, 'location')?.attrs, info = findLocal(root, 'pivotTableStyleInfo')?.attrs ?? {};
  if (!location?.ref) return;
  const fields = childrenLocal(findLocal(root, 'rowFields'), 'field').length;
  const items = childrenLocal(findLocal(root, 'rowItems'), 'i'), columns = childrenLocal(findLocal(root, 'colItems'), 'i');
  const top = Number(/\d+/.exec(location.ref)?.[0] ?? 0), pages = childrenLocal(findLocal(root, 'pageFields'), 'pageField').length;
  return {
    tableRef: location.ref,
    style: { theme: info.name, showRowStripes: on(info.showRowStripes), showColumnStripes: on(info.showColStripes) },
    pivot: {
      headerRows: Number(location.firstDataRow ?? 1), labelColumns: Number(location.firstDataCol ?? 1),
      rowHeaders: on(info.showRowHeaders), columnHeaders: on(info.showColHeaders),
      grandColumn: columns.at(-1)?.attrs.t === 'grand',
      rows: items.map(item => {
        const repeated = Number(item.attrs.r ?? 0), deepest = repeated + childrenLocal(item, 'x').length, type = item.attrs.t ?? 'data';
        return type === 'grand' ? { kind: 'grand', level: 0 } : type !== 'data' && type !== 'blank' ? { kind: 'subtotal', level: repeated + 1 }
          : deepest < fields ? { kind: 'heading', level: deepest } : { kind: 'item', level: 0 };
      }),
      // Los filtros de informe van encima, separados por una fila en blanco.
      pages: Array.from({ length: pages }, (_, index) => top - 1 - pages + index),
    },
  };
}

const styleElements = ['wholeTable', 'headerRow', 'totalRow', 'firstColumn', 'lastColumn', 'firstRowStripe', 'secondRowStripe', 'firstColumnStripe',
  'secondColumnStripe', 'firstHeaderCell', 'lastHeaderCell', 'firstTotalCell', 'lastTotalCell', 'firstSubtotalColumn', 'secondSubtotalColumn',
  'thirdSubtotalColumn', 'firstSubtotalRow', 'secondSubtotalRow', 'thirdSubtotalRow', 'blankRow', 'firstColumnSubheading', 'secondColumnSubheading',
  'thirdColumnSubheading', 'firstRowSubheading', 'secondRowSubheading', 'thirdRowSubheading', 'pageFieldLabels', 'pageFieldValues'];
/** Estilo de tabla definido en el propio libro. */
function customStyle(style: XmlNode, dxfs: DxfStyle[]): StyleDefinition {
  const result: StyleDefinition = {};
  for (const node of childrenLocal(style, 'tableStyleElement')) {
    const index = styleElements.indexOf(node.attrs.type ?? ''), dxf = dxfs[Number(node.attrs.dxfId ?? -1)];
    if (index < 0 || !dxf) continue;
    const plain = (color?: string) => color?.replace('#', '').toUpperCase();
    const element: StyleElement = { f: plain(dxf.relleno), c: plain(dxf.fuente?.color), b: dxf.fuente?.negrita ? 1 : undefined, n: Number(node.attrs.size) || undefined };
    for (const [key, side] of [['l', dxf.borde?.izquierda], ['t', dxf.borde?.arriba], ['r', dxf.borde?.derecha], ['d', dxf.borde?.abajo], ['v', dxf.borde?.interiorV], ['h', dxf.borde?.interiorH]] as const) {
      if (side?.estilo) element[key] = [side.estilo, plain(side.color) ?? '000000'];
    }
    result[index] = element;
  }
  return result;
}

function collectLocal(local: string) {
  return (root: XmlNode): XmlNode[] => {
    const found: XmlNode[] = [];
    const visit = (node: XmlNode) => {
      for (const child of node.children) {
        if (child.local === local) found.push(child);
        visit(child);
      }
    };
    visit(root);
    return found;
  };
}

export function sourceTheme(value: unknown): string[] {
  const xml = value && typeof value === 'object' ? Object.values(value as Record<string, unknown>).find(item => typeof item === 'string') : undefined;
  return typeof xml === 'string' ? themeFromXml(xml) : DEFAULT_THEME.slice();
}


