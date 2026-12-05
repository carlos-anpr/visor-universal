// Capa común de los módulos analíticos (v1.1.0): extracción de una tabla de datos limpia
// a partir de una hoja `Spreadsheet` + `Worksheet` (xlsx o csv), tipos de columna y formato español.
import type { Worksheet } from 'exceljs';
import type { Host, Rect } from './contract.ts';
import { compareValues, serialDate } from './formula-engine.ts';
import type { Scalar } from './formula-engine.ts';
import { displayValue, valueKey } from './workbook.ts';
import type { Spreadsheet } from './workbook.ts';

export type ColumnKind = 'texto' | 'número' | 'fecha';
export type NumberStyle = 'moneda' | 'porcentaje' | 'entero' | 'decimal';
export interface ColumnInfo {
  /** Posición 0-based dentro de `DataTable.rows[i]`. */
  index: number;
  /** Columna 1-based de la hoja de origen. */
  col: number;
  name: string;
  kind: ColumnKind;
  style: NumberStyle;
  /** `numFmt` de la primera celda de datos (para reutilizar el formato de Excel). */
  format: string;
  filled: number;
  distinct: number;
}
export interface DataTable {
  sheetId: number;
  sheetName: string;
  /** Fila 1-based de encabezados (0 si se generaron nombres «Columna X»). */
  headerRow: number;
  /** Rango real de datos (incluye la fila de encabezados si existe). */
  rect: Rect;
  columns: ColumnInfo[];
  rows: Scalar[][];
  /** Filas 1-based de la hoja para cada elemento de `rows`. */
  sourceRows: number[];
}
/** Lo que el visor (viewer.ts) entrega a pivot/charts/dashboard al integrarlos. */
export interface AnalyticsContext {
  readonly root: HTMLElement;
  readonly host: Host;
  readonly model: Spreadsheet;
  sheet(): Worksheet;
  /** Rango seleccionado si abarca 2+ filas y 2+ columnas; si no, `undefined` (se usa la hoja entera). */
  selection(): Rect | undefined;
  theme(): 'light' | 'dark';
  /** Re-renderiza pestañas/cuadrícula tras modificar el libro y opcionalmente activa otra hoja. */
  changed(sheetId?: number): void;
  insertChart(png: Uint8Array, beside: Rect, title?: string): void;
}

const MAX_SCAN_ROWS = 40;
const totalRow = /^(total|totales|subtotal|gran total|total general|suma total)\b/i;
const EMPTY_LABEL = '(vacío)';
const isEmpty = (value: Scalar) => value === null || value === '';

function titleRows(model: Spreadsheet, sheet: Worksheet, width: number) {
  const rows = new Set<number>();
  for (const merge of model.merges(sheet)) {
    if (merge.top === merge.bottom && merge.right - merge.left + 1 >= Math.max(2, Math.ceil(width / 2))) rows.add(merge.top);
  }
  return rows;
}

/**
 * Extrae la tabla de datos de la hoja (o del rango `range`, si tiene 2+ filas y 2+ columnas).
 * Detecta la fila de encabezados (saltando títulos combinados y filas vacías), recorta la tabla en la
 * primera fila vacía tras los datos (para no incluir bloques de totales) y clasifica las columnas.
 */
export function extractTable(model: Spreadsheet, sheet: Worksheet, range?: Rect): DataTable {
  const useRange = !!range && range.bottom > range.top && range.right > range.left;
  const top = useRange ? range!.top : 1, left = useRange ? range!.left : 1;
  const bottom = Math.min(useRange ? range!.bottom : sheet.rowCount, sheet.rowCount || 1);
  const right = Math.min(useRange ? range!.right : sheet.columnCount, sheet.columnCount || 1);
  const width = right - left + 1;
  const titles = titleRows(model, sheet, width);
  const read = (row: number) => {
    const values: Scalar[] = [];
    for (let col = left; col <= right; col++) values.push(model.value(sheet, row, col));
    return values;
  };
  const blank = (values: Scalar[]) => values.every(isEmpty);

  let headerRow = 0;
  for (let row = top; row <= Math.min(bottom, top + MAX_SCAN_ROWS); row++) {
    if (titles.has(row)) continue;
    const values = read(row);
    const filled = values.filter(value => !isEmpty(value));
    if (filled.length < Math.min(2, width)) continue;
    const texts = filled.filter((value): value is string => typeof value === 'string');
    const unique = new Set(texts.map(text => text.trim().toLocaleLowerCase('es')));
    // Primera fila con contenido que no parece encabezado: la tabla no tiene encabezados.
    if (texts.length !== filled.length || unique.size !== texts.length) break;
    if (row < bottom && !blank(read(row + 1))) { headerRow = row; break; }
  }

  // Columnas: las que tienen encabezado; sin encabezado, todas las del rango con contenido.
  const headerValues = headerRow ? read(headerRow) : [];
  let lastCol = width - 1;
  if (headerRow) while (lastCol > 0 && isEmpty(headerValues[lastCol])) lastCol--;
  const first = headerRow ? headerRow + 1 : top;
  const rows: Scalar[][] = [], sourceRows: number[] = [];
  let started = false;
  for (let row = first; row <= bottom; row++) {
    if (titles.has(row)) { if (started && !useRange) break; continue; }
    const values = read(row).slice(0, lastCol + 1);
    if (blank(values)) { if (started && !useRange) break; continue; }
    started = true;
    rows.push(values); sourceRows.push(row);
  }
  while (rows.length && rows.at(-1)!.some(value => typeof value === 'string' && totalRow.test(value.trim()))) {
    rows.pop(); sourceRows.pop();
  }
  if (!headerRow) while (lastCol > 0 && rows.every(values => isEmpty(values[lastCol]))) lastCol--;

  const names = new Set<string>();
  const columns: ColumnInfo[] = [];
  for (let index = 0; index <= lastCol; index++) {
    const col = left + index;
    let name = headerRow && !isEmpty(headerValues[index]) ? String(headerValues[index]).trim() : 'Columna ' + letter(col);
    for (let n = 2; names.has(name.toLocaleLowerCase('es')); n++) name = name.replace(/ \(\d+\)$/, '') + ' (' + n + ')';
    names.add(name.toLocaleLowerCase('es'));
    const format = sheet.findCell(sourceRows[0] ?? first, col)?.master.numFmt ?? 'General';
    columns.push(classify(rows, index, col, name, format));
  }
  for (const column of columns) {
    if (column.kind !== 'fecha') continue;
    for (const values of rows) {
      const value = values[column.index];
      if (typeof value === 'number') values[column.index] = serialDate(value);
    }
  }
  return {
    sheetId: sheet.id, sheetName: sheet.name, headerRow, columns, rows, sourceRows,
    rect: { top: headerRow || sourceRows[0] || top, left, bottom: sourceRows.at(-1) ?? top, right: left + lastCol },
  };
}

function letter(col: number) {
  let name = '';
  for (; col > 0; col = Math.floor((col - 1) / 26)) name = String.fromCharCode(65 + (col - 1) % 26) + name;
  return name;
}
const moneyName = /€|eur\b|\(eur\)|importe|precio|total|salario|sueldo|coste|costo|venta|factura|ingreso|gasto|beneficio|presupuesto|amount|price|revenue|cost/i;
function classify(rows: Scalar[][], index: number, col: number, name: string, format: string): ColumnInfo {
  let numbers = 0, dates = 0, filled = 0, integers = 0;
  const keys = new Set<string>();
  for (const values of rows) {
    const value = values[index];
    if (isEmpty(value)) continue;
    filled++;
    keys.add(valueKey(value));
    if (value instanceof Date) dates++;
    else if (typeof value === 'number') { numbers++; if (Number.isInteger(value)) integers++; }
  }
  const datePattern = /[yd]/i.test(format.split(';')[0].replace(/"[^"]*"|\[.*?\]|\\./g, ''));
  let kind: ColumnKind = 'texto';
  if (filled && dates / filled >= 0.8) kind = 'fecha';
  else if (filled && numbers / filled >= 0.8) kind = datePattern ? 'fecha' : 'número';
  let style: NumberStyle = 'decimal';
  if (kind === 'número') {
    if (format.includes('%') || /%|porcentaje|percent/i.test(name)) style = 'porcentaje';
    else if (format.includes('€') || /\[\$€/.test(format) || moneyName.test(name)) style = 'moneda';
    else if (integers === numbers) style = 'entero';
  }
  return { index, col, name, kind, style, format, filled, distinct: keys.size };
}

// ───────────── Formato y claves de agrupación ─────────────
const groupingAlways = { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions;
const formatters = {
  moneda: new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2, ...groupingAlways }),
  porcentaje: new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1, ...groupingAlways }),
  entero: new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, ...groupingAlways }),
  decimal: new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2, ...groupingAlways }),
  compacto: new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 }),
};
export function formatNumber(value: number | null | undefined, style: NumberStyle = 'decimal'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (style === 'entero' && !Number.isInteger(value)) return formatters.decimal.format(value);
  return formatters[style].format(value);
}
export function formatCompact(value: number, style: NumberStyle = 'decimal'): string {
  if (Math.abs(value) < 10_000) return formatNumber(value, style);
  const text = formatters.compacto.format(value);
  return style === 'moneda' ? text + ' €' : text;
}
/** Etiquetas de eje: siempre compactas y sin decimales superfluos («8 mil €», «20 mil €», «45 %»). */
export function formatAxis(value: number, style: NumberStyle = 'decimal'): string {
  if (style === 'porcentaje') return formatters.porcentaje.format(value);
  const text = formatters.compacto.format(value);
  return style === 'moneda' ? text + ' €' : text;
}
/** Formato de Excel equivalente para escribir resultados en una hoja. */
export function excelFormat(style: NumberStyle): string {
  return { moneda: '#,##0.00 "€"', porcentaje: '0.0%', entero: '#,##0', decimal: '#,##0.00' }[style];
}
export function labelOf(value: Scalar, column?: ColumnInfo): string {
  if (isEmpty(value)) return EMPTY_LABEL;
  if (value instanceof Date) return displayValue(value, 'dd/mm/yyyy');
  if (typeof value === 'number' && column?.kind === 'número') return formatNumber(value, column.style);
  return displayValue(value, column?.format ?? 'General');
}
export function keyOf(value: Scalar): string { return isEmpty(value) ? '∅' : valueKey(value); }
export interface DistinctValue { key: string; label: string; value: Scalar; count: number }
/** Valores distintos de una columna ordenados de forma natural (números, fechas o texto en español). */
export function distinctValues(table: DataTable, column: number, rows = table.rows): DistinctValue[] {
  const map = new Map<string, DistinctValue>();
  for (const values of rows) {
    const value = values[column], key = keyOf(value);
    const entry = map.get(key);
    if (entry) entry.count++;
    else map.set(key, { key, value, count: 1, label: labelOf(value, table.columns[column]) });
  }
  return [...map.values()].sort((a, b) => compareScalars(a.value, b.value));
}
export function compareScalars(a: Scalar, b: Scalar): number {
  if (isEmpty(a) || isEmpty(b)) return Number(isEmpty(a)) - Number(isEmpty(b));
  if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });
  return compareValues(a, b);
}
export function toNumber(value: Scalar): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
export type Filters = ReadonlyMap<number, string>;
/** Aplica filtros `columna → clave` (`keyOf`) a las filas de la tabla. */
export function applyFilters(table: DataTable, filters: Filters): Scalar[][] {
  if (!filters.size) return table.rows;
  const entries = [...filters];
  return table.rows.filter(values => entries.every(([column, key]) => keyOf(values[column]) === key));
}

// ───────────── Utilidades DOM compartidas (prefijo uvxla-) ─────────────
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, role: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = role.split(' ').map(name => 'uvxla-' + name).join(' ');
  if (text !== undefined) node.textContent = text;
  return node;
}
const iconPaths: Record<string, string> = {
  pivot: 'M3 3h18v18H3zM3 9h18M9 3v18m4 3v0M13 13h5m-5 4h5',
  chart: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  dashboard: 'M3 3h8v10H3zm10 0h8v6h-8zM3 15h8v6H3zm10-4h8v10h-8z',
  close: 'm6 6 12 12m0-12L6 18', download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  image: 'M3 5h18v14H3zm0 11 5-5 4 4 3-3 6 6M15 9h.01', sheet: 'M5 3h10l4 4v14H5zm10 0v5h4M8 12h8m-8 5h8',
  rows: 'M4 6h16M4 12h16M4 18h16', sum: 'M18 5H6l6 7-6 7h12', average: 'M4 18 10 10l4 4 6-8',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0zm0 2H4a3 3 0 0 0 4 4m8-4h4a3 3 0 0 1-4 4m-4 3v4m-4 3h8',
  range: 'M12 3v18m-5-5 5 5 5-5M7 8l5-5 5 5', filter: 'M3 5h18l-7 8v5l-4 2v-7z', reset: 'M4 4v6h6M20 20v-6h-6M5 15a7 7 0 0 0 12 3M19 9A7 7 0 0 0 7 6',
  grid: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18m6-18v18',
};
export function svgIcon(name: keyof typeof iconPaths | string) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('uvxla-icon');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', iconPaths[name] ?? iconPaths.grid);
  svg.append(path);
  return svg;
}
export function actionButton(label: string, image?: string, variant: 'primary' | 'ghost' | 'plain' = 'plain') {
  const node = el('button', 'btn ' + variant, undefined);
  node.type = 'button';
  node.title = label;
  if (image) node.append(svgIcon(image));
  if (variant !== 'ghost' || !image) node.append(el('span', 'btn-text', label));
  else node.setAttribute('aria-label', label);
  return node;
}
export function labeledSelect(label: string, options: { value: string; text: string }[], value?: string) {
  const wrap = el('label', 'field');
  wrap.append(el('span', 'field-label', label));
  const select = el('select', 'select');
  for (const option of options) select.add(new Option(option.text, option.value));
  if (value !== undefined) select.value = value;
  wrap.append(select);
  return { wrap, select };
}

/** Modal accesible (cerrable con × y Esc) montado dentro del contenedor del visor. */
export interface Modal { root: HTMLElement; body: HTMLElement; footer: HTMLElement; close(): void; readonly closed: boolean }
export function openModal(ctx: AnalyticsContext, title: string, icon: string, onClose: () => void, wide = false): Modal {
  const overlay = el('div', 'overlay');
  overlay.dataset.theme = ctx.theme();
  const dialog = el('section', wide ? 'modal wide' : 'modal');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', title);
  dialog.tabIndex = -1;
  const header = el('header', 'modal-header');
  const heading = el('h2', 'modal-title');
  heading.append(svgIcon(icon), document.createTextNode(title));
  const closeButton = actionButton('Cerrar (Esc)', 'close', 'ghost');
  header.append(heading, closeButton);
  const body = el('div', 'modal-body'), footer = el('footer', 'modal-footer');
  dialog.append(header, body, footer);
  overlay.append(dialog);
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    onClose();
    overlay.remove();
    if (previous?.isConnected) previous.focus({ preventScroll: true });
  };
  closeButton.addEventListener('click', close);
  overlay.addEventListener('mousedown', event => { if (event.target === overlay) close(); });
  overlay.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  ctx.root.append(overlay);
  dialog.focus({ preventScroll: true });
  return { root: overlay, body, footer, close, get closed() { return closed; } };
}
export function sanitizeSheetName(text: string) {
  return text.replace(/[\\/*?:[\]]/g, ' ').replace(/^'+|'+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Hoja';
}
export function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

export function metricScore(column: DataTable['columns'][number]) {
  let score = 0;
  if (/total|importe|venta|factura|salario|sueldo|ingreso|beneficio|amount|revenue/i.test(column.name)) score += 6;
  if (column.style === 'moneda') score += 3;
  if (column.style === 'porcentaje') score -= 4;
  if (/precio|unitario|tarifa/i.test(column.name)) score -= 2;
  if (/^(id|c[oó]digo|n[ºo°.]*|num(ero)?|a[ñn]o|year|cp)$/i.test(column.name)) score -= 10;
  return score;
}
