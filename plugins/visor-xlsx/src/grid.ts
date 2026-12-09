import type { Border, Cell, Color, Row, Worksheet } from 'exceljs';
import { address, contains, fromAddress, letters, MAX_COL, MAX_ROW, rectangle } from './contract.ts';
import type { Position, Rect } from './contract.ts';
import { button, element, textArea } from './dom.ts';
import { displayValue } from './workbook.ts';
import type { Spreadsheet } from './workbook.ts';
import { columnPixels, defaultColumnPixels, defaultRowPixels, rowPixels } from './objects.ts';
import type { ObjectFrame, SheetImage } from './objects.ts';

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

const themeColors = ['FFFFFF', '000000', 'EEECE1', '1F497D', '4F81BD', 'C0504D', '9BBB59', '8064A2', '4BACC6', 'F79646', '0000FF', '800080'];
const indexedColors = ['000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF',
  '000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF','800000','008000','000080','808000','800080','008080',
  'C0C0C0','808080','9999FF','993366','FFFFCC','CCFFFF','660066','FF8080','0066CC','CCCCFF','000080','FF00FF','FFFF00','00FFFF',
  '800080','800000','008080','0000FF','00CCFF','CCFFFF','CCFFCC','FFFF99','99CCFF','FF99CC','CC99FF','FFCC99','3366FF','33CCCC',
  '99CC00','FFCC00','FF9900','FF6600','666699','969696','003366','339966','003300','333300','993300','993366','333399','333333'];
function rgb(value: Partial<Color> | undefined, theme = themeColors): string | undefined {
  const descriptor = value as (Partial<Color> & { indexed?: number; tint?: number }) | undefined;
  if (!descriptor) return;
  const raw = descriptor.argb?.slice(-6) ?? theme[descriptor.theme ?? -1] ?? indexedColors[descriptor.indexed ?? -1];
  if (!raw || !/^[0-9a-f]{6}$/i.test(raw)) return;
  const tint = descriptor.tint ?? 0;
  if (!tint) return '#' + raw;
  return '#' + [0, 2, 4].map(pos => {
    const n = parseInt(raw.slice(pos, pos + 2), 16);
    return Math.max(0, Math.min(255, Math.round(tint < 0 ? n * (1 + tint) : n + (255 - n) * tint))).toString(16).padStart(2, '0');
  }).join('');
}
function luminance(color: string) {
  return [0, 2, 4].reduce((sum, index, i) => {
    const n = parseInt(color.slice(1 + index, 3 + index), 16) / 255;
    const value = n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    return sum + value * [0.2126, 0.7152, 0.0722][i];
  }, 0);
}
function contrast(background: string, foreground?: string) {
  const base = luminance(background);
  if (foreground) {
    const text = luminance(foreground);
    if ((Math.max(base, text) + 0.05) / (Math.min(base, text) + 0.05) >= 4.5) return foreground;
  }
  return base > 0.179 ? '#000000' : '#FFFFFF';
}
function cssBorder(border: Partial<Border> | undefined, theme: string[]) {
  if (!border?.style) return '';
  const stroke = /dash/i.test(border.style) ? 'dashed' : border.style === 'dotted' ? 'dotted' : border.style === 'double' ? 'double' : 'solid';
  const width = border.style === 'double' || border.style === 'thick' ? 3 : /medium/i.test(border.style) ? 2 : 1;
  return width + 'px ' + stroke + ' ' + (rgb(border.color, theme) ?? 'var(--uvxls-text)');
}
function workbookTheme(model: unknown): string[] {
  const xml = Object.values((model ?? {}) as Record<string, unknown>).find(value => typeof value === 'string');
  if (typeof xml !== 'string' || typeof DOMParser === 'undefined') return themeColors;
  const nodes = new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagNameNS('*', 'clrScheme')[0];
  return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4',
    'accent5', 'accent6', 'hlink', 'folHlink'].map((name, i) => {
    const color = nodes?.getElementsByTagNameNS('*', name)[0]?.firstElementChild;
    return color?.getAttribute('lastClr') ?? color?.getAttribute('val') ?? themeColors[i];
  });
}
function applyStyle(node: HTMLElement, cell: Cell | undefined, theme: string[], dark: boolean) {
  if (!cell) return;
  const { font, alignment, fill, border } = cell;
  const background = fill?.type === 'pattern' && fill.pattern !== 'none' ? rgb(fill.fgColor ?? fill.bgColor, theme)
    : fill?.type === 'gradient' ? rgb(fill.stops[0]?.color, theme) : undefined;
  const foreground = rgb(font?.color, theme);
  if (background) {
    node.style.backgroundColor = background;
    node.style.color = contrast(background, foreground);
  } else if (foreground) {
    node.style.color = contrast(dark ? '#161b22' : '#ffffff', foreground);
  }
  if (font?.bold) node.style.fontWeight = '700';
  if (font?.italic) node.style.fontStyle = 'italic';
  if (font?.underline || font?.strike) node.style.textDecorationLine = [font.underline && 'underline', font.strike && 'line-through'].filter(Boolean).join(' ');
  if (font?.size) node.style.fontSize = 'calc(' + font.size * 4 / 3 + 'px * var(--uvxls-zoom))';
  if (font?.name) node.style.fontFamily = JSON.stringify(font.name) + ', sans-serif';
  if (alignment?.horizontal) node.style.textAlign = alignment.horizontal === 'centerContinuous' ? 'center' : alignment.horizontal;
  if (alignment?.vertical) node.style.alignContent = alignment.vertical === 'top' ? 'start' : alignment.vertical === 'bottom' ? 'end' : 'center';
  if (alignment?.wrapText) node.classList.add('uvxls-wrapped');
  if (alignment?.indent) node.style.paddingInlineStart = 7 + alignment.indent * 8 + 'px';
  if (border) {
    node.style.borderTop = cssBorder(border.top, theme);
    node.style.borderLeft = cssBorder(border.left, theme);
    node.style.borderBottom = cssBorder(border.bottom, theme);
    node.style.borderRight = cssBorder(border.right, theme);
  }
}

export class Grid {
  readonly viewport = element('div', 'viewport');
  private canvas = element('div', 'canvas');
  private layer = element('div', 'grid-layer');
  private guide = element('div', 'guide');
  private sizeHint = element('div', 'size-hint');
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
  private theme = themeColors;
  private raf = 0;
  private gestureRaf = 0;
  private keys = '';
  private mounted = new Map<string, HTMLElement>();
  private mountedRows = new Map<number, HTMLElement>();
  private mountedHeaders = new Map<number, HTMLElement>();
  private mountedOverlays: HTMLElement[] = [];
  private headerGroup = element('div', 'grid-row');
  private pinned = new Map<HTMLElement, { x: boolean; y: boolean }>();
  private scrollX = 0;
  private scrollY = 0;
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

  constructor(private book: Spreadsheet, private sheet: Worksheet, private actions: GridActions) {
    const { signal } = this.events;
    this.viewport.tabIndex = 0;
    this.viewport.setAttribute('role', 'grid');
    this.viewport.setAttribute('aria-label', 'Cuadrícula de la hoja');
    this.viewport.setAttribute('aria-multiselectable', 'true');
    this.viewport.append(this.canvas);
    this.canvas.append(this.layer, this.objectLayer, this.guide, this.sizeHint);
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
    if (changed) {
      this.closeEditor(false);
      this.active = { row: 1, col: 1 }; this.end = this.active; this.selection = 'cells';
      this.viewport.scrollTop = 0; this.viewport.scrollLeft = 0;
      this.rowCount = 100; this.colCount = 26;
      this.selectedObject = undefined;
    }
    this.scale = zoom / 100;
    this.dark = dark;
    this.theme = workbookTheme((this.book.book as unknown as { _themes: unknown })._themes);
    this.viewport.style.setProperty('--uvxls-zoom', String(this.scale));
    this.merges = this.book.merges(sheet);
    this.objects = this.book.images(sheet);
    this.rowCount = Math.min(MAX_ROW, Math.max(100, this.rowCount, sheet.rowCount + 20, this.active.row));
    this.colCount = Math.min(MAX_COL, Math.max(26, this.colCount, sheet.columnCount + 5, this.active.col));
    for (const object of this.objects) {
      this.rowCount = Math.min(MAX_ROW, Math.max(this.rowCount, object.row + Math.ceil(object.height / 8)));
      this.colCount = Math.min(MAX_COL, Math.max(this.colCount, object.col + Math.ceil(object.width / 12)));
    }
    this.geometry();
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
  private pin(node: HTMLElement, x: boolean, y: boolean) {
    node.classList.toggle('uvxls-pin-x', x);
    node.classList.toggle('uvxls-pin-y', y);
    if (x || y) {
      this.pinned.set(node, { x, y });
      this.translatePin(node, x, y);
    } else if (this.pinned.delete(node)) node.style.translate = '';
  }
  private translatePin(node: HTMLElement, x: boolean, y: boolean) {
    node.style.translate = (x ? this.scrollX : 0) + 'px ' + (y ? this.scrollY : 0) + 'px';
  }
  private layout(node: HTMLElement, x: number, y: number, w: number, h: number) {
    node.style.left = x + 'px'; node.style.top = y + 'px';
    node.style.width = w + 'px'; node.style.height = h + 'px';
  }
  private paint() {
    const { scrollTop, scrollLeft, clientWidth, clientHeight } = this.viewport;
    const changedX = scrollLeft !== this.scrollX, changedY = scrollTop !== this.scrollY;
    this.scrollX = scrollLeft; this.scrollY = scrollTop;
    for (const [node, { x, y }] of this.pinned) {
      if (!node.isConnected) this.pinned.delete(node);
      else if ((x && changedX) || (y && changedY)) this.translatePin(node, x, y);
    }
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
      this.headerGroup.replaceChildren(corner);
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
        group.append(header);
        fragment.append(group);
      }
      mountedRows.set(row, group);
      if (relayout && group.firstElementChild instanceof HTMLElement) {
        this.layout(group.firstElementChild, 0, colHeader + this.rows.start(view), rowHeader, this.rows.size(view));
      }
      if (recolor) group.firstElementChild?.classList.toggle('uvxls-header-selected',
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
          sibling = existing.nextElementSibling;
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
        if (typeof value === 'number' || value instanceof Date || typeof value === 'boolean') node.classList.add('uvxls-numeric');
        node.textContent = displayValue(value, cell?.numFmt);
        applyStyle(node, cell, this.theme, this.dark);
        if (!merge) mounted.set(key, node);
        else this.mountedOverlays.push(node);
        group.insertBefore(node, sibling);
      }
    }
    for (const [key, node] of this.mounted) if (!mounted.has(key)) node.remove();
    for (const [row, group] of this.mountedRows) if (!mountedRows.has(row)) group.remove();
    const mountedHeaders = new Map<number, HTMLElement>();
    let headerSibling = this.headerGroup.firstElementChild?.nextElementSibling ?? null;
    for (const col of columns) {
      let header = this.mountedHeaders.get(col);
      if (header) headerSibling = header.nextElementSibling;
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
        this.headerGroup.insertBefore(header, headerSibling);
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
        fragment.append(filter);
        this.mountedOverlays.push(filter);
      }
    }
    for (const [col, header] of this.mountedHeaders) if (!mountedHeaders.has(col)) header.remove();
    const bottom = this.visualRow(rect.bottom);
    if (this.selection === 'cells' && bottom && rows.includes(bottom) && columns.includes(rect.right)) {
      const handle = element('span', 'fill-handle');
      handle.title = 'Arrastra para rellenar';
      this.layout(handle, rowHeader + this.cols.start(rect.right + 1) - 8, colHeader + this.rows.start(bottom + 1) - 8, 8, 8);
      this.pin(handle, this.freezeCol && rect.right === 1, this.freezeRow && bottom === 1);
      fragment.append(handle);
      this.mountedOverlays.push(handle);
    }
    this.layer.append(fragment);
    this.mounted = mounted;
    this.mountedRows = mountedRows;
    this.mountedHeaders = mountedHeaders;
    if (relayout) this.positionObjects();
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
  private textFont(context: CanvasRenderingContext2D, cell?: Cell) {
    const font = cell?.font;
    const size = font?.size ? font.size * 4 / 3 : 13;
    context.font = (font?.italic ? 'italic ' : '') + (font?.bold ? 'bold ' : '') + size + 'px ' +
      (font?.name ? JSON.stringify(font.name) + ', "Carlito", "Liberation Sans", "DejaVu Sans"' : '"Segoe UI Variable", "Segoe UI", system-ui, "Noto Sans", Cantarell, "Liberation Sans", "DejaVu Sans"') + ', sans-serif';
    return size;
  }
  private rowTextHeight(context: CanvasRenderingContext2D, cell: Cell | undefined, row: number, col: number, text: string, wrap: boolean) {
    const fontSize = this.textFont(context, cell);
    const merge = this.merges.find(rect => contains(rect, row, col));
    const width = (this.cols.start((merge?.right ?? col) + 1) - this.cols.start(col)) / this.scale;
    const available = Math.max(12, width - 15 - (cell?.alignment?.indent ?? 0) * 8);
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
    input.remove();
    if (commit && input.value !== initial) this.actions.edited(pos, input.value, editor.multiline);
  }
  destroy() {
    this.closeEditor(false);
    this.events.abort();
    this.cancel();
    this.resize.disconnect();
    cancelAnimationFrame(this.raf);
    this.viewport.remove();
  }
}
