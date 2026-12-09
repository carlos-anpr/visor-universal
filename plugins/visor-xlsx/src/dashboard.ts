// Dashboard automático en 1 clic: análisis de la hoja activa, barra de filtros, KPIs, 3 gráficos Chart.js,
// tabla «Top grupos» y exportación a un informe HTML autocontenido.
import { Chart } from 'chart.js';
import { analyzeTable, computeDashboard } from './analysis.ts';
import type { DashboardData, DashboardPlan } from './analysis.ts';
import { chartConfig, renderPng, toBase64 } from './charts.ts';
import type { Theme } from './charts.ts';
import { actionButton, distinctValues, el, escapeHtml, extractTable, svgIcon } from './table.ts';
import type { AnalyticsContext, DataTable } from './table.ts';

const CHIP_LIMIT = 8;
export interface DashboardView {
  close(): void;
  /** Vuelve a analizar la hoja activa (llamar al cambiar de hoja o tras editar). */
  refresh(): void;
  onThemeChange(theme: Theme): void;
  readonly closed: boolean;
  /** Para pruebas: estado actual. */
  readonly charts: readonly Chart[];
  readonly data: DashboardData | undefined;
  setFilter(column: number, key: string | undefined): void;
}

export function openDashboard(ctx: AnalyticsContext, onClose: () => void = () => undefined): DashboardView {
  let theme = ctx.theme();
  let table: DataTable, plan: DashboardPlan, data: DashboardData | undefined;
  const filters = new Map<number, string>();
  let charts: Chart[] = [];
  let closed = false;

  const view = el('section', 'dashboard');
  view.dataset.theme = theme;
  view.setAttribute('role', 'region');
  view.setAttribute('aria-label', 'Dashboard automático');
  view.tabIndex = -1;
  const header = el('header', 'dash-header');
  const heading = el('div', 'dash-heading');
  const title = el('h2', 'dash-title'), subtitle = el('p', 'muted');
  heading.append(title, subtitle);
  const actions = el('div', 'dash-actions');
  const exportButton = actionButton('Exportar Dashboard HTML', 'download', 'primary');
  const back = actionButton('Volver a cuadrícula', 'close', 'plain');
  back.title = 'Volver a cuadrícula (Esc)';
  actions.append(exportButton, back);
  header.append(heading, actions);
  const filterBar = el('div', 'dash-filters');
  filterBar.setAttribute('role', 'toolbar');
  filterBar.setAttribute('aria-label', 'Filtros del dashboard');
  const kpiRow = el('div', 'kpis');
  kpiRow.setAttribute('role', 'list');
  const grid = el('div', 'dash-grid');
  const live = el('p', 'sr-only');
  live.setAttribute('aria-live', 'polite');
  view.append(header, filterBar, kpiRow, grid, live);
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  ctx.root.append(view);
  view.focus({ preventScroll: true });

  const destroyCharts = () => { for (const chart of charts) chart.destroy(); charts = []; };
  function close() {
    if (closed) return;
    closed = true;
    destroyCharts();
    view.remove();
    onClose();
    if (previous?.isConnected) previous.focus({ preventScroll: true });
  }
  back.addEventListener('click', close);
  view.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); close(); }
  });

  function analyze() {
    table = extractTable(ctx.model, ctx.sheet());
    plan = analyzeTable(table);
    for (const column of [...filters.keys()]) if (!plan.filters.includes(column)) filters.delete(column);
    title.replaceChildren(svgIcon('dashboard'), document.createTextNode('Dashboard · ' + table.sheetName));
    renderFilters();
    render();
  }
  function renderFilters() {
    filterBar.replaceChildren();
    if (!plan.filters.length) { filterBar.hidden = true; return; }
    filterBar.hidden = false;
    filterBar.append(svgIcon('filter'));
    for (const index of plan.filters) {
      const column = table.columns[index];
      const values = distinctValues(table, index);
      const group = el('div', 'filter-group');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', 'Filtrar por ' + column.name);
      group.append(el('span', 'filter-label', column.name));
      if (values.length <= CHIP_LIMIT) {
        const chips = [{ key: '', label: 'Todos' }, ...values].map(item => {
          const chip = el('button', 'chip', item.label);
          chip.type = 'button';
          chip.dataset.key = item.key;
          chip.setAttribute('aria-pressed', String((filters.get(index) ?? '') === item.key));
          chip.addEventListener('click', () => setFilter(index, item.key && filters.get(index) !== item.key ? item.key : undefined));
          return chip;
        });
        group.append(...chips);
      } else {
        const select = el('select', 'select');
        select.setAttribute('aria-label', 'Filtrar por ' + column.name);
        select.add(new Option('Todos', ''));
        for (const item of values) select.add(new Option(item.label + ' (' + item.count + ')', item.key));
        select.value = filters.get(index) ?? '';
        select.addEventListener('change', () => setFilter(index, select.value || undefined));
        group.append(select);
      }
      filterBar.append(group);
    }
    const clear = actionButton('Limpiar filtros', 'reset', 'plain');
    clear.classList.add('uvxla-clear');
    clear.disabled = !filters.size;
    clear.addEventListener('click', () => { filters.clear(); renderFilters(); render(); });
    filterBar.append(clear);
  }
  function setFilter(column: number, key: string | undefined) {
    if (key) filters.set(column, key); else filters.delete(column);
    renderFilters();
    render();
  }
  function render() {
    destroyCharts();
    kpiRow.replaceChildren(); grid.replaceChildren();
    if (!table.rows.length) {
      data = undefined;
      subtitle.textContent = 'Sin datos tabulares';
      grid.append(el('p', 'empty', 'No se encontró una tabla con encabezados y filas de datos en esta hoja.'));
      exportButton.disabled = true;
      return;
    }
    data = computeDashboard(table, plan, filters);
    exportButton.disabled = false;
    subtitle.textContent = data.records + (filters.size ? ' de ' + data.totalRecords : '') + ' registros · ' +
      table.columns.length + ' columnas · análisis automático';
    live.textContent = 'Dashboard actualizado: ' + data.records + ' registros.';
    for (const kpi of data.kpis) {
      const card = el('article', 'kpi');
      card.setAttribute('role', 'listitem');
      card.dataset.kpi = kpi.id;
      const badge = el('span', 'kpi-icon'); badge.append(svgIcon(kpi.icon));
      const value = el('strong', 'kpi-value', kpi.value);
      value.title = kpi.value;
      card.append(badge, el('span', 'kpi-label', kpi.label), value, el('span', 'kpi-hint', kpi.hint));
      kpiRow.append(card);
    }
    for (const spec of data.charts) {
      const card = el('article', 'card');
      card.dataset.chart = spec.id;
      const box = el('div', 'chart-box');
      const canvas = el('canvas', 'chart-canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', spec.title);
      box.append(canvas);
      card.append(el('h3', 'card-title', spec.title), box);
      grid.append(card);
      if (!spec.data.labels.length) { box.replaceChildren(el('p', 'empty', 'Sin datos para los filtros actuales.')); continue; }
      charts.push(new Chart(canvas, chartConfig(spec.kind, spec.data, theme)));
    }
    grid.append(topCard(data));
  }
  function topCard(current: DashboardData) {
    const card = el('article', 'card top');
    card.append(el('h3', 'card-title', current.top.title));
    const list = el('table', 'top-table');
    const head = list.createTHead().insertRow();
    for (const text of ['Grupo', current.top.valueName, '% del total']) {
      const th = document.createElement('th'); th.scope = 'col'; th.textContent = text; head.append(th);
    }
    const body = list.createTBody();
    for (const group of current.top.groups) {
      const row = body.insertRow();
      row.insertCell().textContent = group.label;
      const value = row.insertCell(); value.className = 'uvxla-num'; value.textContent = group.formatted;
      const share = row.insertCell(); share.className = 'uvxla-share';
      const bar = el('span', 'progress'); bar.style.setProperty('--uvxla-bar', (group.share * 100).toFixed(1) + '%');
      share.append(bar, el('span', 'share-text', (group.share * 100).toFixed(1).replace('.', ',') + ' %'));
    }
    if (!current.top.groups.length) card.append(el('p', 'empty', 'Sin columnas categóricas para agrupar.'));
    else card.append(list);
    return card;
  }
  exportButton.addEventListener('click', async () => {
    if (!data) return;
    exportButton.disabled = true;
    try {
      const html = await dashboardHtml(ctx.root, table, data, theme, ctx.host.fileName, filtersText());
      const base = ctx.host.fileName.replace(/\.[^.]+$/, '');
      const target = await ctx.host.pickSavePath(base + ' - dashboard.html', [{ name: 'Página HTML', extensions: ['html'] }]);
      if (!target) return;
      await ctx.host.saveFile(new TextEncoder().encode(html), target);
      ctx.host.notify('Dashboard exportado como HTML.', 'success');
    } catch (error) {
      ctx.host.notify(error instanceof Error ? error.message : 'No se pudo exportar el dashboard.', 'error');
    } finally { if (!closed) exportButton.disabled = !data; }
  });
  function filtersText() {
    return [...filters].map(([column, key]) => table.columns[column].name + ': ' +
      (distinctValues(table, column).find(item => item.key === key)?.label ?? key)).join(' · ');
  }

  analyze();
  return {
    close,
    refresh() { if (!closed) analyze(); },
    onThemeChange(next) { theme = next; view.dataset.theme = next; if (!closed) render(); },
    get closed() { return closed; },
    get charts() { return charts; },
    get data() { return data; },
    setFilter,
  };
}

/** Informe HTML autocontenido: KPIs, imágenes PNG (base64) de los gráficos y tabla resumen. */
export async function dashboardHtml(host: HTMLElement, table: DataTable, data: DashboardData, theme: Theme, fileName: string, filters: string) {
  const images: string[] = [];
  for (const spec of data.charts) {
    if (!spec.data.labels.length) continue;
    const png = await renderPng(host, spec.kind, spec.data, theme, undefined, 720, 400);
    images.push('<figure><figcaption>' + escapeHtml(spec.title) + '</figcaption><img alt="' + escapeHtml(spec.title) +
      '" src="data:image/png;base64,' + toBase64(png) + '"></figure>');
  }
  const dark = theme === 'dark';
  const date = new Date().toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' });
  const kpis = data.kpis.map(kpi => '<div class="kpi"><span>' + escapeHtml(kpi.label) + '</span><strong>' + escapeHtml(kpi.value) +
    '</strong><small>' + escapeHtml(kpi.hint) + '</small></div>').join('');
  const rows = data.top.groups.map(group => '<tr><td>' + escapeHtml(group.label) + '</td><td class="n">' + escapeHtml(group.formatted) +
    '</td><td><span class="bar"><i style="width:' + (group.share * 100).toFixed(1) + '%"></i></span> ' +
    (group.share * 100).toFixed(1).replace('.', ',') + ' %</td></tr>').join('');
  return '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Dashboard · ' + escapeHtml(table.sheetName) + '</title><style>' +
    ':root{color-scheme:' + (dark ? 'dark' : 'light') + ';--bg:' + (dark ? '#0B1120' : '#F5F7FB') + ';--card:' + (dark ? '#111827' : '#FFFFFF') +
    ';--text:' + (dark ? '#E2E8F0' : '#0F172A') + ';--muted:' + (dark ? '#94A3B8' : '#64748B') + ';--line:' + (dark ? '#1F2937' : '#E2E8F0') +
    ';--accent:' + (dark ? '#818CF8' : '#4F46E5') + '}*{box-sizing:border-box}body{margin:0;padding:32px;background:var(--bg);color:var(--text);' +
    'font:14px/1.5 "Segoe UI Variable","Segoe UI",system-ui,"Noto Sans",Cantarell,"Liberation Sans","DejaVu Sans",sans-serif}h1{margin:0;font-size:24px}p.meta{color:var(--muted);margin:4px 0 24px}' +
    '.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin-bottom:20px}' +
    '.kpi,figure,.top{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px 18px;margin:0;box-shadow:0 1px 2px rgb(15 23 42/.06)}' +
    '.kpi span{display:block;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em}.kpi strong{display:block;font-size:24px;margin:6px 0 2px}' +
    '.kpi small{color:var(--muted)}.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:16px;margin-bottom:20px}' +
    'figcaption{font-weight:600;margin-bottom:8px}img{width:100%;height:auto;border-radius:8px}table{width:100%;border-collapse:collapse}' +
    'th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left}th{color:var(--muted);font-weight:600;font-size:12px}' +
    '.n{text-align:right;font-variant-numeric:tabular-nums}.bar{display:inline-block;width:120px;height:8px;border-radius:99px;background:var(--line);vertical-align:middle;overflow:hidden}' +
    '.bar i{display:block;height:100%;background:var(--accent);border-radius:99px}footer{margin-top:24px;color:var(--muted);font-size:12px}' +
    '</style></head><body><h1>Dashboard · ' + escapeHtml(table.sheetName) + '</h1><p class="meta">' + escapeHtml(fileName) + ' · ' +
    data.records + ' de ' + data.totalRecords + ' registros' + (filters ? ' · Filtros: ' + escapeHtml(filters) : '') + ' · ' + escapeHtml(date) +
    '</p><section class="kpis">' + kpis + '</section><section class="charts">' + images.join('') + '</section>' +
    '<section class="top"><h2 style="margin:0 0 8px;font-size:16px">' + escapeHtml(data.top.title) + '</h2><table><thead><tr><th>Grupo</th><th class="n">' +
    escapeHtml(data.top.valueName) + '</th><th>% del total</th></tr></thead><tbody>' + rows + '</tbody></table></section>' +
    '<footer>Generado con Visor Universal · visor-xlsx</footer></body></html>';
}
