import type { Cell, Worksheet } from 'exceljs';
import type { Rect } from './contract.ts';
import { compareValues } from './formula-engine.ts';
import type { Scalar } from './formula-engine.ts';
import { displayValue, valueKey } from './workbook.ts';
import type { Spreadsheet } from './workbook.ts';

export const pastels = ['#CFE6FE', '#CEEEDD', '#FDE5B9', '#E6D8FF', '#FBD8E7', '#C9EFEC', '#FFDACC', '#DFE8BB',
  '#DCDDF8', '#F6D6D1', '#D6EBF6', '#F2E6AB'];
export const zebra = { Azul: '#DFEDFF', Verde: '#DBF3E4', Gris: '#E8ECF0', Ámbar: '#FFF0D0' };
export const vivid = ['#FFFFFF', '#111827', '#2563EB', '#059669', '#D97706', '#DC2626', '#7C3AED', '#DB2777', '#0891B2'];
export type Rule = 'Mayor que' | 'Menor que' | 'Igual a' | 'Contiene texto';
export type Coloring =
  | { kind: 'category'; wholeRow: boolean }
  | { kind: 'zebra'; color: string }
  | { kind: 'scale' }
  | { kind: 'duplicate'; color: string }
  | { kind: 'rule'; operator: Rule; compare: Scalar; color: string }
  | { kind: 'clear' };

export function fill(cell: Cell, color: string | null) {
  cell.fill = color ? { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color.slice(1).toUpperCase() } }
    : { type: 'pattern', pattern: 'none' };
}
export function categoryColors(book: Spreadsheet, sheet: Worksheet, column: number, top: number, bottom: number) {
  const palette = new Map<string, { label: string; color: string }>();
  for (let row = top; row <= bottom; row++) {
    const value = book.value(sheet, row, column);
    if (value === null || value === '') continue;
    const key = valueKey(value);
    if (palette.has(key)) continue;
    const index = palette.size;
    const color = pastels[index] ?? fromHsl(index * 137.508 % 360, 0.62, 0.83 - (index % 4) * 0.035);
    palette.set(key, { color, label: displayValue(value, sheet.findCell(row, column)?.numFmt) });
  }
  return palette;
}
function fromHsl(hue: number, saturation: number, light: number) {
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    const value = light - saturation * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * value).toString(16).padStart(2, '0');
  };
  return '#' + channel(0) + channel(8) + channel(4);
}
function gradient(fraction: number) {
  const red = [255, 202, 205], amber = [255, 237, 177], green = [183, 234, 202];
  const [a, b, t] = fraction <= 0.5 ? [red, amber, fraction * 2] as const : [amber, green, fraction * 2 - 1] as const;
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
export function colorGroups(book: Spreadsheet, sheet: Worksheet, rect: Rect, col: number, option: Coloring) {
  const palette = option.kind === 'category' ? categoryColors(book, sheet, col, rect.top, rect.bottom) : undefined;
  const counts = new Map<string, number>();
  let min = Infinity, max = -Infinity;
  if (option.kind === 'scale' || option.kind === 'duplicate') {
    for (let row = rect.top; row <= rect.bottom; row++) for (let col = rect.left; col <= rect.right; col++) {
      const value = book.value(sheet, row, col);
      if (option.kind === 'scale' && typeof value === 'number') { min = Math.min(min, value); max = Math.max(max, value); }
      if (option.kind === 'duplicate' && value !== null && value !== '') {
        const key = valueKey(value); counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  book.edit(sheet, change => {
    for (let row = rect.top; row <= rect.bottom; row++) {
      const group = palette?.get(valueKey(book.value(sheet, row, col)));
      const start = option.kind === 'category' && !option.wholeRow ? col : rect.left;
      const end = option.kind === 'category' && !option.wholeRow ? col : rect.right;
      for (let x = start; x <= end; x++) {
        const value = book.value(sheet, row, x);
        let color: string | null | undefined;
        switch (option.kind) {
          case 'category': color = group?.color; break;
          case 'zebra': color = (row - rect.top) % 2 === 0 ? option.color : null; break;
          case 'scale':
            if (typeof value === 'number') color = gradient(min === max ? 0.5 : (value - min) / (max - min));
            break;
          case 'duplicate': if ((counts.get(valueKey(value)) ?? 0) > 1) color = option.color; break;
          case 'rule': {
            if (value === null) break;
            const comparison = compareValues(value, option.compare);
            const matches = option.operator === 'Mayor que' ? comparison > 0
              : option.operator === 'Menor que' ? comparison < 0 : option.operator === 'Igual a' ? comparison === 0
                : String(value).toLocaleLowerCase('es').includes(String(option.compare ?? '').toLocaleLowerCase('es'));
            if (matches) color = option.color;
            break;
          }
          case 'clear': if (sheet.findCell(row, x)?.fill) color = null; break;
        }
        if (color !== undefined) change(row, x, cell => fill(cell, color), false);
      }
    }
  });
}
