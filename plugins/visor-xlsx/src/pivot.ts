// Tablas dinámicas: motor puro (computePivot), volcado a una hoja nueva del libro (insertPivotSheet)
// y panel interactivo con vista previa en vivo (openPivotPanel).
import ModelWorkbook from 'exceljs/lib/doc/workbook.js';
import type { Borders, Fill, Font } from 'exceljs';
import type { Scalar } from './formula-engine.ts';
import type { Spreadsheet } from './workbook.ts';
import {
  actionButton, applyFilters, compareScalars, distinctValues, el, excelFormat, extractTable, formatNumber, keyOf, labeledSelect, metricScore,
  labelOf, openModal, sanitizeSheetName, toNumber,
} from './table.ts';
import type { AnalyticsContext, DataTable, NumberStyle } from './table.ts';

export const AGGREGATES = ['Suma', 'Promedio', 'Recuento', 'Mínimo', 'Máximo'] as const;
export type Aggregate = typeof AGGREGATES[number];
export type PivotSort = 'etiqueta' | 'valor-desc' | 'valor-asc';
export interface PivotConfig {
  /** Índice de columna (DataTable.columns[i].index) para las filas. */
  rows: number;
  /** Agrupación cruzada opcional. */
  columns?: number;
  /** Columna métrica; si falta, la operación es Recuento de registros. */
  values?: number;
  aggregate: Aggregate;
  filter?: { column: number; key: string };
  sort?: PivotSort;
}
export interface PivotResult {
  config: PivotConfig;
  title: string;
  rowName: string;
  columnName?: string;
  valueName: string;
  style: NumberStyle;
  rowLabels: string[];
  columnLabels: string[];
  cells: (number | null)[][];
  rowTotals: (number | null)[];
  columnTotals: (number | null)[];
  total: number | null;
  records: number;
}

interface Bucket { sum: number; numbers: number; count: number; min: number; max: number }
const bucket = (): Bucket => ({ sum: 0, numbers: 0, count: 0, min: Infinity, max: -Infinity });
function add(target: Bucket, value: Scalar, countOnly: boolean) {
  if (value === null || value === '') return;
  target.count++;
  const number = countOnly ? undefined : toNumber(value);
  if (number === undefined) return;
  target.numbers++; target.sum += number;
  target.min = Math.min(target.min, number); target.max = Math.max(target.max, number);
}
function result(target: Bucket | undefined, aggregate: Aggregate): number | null {
  if (!target) return null;
  switch (aggregate) {
    case 'Recuento': return target.count || null;
    case 'Suma': return target.numbers ? target.sum : null;
    case 'Promedio': return target.numbers ? target.sum / target.numbers : null;
    case 'Mínimo': return target.numbers ? target.min : null;
    case 'Máximo': return target.numbers ? target.max : null;
  }
}

/** Calcula la tabla dinámica (los totales se calculan sobre los datos, no promediando promedios). */
export function computePivot(table: DataTable, config: PivotConfig): PivotResult {
  const rowColumn = table.columns[config.rows];
  if (!rowColumn) throw new Error('Elige una columna para las filas.');
  const crossColumn = config.columns !== undefined ? table.columns[config.columns] : undefined;
  const valueColumn = config.values !== undefined ? table.columns[config.values] : undefined;
  const aggregate: Aggregate = valueColumn ? config.aggregate : 'Recuento';
  const countOnly = aggregate === 'Recuento';
  if (!countOnly && valueColumn?.kind !== 'número') throw new Error('La operación ' + aggregate + ' necesita una columna numérica.');
  const rows = config.filter ? applyFilters(table, new Map([[config.filter.column, config.filter.key]])) : table.rows;

  const rowKeys = new Map<string, Scalar>(), colKeys = new Map<string, Scalar>();
  const cells = new Map<string, Bucket>(), byRow = new Map<string, Bucket>(), byCol = new Map<string, Bucket>();
  const grand = bucket();
  for (const values of rows) {
    const rk = keyOf(values[rowColumn.index]);
    const ck = crossColumn ? keyOf(values[crossColumn.index]) : '';
    if (!rowKeys.has(rk)) rowKeys.set(rk, values[rowColumn.index]);
    if (crossColumn && !colKeys.has(ck)) colKeys.set(ck, values[crossColumn.index]);
    const value = valueColumn ? values[valueColumn.index] : 1;
    for (const [map, key] of [[cells, rk + '\u0000' + ck], [byRow, rk], [byCol, ck]] as const) {
      let target = map.get(key);
      if (!target) map.set(key, target = bucket());
      add(target, value, countOnly);
    }
    add(grand, value, countOnly);
  }
  const columnEntries = crossColumn ? [...colKeys].sort((a, b) => compareScalars(a[1], b[1])) : [['', null] as [string, Scalar]];
  let rowEntries = [...rowKeys].map(([key, value]) => ({ key, value, total: result(byRow.get(key), aggregate) }));
  const sort = config.sort ?? 'etiqueta';
  rowEntries.sort((a, b) => sort === 'etiqueta' ? compareScalars(a.value, b.value)
    : ((a.total ?? -Infinity) - (b.total ?? -Infinity)) * (sort === 'valor-asc' ? 1 : -1) || compareScalars(a.value, b.value));
  const style: NumberStyle = countOnly ? 'entero' : valueColumn!.style === 'entero' && aggregate === 'Promedio' ? 'decimal' : valueColumn!.style;
  const valueName = countOnly ? (valueColumn ? 'Recuento de ' + valueColumn.name : 'Recuento de registros')
    : aggregate + ' de ' + valueColumn!.name;
  rowEntries = rowEntries.filter(entry => entry.total !== null || countOnly || byRow.get(entry.key)!.count > 0);
  return {
    config: { ...config, aggregate },
    title: valueName + ' por ' + rowColumn.name + (crossColumn ? ' × ' + crossColumn.name : ''),
    rowName: rowColumn.name, columnName: crossColumn?.name, valueName, style,
    rowLabels: rowEntries.map(entry => labelOf(entry.value, rowColumn)),
    columnLabels: crossColumn ? columnEntries.map(([, value]) => labelOf(value, crossColumn)) : [valueName],
    cells: rowEntries.map(entry => columnEntries.map(([ck]) => result(cells.get(entry.key + '\u0000' + ck), aggregate))),
    rowTotals: rowEntries.map(entry => entry.total),
    columnTotals: columnEntries.map(([ck]) => result(byCol.get(ck), aggregate)),
    total: result(grand, aggregate),
    records: rows.length,
  };
}

// ───────────── Volcado a hoja nueva ─────────────
const thin = { style: 'thin' as const, color: { argb: 'FFC7D2E3' } };
const allBorders: Partial<Borders> = { top: thin, left: thin, bottom: thin, right: thin };
const solid = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const headerFont: Partial<Font> = { bold: true, color: { argb: 'FFFFFFFF' } };

/** Construye la hoja formateada en un libro temporal (sin tocar el libro real). */
export function pivotWorksheet(result: PivotResult, name: string, source: string) {
  const sheet = new ModelWorkbook().addWorksheet(name);
  const cross = !!result.columnName;
  const width = 1 + result.columnLabels.length + (cross ? 1 : 0);
  sheet.getCell(1, 1).value = result.title;
  sheet.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FF1E3A8A' } };
  const filter = result.config.filter ? ' · Filtro aplicado' : '';
  sheet.getCell(2, 1).value = 'Origen: «' + source + '» · ' + result.records + ' registros' + filter;
  sheet.getCell(2, 1).font = { italic: true, size: 9, color: { argb: 'FF64748B' } };
  const headerRow = 4;
  const headers = [result.rowName + (cross ? ' / ' + result.columnName : ''), ...result.columnLabels, ...(cross ? ['Total general'] : [])];
  headers.forEach((text, i) => {
    const cell = sheet.getCell(headerRow, i + 1);
    cell.value = text;
    cell.font = headerFont;
    cell.fill = solid('FF2563EB');
    cell.border = allBorders;
    cell.alignment = { horizontal: i ? 'center' : 'left', vertical: 'middle', wrapText: true };
  });
  sheet.getRow(headerRow).height = 22;
  const numFmt = excelFormat(result.style);
  result.rowLabels.forEach((label, r) => {
    const row = headerRow + 1 + r;
    const values: (string | number | null)[] = [label, ...result.cells[r], ...(cross ? [result.rowTotals[r]] : [])];
    values.forEach((value, i) => {
      const cell = sheet.getCell(row, i + 1);
      cell.value = value;
      cell.border = allBorders;
      if (r % 2) cell.fill = solid('FFEFF4FF');
      if (i) cell.numFmt = numFmt;
      if (cross && i === values.length - 1) cell.font = { bold: true };
    });
  });
  const totalRow = headerRow + 1 + result.rowLabels.length;
  const totals: (string | number | null)[] = ['Total general', ...(cross ? result.columnTotals : [result.total]), ...(cross ? [result.total] : [])];
  totals.forEach((value, i) => {
    const cell = sheet.getCell(totalRow, i + 1);
    cell.value = value;
    cell.font = { bold: true, color: { argb: 'FF1E3A8A' } };
    cell.fill = solid('FFDBE7FB');
    cell.border = { ...allBorders, top: { style: 'medium', color: { argb: 'FF2563EB' } } };
    if (i) cell.numFmt = numFmt;
  });
  sheet.getColumn(1).width = Math.min(40, Math.max(16, ...result.rowLabels.map(label => label.length + 2), headers[0].length + 2));
  for (let col = 2; col <= width; col++) sheet.getColumn(col).width = Math.min(28, Math.max(14, headers[col - 1].length + 2));
  sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: headerRow }];
  return sheet;
}
/** Inserta la tabla dinámica como hoja nueva (`Dinámica - <Columna>`) en una sola acción deshacible. */
export function insertPivotSheet(model: Spreadsheet, result: PivotResult, source: string): number {
  const name = model.newSheetName(sanitizeSheetName('Dinámica - ' + result.rowName));
  return model.addSheet(name, pivotWorksheet(result, name, source));
}

// ───────────── Panel interactivo ─────────────
export interface PivotPanel { close(): void; refresh(): void; onThemeChange(theme: 'light' | 'dark'): void }
export function openPivotPanel(ctx: AnalyticsContext): PivotPanel {
  let table = extractTable(ctx.model, ctx.sheet(), ctx.selection());
  const modal = openModal(ctx, 'Tabla dinámica', 'pivot', () => undefined, true);
  const controls = el('div', 'pivot-controls'), preview = el('div', 'pivot-preview');
  preview.setAttribute('aria-live', 'polite');
  const source = el('p', 'muted');
  modal.body.append(source, controls, preview);
  const insert = actionButton('Insertar en nueva hoja', 'sheet', 'primary');
  modal.footer.append(insert);

  let current: PivotResult | undefined;
  let fields: { rows: HTMLSelectElement; cols: HTMLSelectElement; values: HTMLSelectElement; aggregate: HTMLSelectElement;
    filterCol: HTMLSelectElement; filterValue: HTMLSelectElement; sort: HTMLSelectElement };

  function build() {
    controls.replaceChildren();
    source.textContent = 'Origen: «' + table.sheetName + '» · ' + table.rows.length + ' registros · ' + table.columns.length + ' columnas' +
      (table.headerRow ? ' · encabezados en la fila ' + table.headerRow : '');
    const columns = table.columns;
    const categorical = columns.filter(c => c.kind !== 'número' || c.distinct <= 20);
    const numeric = columns.filter(c => c.kind === 'número');
    const option = (c: typeof columns[number]) => ({ value: String(c.index), text: c.name + ' · ' + c.kind });
    const rowDefault = [...categorical].sort((a, b) => rank(b) - rank(a))[0] ?? columns[0];
    const rows = labeledSelect('Filas', (categorical.length ? categorical : columns).map(option), String(rowDefault?.index ?? 0));
    const cols = labeledSelect('Columnas', [{ value: '', text: 'Ninguna' }, ...categorical.map(option)], '');
    const values = labeledSelect('Valores', [{ value: '', text: 'Registros (recuento)' }, ...numeric.map(option)],
      numeric.length ? String(preferredMetric(numeric).index) : '');
    const aggregate = labeledSelect('Operación', AGGREGATES.map(a => ({ value: a, text: a })), numeric.length ? 'Suma' : 'Recuento');
    const filterCol = labeledSelect('Filtro', [{ value: '', text: 'Sin filtro' }, ...categorical.map(option)], '');
    const filterValue = labeledSelect('Valor del filtro', [{ value: '', text: 'Todos' }], '');
    const sort = labeledSelect('Ordenar', [
      { value: 'etiqueta', text: 'Por etiqueta (A → Z)' }, { value: 'valor-desc', text: 'Por valor (mayor primero)' },
      { value: 'valor-asc', text: 'Por valor (menor primero)' }], 'etiqueta');
    fields = { rows: rows.select, cols: cols.select, values: values.select, aggregate: aggregate.select,
      filterCol: filterCol.select, filterValue: filterValue.select, sort: sort.select };
    controls.append(rows.wrap, cols.wrap, values.wrap, aggregate.wrap, filterCol.wrap, filterValue.wrap, sort.wrap);
    filterCol.select.addEventListener('change', () => {
      filterValue.select.replaceChildren(new Option('Todos', ''));
      if (filterCol.select.value) for (const item of distinctValues(table, Number(filterCol.select.value))) {
        filterValue.select.add(new Option(item.label + ' (' + item.count + ')', item.key));
      }
    });
    render();
  }
  function config(): PivotConfig {
    const f = fields;
    return {
      rows: Number(f.rows.value),
      columns: f.cols.value && f.cols.value !== f.rows.value ? Number(f.cols.value) : undefined,
      values: f.values.value ? Number(f.values.value) : undefined,
      aggregate: f.aggregate.value as Aggregate,
      filter: f.filterCol.value && f.filterValue.value ? { column: Number(f.filterCol.value), key: f.filterValue.value } : undefined,
      sort: f.sort.value as PivotSort,
    };
  }
  function render() {
    if (!table.rows.length) {
      current = undefined;
      preview.replaceChildren(el('p', 'empty', 'No se encontraron filas de datos con encabezados en esta hoja o selección.'));
      insert.disabled = true;
      return;
    }
    try {
      current = computePivot(table, config());
      preview.replaceChildren(pivotTableElement(current));
      insert.disabled = false;
    } catch (error) {
      current = undefined;
      insert.disabled = true;
      preview.replaceChildren(el('p', 'empty', error instanceof Error ? error.message : String(error)));
    }
  }
  insert.addEventListener('click', () => {
    if (!current) return;
    try {
      const id = insertPivotSheet(ctx.model, current, table.sheetName);
      ctx.changed(id);
      ctx.host.setDirty(ctx.model.dirty);
      ctx.host.notify('Tabla dinámica insertada en la hoja «' + ctx.model.book.getWorksheet(id)?.name + '». Guarda para conservarla en el libro.', 'success');
      modal.close();
    } catch (error) {
      ctx.host.notify(error instanceof Error ? error.message : 'No se pudo insertar la tabla dinámica.', 'error');
    }
  });
  controls.addEventListener('change', render);
  build();
  return {
    close: modal.close,
    refresh() { if (!modal.closed) { table = extractTable(ctx.model, ctx.sheet(), ctx.selection()); build(); } },
    onThemeChange(theme) { modal.root.dataset.theme = theme; },
  };
}
const rankName = /departamento|categor|estado|ciudad|regi[oó]n|canal|tipo|segmento|zona|pa[ií]s|área|area|grupo|clase/i;
function rank(column: DataTable['columns'][number]) {
  return (rankName.test(column.name) ? 10 : 0) + (column.distinct >= 2 && column.distinct <= 20 ? 5 : 0) - (column.kind === 'fecha' ? 3 : 0);
}
function preferredMetric(columns: DataTable['columns']) {
  return [...columns].sort((a, b) => metricScore(b) - metricScore(a))[0];
}

/** Tabla HTML de vista previa con barras de datos proporcionales. */
export function pivotTableElement(result: PivotResult) {
  const wrap = el('div', 'table-wrap');
  const tableNode = el('table', 'pivot');
  const cross = !!result.columnName;
  const head = tableNode.createTHead().insertRow();
  const headers = [result.rowName + (cross ? ' / ' + result.columnName : ''), ...result.columnLabels, ...(cross ? ['Total general'] : [])];
  for (const text of headers) { const th = document.createElement('th'); th.scope = 'col'; th.textContent = text; head.append(th); }
  const body = tableNode.createTBody();
  const max = Math.max(0, ...result.cells.flat().map(value => Math.abs(value ?? 0)));
  result.rowLabels.forEach((label, r) => {
    const row = body.insertRow();
    const th = document.createElement('th'); th.scope = 'row'; th.textContent = label; row.append(th);
    for (const value of result.cells[r]) {
      const td = row.insertCell();
      td.textContent = formatNumber(value, result.style);
      if (value !== null && max > 0) td.style.setProperty('--uvxla-bar', (Math.abs(value) / max * 100).toFixed(1) + '%');
      td.className = 'uvxla-num uvxla-bar';
    }
    if (cross) { const td = row.insertCell(); td.className = 'uvxla-num uvxla-total'; td.textContent = formatNumber(result.rowTotals[r], result.style); }
  });
  const foot = tableNode.createTFoot().insertRow();
  const th = document.createElement('th'); th.scope = 'row'; th.textContent = 'Total general'; foot.append(th);
  for (const value of cross ? [...result.columnTotals, result.total] : [result.total]) {
    const td = foot.insertCell(); td.className = 'uvxla-num'; td.textContent = formatNumber(value, result.style);
  }
  wrap.append(tableNode);
  return wrap;
}
