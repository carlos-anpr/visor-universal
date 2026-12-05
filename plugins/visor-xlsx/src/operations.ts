import type { Border, Cell, CellValue, Worksheet } from 'exceljs';
import { address } from './contract.ts';
import type { Position, Rect } from './contract.ts';
import { parseDelimited, serializeDelimited } from './csv.ts';
import { translateFormula } from './formula-engine.ts';
import { inputValue, valueKey } from './workbook.ts';
import type { Spreadsheet } from './workbook.ts';

export function filterRows(book: Spreadsheet, sheet: Worksheet, filters: Map<number, Set<string>>) {
  if (!filters.size) return undefined;
  const rows = [1];
  const columns = [...filters];
  for (let row = 2; row <= sheet.rowCount; row++) {
    if (columns.every(([col, keys]) => keys.has(valueKey(book.value(sheet, row, col))))) rows.push(row);
  }
  return rows;
}
export function filterValues(book: Spreadsheet, sheet: Worksheet, col: number) {
  const values = new Map<string, { label: string; count: number }>();
  for (let row = 2; row <= sheet.rowCount; row++) {
    const key = valueKey(book.value(sheet, row, col));
    const existing = values.get(key);
    if (existing) existing.count++;
    else values.set(key, { label: book.display(sheet, row, col) || '(Vacías)', count: 1 });
  }
  return [...values].sort((a, b) => a[1].label.localeCompare(b[1].label, 'es', { numeric: true }));
}

export function each(rect: Rect, fn: (row: number, col: number) => void, projected?: number[]) {
  if (projected) {
    for (const row of projected) if (row >= rect.top && row <= rect.bottom) {
      for (let col = rect.left; col <= rect.right; col++) fn(row, col);
    }
    return;
  }
  for (let row = rect.top; row <= rect.bottom; row++) for (let col = rect.left; col <= rect.right; col++) fn(row, col);
}
export function cellLimit(rect: Rect, projected?: number[]) {
  const rows = projected ? projected.filter(row => row >= rect.top && row <= rect.bottom).length : rect.bottom - rect.top + 1;
  if (rows * (rect.right - rect.left + 1) > 500_000) throw new Error('Selecciona menos de 500 000 celdas para esta operación.');
}
export function copyText(book: Spreadsheet, sheet: Worksheet, rect: Rect, projected?: number[]) {
  cellLimit(rect, projected);
  const rows: string[][] = [];
  let previous = 0;
  each(rect, (row, col) => {
    if (row !== previous) rows.push([]);
    previous = row;
    const cell = sheet.findCell(row, col);
    rows.at(-1)!.push(cell?.isMerged && cell.address !== cell.master.address ? '' : book.input(sheet, row, col));
  }, projected);
  return serializeDelimited(rows, '\t');
}
export function pasteText(book: Spreadsheet, sheet: Worksheet, text: string, start: Position, maxRow: number, maxCol: number) {
  const data = parseDelimited(text, '\t');
  if (!data.length) return;
  const bottom = start.row + data.length - 1;
  const right = start.col + data.reduce((size, row) => Math.max(size, row.length), 0) - 1;
  if (bottom > maxRow || right > maxCol) throw new Error('El contenido supera los límites de la hoja.');
  cellLimit({ top: start.row, left: start.col, bottom, right });
  book.edit(sheet, change => {
    data.forEach((cols, row) => cols.forEach((value, col) => {
      change(row + start.row, col + start.col, cell => {
        if (cell.isMerged && (Number(cell.row) !== start.row + row || Number(cell.col) !== start.col + col) && !value) return;
        cell.value = inputValue(value);
      });
    }));
  });
}
export function fillRange(book: Spreadsheet, sheet: Worksheet, source: Rect, end: Position) {
  const vertical = end.row > source.bottom;
  const rect = vertical ? { ...source, top: source.bottom + 1, bottom: end.row } : { ...source, left: source.right + 1, right: end.col };
  cellLimit(rect);
  const size = vertical ? source.bottom - source.top + 1 : source.right - source.left + 1;
  const laneCount = vertical ? source.right - source.left + 1 : source.bottom - source.top + 1;
  const lanes = Array.from({ length: laneCount }, (_, lane) => {
    const cells = Array.from({ length: size }, (_, i) => {
      const row = source.top + (vertical ? i : lane), col = source.left + (vertical ? lane : i);
      const cell = sheet.findCell(row, col);
      const value: CellValue = cell?.formula ? { formula: cell.formula } : cell?.value ?? null;
      return { row, col, value, style: cell?.style };
    });
    const first = cells[0].value, second = cells[1]?.value;
    const interval = typeof first === 'number' && typeof second === 'number' ? second - first : null;
    const series = interval !== null && cells.every((cell, index) =>
      typeof cell.value === 'number' && Math.abs(cell.value - ((first as number) + index * interval)) < 1e-10);
    return { cells, first: first as number, interval: series ? interval : null };
  });
  book.edit(sheet, change => {
    each(rect, (row, col) => {
      const lane = lanes[vertical ? col - source.left : row - source.top];
      const index = vertical ? row - source.top : col - source.left;
      const original = lane.cells[index % size];
      let value = original.value;
      if (lane.interval !== null) value = lane.first + index * lane.interval;
      else if (value && typeof value === 'object' && 'formula' in value && value.formula) {
        value = { formula: translateFormula(value.formula, row - original.row, col - original.col) };
      }
      change(row, col, cell => {
        cell.value = structuredClone(value);
        cell.style = structuredClone(original.style ?? {});
      });
    });
  });
}
type BorderMode = 'Todos' | 'Exterior' | 'Inferior' | 'Sin bordes';
export function borders(cell: Cell, row: number, col: number, rect: Rect, mode: BorderMode) {
  const line: Partial<Border> = { style: 'thin', color: { argb: 'FF65758B' } };
  if (mode === 'Todos') cell.border = { left: line, right: line, top: line, bottom: line };
  else if (mode === 'Exterior') cell.border = {
    ...cell.border,
    ...(row === rect.top ? { top: line } : {}),
    ...(row === rect.bottom ? { bottom: line } : {}),
    ...(col === rect.left ? { left: line } : {}),
    ...(col === rect.right ? { right: line } : {}),
  };
  else if (mode === 'Inferior' && row === rect.bottom) cell.border = { ...cell.border, bottom: line };
  else if (mode === 'Sin bordes') cell.border = {};
}
export function decimals(cell: Cell, delta: number) {
  const format = cell.numFmt && cell.numFmt !== 'General' ? cell.numFmt : '0';
  if (!/[0#]/.test(format) || /[dyh]/i.test(format.replace(/"[^"]*"/g, ''))) return;
  cell.numFmt = format.split(';').map(section => section.replace(/([0#?][0#?,]*)(?:\.([0#?]+))?/, (_, whole: string, fraction = '') => {
    const count = Math.max(0, Math.min(20, fraction.length + delta));
    return whole + (count ? '.' + '0'.repeat(count) : '');
  })).join(';');
}
export function autoFormula(book: Spreadsheet, sheet: Worksheet, active: Position, range: Rect, name: string) {
  const numeric = (row: number, col: number) => {
    const value = book.value(sheet, row, col);
    return typeof value === 'number' || value instanceof Date;
  };
  const above = { ...active }, left = { ...active };
  if (range.top !== range.bottom || range.left !== range.right) {
    const vertical = range.bottom - range.top >= range.right - range.left;
    return {
      target: vertical ? { row: range.bottom + 1, col: range.left } : { row: range.top, col: range.right + 1 },
      formula: name + '(' + address({ row: range.top, col: range.left }) + ':' + address({ row: range.bottom, col: range.right }) + ')',
    };
  }
  while (above.row > 1 && numeric(above.row - 1, above.col)) above.row--;
  while (left.col > 1 && numeric(left.row, left.col - 1)) left.col--;
  const vertical = above.row < active.row;
  const first = vertical ? above : left;
  const last = vertical ? { row: active.row - 1, col: active.col } : { row: active.row, col: active.col - 1 };
  return { target: active, formula: name + '(' + (first.row === active.row && first.col === active.col ? '' : address(first) + ':' + address(last)) + ')' };
}
