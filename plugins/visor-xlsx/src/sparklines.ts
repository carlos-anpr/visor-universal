import type { Worksheet } from 'exceljs';
import { MAX_COL, MAX_ROW, fromAddress } from './contract.ts';
import { dateSerial } from './formula-engine.ts';
import type { Scalar } from './formula-engine.ts';
import { INDEXED_COLORS, childrenLocal, colorFromNode } from './xml.ts';
import type { XmlNode } from './xml.ts';
import type { Spreadsheet } from './workbook.ts';

export type SparklineType = 'linea' | 'columna' | 'ganancia';

export interface SparklineOptions {
  tipo: SparklineType;
  markers: boolean;
  high: boolean;
  low: boolean;
  first: boolean;
  last: boolean;
  negative: boolean;
  axis: boolean;
  displayEmptyCellsAs: 'gap' | 'zero' | 'span';
  colorSeries: string;
  colorNegative: string;
  colorAxis: string;
  colorMarkers: string;
  colorFirst: string;
  colorLast: string;
  colorHigh: string;
  colorLow: string;
  min?: number;
  max?: number;
  lineWeight: number;
}

export interface SparklineCell {
  svg: string;
  /** Lo redibuja con el tamaño real de la celda, en píxeles sin ampliar. */
  dibujar?: (width: number, height: number) => string;
  fila: number;
  columna: number;
  tipo: SparklineType;
  origen: string;
  valores: (number | null)[];
}

interface Entry {
  row: number;
  col: number;
  group: Group;
  values: (number | null)[];
  source: string;
}

interface Group {
  options: SparklineOptions;
  minAxisType: string;
  maxAxisType: string;
  manualMin?: number;
  manualMax?: number;
  entries: Entry[];
}

const lowerName = (name: string) => name.toLocaleLowerCase('es');
const flag = (value: string | undefined, fallback = false) =>
  value === undefined ? fallback : /^(1|true|on)$/i.test(value);
const finite = (value: string | undefined) => {
  if (value === undefined || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

function parseAddressList(text: string): { row: number; col: number }[] {
  const result: { row: number; col: number }[] = [];
  for (const token of text.trim().split(/\s+/)) {
    if (!token) continue;
    const [first] = token.split(':');
    const position = fromAddress(first.replace(/\$/g, ''));
    if (position) result.push(position);
  }
  return result;
}

function parseSourceRange(reference: string, defaultSheet: string): { sheet: string; top: number; left: number; bottom: number; right: number } | undefined {
  const clean = reference.trim().replace(/^=/, '');
  if (!clean) return undefined;
  const bang = clean.lastIndexOf('!');
  let sheet = defaultSheet;
  let range = clean;
  if (bang >= 0) {
    sheet = clean.slice(0, bang).replace(/^'(.*)'$/s, '$1').replaceAll("''", "'");
    range = clean.slice(bang + 1);
  }
  const [first, last] = range.split(':');
  const a = fromAddress(first.replace(/\$/g, ''));
  const b = last ? fromAddress(last.replace(/\$/g, '')) : a;
  if (!a || !b) return undefined;
  return {
    sheet, top: Math.min(a.row, b.row), left: Math.min(a.col, b.col),
    bottom: Math.min(MAX_ROW, Math.max(a.row, b.row)), right: Math.min(MAX_COL, Math.max(a.col, b.col)),
  };
}

function readValues(book: Spreadsheet, fallbackSheet: Worksheet, reference: string): (number | null)[] {
  const range = parseSourceRange(reference, fallbackSheet.name);
  if (!range) return [];
  const sheet = book.book.worksheets.find(item => lowerName(item.name) === lowerName(range.sheet));
  if (!sheet) return [];
  const values: (number | null)[] = [];
  for (let row = range.top; row <= range.bottom; row++) {
    for (let col = range.left; col <= range.right; col++) {
      const value: Scalar = book.value(sheet, row, col);
      if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
      else if (value instanceof Date && Number.isFinite(dateSerial(value))) values.push(dateSerial(value));
      else values.push(null);
    }
  }
  return values;
}

function parseGroup(node: XmlNode, book: Spreadsheet, sheet: Worksheet): Group | undefined {
  const attrs = node.attrs;
  const rawType = (attrs.type ?? 'line').toLowerCase();
  const tipo: SparklineType = rawType === 'column' ? 'columna' : rawType === 'stacked' || rawType === 'winloss' ? 'ganancia' : 'linea';
  const theme = book.source?.theme, indexed = book.source?.indexed ?? INDEXED_COLORS;
  const color = (local: string, fallback: string) => colorFromNode(childrenLocal(node, local)[0], theme, indexed) ?? fallback;
  const series = color('colorSeries', '#376092');
  const options: SparklineOptions = {
    tipo,
    markers: flag(attrs.markers),
    high: flag(attrs.high),
    low: flag(attrs.low),
    first: flag(attrs.first),
    last: flag(attrs.last),
    negative: flag(attrs.negative),
    axis: flag(attrs.axis),
    displayEmptyCellsAs: attrs.displayEmptyCellsAs === 'zero' ? 'zero' : attrs.displayEmptyCellsAs === 'span' ? 'span' : 'gap',
    colorSeries: series,
    colorNegative: color('colorNegative', '#d00000'),
    colorAxis: color('colorAxis', '#000000'),
    colorMarkers: color('colorMarkers', series),
    colorFirst: color('colorFirst', series),
    colorLast: color('colorLast', series),
    colorHigh: color('colorHigh', series),
    colorLow: color('colorLow', series),
    lineWeight: finite(attrs.lineWeight) ?? 1.2,
  };
  const group: Group = {
    options,
    minAxisType: attrs.minAxisType ?? 'individual',
    maxAxisType: attrs.maxAxisType ?? 'individual',
    manualMin: finite(attrs.manualMin),
    manualMax: finite(attrs.manualMax),
    entries: [],
  };
  for (const list of childrenLocal(node, 'sparklines')) {
    for (const spark of childrenLocal(list, 'sparkline')) {
      const reference = childrenLocal(spark, 'f')[0]?.text.trim() ?? '';
      const sqref = childrenLocal(spark, 'sqref')[0]?.text.trim() ?? '';
      if (!reference || !sqref) continue;
      const positions = parseAddressList(sqref);
      for (const position of positions) {
        group.entries.push({ row: position.row, col: position.col, group, values: readValues(book, sheet, reference), source: reference });
      }
    }
  }
  return group.entries.length ? group : undefined;
}

function boundsOf(values: (number | null)[], type: SparklineType, group?: Group): { min: number; max: number } {
  const numeric: number[] = [];
  for (const value of values) if (value !== null && Number.isFinite(value)) numeric.push(type === 'ganancia' ? Math.sign(value) : value);
  let min = numeric.length ? Math.min(...numeric) : 0;
  let max = numeric.length ? Math.max(...numeric) : 0;
  if (type === 'ganancia') { min = -1; max = 1; }
  if (min === max) { min -= 1; max += 1; }
  if (group) {
    const manualMin = group.minAxisType === 'custom' ? group.manualMin : undefined;
    const manualMax = group.maxAxisType === 'custom' ? group.manualMax : undefined;
    if (group.minAxisType === 'group' || group.maxAxisType === 'group') {
      let groupMin = Infinity, groupMax = -Infinity;
      for (const entry of group.entries) {
        for (const value of entry.values) {
          if (value === null || !Number.isFinite(value)) continue;
          const scaled = type === 'ganancia' ? Math.sign(value) : value;
          groupMin = Math.min(groupMin, scaled);
          groupMax = Math.max(groupMax, scaled);
        }
      }
      if (Number.isFinite(groupMin) && Number.isFinite(groupMax)) {
        if (group.minAxisType === 'group') min = groupMin;
        if (group.maxAxisType === 'group') max = groupMax;
      }
    }
    if (manualMin !== undefined) min = manualMin;
    if (manualMax !== undefined) max = manualMax;
    if (min === max) { min -= 1; max += 1; }
  }
  return { min, max };
}

export function sparklineSvg(values: (number | null)[], partial: Partial<SparklineOptions> & { groupBounds?: Group } = {}, size = { width: 100, height: 20 }): string {
  const groupBounds = partial.groupBounds;
  const options: SparklineOptions = {
    tipo: 'linea', markers: false, high: false, low: false, first: false, last: false,
    negative: false, axis: false, displayEmptyCellsAs: 'gap',
    colorSeries: '#376092', colorNegative: '#d00000', colorAxis: '#000000',
    colorMarkers: partial.colorSeries ?? '#376092', colorFirst: partial.colorSeries ?? '#376092',
    colorLast: partial.colorSeries ?? '#376092', colorHigh: partial.colorSeries ?? '#376092',
    colorLow: partial.colorSeries ?? '#376092', lineWeight: 0.75, ...partial,
  };
  options.colorMarkers = partial.colorMarkers ?? options.colorSeries;
  options.colorFirst = partial.colorFirst ?? options.colorSeries;
  options.colorLast = partial.colorLast ?? options.colorSeries;
  options.colorHigh = partial.colorHigh ?? options.colorSeries;
  options.colorLow = partial.colorLow ?? options.colorSeries;
  const type = options.tipo;
  let data = values.map(value => value !== null && Number.isFinite(value) ? value : null);
  if (options.displayEmptyCellsAs === 'zero') data = data.map(value => value === null ? 0 : value);
  if (type === 'ganancia') data = data.map(value => value === null ? null : Math.sign(value));
  if (!data.some(value => value !== null)) return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 20" preserveAspectRatio="none"></svg>';
  const bounds = boundsOf(data, type, groupBounds);
  let min = partial.min ?? bounds.min, max = partial.max ?? bounds.max;
  if (min === max) { min -= 1; max += 1; }
  // Medidas de Excel: un hueco por dato, la columna ocupa tres cuartos y queda aire arriba y abajo.
  const { width, height } = size, padX = Math.min(1, width / 10), padY = Math.min(3, height / 5);
  const plotW = width - padX * 2, plotH = height - padY * 2, slot = plotW / data.length;
  const xAt = (index: number) => padX + (index + 0.5) * slot;
  const yAt = (value: number) => padY + (max - Math.max(min, Math.min(max, value))) / (max - min) * plotH;
  const shapes: string[] = [];
  const zeroY = yAt(0);
  const px = (value: number) => value.toFixed(2);
  const numeric = data.filter((value): value is number => value !== null);
  const highest = Math.max(...numeric), lowest = Math.min(...numeric);
  const firstIndex = data.findIndex(value => value !== null), lastIndex = data.findLastIndex(value => value !== null);
  /** Color del punto si el grupo lo destaca: máximo y mínimo mandan sobre extremos, y estos sobre negativos. */
  const accent = (value: number, index: number) => options.high && value === highest ? options.colorHigh
    : options.low && value === lowest ? options.colorLow
      : options.first && index === firstIndex ? options.colorFirst
        : options.last && index === lastIndex ? options.colorLast
          : options.negative && value < 0 ? options.colorNegative : undefined;
  const wrap = () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + px(width) + ' ' + px(height) + '" preserveAspectRatio="none" aria-hidden="true">' + shapes.join('') + '</svg>';
  const axis = () => {
    if (options.axis && (type === 'ganancia' || (min < 0 && max > 0))) shapes.push('<line x1="' + px(padX) + '" y1="' + px(zeroY) + '" x2="' + px(padX + plotW) + '" y2="' + px(zeroY) + '" stroke="' + options.colorAxis + '" stroke-width="1"/>');
  };
  if (type !== 'linea') {
    const barW = Math.max(0.8, slot * 0.74);
    data.forEach((value, index) => {
      if (value === null || value === 0) return;
      const y = yAt(value), top = Math.min(y, zeroY), h = Math.max(1, Math.abs(zeroY - y));
      shapes.push('<rect x="' + px(xAt(index) - barW / 2) + '" y="' + px(value > 0 && h === 1 ? zeroY - 1 : top) + '" width="' + px(barW) + '" height="' + px(h) + '" fill="' + (accent(value, index) ?? options.colorSeries) + '"/>');
    });
    axis();
    return wrap();
  }
  axis();
  let previous: { x: number; y: number } | undefined;
  const points: { x: number; y: number; value: number; index: number }[] = [];
  data.forEach((value, index) => {
    if (value === null) {
      if (options.displayEmptyCellsAs !== 'span') previous = undefined;
      return;
    }
    const point = { x: xAt(index), y: yAt(value), value, index };
    points.push(point);
    if (previous) shapes.push('<line x1="' + px(previous.x) + '" y1="' + px(previous.y) + '" x2="' + px(point.x) + '" y2="' + px(point.y) + '" stroke="' + options.colorSeries + '" stroke-width="' + px(options.lineWeight * 4 / 3) + '" stroke-linecap="round"/>');
    previous = point;
  });
  // Los marcadores son rombos que crecen con el grosor de la línea.
  const r = 1 + options.lineWeight * 4 / 3;
  for (const { x, y, value, index } of points) {
    const color = accent(value, index) ?? (options.markers ? options.colorMarkers : undefined);
    if (color) shapes.push('<path d="M' + px(x) + ' ' + px(y - r) + 'L' + px(x + r) + ' ' + px(y) + 'L' + px(x) + ' ' + px(y + r) + 'L' + px(x - r) + ' ' + px(y) + 'Z" fill="' + color + '"/>');
  }
  return wrap();
}

export class Sparklines {
  private sheet?: Worksheet;
  private entries = new Map<string, SparklineCell>();
  private groups: Group[] = [];
  private lastRevision = -1;
  private lastSheet = -1;
  private lastBook: unknown;

  constructor(private book: Spreadsheet) {}

  select(sheet: Worksheet) {
    this.sheet = sheet;
    this.ensure(sheet);
  }

  private ensure(sheet: Worksheet) {
    if (sheet.id !== this.lastSheet || this.book.revision !== this.lastRevision || this.book.book !== this.lastBook) {
      this.rebuild(sheet);
    }
  }

  invalidate() {
    this.entries.clear();
    this.lastRevision = -1;
    this.lastSheet = -1;
  }

  private rebuild(sheet: Worksheet) {
    this.lastRevision = this.book.revision;
    this.lastSheet = sheet.id;
    this.lastBook = this.book.book;
    this.entries.clear();
    this.groups = [];
    const sourceSheet = this.book.source?.sheets.get(sheet.id);
    if (!sourceSheet?.sparklines.length) return;
    for (const container of sourceSheet.sparklines) {
      for (const groupNode of childrenLocal(container, 'sparklineGroup')) {
        try {
          const group = parseGroup(groupNode, this.book, sheet);
          if (!group) continue;
          this.groups.push(group);
          for (const entry of group.entries) {
            const svg = sparklineSvg(entry.values, { ...group.options, groupBounds: group });
            this.entries.set(entry.row + ':' + entry.col, {
              svg, dibujar: (width, height) => sparklineSvg(entry.values, { ...group.options, groupBounds: group }, { width, height }),
              fila: entry.row, columna: entry.col, tipo: group.options.tipo, origen: entry.source, valores: entry.values,
            });
          }
        } catch { /* grupo de minigráficos no legible */ }
      }
    }
  }

  get(row: number, col: number): SparklineCell | undefined {
    if (!this.sheet) return undefined;
    this.ensure(this.sheet);
    return this.entries.get(row + ':' + col);
  }
}

export function applySparkline(node: HTMLElement, sparkline: SparklineCell | string, size?: { width: number; height: number }): void {
  const svg = typeof sparkline === 'string' ? sparkline : size && sparkline.dibujar ? sparkline.dibujar(size.width, size.height) : sparkline.svg;
  const doc = node.ownerDocument;
  node.textContent = '';
  node.classList.add('uvxls-sparkline');
  const holder = doc.createElement('span');
  holder.className = 'uvxls-sparkline-graphic';
  holder.setAttribute('aria-hidden', 'true');
  holder.innerHTML = svg;
  node.append(holder);
}
