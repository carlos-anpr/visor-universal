import type { Border, Cell, Fill, Font, Row, Worksheet } from 'exceljs';
import { address, contains, fromAddress, letters, MAX_COL, MAX_ROW, rectangle } from './contract.ts';
import type { Position, Rect } from './contract.ts';
import { button, element, textArea } from './dom.ts';
import type { Scalar } from './formula-engine.ts';
import { formatCellValue } from './number-format.ts';
import type { FormattedValue } from './number-format.ts';
import { tableForCell, tableStyleForCell } from './table-styles.ts';
import type { ResolvedTableStyle, TableBorderStyle, TableLike } from './table-styles.ts';
import { colorHex, defaultThemeColors, luminance, normalFont, workbookThemeInfo } from './theme.ts';
import type { NormalFont, ThemeInfo } from './theme.ts';
import type { Spreadsheet } from './workbook.ts';
import { columnPixels, defaultColumnPixels, defaultRowPixels, rowPixels } from './objects.ts';
import type { ObjectFrame, SheetImage } from './objects.ts';
import { computeDrawingBox, drawingGridExtent } from './embedded-drawings.ts';
import type { EmbeddedDrawings, GridMetrics, SheetDrawingItem } from './embedded-drawings.ts';
import { ConditionalFormatting, applyConditionalStyle } from './conditional.ts';
import { Sparklines, applySparkline } from './sparklines.ts';

const rowHeader = 50, colHeader = 29;
const overscan = 2;
export type AxisName = 'row' | 'col';
type Grip = { axis: AxisName; index: number };
type ObjectDrag = {
  kind: 'object'; id: number; node: HTMLElement; mode: 'move' | 'size';
  x: number; y: number; originX: number; originY: number; left: number; top: number;
  start: ObjectFrame; next: ObjectFrame; moved: boolean;
};
type Drag =
  | { kind: 'select' | 'fill'; x: number; y: number; end: Position }
  | ({ kind: 'resize'; origin: number; size: number; next: number } & Grip)
  | ObjectDrag;
export interface GridActions {
  selected(): void;
  edited(pos: Position, text: string, wrap?: boolean): void;
  fill(source: Rect, end: Position): void;
  resized(axis: AxisName, sizes: { index: number; pixels: number }[]): void;
  objectChanged(id: number, frame?: ObjectFrame): void;
  objectDownload(object: SheetImage): void;
  context(pos: Position, x: number, y: number): void;
  filter(col: number, anchor: HTMLElement): void;
  zoom(delta: number): void;
}

class Axis {
  private offsets = new Float64Array(1);
  private scale = 1;
  private increment = 0;
  private previewIndex = 0;
  private previewDelta = 0;
  count = 0;
  configure(count: number, base: number, scale: number, custom: Map<number, number>) {
    this.preview(0, 0);
    this.count = count;
    this.scale = scale;
    this.increment = base;
    this.offsets = new Float64Array(count + 1);
    let offset = 0;
    for (let i = 1; i <= count; i++) {
      offset += custom.get(i) ?? base;
      this.offsets[i] = offset;
    }
  }
  preview(index: number, delta: number) { this.previewIndex = index; this.previewDelta = delta; }
  start(index: number) {
    return this.scale * this.offsets[Math.min(this.count, Math.max(0, index - 1))] +
      (index > this.previewIndex ? this.previewDelta : 0);
  }
  size(index: number) { return this.start(index + 1) - this.start(index) || this.increment * this.scale; }
  at(offset: number) {
    let low = 1, high = this.count;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.start(mid + 1) <= offset) low = mid + 1;
      else high = mid;
    }
    return this.count ? low : 0;
  }
  bounds(offset: number, length: number) {
    const start = Math.max(1, this.at(offset) - overscan);
    const end = Math.min(this.count, this.at(offset + length) + overscan);
    return { start, end };
  }
}

export type ValueKind = 'number' | 'date' | 'boolean' | 'error' | 'text' | 'empty';
export interface StyleContext {
  theme: ThemeInfo;
  defaultFont: NormalFont;
  dark: boolean;
  table?: ResolvedTableStyle;
  formatColor?: string;
  valueKind: ValueKind;
  /** Lados que ya traza la celda vecina. */
  joined?: Partial<Record<Side, boolean>>;
}
const errorPattern = /^#(?:REF!|DIV\/0!|VALUE!|N\/A|NAME\?|NUM!|NULL!|CIRC!|SPILL!|CALC!)$/;
function valueKind(value: Scalar): ValueKind {
  if (value === null || value === undefined || value === '') return 'empty';
  if (typeof value === 'number') return 'number';
  if (value instanceof Date) return 'date';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'string' && errorPattern.test(value)) return 'error';
  return 'text';
}
function contrast(background: string, foreground?: string) {
  const base = luminance(background);
  if (foreground) {
    const text = luminance(foreground);
    if ((Math.max(base, text) + 0.05) / (Math.min(base, text) + 0.05) >= 4.5) return foreground;
  }
  return base > 0.179 ? '#000000' : '#FFFFFF';
}
function borderMetrics(style: string) {
  switch (style) {
    case 'hair': return { width: 1, css: 'solid' };
    case 'dotted': return { width: 1, css: 'dotted' };
    case 'dashed': return { width: 1, css: 'dashed' };
    case 'medium': return { width: 2, css: 'solid' };
    case 'thick': return { width: 3, css: 'solid' };
    case 'double': return { width: 3, css: 'double' };
    case 'dashDot': return { width: 1, css: 'dashed' };
    case 'dashDotDot': return { width: 1, css: 'dotted' };
    case 'slantDashDot': return { width: 1, css: 'dashed' };
    case 'mediumDashed': return { width: 2, css: 'dashed' };
    case 'mediumDashDot': return { width: 2, css: 'dashed' };
    case 'mediumDashDotDot': return { width: 2, css: 'dotted' };
    default: return { width: 1, css: 'solid' };
  }
}
function cssBorder(border: Partial<Border> | undefined, colors: string[]) {
  if (!border?.style) return '';
  const { width, css } = borderMetrics(border.style);
  return width + 'px ' + css + ' ' + (dashes[border.style] ? 'transparent' : colorHex(border.color, colors) ?? 'var(--uvxls-ink)');
}
function cssTableBorder(border: TableBorderStyle | undefined) {
  if (!border?.style) return '';
  const { width, css } = borderMetrics(border.style);
  return width + 'px ' + css + ' ' + border.color;
}
interface Layer { image: string; size?: string; repeat?: string; position?: string }
const svgUrl = (width: number, height: number, body: string, attributes = '') =>
  'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '"' + attributes + '>' + body + '</svg>') + '")';
/** Tramas de Excel, píxel a píxel; cada cadena es una fila que se repite. */
const patternRows: Record<string, string[]> = {
  darkGray: ['1110', '1011'], mediumGray: ['10', '01'], lightGray: ['1000', '0010'],
  gray125: ['1000', '0000', '0010', '0000'], gray0625: ['10000000', '00000000', '00001000', '00000000'],
  darkHorizontal: ['1', '1', '0', '0'], darkVertical: ['1100'], darkDown: ['1100', '0110', '0011', '1001'], darkUp: ['0011', '0110', '1100', '1001'],
  darkGrid: ['1100', '1100', '0011', '0011'], darkTrellis: ['1111', '0110', '1111', '1001'],
  lightHorizontal: ['1', '0', '0', '0'], lightVertical: ['1000'], lightDown: ['1000', '0100', '0010', '0001'], lightUp: ['0001', '0010', '0100', '1000'],
  lightGrid: ['1111', '1000', '1000', '1000'], lightTrellis: ['1000', '0101', '0010', '0101'],
};
/** Degradado «desde la esquina» o «desde el centro»: Excel lo hace con rectángulos encajados, no con círculos. */
function boxGradient(fill: Extract<Fill, { type: 'gradient' }>, stops: string[]) {
  const { left = 0, right = 0, top = 0, bottom = 0 } = (fill as { center?: { left?: number; right?: number; top?: number; bottom?: number } }).center ?? {};
  const l = left * 100, r = Math.max(l, right ? right * 100 : l), t = top * 100, b = Math.max(t, bottom ? bottom * 100 : t);
  const side = (id: string, x1: number, y1: number, x2: number, y2: number, points: string) => x1 === x2 && y1 === y2 ? '' :
    '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '">' + stops.join('') +
    '</linearGradient><polygon fill="url(#' + id + ')" points="' + points + '"/>';
  return svgUrl(100, 100, side('a', 0, t, 0, 0, '0,0 100,0 ' + r + ',' + t + ' ' + l + ',' + t) + side('b', 0, b, 0, 100, '0,100 100,100 ' + r + ',' + b + ' ' + l + ',' + b) +
    side('c', l, 0, 0, 0, '0,0 0,100 ' + l + ',' + b + ' ' + l + ',' + t) + side('d', r, 0, 100, 0, '100,0 100,100 ' + r + ',' + b + ' ' + r + ',' + t),
  ' viewBox="0 0 100 100" preserveAspectRatio="none" shape-rendering="crispEdges"');
}
function fillStyle(fill: Fill | undefined, colors: string[]): { background?: string; layers: Layer[] } | undefined {
  if (!fill) return;
  if (fill.type === 'gradient') {
    const first = colorHex(fill.stops[0]?.color, colors);
    if (!fill.stops.length) return;
    const stops = fill.stops.map(stop => ({ color: colorHex(stop.color, colors) ?? 'transparent', at: Math.max(0, Math.min(100, (stop.position ?? 0) * 100)) }));
    return { background: first, layers: [fill.gradient === 'path'
      ? { image: boxGradient(fill, stops.map(({ color, at }) => '<stop offset="' + at + '%" stop-color="' + color + '"/>')), size: '100% 100%' }
      : { image: 'linear-gradient(' + (((fill.degree ?? 0) + 90) % 360) + 'deg, ' + stops.map(({ color, at }) => color + ' ' + at + '%').join(', ') + ')' }] };
  }
  if (fill.type !== 'pattern' || fill.pattern === 'none') return;
  if (fill.pattern === 'solid') return { background: colorHex(fill.fgColor ?? fill.bgColor, colors), layers: [] };
  const fg = colorHex(fill.fgColor, colors) ?? '#000000', background = colorHex(fill.bgColor, colors) ?? '#FFFFFF';
  const rows = patternRows[fill.pattern];
  if (!rows) return { background, layers: [] };
  const width = rows[0].length, height = rows.length;
  const dots = rows.flatMap((row, y) => [...row].map((bit, x) => bit === '1' ? 'M' + x + ' ' + y + 'h1v1h-1z' : '')).join('');
  return { background, layers: [{ image: svgUrl(width, height, '<path fill="' + fg + '" d="' + dots + '"/>', ' shape-rendering="crispEdges"'), size: width + 'px ' + height + 'px', repeat: 'repeat' }] };
}
function diagonalLayers(diagonal: Partial<Border> & { up?: boolean; down?: boolean } | undefined, colors: string[]): Layer[] {
  if (!diagonal?.style || !(diagonal.up || diagonal.down)) return [];
  const color = colorHex(diagonal.color, colors) ?? '#000000', { width } = borderMetrics(diagonal.style);
  const line = (y1: number, y2: number) => '<path d="M0 ' + y1 + 'L100 ' + y2 + '" stroke="' + color + '" stroke-width="' + width + '" vector-effect="non-scaling-stroke"/>';
  return [{ image: svgUrl(100, 100, (diagonal.up ? line(100, 0) : '') + (diagonal.down ? line(0, 100) : ''), ' viewBox="0 0 100 100" preserveAspectRatio="none"'), size: '100% 100%' }];
}
type Side = 'top' | 'right' | 'bottom' | 'left';
/** Trazos de Excel en píxeles: raya, hueco, raya… Lo que no está aquí es continuo. */
const dashes: Record<string, number[]> = {
  hair: [1, 1], dotted: [2, 2], dashed: [3, 1], dashDot: [9, 3, 3, 3], dashDotDot: [9, 3, 3, 3, 3, 3],
  mediumDashed: [9, 3], mediumDashDot: [9, 3, 3, 3], mediumDashDotDot: [9, 3, 3, 3, 3, 3], slantDashDot: [11, 1, 5, 1],
};
/** Va debajo del borde CSS: dibuja los trazos discontinuos y cierra las esquinas a inglete con la cuadrícula. */
function edgeLayer(border: Partial<Border> | undefined, side: Side, colors: string[]): Layer | undefined {
  if (!border?.style || border.style === 'double') return;
  const color = colorHex(border.color, colors) ?? 'var(--uvxls-ink)', { width } = borderMetrics(border.style);
  const across = side === 'top' || side === 'bottom';
  let at = 0;
  const stops = (dashes[border.style] ?? []).map((length, i) => (i % 2 ? 'transparent' : color) + ' ' + at + 'px ' + (at += length) + 'px');
  return {
    image: stops.length ? 'repeating-linear-gradient(' + (across ? 90 : 180) + 'deg, ' + stops.join(', ') + ')' : 'linear-gradient(' + color + ', ' + color + ')',
    size: across ? '100% ' + width + 'px' : width + 'px 100%', position: side === 'bottom' ? '0 100%' : side === 'right' ? '100% 0' : '0 0',
  };
}
function paintLayers(node: HTMLElement, layers: Layer[]) {
  const list = (pick: (layer: Layer) => string) => layers.map(pick).join(', ');
  node.style.backgroundImage = list(layer => layer.image);
  node.style.backgroundSize = list(layer => layer.size ?? 'auto');
  node.style.backgroundRepeat = list(layer => layer.repeat ?? 'no-repeat');
  node.style.backgroundPosition = list(layer => layer.position ?? '0 0');
}
function fontFamily(font: Partial<Font> | undefined, theme: ThemeInfo, fallback: string) {
  return font?.name || (font?.scheme === 'major' ? theme.majorFont : font?.scheme === 'minor' ? theme.minorFont : undefined) || fallback;
}
function underlineStyle(value: Partial<Font>['underline']) {
  return value === true || value === 'single' || value === 'double' || value === 'singleAccounting' || value === 'doubleAccounting';
}
function applyStyle(node: HTMLElement, cell: Cell | undefined, ctx: StyleContext, textNode?: HTMLElement) {
  const font = cell?.font, alignment = cell?.alignment, fill = cell?.fill, border = cell?.border;
  const { theme, table } = ctx;
  const colors = theme.colors;
  const ownFill = fill && ((fill.type === 'pattern' && fill.pattern !== 'none') || fill.type === 'gradient') ? fill : undefined;
  const fillInfo = ownFill ? fillStyle(ownFill, colors) : undefined;
  const background = fillInfo?.background ?? table?.fill;
  if (background) node.style.backgroundColor = background;
  else node.style.backgroundColor = '';
  paintLayers(node, [
    ...diagonalLayers(border?.diagonal, colors),
    ...(['top', 'right', 'bottom', 'left'] as const).flatMap(side => ctx.joined?.[side] ? [] : edgeLayer(border?.[side], side, colors) ?? []),
    ...(fillInfo?.layers ?? []),
  ]);

  // Un estilo de tabla solo cede ante un color distinto del que ya trae la fuente Normal.
  const plain = (font?.color as { theme?: number; tint?: number } | undefined)?.theme === 1 && !(font?.color as { tint?: number }).tint;
  const ownColor = plain && table?.color ? undefined : colorHex(font?.color, colors);
  const foreground = ctx.formatColor ?? ownColor ?? table?.color;
  // En tema oscuro, el negro de siempre es el color automático: se invierte si la celda no trae fondo.
  if (foreground && !(ctx.dark && !background && foreground === '#000000')) node.style.color = foreground;
  else if (ctx.dark) node.style.color = contrast(background ?? '#161b22');
  else node.style.color = '#000000';

  const bold = font?.bold || table?.bold;
  node.style.fontWeight = bold ? '700' : '';
  node.style.fontStyle = font?.italic ? 'italic' : '';
  const underline = underlineStyle(font?.underline);
  if (underline || font?.strike) {
    node.style.textDecorationLine = [underline && 'underline', font?.strike && 'line-through'].filter(Boolean).join(' ');
    node.style.textDecorationStyle = typeof font?.underline === 'string' && font.underline.includes('double') ? 'double' : 'solid';
  } else {
    node.style.textDecorationLine = '';
    node.style.textDecorationStyle = '';
  }
  const name = fontFamily(font, theme, ctx.defaultFont.name);
  const size = font?.size ?? ctx.defaultFont.size;
  node.style.fontFamily = JSON.stringify(name) + ', sans-serif';
  node.style.fontSize = 'calc(' + size * 4 / 3 + 'px * var(--uvxls-zoom))';

  if (textNode) {
    if (font?.vertAlign === 'superscript' || font?.vertAlign === 'subscript') {
      textNode.style.verticalAlign = font.vertAlign === 'superscript' ? 'super' : 'sub';
      textNode.style.fontSize = '.75em';
    } else {
      textNode.style.verticalAlign = '';
      textNode.style.fontSize = '';
    }
    const rotation = alignment?.textRotation;
    if (rotation === 'vertical') {
      node.classList.add('uvxls-vertical');
    }
  }

  const explicit = alignment?.horizontal as string | undefined;
  const horizontal = !explicit || explicit === 'general'
    ? (ctx.valueKind === 'number' || ctx.valueKind === 'date' ? 'right'
      : ctx.valueKind === 'boolean' || ctx.valueKind === 'error' ? 'center' : 'left')
    : explicit;
  node.style.textAlign = horizontal === 'centerContinuous' ? 'center'
    : horizontal === 'fill' ? 'left' : horizontal === 'distributed' ? 'justify' : horizontal;
  const vertical = alignment?.vertical;
  node.style.alignContent = vertical === 'top' ? 'start' : vertical === 'middle' ? 'center' : 'end';
  node.classList.toggle('uvxls-wrapped', !!alignment?.wrapText);
  node.style.paddingInlineStart = alignment?.indent ? 'calc(' + (2 + alignment.indent * 9) + 'px * var(--uvxls-zoom))' : '';
  node.style.paddingInlineEnd = '';

  node.style.borderTop = ctx.joined?.top ? '' : cssBorder(border?.top, colors) || cssTableBorder(table?.border?.top);
  node.style.borderLeft = ctx.joined?.left ? '' : cssBorder(border?.left, colors) || cssTableBorder(table?.border?.left);
  node.style.borderBottom = ctx.joined?.bottom ? '' : cssBorder(border?.bottom, colors) || cssTableBorder(table?.border?.bottom);
  node.style.borderRight = ctx.joined?.right ? '' : cssBorder(border?.right, colors) || cssTableBorder(table?.border?.right);
}

export class Grid {
  readonly viewport = element('div', 'viewport');
  private canvas = element('div', 'canvas');
  private layer = element('div', 'grid-layer');
  private guide = element('div', 'guide');
  private sizeHint = element('div', 'size-hint');
  private drawingLayer = element('div', 'drawings');
  private renderedDrawings?: SheetDrawingItem[];
  private mountedDrawings: { index: number; item: SheetDrawingItem; wrap: HTMLElement; stage: HTMLElement; renderedW: number; renderedH: number }[] = [];
  private objectLayer = element('div', 'objects');
  private objects: SheetImage[] = [];
  private objectNodes = new Map<number, HTMLElement>();
  private selectedObject?: number;
  private layoutChanged = false;
  private selectionPaint = false;
  private textMeasure = document.createElement('canvas').getContext('2d');
  private rows = new Axis();
  private cols = new Axis();
  private projection?: number[];
  private rowCount = 100;
  private colCount = 26;
  private merges: Rect[] = [];
  private scale = 1;
  private dark = false;
  private themeInfo: ThemeInfo = { colors: [...defaultThemeColors] };
  private defaultFont: NormalFont = { name: 'Calibri', size: 11 };
  private tables: TableLike[] = [];
  private raf = 0;
  private gestureRaf = 0;
  private keys = '';
  private mounted = new Map<string, HTMLElement>();
  private mountedRows = new Map<number, HTMLElement>();
  private mountedHeaders = new Map<number, HTMLElement>();
  private mountedOverlays: HTMLElement[] = [];
  private headerGroup = element('div', 'grid-row');
  private pinned = new WeakMap<HTMLElement, { x: boolean; y: boolean; rail: HTMLElement }>();
  private pointer?: number;
  private drag?: Drag;
  private readonly events = new AbortController();
  private resize = new ResizeObserver(() => this.schedule());
  private editor?: { field: HTMLTextAreaElement; pos: Position; initial: string; multiline: boolean };
  active: Position = { row: 1, col: 1 };
  end: Position = { row: 1, col: 1 };
  selection: 'cells' | 'row' | 'column' | 'all' = 'cells';
  freezeRow = false;
  freezeCol = false;
  filters = false;
  filteredColumns = new Set<number>();
  private conditional: ConditionalFormatting;
  private sparklines: Sparklines;

  constructor(private book: Spreadsheet, private sheet: Worksheet, private actions: GridActions, private drawings?: EmbeddedDrawings) {
    this.conditional = new ConditionalFormatting(book);
    this.sparklines = new Sparklines(book);
    const { signal } = this.events;
    this.viewport.tabIndex = 0;
    this.viewport.setAttribute('role', 'grid');
    this.viewport.setAttribute('aria-label', 'Cuadrícula de la hoja');
    this.viewport.setAttribute('aria-multiselectable', 'true');
    this.viewport.append(this.canvas);
    this.canvas.append(this.layer, this.drawingLayer, this.objectLayer, this.guide, this.sizeHint);
    this.guide.hidden = this.sizeHint.hidden = true;
    this.viewport.addEventListener('scroll', () => this.schedule(), { signal });
    this.viewport.addEventListener('wheel', event => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      if (event.deltaY) this.actions.zoom(event.deltaY > 0 ? -10 : 10);
    }, { signal, passive: false });
    this.viewport.addEventListener('pointerdown', this.down, { signal });
    this.viewport.addEventListener('pointermove', this.move, { signal });
    this.viewport.addEventListener('pointerleave', () => { if (!this.drag) delete this.viewport.dataset.resizeCursor; }, { signal });
    window.addEventListener('pointerup', this.up, { signal });
    this.viewport.addEventListener('pointercancel', this.cancel, { signal });
    this.viewport.addEventListener('lostpointercapture', this.cancel, { signal });
    this.viewport.addEventListener('dblclick', this.double, { signal });
    this.viewport.addEventListener('contextmenu', this.menu, { signal });
    this.viewport.addEventListener('click', event => {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-filter]');
      if (target) this.actions.filter(Number(target.dataset.filter), target);
    }, { signal });
    this.resize.observe(this.viewport);
  }

  update(sheet: Worksheet, zoom: number, dark: boolean, projection?: number[], reset = false) {
    const changed = this.sheet.id !== sheet.id || reset;
    this.sheet = sheet;
    this.projection = projection;
    this.conditional.select(sheet);
    this.sparklines.select(sheet);
    if (changed) {
      this.closeEditor(false);
      this.active = { row: 1, col: 1 }; this.end = this.active; this.selection = 'cells';
      this.viewport.scrollTop = 0; this.viewport.scrollLeft = 0;
      this.rowCount = 100; this.colCount = 26;
      this.selectedObject = undefined;
    }
    this.scale = zoom / 100;
    this.dark = dark;
    this.themeInfo = workbookThemeInfo((this.book.book as unknown as { _themes: unknown })._themes);
    const { source } = this.book, normal = source?.normal;
    this.defaultFont = normalFont(this.themeInfo, sheet);
    this.defaultFont = { name: normal?.name ?? this.defaultFont.name, size: normal?.size ?? this.defaultFont.size };
    const tables = (sheet as unknown as { tables?: Record<string, TableLike | { model?: TableLike }> }).tables;
    this.tables = source?.sheets.get(sheet.id)?.tables
      ?? Object.values(tables ?? {}).map(item => (item as { model?: TableLike })?.model ?? item as TableLike).filter(Boolean);
    const showGridLines = !(sheet.views?.some(view => (view as { showGridLines?: boolean }).showGridLines === false) ||
      (sheet.properties as unknown as { showGridLines?: boolean })?.showGridLines === false);
    this.canvas.classList.toggle('uvxls-no-grid', !showGridLines);
    this.viewport.style.setProperty('--uvxls-zoom', String(this.scale));
    this.merges = this.book.merges(sheet);
    this.objects = this.book.images(sheet);
    this.rowCount = Math.min(MAX_ROW, Math.max(100, this.rowCount, sheet.rowCount + 20, this.active.row));
    this.colCount = Math.min(MAX_COL, Math.max(26, this.colCount, sheet.columnCount + 5, this.active.col));
    for (const object of this.objects) {
      this.rowCount = Math.min(MAX_ROW, Math.max(this.rowCount, object.row + Math.ceil(object.height / 8)));
      this.colCount = Math.min(MAX_COL, Math.max(this.colCount, object.col + Math.ceil(object.width / 12)));
    }
    for (const item of this.drawings?.forSheet(sheet) ?? []) {
      const extent = drawingGridExtent(item, sheet);
      this.rowCount = Math.min(MAX_ROW, Math.max(this.rowCount, extent.row));
      this.colCount = Math.min(MAX_COL, Math.max(this.colCount, extent.col));
    }
    this.geometry();
    this.renderDrawings();
    this.renderObjects();
    this.invalidate();
  }
  private physicalRow = (view: number) => this.projection?.[view - 1] ?? view;
  private visualRow(row: number) {
    if (!this.projection) return row;
    let low = 0, high = this.projection.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.projection[middle] < row) low = middle + 1;
      else high = middle;
    }
    return this.projection[low] === row ? low + 1 : 0;
  }
  private geometry() {
    const heights = new Map<number, number>();
    const rowData = (this.sheet as unknown as { _rows: Row[] })._rows;
    rowData.forEach(row => {
      if (row?.height) {
        const view = this.visualRow(row.number);
        if (view) heights.set(view, rowPixels(row.height)!);
      }
    });
    const widths = new Map<number, number>();
    this.sheet.columns?.forEach((col, index) => {
      if (col?.isCustomWidth && col.width !== undefined) widths.set(index + 1, columnPixels(col.width)!);
    });
    this.rows.configure(this.projection?.length ?? this.rowCount, defaultRowPixels(this.sheet), this.scale, heights);
    this.cols.configure(this.colCount, defaultColumnPixels(this.sheet), this.scale, widths);
    this.canvasSize();
    this.viewport.setAttribute('aria-rowcount', String(this.rows.count + 1));
    this.viewport.setAttribute('aria-colcount', String(this.cols.count + 1));
  }
  private canvasSize() {
    this.canvas.style.width = rowHeader + this.cols.start(this.colCount + 1) + 'px';
    this.canvas.style.height = colHeader + this.rows.start(this.rows.count + 1) + 'px';
  }

  get rect(): Rect {
    const range = rectangle(this.active, this.end);
    if (this.selection === 'row' || this.selection === 'all') {
      range.left = 1; range.right = Math.max(1, this.sheet.columnCount);
    }
    if (this.selection === 'column' || this.selection === 'all') {
      range.top = 1; range.bottom = Math.max(1, this.sheet.rowCount);
    }
    if (this.selection === 'cells' && range.top === range.bottom && range.left === range.right) {
      return this.merges.find(rect => contains(rect, range.top, range.left)) ?? range;
    }
    return range;
  }
  selectAll() { this.choose({ row: 1, col: 1 }, false, 'all'); }
  choose(pos: Position, extend = false, selection: Grid['selection'] = 'cells', reveal = false) {
    this.selectObject(undefined);
    const merged = selection === 'cells' && !extend ? this.merges.find(range => contains(range, pos.row, pos.col)) : undefined;
    if (merged) pos = { row: merged.top, col: merged.left };
    if (!extend) this.active = pos;
    this.end = pos;
    this.selection = selection;
    if (reveal) this.reveal(pos);
    this.repaintSelection();
    this.actions.selected();
  }
  step(rowStep: number, colStep: number, extend: boolean) {
    const start = extend ? this.end : this.active;
    const merged = !extend ? this.merges.find(range => contains(range, start.row, start.col)) : undefined;
    const edgeRow = (rowStep > 0 ? merged?.bottom : merged?.top) ?? start.row;
    const edgeCol = (colStep > 0 ? merged?.right : merged?.left) ?? start.col;
    const view = Math.max(1, this.visualRow(edgeRow));
    const next = {
      row: this.projection ? this.physicalRow(Math.max(1, Math.min(this.rows.count, view + rowStep))) : Math.max(1, Math.min(MAX_ROW, edgeRow + rowStep)),
      col: Math.max(1, Math.min(MAX_COL, edgeCol + colStep)),
    };
    this.choose(next, extend, 'cells', true);
  }
  reveal(pos: Position) {
    if (pos.row > this.rowCount || pos.col > this.colCount) {
      this.rowCount = Math.min(MAX_ROW, Math.max(this.rowCount, pos.row + 30));
      this.colCount = Math.min(MAX_COL, Math.max(this.colCount, pos.col + 8));
      this.geometry();
      this.invalidate();
    }
    const row = this.visualRow(pos.row);
    const { scrollLeft, scrollTop, clientWidth, clientHeight } = this.viewport;
    const x = this.cols.start(pos.col), y = this.rows.start(row);
    const insetX = this.freezeCol ? this.cols.size(1) : 0;
    const insetY = this.freezeRow ? this.rows.size(1) : 0;
    if (!(this.freezeCol && pos.col === 1)) {
      if (x < scrollLeft + insetX) this.viewport.scrollLeft = x - insetX;
      else if (rowHeader + x + this.cols.size(pos.col) > scrollLeft + clientWidth) {
        this.viewport.scrollLeft = rowHeader + x + this.cols.size(pos.col) - clientWidth;
      }
    }
    if (row && !(this.freezeRow && row === 1)) {
      if (y < scrollTop + insetY) this.viewport.scrollTop = y - insetY;
      else if (colHeader + y + this.rows.size(row) > scrollTop + clientHeight) {
        this.viewport.scrollTop = colHeader + y + this.rows.size(row) - clientHeight;
      }
    }
    this.schedule();
  }
  private schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); });
  }
  invalidate() { this.keys = ''; this.schedule(); }
  private repaintSelection() { this.selectionPaint = true; this.schedule(); }
  /**
   * Cabeceras y paneles fijos: los ancla el navegador (`sticky`) dentro de un carril que llega al final
   * de la hoja. Recolocarlos al recibir `scroll` llega un fotograma tarde y se ven temblar.
   */
  private pin(node: HTMLElement, x: boolean, y: boolean) {
    const now = this.pinned.get(node);
    if (now ? now.x === x && now.y === y : !x && !y) return;
    const { left, top } = now ? now.rail.style : node.style;
    const place = [left, top, node.style.width, node.style.height].map(parseFloat) as [number, number, number, number];
    node.classList.toggle('uvxls-pin-x', x);
    node.classList.toggle('uvxls-pin-y', y);
    if (now) { now.rail.replaceWith(node); this.pinned.delete(node); }
    if (x || y) {
      const rail = element('div', 'rail');
      node.replaceWith(rail);
      rail.append(node);
      this.pinned.set(node, { x, y, rail });
    }
    this.layout(node, ...place);
  }
  /** Lo que ocupa el sitio del nodo entre sus hermanos: su carril, si está anclado. */
  private slot(node: HTMLElement) { return this.pinned.get(node)?.rail ?? node; }
  private layout(node: HTMLElement, x: number, y: number, w: number, h: number) {
    const pin = this.pinned.get(node);
    node.style.left = pin && !pin.x ? '' : x + 'px'; node.style.top = pin && !pin.y ? '' : y + 'px';
    node.style.width = w + 'px'; node.style.height = h + 'px';
    if (!pin) return;
    const rail = pin.rail.style;
    rail.left = x + 'px'; rail.top = y + 'px';
    if (pin.x) rail.right = '0'; else rail.width = w + 'px';
    if (pin.y) rail.bottom = '0'; else rail.height = h + 'px';
  }
  private paint() {
    const { scrollTop, scrollLeft, clientWidth, clientHeight } = this.viewport;
    const horizontal = this.cols.bounds(scrollLeft, Math.max(0, clientWidth - rowHeader));
    const vertical = this.rows.bounds(scrollTop, Math.max(0, clientHeight - colHeader));
    const keys = [horizontal.start, horizontal.end, vertical.start, vertical.end].join(':');
    const relayout = this.layoutChanged;
    const recolor = this.selectionPaint;
    this.layoutChanged = false;
    this.selectionPaint = false;
    if (this.keys === keys && !relayout && !recolor) return;
    if (!this.keys) {
      this.mounted.clear();
      this.mountedRows.clear();
      this.mountedHeaders.clear();
      const corner = button('Seleccionar todo (Ctrl+A)');
      corner.classList.add('uvxls-header', 'uvxls-corner');
      corner.textContent = '';
      corner.dataset.corner = 'true';
      this.layout(corner, 0, 0, rowHeader, colHeader);
      this.pin(corner, true, true);
      this.headerGroup.setAttribute('role', 'row');
      this.headerGroup.setAttribute('aria-rowindex', '1');
      this.headerGroup.replaceChildren(this.slot(corner));
      this.layer.replaceChildren(this.headerGroup);
    }
    this.keys = keys;
    for (const overlay of this.mountedOverlays) overlay.remove();
    this.mountedOverlays = [];
    const columns = this.indices(horizontal, this.freezeCol);
    const rows = this.indices(vertical, this.freezeRow);
    const fragment = document.createDocumentFragment(), rect = this.rect;
    const fillDrag = this.drag?.kind === 'fill' ? this.drag.end : undefined;
    const extended = fillDrag ? {
      ...rect, bottom: Math.max(rect.bottom, fillDrag.row), right: Math.max(rect.right, fillDrag.col),
    } : rect;
    const decorateSelection = (node: HTMLElement, row: number, col: number) => {
      const selected = this.isSelected(rect, row, col);
      node.setAttribute('aria-selected', String(selected));
      node.classList.toggle('uvxls-selected', selected);
      node.classList.toggle('uvxls-fill-preview', !!fillDrag && contains(extended, row, col) && !selected);
      node.classList.toggle('uvxls-active', row === this.active.row && col === this.active.col);
    };
    const mergeCells = new Map<string, Rect>();
    for (const merge of this.merges) {
      if (!rows.some(view => this.physicalRow(view) >= merge.top && this.physicalRow(view) <= merge.bottom) ||
        !columns.some(col => col >= merge.left && col <= merge.right)) continue;
      for (const view of rows) for (const col of columns) {
        const row = this.physicalRow(view);
        if (contains(merge, row, col)) mergeCells.set(row + ':' + col, merge);
      }
    }
    const visibleMerges = new Set<Rect>();
    const mounted = new Map<string, HTMLElement>();
    const mountedRows = new Map<number, HTMLElement>();
    for (const view of rows) {
      const row = this.physicalRow(view);
      let group = this.mountedRows.get(row);
      if (!group) {
        group = element('div', 'grid-row');
        group.setAttribute('role', 'row');
        group.setAttribute('aria-rowindex', String(view + 1));
        const header = element('div', 'header uvxls-row-header', String(row));
        header.setAttribute('role', 'rowheader');
        header.dataset.row = String(row);
        header.classList.toggle('uvxls-header-selected', this.selection === 'all' || this.selection === 'column' || (row >= rect.top && row <= rect.bottom));
        this.layout(header, 0, colHeader + this.rows.start(view), rowHeader, this.rows.size(view));
        this.pin(header, true, this.freezeRow && view === 1);
        const grip = element('span', 'grip-row');
        grip.dataset.resize = 'row'; grip.dataset.index = String(row);
        header.append(grip);
        group.append(this.slot(header));
        fragment.append(group);
      }
      mountedRows.set(row, group);
      const heading = group.querySelector<HTMLElement>('.uvxls-row-header');
      if (relayout && heading) {
        this.layout(heading, 0, colHeader + this.rows.start(view), rowHeader, this.rows.size(view));
      }
      if (recolor) heading?.classList.toggle('uvxls-header-selected',
        this.selection === 'all' || this.selection === 'column' || (row >= rect.top && row <= rect.bottom));
      let sibling = group.firstElementChild?.nextElementSibling ?? null;
      for (const col of columns) {
        const merge = mergeCells.get(row + ':' + col);
        if (merge && visibleMerges.has(merge)) continue;
        if (merge) visibleMerges.add(merge);
        const firstView = merge ? this.visualRow(merge.top) || view : view;
        const lastView = merge ? this.visualRow(merge.bottom) || Math.max(...rows.filter(r => this.physicalRow(r) <= merge.bottom)) : view;
        const modelRow = merge?.top ?? row, modelCol = merge?.left ?? col;
        const key = modelRow + ':' + modelCol;
        const existing = !merge ? this.mounted.get(key) : undefined;
        if (existing) {
          if (relayout) this.layout(existing, rowHeader + this.cols.start(col), colHeader + this.rows.start(view), this.cols.size(col), this.rows.size(view));
          if (recolor) decorateSelection(existing, modelRow, modelCol);
          mounted.set(key, existing);
          sibling = this.slot(existing).nextElementSibling;
          continue;
        }
        const node = element('div', 'cell');
        node.setAttribute('role', 'gridcell');
        node.setAttribute('aria-colindex', String(modelCol + 1));
        node.dataset.cell = address({ row: modelRow, col: modelCol });
        decorateSelection(node, modelRow, modelCol);
        const x = this.cols.start(modelCol), y = this.rows.start(firstView);
        const w = this.cols.start((merge?.right ?? col) + 1) - x, h = this.rows.start(lastView + 1) - y;
        this.layout(node, rowHeader + x, colHeader + y, w, h);
        this.pin(node, this.freezeCol && modelCol === 1, this.freezeRow && firstView === 1);
        const cell = this.sheet.findCell(modelRow, modelCol);
        const value = this.book.value(this.sheet, modelRow, modelCol);
        const formatted = formatCellValue(value, cell?.numFmt, { date1904: !!this.book.book.properties.date1904 });
        const tableModel = tableForCell(this.tables, modelRow, modelCol);
        const table = tableModel ? tableStyleForCell(tableModel, modelRow, modelCol, this.themeInfo.colors, this.book.source?.styles) : undefined;
        const kind = valueKind(value);
        if (kind === 'number' || kind === 'date') node.classList.add('uvxls-numeric');
        const textNode = element('span', 'text');
        node.append(textNode);
        // El borde entre dos celdas es una sola línea: la traza la celda que lo pide más grueso y, a igualdad, la primera.
        const edge = (side: Side) => this.edgeWidth(modelRow, modelCol, side), below = merge?.bottom ?? modelRow, beside = merge?.right ?? modelCol;
        const above = modelRow > 1 && firstView > 1 ? this.edgeWidth(modelRow - 1, modelCol, 'bottom') : 0;
        const before = modelCol > 1 ? this.edgeWidth(modelRow, modelCol - 1, 'right') : 0;
        const joined = {
          left: before > 0 && before >= edge('left'), top: above > 0 && above >= edge('top'),
          right: this.edgeWidth(modelRow, beside + 1, 'left') > edge('right'), bottom: this.edgeWidth(below + 1, modelCol, 'top') > edge('bottom'),
        };
        applyStyle(node, cell, {
          theme: this.themeInfo, defaultFont: this.defaultFont, dark: this.dark,
          table, formatColor: formatted.color, valueKind: kind, joined,
        }, textNode);
        const editing = !!this.editor && this.editor.pos.row === modelRow && this.editor.pos.col === modelCol;
        this.renderCellContent(node, textNode, cell, value, formatted.text, editing);
        this.adjustCellContent(node, textNode, cell, value, kind, modelRow, modelCol, w, editing);
        if (!editing) this.turnText(node, textNode, cell, w / this.scale, h / this.scale);
        if (formatted.fill && !editing && textNode.textContent === formatted.text) this.renderFill(textNode, formatted.fill);
        const effect = this.conditional.get(modelRow, modelCol);
        if (effect) applyConditionalStyle(node, effect);
        const sparkline = this.sparklines.get(modelRow, modelCol);
        if (sparkline) applySparkline(node, sparkline, { width: w / this.scale, height: h / this.scale });
        if (!merge) mounted.set(key, node);
        else this.mountedOverlays.push(this.slot(node));
        group.insertBefore(this.slot(node), sibling);
      }
    }
    for (const [key, node] of this.mounted) if (!mounted.has(key)) this.slot(node).remove();
    for (const [row, group] of this.mountedRows) if (!mountedRows.has(row)) group.remove();
    const mountedHeaders = new Map<number, HTMLElement>();
    let headerSibling = this.headerGroup.firstElementChild?.nextElementSibling ?? null;
    for (const col of columns) {
      let header = this.mountedHeaders.get(col);
      if (header) headerSibling = this.slot(header).nextElementSibling;
      else {
        header = element('div', 'header uvxls-col-header', letters(col));
        header.setAttribute('role', 'columnheader');
        header.dataset.col = String(col);
        header.classList.toggle('uvxls-header-selected', this.selection === 'all' || this.selection === 'row' || (col >= rect.left && col <= rect.right));
        this.layout(header, rowHeader + this.cols.start(col), 0, this.cols.size(col), colHeader);
        this.pin(header, this.freezeCol && col === 1, true);
        const grip = element('span', 'grip-col');
        grip.dataset.resize = 'col'; grip.dataset.index = String(col);
        header.append(grip);
        this.headerGroup.insertBefore(this.slot(header), headerSibling);
      }
      if (relayout) this.layout(header, rowHeader + this.cols.start(col), 0, this.cols.size(col), colHeader);
      if (recolor) header.classList.toggle('uvxls-header-selected',
        this.selection === 'all' || this.selection === 'row' || (col >= rect.left && col <= rect.right));
      mountedHeaders.set(col, header);
      if (this.filters && this.visualRow(1) && rows.includes(this.visualRow(1))) {
        const filter = button('Filtrar columna ' + letters(col), 'filter');
        filter.classList.add('uvxls-filter-trigger');
        filter.dataset.filter = String(col);
        filter.setAttribute('aria-pressed', String(this.filteredColumns.has(col)));
        this.layout(filter, rowHeader + this.cols.start(col + 1) - 25, colHeader + 1, 23, Math.min(22, this.rows.size(1) - 2));
        this.pin(filter, this.freezeCol && col === 1, this.freezeRow);
        fragment.append(this.slot(filter));
        this.mountedOverlays.push(this.slot(filter));
      }
    }
    for (const [col, header] of this.mountedHeaders) if (!mountedHeaders.has(col)) this.slot(header).remove();
    const bottom = this.visualRow(rect.bottom);
    if (this.selection === 'cells' && bottom && rows.includes(bottom) && columns.includes(rect.right)) {
      const handle = element('span', 'fill-handle');
      handle.title = 'Arrastra para rellenar';
      this.layout(handle, rowHeader + this.cols.start(rect.right + 1) - 8, colHeader + this.rows.start(bottom + 1) - 8, 8, 8);
      this.pin(handle, this.freezeCol && rect.right === 1, this.freezeRow && bottom === 1);
      fragment.append(this.slot(handle));
      this.mountedOverlays.push(this.slot(handle));
    }
    this.layer.append(fragment);
    this.mounted = mounted;
    this.mountedRows = mountedRows;
    this.mountedHeaders = mountedHeaders;
    if (relayout) {
      this.positionDrawings();
      this.positionObjects();
    }
    this.positionEditor();
  }
  private indices(bounds: { start: number; end: number }, frozen: boolean) {
    const result: number[] = [];
    if (frozen && bounds.start > 1) result.push(1);
    for (let i = bounds.start; i <= bounds.end; i++) result.push(i);
    return result;
  }

  private isSelected(rect: Rect, row: number, col: number) {
    if (this.selection === 'all') return true;
    if (this.selection === 'row') return row >= rect.top && row <= rect.bottom;
    if (this.selection === 'column') return col >= rect.left && col <= rect.right;
    return contains(rect, row, col);
  }
  private drawingMetrics(): GridMetrics {
    const colBase = defaultColumnPixels(this.sheet) * this.scale;
    const rowBase = defaultRowPixels(this.sheet) * this.scale;
    const colStart = (col: number) => col <= this.cols.count + 1
      ? this.cols.start(col)
      : this.cols.start(this.cols.count + 1) + (col - this.cols.count - 1) * colBase;
    const rowStart = (row: number) => {
      if (!this.projection) {
        return row <= this.rows.count + 1
          ? this.rows.start(row)
          : this.rows.start(this.rows.count + 1) + (row - this.rows.count - 1) * rowBase;
      }
      let low = 0, high = this.projection.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (this.projection[mid] < row) low = mid + 1;
        else high = mid;
      }
      return this.rows.start(low + 1);
    };
    return {
      colStart,
      rowStart,
      rowVisible: row => !!this.visualRow(row),
      scale: this.scale,
      filtered: !!this.projection,
    };
  }
  private renderDrawings() {
    const items = this.drawings?.forSheet(this.sheet) ?? [];
    if (!items.length) {
      if (this.mountedDrawings.length || this.renderedDrawings) {
        this.drawingLayer.replaceChildren();
        this.mountedDrawings = [];
        this.renderedDrawings = undefined;
      }
      return;
    }
    const metrics = this.drawingMetrics();
    const boxes = items.map(item => computeDrawingBox(item, metrics));
    const reusable = this.renderedDrawings === items && this.mountedDrawings.every(entry => {
      const box = boxes[entry.index];
      if (!box.visible) return true;
      const logicalW = box.w / this.scale, logicalH = box.h / this.scale;
      return Math.abs(logicalW - entry.renderedW) <= 0.5 && Math.abs(logicalH - entry.renderedH) <= 0.5;
    });
    if (reusable) {
      this.positionDrawings(metrics);
      return;
    }
    const fragment = document.createDocumentFragment();
    const next: typeof this.mountedDrawings = [];
    items.forEach((item, index) => {
      const box = boxes[index];
      const logicalW = box.w / this.scale, logicalH = box.h / this.scale;
      const content = this.drawings!.renderItem(item, logicalW, logicalH, this.book, this.sheet);
      if (!content) return;
      const wrap = element('div', 'drawing-item');
      wrap.dataset.drawingKind = item.kind;
      wrap.dataset.drawingOrder = String(item.order);
      const stage = element('div', 'drawing-stage');
      stage.style.width = Math.max(1, logicalW) + 'px';
      stage.style.height = Math.max(1, logicalH) + 'px';
      stage.append(content);
      wrap.append(stage);
      fragment.append(wrap);
      next.push({ index, item, wrap, stage, renderedW: logicalW, renderedH: logicalH });
    });
    this.drawingLayer.replaceChildren(fragment);
    this.renderedDrawings = items;
    this.mountedDrawings = next;
    this.positionDrawings(metrics);
  }
  private positionDrawings(metrics = this.drawingMetrics()) {
    for (const entry of this.mountedDrawings) {
      const box = computeDrawingBox(entry.item, metrics);
      entry.wrap.hidden = !box.visible;
      if (!box.visible) continue;
      this.layout(entry.wrap, rowHeader + box.x, colHeader + box.y, box.w, box.h);
      const sx = entry.renderedW > 0 ? box.w / entry.renderedW : this.scale;
      const sy = entry.renderedH > 0 ? box.h / entry.renderedH : this.scale;
      entry.stage.style.transform = Math.abs(sx - 1) < 1e-4 && Math.abs(sy - 1) < 1e-4 ? '' : 'scale(' + sx + ', ' + sy + ')';
    }
  }
  private renderObjects() {
    const nodes = new Map<number, HTMLElement>();
    for (const object of this.objects) {
      const { id, dataUrl } = object;
      let node = this.objectNodes.get(id);
      if (node?.querySelector('img')?.src !== dataUrl) {
        node?.remove();
        node = undefined;
      }
      if (!node) {
        node = element('div', 'object');
        node.dataset.objectId = String(id);
        const image = element('img', 'object-image');
        image.draggable = false;
        image.decoding = 'async';
        image.src = dataUrl;
        const tools = element('div', 'object-tools');
        const download = button('Descargar PNG', 'export');
        download.addEventListener('click', () => {
          const current = this.objects.find(item => item.id === id);
          if (current) this.actions.objectDownload(current);
        });
        const remove = button('Eliminar objeto', 'close');
        remove.addEventListener('click', () => { this.focus(); this.actions.objectChanged(id); });
        const resize = button('Redimensionar objeto');
        resize.textContent = '';
        resize.classList.add('uvxls-object-resize');
        tools.append(download, remove);
        node.append(image, tools, resize);
        this.objectLayer.append(node);
      }
      node.querySelector('img')!.alt = object.title || 'Imagen incrustada';
      nodes.set(id, node);
    }
    for (const [id, node] of this.objectNodes) if (!nodes.has(id)) node.remove();
    this.objectNodes = nodes;
    this.selectObject(this.selectedObject !== undefined && nodes.has(this.selectedObject) ? this.selectedObject : undefined);
    this.positionObjects();
  }
  private positionObjects() {
    for (const object of this.objects) {
      const node = this.objectNodes.get(object.id)!;
      const view = this.visualRow(object.row);
      node.hidden = !view;
      if (!view) continue;
      this.layout(node, rowHeader + this.cols.start(object.col) + object.offsetX * this.scale,
        colHeader + this.rows.start(view) + object.offsetY * this.scale, object.width * this.scale, object.height * this.scale);
    }
  }
  private selectObject(id: number | undefined) {
    this.selectedObject = id;
    for (const [key, node] of this.objectNodes) node.classList.toggle('uvxls-object-selected', key === id);
  }
  showObject(id: number, focus = true) {
    const object = this.objects.find(item => item.id === id);
    if (!object) return;
    this.selectObject(id);
    this.reveal(object);
    const node = this.objectNodes.get(id);
    if (node && !node.hidden) {
      const x = node.offsetLeft, y = node.offsetTop;
      const { scrollLeft, scrollTop, clientWidth, clientHeight } = this.viewport;
      if (x + Math.min(node.offsetWidth, clientWidth - rowHeader) > scrollLeft + clientWidth) {
        this.viewport.scrollLeft = Math.max(0, x - rowHeader - (this.freezeCol ? this.cols.size(1) : 0) - 8);
      }
      if (y + Math.min(node.offsetHeight, clientHeight - colHeader) > scrollTop + clientHeight) {
        this.viewport.scrollTop = Math.max(0, y - colHeader - (this.freezeRow ? this.rows.size(1) : 0) - 8);
      }
    }
    if (focus) this.focus();
  }
  revealSelection() {
    if (this.selectedObject === undefined) this.reveal(this.active);
    else this.showObject(this.selectedObject, false);
  }
  deleteSelectedObject() {
    if (this.selectedObject === undefined) return false;
    const id = this.selectedObject;
    this.selectObject(undefined);
    this.actions.objectChanged(id);
    return true;
  }
  private startObject(event: PointerEvent, node: HTMLElement) {
    const id = Number(node.dataset.objectId), object = this.objects.find(item => item.id === id);
    if (!object) return;
    const { row, col, offsetX, offsetY, width, height } = object;
    const start = { row, col, offsetX, offsetY, width, height };
    event.preventDefault(); event.stopPropagation();
    this.closeEditor(true);
    this.focus();
    this.selectObject(id);
    const mode = (event.target as HTMLElement).closest('.uvxls-object-resize') ? 'size' : 'move';
    const { scrollLeft, scrollTop } = this.viewport;
    this.drag = {
      kind: 'object', id, mode, node, start, next: start, moved: false,
      x: event.clientX, y: event.clientY, originX: event.clientX + scrollLeft, originY: event.clientY + scrollTop,
      left: this.cols.start(col) + offsetX * this.scale, top: this.rows.start(this.visualRow(row)) + offsetY * this.scale,
    };
    this.pointer = event.pointerId;
  }
  private moveObject(drag: ObjectDrag) {
    const { scrollLeft, scrollTop } = this.viewport;
    const dx = drag.x + scrollLeft - drag.originX, dy = drag.y + scrollTop - drag.originY;
    if (drag.mode === 'size') {
      const width = Math.max(40, Math.min(4096, drag.start.width + dx / this.scale));
      const height = Math.max(28, Math.min(4096, drag.start.height + dy / this.scale));
      drag.next = { ...drag.start, width, height };
      this.layout(drag.node, rowHeader + drag.left, colHeader + drag.top, width * this.scale, height * this.scale);
    } else {
      const x = Math.max(0, Math.min(this.cols.start(this.cols.count + 1) - 1, drag.left + dx));
      const y = Math.max(0, Math.min(this.rows.start(this.rows.count + 1) - 1, drag.top + dy));
      const col = this.cols.at(x), view = this.rows.at(y);
      drag.next = {
        ...drag.start, col, row: this.physicalRow(view),
        offsetX: (x - this.cols.start(col)) / this.scale, offsetY: (y - this.rows.start(view)) / this.scale,
      };
      this.layout(drag.node, rowHeader + x, colHeader + y, drag.start.width * this.scale, drag.start.height * this.scale);
    }
  }
  private point(x: number, y: number): Position {
    const rect = this.viewport.getBoundingClientRect();
    const localX = x - rect.left - rowHeader;
    const localY = y - rect.top - colHeader;
    const col = this.freezeCol && localX < this.cols.size(1) ? 1 : this.cols.at(localX + this.viewport.scrollLeft);
    const row = this.freezeRow && localY < this.rows.size(1) ? 1 : this.rows.at(localY + this.viewport.scrollTop);
    return { row: Math.max(1, this.physicalRow(row)), col: Math.max(1, col) };
  }
  private grip(target: HTMLElement, x: number, y: number): Grip | undefined {
    if (target.closest('.uvxls-fill-handle, [data-filter], .uvxls-object, textarea')) return;
    const header = target.closest<HTMLElement>('.uvxls-col-header, .uvxls-row-header');
    const cell = target.closest<HTMLElement>('[data-cell]');
    const node = header ?? cell;
    if (!node) return;
    const bbox = node.getBoundingClientRect();
    const pos = cell ? fromAddress(cell.dataset.cell!) : undefined;
    const merge = pos ? this.merges.find(rect => contains(rect, pos.row, pos.col)) : undefined;
    const col = Number(header?.dataset.col) || (merge?.right ?? pos?.col ?? 0);
    const row = Number(header?.dataset.row) || (merge?.bottom ?? pos?.row ?? 0);
    const onRight = Math.abs(bbox.right - x) <= 4, onBottom = Math.abs(bbox.bottom - y) <= 4;
    if (col && onRight && (!row || !onBottom || bbox.right - x <= bbox.bottom - y)) return { axis: 'col', index: col };
    if (row && onBottom) return { axis: 'row', index: row };
    if (col > 1 && header && Math.abs(x - bbox.left) <= 4) return { axis: 'col', index: col - 1 };
    if (row > 1 && header && Math.abs(y - bbox.top) <= 4) {
      const previous = this.visualRow(row) - 1;
      if (previous > 0) return { axis: 'row', index: this.physicalRow(previous) };
    }
  }
  private axisResize(drag: Extract<Drag, { kind: 'resize' }>, delta: number) {
    const row = drag.axis === 'row';
    const axis = row ? this.rows : this.cols;
    axis.preview(row ? this.visualRow(drag.index) : drag.index, delta);
    this.canvasSize();
    this.layoutChanged = true;
    this.schedule();
  }
  private down = (event: PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const target = event.target as HTMLElement;
    if (!target.closest('.uvxls-canvas') || target.closest('[data-filter], textarea')) return;
    const floating = target.closest<HTMLElement>('.uvxls-object');
    if (floating) {
      if (!target.closest('button') || target.closest('.uvxls-object-resize')) this.startObject(event, floating);
      return;
    }
    const grip = this.grip(target, event.clientX, event.clientY);
    const row = target.closest<HTMLElement>('[data-row]'), col = target.closest<HTMLElement>('[data-col]');
    const point = this.point(event.clientX, event.clientY);
    event.preventDefault();
    this.closeEditor(true);
    this.focus();
    this.selectObject(undefined);
    if (grip) {
      event.stopPropagation();
      const { axis, index } = grip;
      const origin = axis === 'row' ? event.clientY : event.clientX;
      const size = axis === 'row' ? this.rows.size(this.visualRow(index)) : this.cols.size(index);
      this.drag = { kind: 'resize', axis, index, origin, size, next: size };
      this.viewport.dataset.resizeCursor = axis;
      this.drawGuide();
    } else if (target.closest('[data-corner]')) { this.selectAll(); return; }
    else if (row) { this.choose({ row: Number(row.dataset.row), col: 1 }, event.shiftKey, 'row'); return; }
    else if (col) { this.choose({ row: 1, col: Number(col.dataset.col) }, event.shiftKey, 'column'); return; }
    else if (target.closest('.uvxls-fill-handle')) {
      this.drag = { kind: 'fill', x: event.clientX, y: event.clientY, end: point };
    } else {
      this.choose(point, event.shiftKey);
      this.drag = { kind: 'select', x: event.clientX, y: event.clientY, end: point };
    }
    this.pointer = event.pointerId;
  };
  private move = (event: PointerEvent) => {
    if (!this.drag) {
      const grip = this.grip(event.target as HTMLElement, event.clientX, event.clientY);
      if (grip) this.viewport.dataset.resizeCursor = grip.axis;
      else delete this.viewport.dataset.resizeCursor;
      return;
    }
    if (this.pointer !== event.pointerId) return;
    const drag = this.drag;
    if (drag.kind === 'resize') {
      const p = drag.axis === 'row' ? event.clientY : event.clientX;
      const delta = p - drag.origin;
      if (drag.next === drag.size && Math.abs(delta) < 2) return;
      if (!this.viewport.hasPointerCapture(event.pointerId)) this.viewport.setPointerCapture(event.pointerId);
      const next = Math.max((drag.axis === 'row' ? 12 : 28) * this.scale,
        Math.min((drag.axis === 'row' ? 540 : 850) * this.scale, drag.size + delta));
      if (drag.next !== next) this.axisResize(drag, next - drag.size);
      drag.next = next;
      this.drawGuide();
    } else {
      if (drag.kind === 'object' && !drag.moved && Math.abs(event.clientX - drag.x) < 2 && Math.abs(event.clientY - drag.y) < 2) return;
      if (!this.viewport.hasPointerCapture(event.pointerId)) this.viewport.setPointerCapture(event.pointerId);
      drag.x = event.clientX; drag.y = event.clientY;
      if (drag.kind === 'object') { drag.moved = true; this.moveObject(drag); }
      else this.updateDrag();
      if (!this.gestureRaf) this.autoScroll();
    }
  };
  private updateDrag() {
    const drag = this.drag;
    if (!drag || drag.kind === 'resize' || drag.kind === 'object') return;
    const position = this.point(drag.x, drag.y);
    if (drag.kind === 'fill') {
      const rect = this.rect;
      const vertical = position.row - rect.bottom;
      const horizontal = position.col - rect.right;
      drag.end = vertical >= horizontal ? { row: Math.max(rect.bottom, position.row), col: rect.right }
        : { row: rect.bottom, col: Math.max(rect.right, position.col) };
      this.repaintSelection();
    } else if (position.row !== this.end.row || position.col !== this.end.col) {
      this.choose(position, true);
    }
  }
  private autoScroll = () => {
    this.gestureRaf = 0;
    const drag = this.drag;
    if (!drag || drag.kind === 'resize') return;
    const bounds = this.viewport.getBoundingClientRect();
    const motion = (p: number, low: number, high: number) => p < low + 18 ? Math.max(-55, (p - low - 18) / 2)
      : p > high - 18 ? Math.min(55, (p - high + 18) / 2) : 0;
    const dx = motion(drag.x, bounds.left + rowHeader, bounds.right);
    const dy = motion(drag.y, bounds.top + colHeader, bounds.bottom);
    if (dx || dy) {
      this.viewport.scrollLeft += dx; this.viewport.scrollTop += dy;
      if (drag.kind === 'object') this.moveObject(drag);
      else this.updateDrag();
      this.gestureRaf = requestAnimationFrame(this.autoScroll);
    }
  };
  private up = (event: PointerEvent) => {
    if (this.pointer !== event.pointerId || !this.drag) return;
    const drag = this.drag;
    const rect = this.rect;
    this.cancel();
    if (drag.kind === 'resize' && Math.abs(drag.next - drag.size) > 1) {
      this.actions.resized(drag.axis, [{ index: drag.index, pixels: drag.next / this.scale }]);
    } else if (drag.kind === 'object' && drag.moved) {
      this.actions.objectChanged(drag.id, drag.next);
    } else if (drag.kind === 'fill' && (drag.end.row > rect.bottom || drag.end.col > rect.right)) {
      this.actions.fill(rect, drag.end);
    }
  };
  private cancel = () => {
    const pointer = this.pointer;
    const drag = this.drag;
    this.pointer = undefined;
    this.drag = undefined;
    this.guide.hidden = this.sizeHint.hidden = true;
    delete this.viewport.dataset.resizeCursor;
    if (pointer !== undefined && this.viewport.hasPointerCapture(pointer)) this.viewport.releasePointerCapture(pointer);
    cancelAnimationFrame(this.gestureRaf);
    this.gestureRaf = 0;
    if (drag?.kind === 'resize' && drag.next !== drag.size) this.axisResize(drag, 0);
    else if (drag?.kind === 'object' && drag.moved) this.positionObjects();
    else if (drag?.kind === 'fill') this.repaintSelection();
  };
  private drawGuide() {
    const drag = this.drag;
    if (drag?.kind !== 'resize') return;
    this.guide.hidden = false;
    this.sizeHint.hidden = false;
    const view = drag.axis === 'row' ? this.visualRow(drag.index) : drag.index;
    const offset = (drag.axis === 'row' ? this.rows : this.cols).start(view) + drag.next;
    const { scrollLeft, scrollTop, clientWidth, clientHeight } = this.viewport;
    const row = drag.axis === 'row';
    const x = row ? scrollLeft : rowHeader + offset + (this.freezeCol && view === 1 ? scrollLeft : 0);
    const y = row ? colHeader + offset + (this.freezeRow && view === 1 ? scrollTop : 0) : scrollTop;
    this.guide.dataset.axis = drag.axis;
    this.layout(this.guide, x, y, row ? clientWidth : 1, row ? 1 : clientHeight);
    this.sizeHint.textContent = (row ? 'Alto: ' : 'Ancho: ') + Math.round(drag.next / this.scale) + ' px';
    this.sizeHint.style.left = Math.min(x + 9, scrollLeft + clientWidth - 104) + 'px';
    this.sizeHint.style.top = Math.min(y + (row ? 7 : colHeader + 7), scrollTop + clientHeight - 29) + 'px';
  }
  private double = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    const grip = this.grip(target, event.clientX, event.clientY);
    if (grip) {
      event.preventDefault(); event.stopPropagation();
      this.autoFit(grip.axis, grip.index);
    } else if (target.closest('.uvxls-cell')) { this.choose(this.point(event.clientX, event.clientY)); this.openEditor(); }
  };
  private applyRunFont(span: HTMLElement, font: Partial<Font>) {
    const colors = this.themeInfo.colors;
    const color = colorHex(font.color, colors);
    if (color) span.style.color = color;
    if (font.bold !== undefined) span.style.fontWeight = font.bold ? '700' : '';
    if (font.italic !== undefined) span.style.fontStyle = font.italic ? 'italic' : '';
    if (font.underline !== undefined || font.strike !== undefined) {
      const underline = font.underline !== undefined && underlineStyle(font.underline);
      span.style.textDecorationLine = [underline && 'underline', font.strike && 'line-through'].filter(Boolean).join(' ');
      span.style.textDecorationStyle = typeof font.underline === 'string' && font.underline.includes('double') ? 'double' : 'solid';
    }
    if (font.name || font.scheme) {
      span.style.fontFamily = JSON.stringify(fontFamily(font, this.themeInfo, this.defaultFont.name)) + ', sans-serif';
    }
    if (font.size) span.style.fontSize = 'calc(' + font.size * 4 / 3 + 'px * var(--uvxls-zoom))';
    if (font.vertAlign === 'superscript' || font.vertAlign === 'subscript') {
      span.style.verticalAlign = font.vertAlign === 'superscript' ? 'super' : 'sub';
      span.style.fontSize = '.75em';
    }
  }
  private renderCellContent(node: HTMLElement, textNode: HTMLElement, cell: Cell | undefined, value: Scalar, formatted: string, editing: boolean) {
    textNode.replaceChildren();
    if (!editing) {
      const raw = cell?.value as unknown;
      if (raw && typeof raw === 'object' && !(raw instanceof Date) && 'richText' in raw) {
        const runs = (raw as { richText?: { text?: string; font?: Partial<Font> }[] }).richText;
        if (Array.isArray(runs) && runs.length) {
          for (const run of runs) {
            const span = document.createElement('span');
            span.textContent = run.text ?? '';
            if (run.font) this.applyRunFont(span, run.font);
            textNode.append(span);
          }
          return;
        }
      }
    }
    // Sin ajuste de texto, Excel no parte la línea aunque el valor traiga saltos.
    textNode.textContent = cell?.alignment?.wrapText ? formatted : formatted.replace(/\r?\n/g, '');
  }
  /** Texto girado: Excel lo coloca por la caja que ocupa ya girado y, si la celda lleva bordes, inclina también la celda. */
  private turnText(node: HTMLElement, textNode: HTMLElement, cell: Cell | undefined, width: number, height: number) {
    const alignment = cell?.alignment, degrees = alignment?.textRotation, context = this.textMeasure;
    if (typeof degrees !== 'number' || !degrees || !context || !textNode.textContent) return;
    const angle = degrees * Math.PI / 180, sin = Math.abs(Math.sin(angle)), cos = Math.cos(angle);
    const zoom = (value: number) => 'calc(' + value.toFixed(2) + 'px * var(--uvxls-zoom))';
    const lineHeight = this.textFont(context, cell) * 1.2;
    let textWidth = Math.max(...textNode.textContent.split('\n').map(line => context.measureText(line).width)) + 1, textHeight = lineHeight;
    if (alignment?.wrapText && textWidth > height / Math.max(sin, 0.2)) {
      const available = Math.max(lineHeight, height / Math.max(sin, 0.2) - 4);
      textHeight = Math.min(Math.ceil(textWidth / available), 12) * lineHeight;
      textWidth = available;
      textNode.style.width = zoom(textWidth);
    }
    const boxW = textWidth * cos + textHeight * sin, boxH = textWidth * sin + textHeight * cos;
    const horizontal = node.style.textAlign, vertical = node.style.alignContent;
    let x = horizontal === 'right' ? width - 2 - boxW / 2 : horizontal === 'center' ? width / 2 : 2 + boxW / 2;
    const y = vertical === 'start' ? 1 + boxH / 2 : vertical === 'center' ? height / 2 : height - 1 - boxH / 2;
    const { border } = cell ?? {};
    if (Math.abs(degrees) < 90 && (border?.left?.style || border?.right?.style || border?.top?.style || border?.bottom?.style)) {
      const slant = document.createElement('span');
      slant.className = 'uvxls-slant';
      slant.setAttribute('aria-hidden', 'true');
      for (const property of ['backgroundColor', 'backgroundImage', 'backgroundSize', 'backgroundRepeat', 'backgroundPosition',
        'borderTop', 'borderRight', 'borderBottom', 'borderLeft'] as const) slant.style[property] = node.style[property];
      slant.style.transformOrigin = '0 100%';
      slant.style.transform = 'skewX(' + -(Math.sign(degrees) * 90 - degrees) + 'deg)';
      node.classList.add('uvxls-slanted');
      node.prepend(slant);
      if (horizontal === 'left') x = Math.max(width / 2, 2 + boxW / 2 - (height - y) / Math.tan(angle));
      x += (height - y) / Math.tan(angle);
    }
    textNode.classList.add('uvxls-turned');
    textNode.style.left = zoom(x);
    textNode.style.top = zoom(y);
    textNode.style.transform = 'translate(-50%, -50%) rotate(' + -degrees + 'deg)';
  }
  /** Grosor del borde de una celda, propio o de su tabla; 0 si no tiene. */
  private edgeWidth(row: number, col: number, side: Side) {
    const own = this.sheet.findCell(row, col)?.border?.[side]?.style;
    if (own) return borderMetrics(own).width;
    const table = tableForCell(this.tables, row, col);
    const style = table && tableStyleForCell(table, row, col, this.themeInfo.colors, this.book.source?.styles)?.border?.[side]?.style;
    return style ? borderMetrics(style).width : 0;
  }
  /** Formato contable: símbolo a la izquierda, cifra a la derecha y el carácter de relleno en medio. */
  private renderFill(textNode: HTMLElement, { before, char, after }: NonNullable<FormattedValue['fill']>) {
    const part = (text: string, className = '') => {
      const span = document.createElement('span');
      span.textContent = text;
      if (className) span.className = className;
      return span;
    };
    textNode.classList.add('uvxls-filled');
    textNode.replaceChildren(part(before), part(char === ' ' ? ' ' : char.repeat(200), 'uvxls-fill'), part(after));
  }
  private cellEmpty(row: number, col: number) {
    if (row < 1 || col < 1 || row > MAX_ROW || col > MAX_COL) return false;
    if (this.merges.some(rect => contains(rect, row, col))) return false;
    const value = this.book.value(this.sheet, row, col);
    return value === null || value === undefined || value === '';
  }
  private adjustCellContent(node: HTMLElement, textNode: HTMLElement, cell: Cell | undefined, value: Scalar, kind: ValueKind,
    row: number, col: number, widthPx: number, editing: boolean) {
    const context = this.textMeasure;
    if (!context || editing) return;
    const alignment = cell?.alignment;
    const wrap = !!alignment?.wrapText;
    const rect = this.merges.find(range => contains(range, row, col));
    const left = rect?.left ?? col, right = rect?.right ?? col;
    const padding = 4 + (alignment?.indent ?? 0) * 9;
    const contentWidth = Math.max(0, widthPx / this.scale - padding);
    const displayed = textNode.textContent ?? '';
    if (!displayed) return;
    const measure = (text: string) => {
      this.textFont(context, cell);
      return context.measureText(text).width;
    };
    const textWidth = measure(displayed);
    if (alignment?.shrinkToFit && !wrap && textWidth > contentWidth + 0.5) {
      const ratio = Math.max(0.1, contentWidth / Math.max(1, textWidth));
      const size = (cell?.font?.size ?? this.defaultFont.size) * 4 / 3;
      textNode.style.fontSize = 'calc(' + size * ratio + 'px * var(--uvxls-zoom))';
      return;
    }
    if (kind === 'number' || kind === 'date') {
      if (textWidth <= contentWidth + 0.5) return;
      if (kind === 'number' && /^general$/i.test(cell?.numFmt ?? 'General')) {
        // Con formato General, Excel recorta decimales antes de rendirse a las almohadillas.
        for (let digits = 10; digits > 0; digits--) {
          const shorter = formatCellValue(Number(Number(value).toPrecision(digits)), 'General').text;
          if (measure(shorter) <= contentWidth + 0.5) { textNode.textContent = shorter; return; }
        }
      }
      const hashWidth = Math.max(1, measure('#'));
      textNode.textContent = '#'.repeat(Math.max(4, Math.floor(contentWidth / hashWidth)));
      return;
    }
    if (kind !== 'text' || wrap || textWidth <= contentWidth + 0.5 || alignment?.textRotation) return;
    const horizontal = alignment?.horizontal as string | undefined;
    const direction: 'left' | 'right' | 'center' = !horizontal || horizontal === 'general' ? 'left'
      : horizontal === 'right' ? 'right' : horizontal === 'center' || horizontal === 'centerContinuous' ? 'center' : 'left';
    const columnWidth = (index: number) => (this.cols.start(index + 1) - this.cols.start(index)) / this.scale;
    let free = 0;
    if (direction !== 'left') {
      for (let index = left - 1; index >= 1 && this.cellEmpty(row, index); index--) free += columnWidth(index);
    }
    if (direction !== 'right') {
      for (let index = right + 1; index <= this.colCount && this.cellEmpty(row, index); index++) free += columnWidth(index);
    }
    const extended = contentWidth + free;
    if (extended <= contentWidth + 0.5) return;
    const visible = Math.min(textWidth, extended);
    node.classList.add('uvxls-overflow');
    textNode.style.width = 'calc(' + visible + 'px * var(--uvxls-zoom))';
    textNode.style.overflow = 'hidden';
    textNode.style.textOverflow = 'clip';
    const shift = direction === 'right' ? Math.max(0, visible - contentWidth)
      : direction === 'center' ? Math.max(0, (visible - contentWidth) / 2) : 0;
    if (shift) {
      textNode.style.position = 'relative';
      textNode.style.left = 'calc(' + (-shift) + 'px * var(--uvxls-zoom))';
    }
  }
  private textFont(context: CanvasRenderingContext2D, cell?: Cell) {
    const font = cell?.font;
    const size = (font?.size ?? this.defaultFont.size) * 4 / 3;
    const name = fontFamily(font, this.themeInfo, this.defaultFont.name);
    context.font = (font?.italic ? 'italic ' : '') + (font?.bold ? 'bold ' : '') + size + 'px ' +
      JSON.stringify(name) + ', "Carlito", "Liberation Sans", "DejaVu Sans", sans-serif';
    return size;
  }
  private rowTextHeight(context: CanvasRenderingContext2D, cell: Cell | undefined, row: number, col: number, text: string, wrap: boolean) {
    const fontSize = this.textFont(context, cell);
    const merge = this.merges.find(rect => contains(rect, row, col));
    const width = (this.cols.start((merge?.right ?? col) + 1) - this.cols.start(col)) / this.scale;
    const available = Math.max(12, width - 5 - (cell?.alignment?.indent ?? 0) * 9);
    let lines = 0;
    for (const paragraph of text.split(/\r?\n/)) {
      lines++;
      if (!wrap || context.measureText(paragraph).width <= available) continue;
      let line = 0;
      for (const word of paragraph.match(/\S+|\s+/gu) ?? []) {
        const width = context.measureText(word).width;
        if (width <= available && line + width > available) { lines++; line = 0; }
        if (width > available) {
          for (const ch of word) {
            const charWidth = context.measureText(ch).width;
            if (line && line + charWidth > available) { lines++; line = 0; }
            line += charWidth;
          }
        } else line += width;
      }
    }
    return Math.min(540, Math.ceil(lines * fontSize * 1.2 + 5));
  }
  fittedRow(row: number, multiline?: { col: number; text: string }) {
    const context = this.textMeasure;
    let pixels = defaultRowPixels(this.sheet);
    if (!context) return pixels;
    this.sheet.findRow(row)?.eachCell(cell => {
      const col = Number(cell.col);
      if (cell.master !== cell || col === multiline?.col) return;
      const value = this.book.display(this.sheet, row, col);
      pixels = Math.max(pixels, this.rowTextHeight(context, cell, row, col, value, !!cell.alignment?.wrapText));
    });
    if (multiline) pixels = Math.max(pixels, this.rowTextHeight(context,
      this.sheet.findCell(row, multiline.col), row, multiline.col, multiline.text, true));
    return pixels;
  }
  autoFit(axis: AxisName, index: number) {
    const range = this.rect;
    const first = axis === 'row' ? range.top : range.left, last = axis === 'row' ? range.bottom : range.right;
    const grouped = (this.selection === 'cells' || this.selection === (axis === 'row' ? 'row' : 'column')) &&
      index >= first && index <= last;
    const start = grouped ? first : index, end = grouped ? last : index;
    if (axis === 'row') {
      const sizes: { index: number; pixels: number }[] = [];
      for (let row = start; row <= end; row++) {
        const pixels = this.fittedRow(row);
        const existing = rowPixels(this.sheet.findRow(row)?.height) ?? defaultRowPixels(this.sheet);
        if (Math.abs(existing - pixels) > 0.01) sizes.push({ index: row, pixels });
      }
      if (sizes.length) this.actions.resized(axis, sizes);
      return;
    }
    const context = this.textMeasure;
    if (!context) return;
    const widths = Array.from({ length: end - start + 1 }, () => 55);
    const measure = (cell: Cell, row: number, col: number) => {
      if (col < start || col > end || cell.master !== cell || widths[col - start] >= 650) return;
      const merge = this.merges.find(rect => contains(rect, row, col));
      if (merge && merge.right > merge.left) return;
      const text = this.book.display(this.sheet, row, col);
      if (!text) return;
      this.textFont(context, cell);
      for (const line of text.split(/\r?\n/)) {
        widths[col - start] = Math.max(widths[col - start], context.measureText(line).width + 20 + (cell.alignment?.indent ?? 0) * 8);
      }
    };
    this.sheet.eachRow(row => {
      if (start === end) {
        const cell = row.findCell(index);
        if (cell) measure(cell, row.number, index);
      } else row.eachCell((cell, col) => measure(cell, row.number, col));
    });
    this.actions.resized(axis, widths.map((width, i) => ({ index: start + i, pixels: Math.min(650, Math.ceil(width)) })));
  }
  private menu = (event: MouseEvent) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('.uvxls-cell, .uvxls-row-header, .uvxls-col-header');
    if (!target) return;
    event.preventDefault();
    const point = this.point(event.clientX, event.clientY);
    if (target.dataset.row && !(this.selection === 'row' && this.isSelected(this.rect, point.row, point.col))) {
      this.choose({ row: Number(target.dataset.row), col: this.active.col }, false, 'row');
    } else if (target.dataset.col && !(this.selection === 'column' && this.isSelected(this.rect, point.row, point.col))) {
      this.choose({ row: this.active.row, col: Number(target.dataset.col) }, false, 'column');
    }
    else if (!this.isSelected(this.rect, point.row, point.col)) this.choose(point);
    const pos = target.dataset.row ? { row: Number(target.dataset.row), col: this.active.col }
      : target.dataset.col ? { row: this.active.row, col: Number(target.dataset.col) } : point;
    this.actions.context(pos, event.clientX, event.clientY);
  };
  focus() { this.viewport.focus({ preventScroll: true }); }
  openEditor(seed?: string) {
    this.closeEditor(true);
    const pos = this.active;
    this.reveal(pos);
    const initial = this.book.input(this.sheet, pos.row, pos.col);
    const input = textArea('Editar ' + address(pos), initial);
    const original = input.value;
    if (seed !== undefined) input.value = seed;
    input.classList.add('uvxls-cell-editor');
    this.editor = { field: input, pos, initial: original, multiline: false };
    input.addEventListener('blur', () => { if (this.editor?.field === input) this.closeEditor(true); });
    input.addEventListener('keydown', event => {
      if (event.isComposing || !['Enter', 'Tab', 'Escape'].includes(event.key)) return;
      event.stopPropagation(); event.preventDefault();
      if (event.altKey && event.key === 'Enter') {
        input.setRangeText('\n', input.selectionStart, input.selectionEnd, 'end');
        if (this.editor) this.editor.multiline = true;
        this.positionEditor();
        return;
      }
      this.closeEditor(event.key !== 'Escape');
      if (event.key === 'Enter' || event.key === 'Tab') {
        const delta = event.shiftKey ? -1 : 1;
        this.step(event.key === 'Enter' ? delta : 0, event.key === 'Tab' ? delta : 0, false);
      }
      this.focus();
    });
    this.canvas.append(input);
    this.positionEditor();
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  }
  private positionEditor() {
    if (!this.editor) return;
    const { field: input, pos } = this.editor;
    const view = this.visualRow(pos.row), merge = this.merges.find(range => contains(range, pos.row, pos.col));
    const width = this.cols.start((merge?.right ?? pos.col) + 1) - this.cols.start(pos.col);
    const height = this.editor.multiline ? this.fittedRow(pos.row, { col: pos.col, text: input.value }) * this.scale : 0;
    this.layout(input, rowHeader + this.cols.start(pos.col), colHeader + this.rows.start(view), Math.max(width, 90), Math.max(height, this.rows.size(view)));
    this.pin(input, this.freezeCol && pos.col === 1, this.freezeRow && view === 1);
  }
  closeEditor(commit: boolean) {
    const editor = this.editor;
    if (!editor) return;
    this.editor = undefined;
    const { field: input, pos, initial } = editor;
    this.slot(input).remove();
    if (commit && input.value !== initial) this.actions.edited(pos, input.value, editor.multiline);
  }
  destroy() {
    this.closeEditor(false);
    this.events.abort();
    this.cancel();
    this.resize.disconnect();
    cancelAnimationFrame(this.raf);
    this.drawings?.dispose();
    this.viewport.remove();
  }
}
