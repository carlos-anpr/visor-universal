import { fromAddress } from './contract.ts';
import type { Position } from './contract.ts';
import definitions from './builtin-cell-styles.json' with { type: 'json' };
import { defaultThemeColors, tintColor } from './theme.ts';

/** Color de una definición: `[índice de tema, tinte]` o RRGGBB. */
type Tone = [number, number] | string | null;
type Edge = [string, Tone];
/** Formato de un elemento de estilo: f relleno, c texto, b negrita, l/t/r/d bordes exteriores, v/h interiores, n tamaño de banda. */
export interface StyleElement {
  f?: Tone; c?: Tone; b?: number; n?: number;
  l?: Edge; t?: Edge; r?: Edge; d?: Edge; v?: Edge; h?: Edge;
}
/** Elementos por número de `XlTableStyleElementType`. */
export type StyleDefinition = Record<string, StyleElement>;

export interface TableLike {
  tableRef?: string;
  ref?: string;
  headerRow?: boolean;
  totalsRow?: boolean;
  style?: {
    theme?: string;
    showFirstColumn?: boolean;
    showLastColumn?: boolean;
    showRowStripes?: boolean;
    showColumnStripes?: boolean;
  };
  pivot?: PivotShape;
}
export interface PivotShape {
  /** Filas de cabecera y columnas de rótulos. */
  headerRows: number;
  labelColumns: number;
  /** Papel de cada fila de datos: nivel de subtítulo o subtotal (1-3), total general o detalle. */
  rows: { kind: 'item' | 'heading' | 'subtotal' | 'grand'; level: number }[];
  grandColumn: boolean;
  rowHeaders: boolean;
  columnHeaders: boolean;
  /** Filas de los filtros de informe, por encima de la tabla. */
  pages: number[];
}
export interface TableBorderStyle {
  style: string;
  color: string;
}
export interface ResolvedTableStyle {
  fill?: string;
  color?: string;
  bold?: boolean;
  border?: Partial<Record<'top' | 'bottom' | 'left' | 'right', TableBorderStyle>>;
}
interface Area { top: number; left: number; bottom: number; right: number }

const builtin = definitions as unknown as Record<string, StyleDefinition>;
const byName = new Map(Object.entries(builtin).map(([name, value]) => [name.toLowerCase(), value]));
/** Definición exacta que da Excel para el estilo integrado, o la del propio libro. */
export function styleDefinition(name: string | undefined, custom?: Record<string, StyleDefinition>): StyleDefinition | undefined {
  return name ? custom?.[name] ?? byName.get(name.toLowerCase()) : undefined;
}

function areaOf(table: TableLike): Area | undefined {
  const [from, to] = (table.tableRef ?? table.ref ?? '').replace(/\$/g, '').split(':');
  const start = fromAddress(from ?? ''), end = fromAddress(to ?? from ?? '');
  return start && end ? { top: start.row, left: start.col, bottom: end.row, right: end.col } : undefined;
}
const within = (area: Area, { row, col }: Position) => row >= area.top && row <= area.bottom && col >= area.left && col <= area.right;

/** Banda (1 o 2) de una posición y sus límites, según el tamaño que fije cada banda. */
function stripe(offset: number, first = 1, second = 1) {
  const cycle = first + second, start = Math.floor(offset / cycle) * cycle, odd = offset - start < first;
  return { band: odd ? 1 : 2, from: start + (odd ? 0 : first), to: start + (odd ? first : cycle) - 1 };
}

export function tableStyleForCell(table: TableLike, row: number, col: number, themeColors = defaultThemeColors,
  custom?: Record<string, StyleDefinition>): ResolvedTableStyle | undefined {
  const area = areaOf(table), style = styleDefinition(table.style?.theme, custom), at = { row, col };
  if (!area || !style) return;
  const layers: [number, Area][] = [];
  const add = (element: number, part: Partial<Area> = {}) => {
    const zone = { ...area, ...part };
    if (style[element] && within(zone, at)) layers.push([element, zone]);
  };
  const { pivot } = table, flags = table.style ?? {};
  if (pivot?.pages.includes(row)) {
    const line = { top: row, bottom: row };
    if (col === area.left) return paint(style, [[0, { ...area, ...line }], [26, { ...line, left: col, right: col }]], at, themeColors);
    if (col === area.left + 1) return paint(style, [[0, { ...area, ...line }], [27, { ...line, left: col, right: col }]], at, themeColors);
    return;
  }
  if (!within(area, at)) return;
  const headerRows = pivot ? pivot.headerRows : table.headerRow === false ? 0 : 1;
  const labels = pivot?.labelColumns ?? 0;
  const top = area.top + headerRows, bottom = area.bottom - (!pivot && table.totalsRow ? 1 : 0);
  const kind = pivot?.rows[row - top];
  add(0);
  if (row >= top && row <= bottom) {
    if (flags.showColumnStripes && col >= area.left + labels) {
      const s = stripe(col - area.left - labels, style[7]?.n, style[8]?.n), from = area.left + labels;
      add(6 + s.band, { top, bottom, left: from + s.from, right: Math.min(area.right, from + s.to) });
    }
    if (flags.showRowStripes) {
      const s = stripe(row - top, style[5]?.n, style[6]?.n);
      add(4 + s.band, { top: top + s.from, bottom: Math.min(bottom, top + s.to) });
    }
  }
  if (pivot) {
    if (pivot.rowHeaders && labels) add(3, { right: area.left + labels - 1 });
    if (pivot.grandColumn) add(4, { left: area.right });
    if (kind?.kind === 'heading') add(22 + Math.min(3, kind.level), { top: row, bottom: row });
    if (kind?.kind === 'subtotal') add(15 + Math.min(3, kind.level), { top: row, bottom: row });
    if (pivot.columnHeaders && headerRows) add(1, { bottom: top - 1 });
    if (kind?.kind === 'grand') add(2, { top: row, bottom: row });
  } else {
    if (flags.showLastColumn) add(4, { left: area.right });
    if (flags.showFirstColumn) add(3, { right: area.left });
    if (headerRows) {
      add(1, { bottom: area.top });
      if (flags.showFirstColumn) add(9, { bottom: area.top, right: area.left });
      if (flags.showLastColumn) add(10, { bottom: area.top, left: area.right });
    }
    if (table.totalsRow) {
      add(2, { top: area.bottom });
      if (flags.showFirstColumn) add(11, { top: area.bottom, right: area.left });
      if (flags.showLastColumn) add(12, { top: area.bottom, left: area.right });
    }
  }
  return paint(style, layers, at, themeColors);
}

/** Superpone los elementos: cada uno solo pisa lo que define. */
function paint(style: StyleDefinition, layers: [number, Area][], { row, col }: Position, themeColors: string[]) {
  const tone = (value: Tone | undefined) => !value ? undefined
    : typeof value === 'string' ? '#' + value
      : tintColor('#' + (themeColors[value[0]] ?? defaultThemeColors[value[0]] ?? '000000').replace('#', ''), value[1]);
  const result: ResolvedTableStyle = {};
  for (const [element, zone] of layers) {
    const format = style[element];
    if (!format) continue;
    if (format.f) result.fill = tone(format.f);
    if (format.c) result.color = tone(format.c);
    if (format.b) result.bold = true;
    const edges = {
      top: row === zone.top ? format.t : format.h, bottom: row === zone.bottom ? format.d : format.h,
      left: col === zone.left ? format.l : format.v, right: col === zone.right ? format.r : format.v,
    };
    for (const [side, edge] of Object.entries(edges)) {
      if (edge) (result.border ??= {})[side as keyof typeof edges] = { style: edge[0], color: tone(edge[1]) ?? '#000000' };
    }
  }
  return result.fill || result.color || result.bold || result.border ? result : undefined;
}

export function tableForCell(tables: TableLike[], row: number, col: number): TableLike | undefined {
  return tables.find(table => {
    const area = areaOf(table);
    return !!area && (within(area, { row, col }) || (!!table.pivot?.pages.includes(row) && col >= area.left && col <= area.left + 1));
  });
}
