// Motor puro (sin DOM ni Chart.js) de series para gráficos y del analizador automático de dashboards.
import type { Scalar } from './formula-engine.ts';
import { applyFilters, compareScalars, formatCompact, formatNumber, keyOf, labelOf, metricScore, toNumber } from './table.ts';
import type { ColumnInfo, DataTable, Filters, NumberStyle } from './table.ts';

export const CHART_KINDS = {
  barras: 'Barras verticales', 'barras-h': 'Barras horizontales', lineas: 'Líneas', area: 'Área',
  tarta: 'Circular (Tarta)', anillo: 'Anillo (Donut)',
} as const;
export type ChartKind = keyof typeof CHART_KINDS;
export const SERIES_AGGREGATES = ['Suma', 'Promedio', 'Recuento', 'Sin agrupar'] as const;
export type SeriesAggregate = typeof SERIES_AGGREGATES[number];
export interface SeriesConfig {
  labels: number;
  values: number[];
  aggregate: SeriesAggregate;
  /** Máximo de categorías; el resto se agrupa en «Otros» (solo con agregación). */
  limit?: number;
  sortByValue?: boolean;
  /** Agrupa fechas por día, mes o año. */
  dateBucket?: 'día' | 'mes' | 'año';
}
export interface ChartData { labels: string[]; datasets: { name: string; data: number[]; style: NumberStyle }[] }
export const MAX_UNGROUPED_POINTS = 500;

const monthFormat = new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric', timeZone: 'UTC' });
function bucketValue(value: Scalar, bucket: SeriesConfig['dateBucket']): { key: string; sort: Scalar; label: string } | undefined {
  if (!(value instanceof Date) || !bucket) return;
  const y = value.getUTCFullYear(), m = value.getUTCMonth();
  if (bucket === 'año') return { key: 'a' + y, sort: y, label: String(y) };
  if (bucket === 'mes') return { key: 'm' + y + '-' + m, sort: y * 12 + m, label: monthFormat.format(value).replace('.', '') };
  return;
}
/** Elige la granularidad adecuada para una columna de fechas. */
export function dateBucketFor(rows: Scalar[][], column: number): SeriesConfig['dateBucket'] {
  let min = Infinity, max = -Infinity;
  for (const values of rows) {
    const value = values[column];
    if (value instanceof Date) { min = Math.min(min, value.getTime()); max = Math.max(max, value.getTime()); }
  }
  const days = (max - min) / 86_400_000;
  return !Number.isFinite(days) ? undefined : days > 3 * 366 ? 'año' : days > 62 ? 'mes' : 'día';
}

/** Agrega las filas en series para Chart.js (Suma/Promedio/Recuento por etiqueta o puntos sin agrupar). */
export function chartSeries(table: DataTable, config: SeriesConfig, rows: Scalar[][] = table.rows): ChartData {
  const labelColumn = table.columns[config.labels];
  if (!labelColumn) throw new Error('Elige la columna de etiquetas.');
  const valueColumns = config.values.map(index => table.columns[index]).filter((c): c is ColumnInfo => !!c);
  const count = config.aggregate === 'Recuento' || !valueColumns.length;
  if (!count && valueColumns.some(c => c.kind !== 'número')) throw new Error('Las columnas de valores deben ser numéricas.');
  const series = count ? [{ name: valueColumns.length === 1 ? 'Recuento de ' + valueColumns[0].name : 'Registros', column: valueColumns[0] }]
    : valueColumns.map(column => ({ name: (config.aggregate === 'Sin agrupar' ? '' : config.aggregate + ' de ') + column.name, column }));
  const styleOf = (column?: ColumnInfo): NumberStyle => count ? 'entero'
    : config.aggregate === 'Promedio' && column!.style === 'entero' ? 'decimal' : column!.style;

  if (config.aggregate === 'Sin agrupar' && !count) {
    const slice = rows.slice(0, MAX_UNGROUPED_POINTS);
    return {
      labels: slice.map(values => labelOf(values[labelColumn.index], labelColumn)),
      datasets: series.map(({ name, column }) => ({ name, style: styleOf(column),
        data: slice.map(values => toNumber(values[column!.index]) ?? 0) })),
    };
  }
  const groups = new Map<string, { sort: Scalar; label: string; sums: number[]; counts: number[]; rows: number }>();
  for (const values of rows) {
    const raw = values[labelColumn.index];
    const bucket = bucketValue(raw, config.dateBucket);
    const key = bucket?.key ?? keyOf(raw);
    let group = groups.get(key);
    if (!group) groups.set(key, group = { sort: bucket?.sort ?? raw, label: bucket?.label ?? labelOf(raw, labelColumn),
      sums: series.map(() => 0), counts: series.map(() => 0), rows: 0 });
    group.rows++;
    series.forEach(({ column }, i) => {
      if (count) {
        const value = column ? values[column.index] : 1;
        if (value !== null && value !== '') group!.counts[i]++;
        return;
      }
      const number = toNumber(values[column!.index]);
      if (number !== undefined) { group!.sums[i] += number; group!.counts[i]++; }
    });
  }
  const valueOf = (group: { sums: number[]; counts: number[] }, i: number) => count ? group.counts[i]
    : config.aggregate === 'Promedio' ? (group.counts[i] ? group.sums[i] / group.counts[i] : 0) : group.sums[i];
  let list = [...groups.values()];
  const ordered = labelColumn.kind !== 'texto' || !!config.dateBucket;
  if (config.sortByValue || (!ordered && config.limit && list.length > config.limit)) list.sort((a, b) => valueOf(b, 0) - valueOf(a, 0) || compareScalars(a.sort, b.sort));
  else if (ordered) list.sort((a, b) => compareScalars(a.sort, b.sort));
  if (config.limit && list.length > config.limit) {
    const rest = list.slice(config.limit - 1);
    const other = { sort: null, label: 'Otros (' + rest.length + ')', rows: 0,
      sums: series.map((_, i) => rest.reduce((sum, g) => sum + g.sums[i], 0)),
      counts: series.map((_, i) => rest.reduce((sum, g) => sum + g.counts[i], 0)) };
    list = [...list.slice(0, config.limit - 1), other];
  }
  return {
    labels: list.map(group => group.label),
    datasets: series.map(({ name, column }, i) => ({ name, style: styleOf(column), data: list.map(group => valueOf(group, i)) })),
  };
}

// ───────────── Dashboard automático ─────────────
export interface DashboardPlan {
  metrics: number[];
  categories: number[];
  dates: number[];
  primaryMetric?: number;
  secondaryMetric?: number;
  primaryCategory?: number;
  secondaryCategory?: number;
  date?: number;
  /** 2–3 columnas categóricas para la barra de filtros. */
  filters: number[];
}
const categoryName: [RegExp, number][] = [
  [/departamento|dpto/i, 6], [/categor/i, 5], [/estado|status/i, 5], [/ciudad|regi[oó]n|zona|provincia|pa[ií]s/i, 4],
  [/canal|tipo|segmento|clase|grupo|área|area|sector|proyecto|clasificaci/i, 3],
];
function categoryScore(column: ColumnInfo) {
  const name = categoryName.find(([pattern]) => pattern.test(column.name))?.[1] ?? 0;
  return name + (column.distinct >= 3 && column.distinct <= 12 ? 1 : 0);
}
const idLike = /^(id|c[oó]digo|cod\.?|n[ºo°.]*|num(ero)?|referencia|ref\.?|a[ñn]o|year|cp)$/i;
/** Analiza la tabla y decide métricas, categorías, fechas y filtros del dashboard. */
export function analyzeTable(table: DataTable): DashboardPlan {
  const rows = table.rows.length;
  const metrics = table.columns.filter(c => c.kind === 'número' && !idLike.test(c.name) && c.filled > 0 &&
    !(c.style === 'entero' && c.distinct === c.filled && c.distinct === rows && isSequence(table, c)))
    .sort((a, b) => metricScore(b) - metricScore(a));
  const categories = table.columns.filter(c => c.kind === 'texto' && c.distinct >= 2 && c.distinct <= 20 &&
    (c.distinct < c.filled * 0.9 || c.filled <= 4))
    .sort((a, b) => categoryScore(b) - categoryScore(a) || a.distinct - b.distinct || a.index - b.index);
  const dates = table.columns.filter(c => c.kind === 'fecha' && c.distinct >= 2);
  const primaryCategory = categories[0];
  const secondary = categories.slice(1).filter(c => c.distinct <= 10)
    .sort((a, b) => categoryScore(b) - categoryScore(a) || a.distinct - b.distinct)[0] ?? categories[1];
  return {
    metrics: metrics.map(c => c.index), categories: categories.map(c => c.index), dates: dates.map(c => c.index),
    primaryMetric: metrics[0]?.index, secondaryMetric: metrics.find((c, i) => i > 0 && c.style !== 'porcentaje')?.index ?? metrics[1]?.index,
    primaryCategory: primaryCategory?.index, secondaryCategory: secondary?.index, date: dates[0]?.index,
    filters: categories.slice(0, 3).map(c => c.index),
  };
}
function isSequence(table: DataTable, column: ColumnInfo) {
  const numbers = table.rows.map(values => toNumber(values[column.index])).filter((n): n is number => n !== undefined).sort((a, b) => a - b);
  return numbers.every((n, i) => i === 0 || n - numbers[i - 1] === 1);
}

export type KpiIcon = 'rows' | 'sum' | 'average' | 'range' | 'trophy';
export interface Kpi { id: string; label: string; value: string; raw: number | null; hint: string; icon: KpiIcon }
export interface DashboardChart { id: string; title: string; kind: ChartKind; data: ChartData }
export interface TopGroup { label: string; value: number; formatted: string; share: number }
export interface DashboardData {
  records: number;
  totalRecords: number;
  kpis: Kpi[];
  charts: DashboardChart[];
  top: { title: string; valueName: string; groups: TopGroup[] };
}
const percent = new Intl.NumberFormat('es-ES', { style: 'percent', maximumFractionDigits: 1 });

/** Recalcula KPIs, gráficos y tabla resumen para las filas que pasan los filtros. */
export function computeDashboard(table: DataTable, plan: DashboardPlan, filters: Filters = new Map()): DashboardData {
  const rows = applyFilters(table, filters);
  const metric = plan.primaryMetric !== undefined ? table.columns[plan.primaryMetric] : undefined;
  const second = plan.secondaryMetric !== undefined ? table.columns[plan.secondaryMetric] : undefined;
  const category = plan.primaryCategory !== undefined ? table.columns[plan.primaryCategory] : undefined;
  const category2 = plan.secondaryCategory !== undefined ? table.columns[plan.secondaryCategory] : undefined;
  const date = plan.date !== undefined ? table.columns[plan.date] : undefined;
  const filtered = rows.length !== table.rows.length;
  const kpis: Kpi[] = [{
    id: 'registros', label: 'Total registros', value: formatNumber(rows.length, 'entero'), raw: rows.length, icon: 'rows',
    hint: filtered ? 'de ' + formatNumber(table.rows.length, 'entero') + ' en la hoja' : table.columns.length + ' columnas analizadas',
  }];
  const numbers = metric ? rows.map(values => toNumber(values[metric.index])).filter((n): n is number => n !== undefined) : [];
  if (metric) {
    const sum = numbers.reduce((a, b) => a + b, 0);
    const average = numbers.length ? sum / numbers.length : null;
    const style = metric.style;
    if (style !== 'porcentaje') kpis.push({ id: 'suma', label: 'Suma de ' + metric.name, value: formatCompact(sum, style), raw: sum,
      icon: 'sum', hint: formatNumber(sum, style) + ' en ' + numbers.length + ' valores' });
    kpis.push({ id: 'promedio', label: 'Promedio de ' + metric.name, value: formatNumber(average, style === 'entero' ? 'decimal' : style),
      raw: average, icon: 'average', hint: 'Mediana ' + formatNumber(median(numbers), style === 'entero' ? 'decimal' : style) });
    kpis.push({ id: 'rango', label: 'Máximo / Mínimo', value: numbers.length ? formatCompact(Math.max(...numbers), style) : '—',
      raw: numbers.length ? Math.max(...numbers) : null, icon: 'range',
      hint: 'Mínimo ' + (numbers.length ? formatNumber(Math.min(...numbers), style) : '—') });
  }
  let top: DashboardData['top'] = { title: 'Top grupos', valueName: 'Registros', groups: [] };
  if (category) {
    const series = chartSeries(table, { labels: category.index, values: metric && metric.style !== 'porcentaje' ? [metric.index] : [],
      aggregate: metric && metric.style !== 'porcentaje' ? 'Suma' : 'Recuento', sortByValue: true }, rows);
    const data = series.datasets[0], total = data.data.reduce((a, b) => a + Math.max(0, b), 0);
    const groups = series.labels.map((label, i) => ({ label, value: data.data[i], formatted: formatNumber(data.data[i], data.style),
      share: total > 0 ? Math.max(0, data.data[i]) / total : 0 }));
    top = { title: 'Top ' + category.name, valueName: data.name, groups: groups.slice(0, 8) };
    const leader = groups[0];
    if (leader) kpis.push({ id: 'lider', label: category.name + ' líder', value: leader.label, raw: leader.value, icon: 'trophy',
      hint: leader.formatted + ' · ' + percent.format(leader.share) + ' del total' });
  }

  const charts: DashboardChart[] = [];
  const amount = metric && metric.style !== 'porcentaje' ? metric : undefined;
  const sumOf = (column?: ColumnInfo) => column ? [column.index] : [];
  if (category) charts.push({
    id: 'principal', kind: 'barras',
    title: (amount ? 'Suma de ' + amount.name : 'Registros') + ' por ' + category.name,
    data: chartSeries(table, { labels: category.index, values: sumOf(amount), aggregate: amount ? 'Suma' : 'Recuento', limit: 10, sortByValue: true }, rows),
  });
  const donutColumn = category2 ?? category;
  if (donutColumn) charts.push({
    id: 'distribucion', kind: 'anillo', title: 'Distribución por ' + donutColumn.name,
    data: chartSeries(table, { labels: donutColumn.index, values: [], aggregate: 'Recuento', limit: 8, sortByValue: true }, rows),
  });
  if (date) {
    const bucket = dateBucketFor(rows, date.index);
    charts.push({
      id: 'tendencia', kind: 'area',
      title: (amount ? 'Suma de ' + amount.name : 'Registros') + ' por ' + (bucket ?? 'fecha') + ' (' + date.name + ')',
      data: chartSeries(table, { labels: date.index, values: sumOf(amount), aggregate: amount ? 'Suma' : 'Recuento', dateBucket: bucket }, rows),
    });
  } else if (category && second && second !== metric) {
    charts.push({
      id: 'comparativa', kind: 'barras-h', title: (second.style === 'porcentaje' ? 'Promedio de ' : 'Suma de ') + second.name + ' por ' + category.name,
      data: chartSeries(table, { labels: category.index, values: [second.index], aggregate: second.style === 'porcentaje' ? 'Promedio' : 'Suma',
        limit: 10, sortByValue: true }, rows),
    });
  } else {
    const third = plan.categories.map(i => table.columns[i]).find(c => c !== category && c !== category2);
    if (third) charts.push({
      id: 'comparativa', kind: 'barras-h', title: 'Registros por ' + third.name,
      data: chartSeries(table, { labels: third.index, values: [], aggregate: 'Recuento', limit: 10, sortByValue: true }, rows),
    });
  }
  return { records: rows.length, totalRecords: table.rows.length, kpis: kpis.slice(0, 5), charts, top };
}
function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
