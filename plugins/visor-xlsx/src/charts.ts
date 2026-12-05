// Gráficos desde selección u hoja: configuración Chart.js con paleta 2026 (clara/oscura), panel interactivo,
// exportación PNG y vista previa bajo CSP estricta.
import {
  ArcElement, BarController, BarElement, CategoryScale, Chart, DoughnutController, Filler, Legend, LinearScale, LineController,
  LineElement, PieController, PointElement, Title, Tooltip,
} from 'chart.js';
import type { ChartConfiguration, Plugin } from 'chart.js';
import { analyzeTable, CHART_KINDS, chartSeries, dateBucketFor, SERIES_AGGREGATES } from './analysis.ts';
import type { ChartData, ChartKind, SeriesAggregate } from './analysis.ts';
import { actionButton, el, extractTable, formatAxis, formatNumber, labeledSelect, openModal } from './table.ts';
import type { AnalyticsContext, DataTable } from './table.ts';
export { toBase64 } from './objects.ts';

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, DoughnutController, PieController, ArcElement,
  CategoryScale, LinearScale, Filler, Legend, Tooltip, Title);

export type Theme = 'light' | 'dark';
export const THEMES = {
  light: {
    text: '#334155', muted: '#64748B', grid: 'rgba(148, 163, 184, 0.28)', background: '#FFFFFF',
    series: ['#4F46E5', '#0EA5E9', '#14B8A6', '#F59E0B', '#F43F5E', '#8B5CF6', '#22C55E', '#EC4899', '#F97316', '#64748B'],
  },
  dark: {
    text: '#E2E8F0', muted: '#94A3B8', grid: 'rgba(148, 163, 184, 0.18)', background: '#111827',
    series: ['#818CF8', '#38BDF8', '#2DD4BF', '#FBBF24', '#FB7185', '#A78BFA', '#4ADE80', '#F472B6', '#FB923C', '#94A3B8'],
  },
} as const;
const alpha = (hex: string, a: number) => hex + Math.round(a * 255).toString(16).padStart(2, '0');
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const palettes = {
  'Vibrante 2026': undefined,
  Pastel: ['#9B8AFB', '#6BC4D9', '#77CAA7', '#E6A65C', '#EF8DA8', '#AE9CCC', '#C3C56E', '#E6A7D1'],
  Océano: ['#0EA5E9', '#0D9488', '#6366F1', '#22C1B3', '#3B82F6', '#66A9CC', '#628BD5', '#55C793'],
  Cálida: ['#D76439', '#E39A26', '#D65172', '#BA6C8F', '#CE7A43', '#C0A440', '#C34C44', '#E57E6B'],
  Corporativa: ['#4266A0', '#16887D', '#B27A39', '#7863A4', '#517B9D', '#7F893A', '#9E556B', '#8A7181'],
} as const;
type ColorOptions = { palette?: keyof typeof palettes; varied?: boolean };
function paletteColor(palette: readonly string[], index: number) {
  const color = palette[index % palette.length];
  const cycle = Math.floor(index / palette.length);
  if (!cycle) return color;
  const level = Math.ceil(cycle / 2);
  const mix = 0.64 * level / (level + 3);
  const target = cycle % 2 ? 255 : 0;
  return '#' + [1, 3, 5].map(offset => {
    const channel = parseInt(color.slice(offset, offset + 2), 16);
    return Math.round(channel + (target - channel) * mix).toString(16).padStart(2, '0');
  }).join('');
}

export interface ChartOptions extends ColorOptions { title?: string; animate?: boolean; background?: boolean; legend?: boolean }
/** Configuración Chart.js para un tipo de gráfico y unas series ya agregadas. */
export function chartConfig(kind: ChartKind, data: ChartData, theme: Theme, options: ChartOptions = {}): ChartConfiguration {
  const colors = THEMES[theme];
  const circular = kind === 'tarta' || kind === 'anillo';
  const line = kind === 'lineas' || kind === 'area';
  const many = data.labels.length > 60;
  const seriesColors = palettes[options.palette ?? 'Vibrante 2026'] ?? colors.series;
  const byCategory = options.varied !== false && data.datasets.length === 1;
  const datasets = data.datasets.map((set, i) => {
    const color = paletteColor(seriesColors, i);
    const categoryColors = !line && byCategory ? set.data.map((_, j) => paletteColor(seriesColors, j)) : undefined;
    if (circular) return {
      label: set.name, data: set.data, borderColor: colors.background, borderWidth: 2, hoverOffset: 8, borderRadius: 6,
      backgroundColor: categoryColors?.map(value => alpha(value, 0.88)) ?? alpha(color, 0.88),
      hoverBackgroundColor: categoryColors ?? color,
    };
    if (line) return {
      label: set.name, data: set.data, borderColor: color, backgroundColor: alpha(color, kind === 'area' ? 0.23 : 0.10),
      fill: 'origin', tension: 0.25, borderWidth: 2.5,
      pointRadius: many ? 2 : 3.5, pointHoverRadius: 5, pointBackgroundColor: color,
      pointBorderColor: colors.background, pointBorderWidth: 1.4,
    };
    return {
      label: set.name, data: set.data, borderRadius: 6, borderSkipped: false, maxBarThickness: 46,
      backgroundColor: categoryColors?.map(value => alpha(value, 0.88)) ?? alpha(color, 0.88),
      hoverBackgroundColor: categoryColors ?? color,
    };
  });
  const styles = data.datasets.map(set => set.style);
  const valueAxis = {
    beginAtZero: true, grid: { color: colors.grid }, border: { display: false },
    ticks: { color: colors.muted, callback: (value: string | number) => formatAxis(Number(value), styles[0]) },
  };
  const labelAxis = { grid: { display: false }, border: { color: colors.grid }, ticks: { color: colors.muted, maxRotation: 45, autoSkip: true } };
  const horizontal = kind === 'barras-h';
  const background: Plugin = {
    id: 'uvxlaBackground',
    beforeDraw(chart) {
      const { ctx, width, height } = chart;
      ctx.save(); ctx.fillStyle = colors.background; ctx.fillRect(0, 0, width, height); ctx.restore();
    },
  };
  return {
    type: circular ? (kind === 'tarta' ? 'pie' : 'doughnut') : line ? 'line' : 'bar',
    data: { labels: data.labels, datasets: datasets as ChartConfiguration['data']['datasets'] },
    plugins: options.background ? [background] : [],
    options: {
      responsive: options.animate !== false, maintainAspectRatio: false,
      animation: options.animate === false || reducedMotion() ? false : { duration: 380, easing: 'easeOutCubic' },
      indexAxis: horizontal ? 'y' : 'x',
      layout: { padding: 8 },
      ...(circular ? { cutout: kind === 'anillo' ? '62%' : 0 } : {}),
      interaction: { mode: circular ? 'nearest' : 'index', intersect: circular },
      plugins: {
        title: { display: !!options.title, text: options.title, color: colors.text, font: { size: 15, weight: 600 }, padding: { bottom: 12 } },
        legend: {
          display: options.legend ?? (circular || data.datasets.length > 1), position: circular ? 'right' : 'top',
          labels: { color: colors.text, usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 14 },
        },
        tooltip: {
          backgroundColor: theme === 'dark' ? '#0B1220' : '#0F172A', padding: 10, cornerRadius: 8,
          callbacks: {
            label: item => {
              const style = styles[item.datasetIndex] ?? 'decimal';
              const value = typeof item.raw === 'number' ? item.raw : Number(item.parsed);
              if (!circular) return ' ' + item.dataset.label + ': ' + formatNumber(value, style);
              const total = (item.dataset.data as number[]).reduce((a, b) => a + b, 0);
              return ' ' + item.label + ': ' + formatNumber(value, style) + (total ? ' (' + (value / total * 100).toFixed(1).replace('.', ',') + ' %)' : '');
            },
          },
        },
      },
      ...(circular ? {} : { scales: horizontal ? { x: valueAxis, y: labelAxis } : { x: labelAxis, y: valueAxis } }),
    } as ChartConfiguration['options'],
  } as ChartConfiguration;
}

/** Renderiza el gráfico fuera de pantalla (sin animación, fondo opaco, 2×) y devuelve los bytes PNG. */
export async function renderPng(host: HTMLElement, kind: ChartKind, data: ChartData, theme: Theme, title?: string,
  width = 960, height = 540, tint: ColorOptions = {}): Promise<Uint8Array> {
  const box = el('div', 'offscreen');
  const canvas = el('canvas', 'offscreen-canvas');
  canvas.width = width; canvas.height = height;
  canvas.style.width = width + 'px'; canvas.style.height = height + 'px';
  box.append(canvas);
  host.append(box);
  const config = chartConfig(kind, data, theme, { ...tint, title, animate: false, background: true });
  config.options = { ...config.options, devicePixelRatio: 2 };
  const chart = new Chart(canvas, config);
  try {
    chart.update('none');
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('No se pudo generar la imagen del gráfico.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    chart.destroy();
    box.remove();
  }
}

// ───────────── Panel «Gráficos» ─────────────
export interface ChartPanel { close(): void; refresh(): void; onThemeChange(theme: Theme): void; readonly chart: Chart | undefined }
export function openChartPanel(ctx: AnalyticsContext): ChartPanel {
  let table: DataTable = extractTable(ctx.model, ctx.sheet(), ctx.selection());
  let chart: Chart | undefined;
  let theme = ctx.theme();
  const destroyChart = () => { chart?.destroy(); chart = undefined; };
  const modal = openModal(ctx, 'Gráficos', 'chart', destroyChart, true);
  const layout = el('div', 'chart-layout');
  const controls = el('div', 'chart-controls');
  const stage = el('div', 'chart-stage');
  const canvasBox = el('div', 'chart-box large');
  const canvas = el('canvas', 'chart-canvas');
  canvas.setAttribute('role', 'img');
  const message = el('p', 'empty');
  canvasBox.append(canvas);
  stage.append(canvasBox, message);
  layout.append(controls, stage);
  modal.body.append(layout);
  const exportButton = actionButton('Exportar PNG', 'download', 'plain');
  const insertButton = actionButton('Insertar en hoja', 'image', 'primary');
  modal.footer.append(exportButton, insertButton);

  let state: { kind: ChartKind; labels: number; values: number[]; aggregate: SeriesAggregate; title: string; sortByValue: boolean } & ColorOptions;
  let titleEdited = false;
  let kindSelect: HTMLSelectElement, labelSelect: HTMLSelectElement, aggregateSelect: HTMLSelectElement;
  let titleInput: HTMLInputElement, sortInput: HTMLInputElement, variedInput: HTMLInputElement, paletteSelect: HTMLSelectElement;
  let inserting = false;
  const valueChecks: HTMLInputElement[] = [];

  function build() {
    controls.replaceChildren(); valueChecks.length = 0; titleEdited = false;
    const plan = analyzeTable(table);
    const numeric = table.columns.filter(c => c.kind === 'número');
    const labelDefault = plan.primaryCategory ?? plan.date ?? table.columns.find(c => c.kind === 'texto')?.index ?? 0;
    state = { kind: 'barras', labels: labelDefault, values: plan.primaryMetric !== undefined ? [plan.primaryMetric] : [],
      aggregate: plan.primaryMetric !== undefined ? 'Suma' : 'Recuento', title: '', sortByValue: false };
    const kind = labeledSelect('Tipo de gráfico', Object.entries(CHART_KINDS).map(([value, text]) => ({ value, text })), state.kind);
    const labels = labeledSelect('Etiquetas (eje X)', table.columns.map(c => ({ value: String(c.index), text: c.name })), String(state.labels));
    const aggregate = labeledSelect('Agregación', SERIES_AGGREGATES.map(a => ({ value: a, text: a })), state.aggregate);
    const values = el('fieldset', 'checks');
    values.append(el('legend', 'field-label', 'Valores (eje Y)'));
    if (!numeric.length) values.append(el('p', 'muted', 'No hay columnas numéricas: se usará el recuento.'));
    for (const column of numeric) {
      const label = el('label', 'check');
      const input = document.createElement('input');
      input.type = 'checkbox'; input.value = String(column.index); input.checked = state.values.includes(column.index);
      label.append(input, document.createTextNode(column.name));
      values.append(label); valueChecks.push(input);
    }
    const titleWrap = el('label', 'field');
    titleWrap.append(el('span', 'field-label', 'Título'));
    titleInput = el('input', 'input');
    titleInput.addEventListener('input', () => { titleEdited = true; });
    titleWrap.append(titleInput);
    const sortWrap = el('label', 'check');
    sortInput = document.createElement('input'); sortInput.type = 'checkbox';
    sortWrap.append(sortInput, document.createTextNode('Ordenar por valor (mayor primero)'));
    const palette = labeledSelect('Paleta de colores', Object.keys(palettes).map(value => ({ value, text: value })), 'Vibrante 2026');
    paletteSelect = palette.select;
    const varied = el('label', 'check');
    variedInput = document.createElement('input');
    variedInput.type = 'checkbox'; variedInput.checked = true;
    varied.append(variedInput, document.createTextNode('Colores variados'));
    controls.append(kind.wrap, labels.wrap, values, aggregate.wrap, titleWrap, palette.wrap, varied, sortWrap);
    kindSelect = kind.select; labelSelect = labels.select; aggregateSelect = aggregate.select;
    draw();
  }
  function read() {
    state.kind = kindSelect.value as ChartKind;
    state.labels = Number(labelSelect.value);
    state.values = valueChecks.filter(input => input.checked).map(input => Number(input.value));
    state.aggregate = aggregateSelect.value as SeriesAggregate;
    state.sortByValue = sortInput.checked;
    state.palette = paletteSelect.value as keyof typeof palettes;
    state.varied = variedInput.checked;
  }
  function series(): ChartData {
    const circular = state.kind === 'tarta' || state.kind === 'anillo';
    const values = circular ? state.values.slice(0, 1) : state.values;
    const column = table.columns[state.labels];
    return chartSeries(table, {
      labels: state.labels, values, aggregate: state.aggregate, sortByValue: state.sortByValue,
      limit: state.aggregate === 'Sin agrupar' ? undefined : circular ? 8 : 30,
      dateBucket: column?.kind === 'fecha' && state.aggregate !== 'Sin agrupar' ? dateBucketFor(table.rows, state.labels) : undefined,
    });
  }
  function autoTitle(data: ChartData) {
    const names = data.datasets.map(set => set.name).join(', ');
    return names + ' por ' + table.columns[state.labels].name;
  }
  let current: ChartData | undefined;
  function draw() {
    destroyChart();
    current = undefined;
    if (!table.rows.length) return fail('No se encontraron filas de datos en esta hoja o selección.');
    try {
      read();
      current = series();
      if (!titleEdited) titleInput.value = autoTitle(current);
      state.title = titleInput.value.trim();
      canvas.setAttribute('aria-label', state.title || 'Gráfico');
      chart = new Chart(canvas, chartConfig(state.kind, current, theme, state));
      message.textContent = '';
      canvasBox.hidden = false;
      exportButton.disabled = false; insertButton.disabled = inserting;
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
  }
  function fail(text: string) {
    canvasBox.hidden = true; message.textContent = text;
    exportButton.disabled = insertButton.disabled = true;
  }
  exportButton.addEventListener('click', async () => {
    if (!current) return;
    try {
      const png = await renderPng(ctx.root, state.kind, current, theme, state.title, 960, 540, state);
      const target = await ctx.host.pickSavePath('grafico.png', [{ name: 'Imagen PNG', extensions: ['png'] }]);
      if (!target) return;
      await ctx.host.saveFile(png, target);
      ctx.host.notify('Gráfico exportado como PNG.', 'success');
    } catch (error) {
      ctx.host.notify(error instanceof Error ? error.message : 'No se pudo exportar el gráfico.', 'error');
    }
  });
  insertButton.addEventListener('click', async () => {
    if (!current || inserting) return;
    inserting = true;
    insertButton.disabled = true;
    try {
      const title = state.title;
      const png = await renderPng(ctx.root, state.kind, current, theme, title, 960, 540, state);
      if (modal.closed) return;
      modal.close();
      ctx.insertChart(png, table.rect, title);
      ctx.host.notify('Gráfico insertado en la hoja', 'success');
    } catch (error) {
      ctx.host.notify(error instanceof Error ? error.message : 'No se pudo insertar el gráfico.', 'error');
    } finally {
      inserting = false;
      insertButton.disabled = !current;
    }
  });
  controls.addEventListener('input', draw);
  build();
  return {
    close: modal.close,
    refresh() { if (!modal.closed) { table = extractTable(ctx.model, ctx.sheet(), ctx.selection()); build(); } },
    onThemeChange(next) { theme = next; modal.root.dataset.theme = next; if (!modal.closed) draw(); },
    get chart() { return chart; },
  };
}
