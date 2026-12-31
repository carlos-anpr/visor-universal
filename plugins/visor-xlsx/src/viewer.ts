import type { Cell, Worksheet } from 'exceljs';
import { address, fromAddress, letters, MAX_COL, MAX_ROW } from './contract.ts';
import type { Host, Position, Rect } from './contract.ts';
import { restore, remember } from './doc-state.ts';
import { button, element, field, select, textArea } from './dom.ts';
import type { Scalar } from './formula-engine.ts';
import type { ChartPanel } from './charts.ts';
import type { DashboardView } from './dashboard.ts';
import { Grid } from './grid.ts';
import { loadEmbeddedDrawings } from './embedded-drawings.ts';
import { categoryColors, colorGroups, fill, pastels, vivid, zebra } from './group-coloring.ts';
import type { Coloring, Rule } from './group-coloring.ts';
import { autoFormula, borders, cellLimit, copyText, decimals, each, fillRange, filterRows, filterValues, pasteText } from './operations.ts';
import type { PivotPanel } from './pivot.ts';
import type { AnalyticsContext } from './table.ts';
import { formats, inputValue, Spreadsheet } from './workbook.ts';
import { defaultRowPixels } from './objects.ts';
import type { SheetImage } from './objects.ts';

const xlsxFilter = { name: 'Libro de Excel', extensions: ['xlsx'] };
const csvFilter = { name: 'CSV', extensions: ['csv'] };
const tsvFilter = { name: 'TSV', extensions: ['tsv'] };
const basename = (path: string) => path.split(/[\\/]/).at(-1) ?? path;
const extensionOf = (path: string) => basename(path).split('.').at(-1)?.toLowerCase() ?? '';
const docName = (path: string, ext: string) => basename(path).replace(/\.[^.]+$/, '') + '.' + ext;
const numeric = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 8 });
const legacy = new Set(['xls', 'xlsm', 'ods']);
type Tint = 'fill' | 'text';
type SearchMatch = Position & { sheet: number };
interface SheetView { filters: boolean; values: Map<number, Set<string>>; freezeRow: boolean; freezeCol: boolean }
function viewFor(sheet: Worksheet): SheetView {
  const freeze = sheet.views?.find(view => view.state === 'frozen');
  return { filters: !!sheet.autoFilter, values: new Map(),
    freezeRow: !!(freeze && 'ySplit' in freeze && freeze.ySplit), freezeCol: !!(freeze && 'xSplit' in freeze && freeze.xSplit) };
}

export async function createPlugin(container: HTMLElement, host: Host) {
  let path = host.filePath;
  let extension = extensionOf(path);
  const model = await Spreadsheet.open(await host.readFile(), extension).catch((cause: unknown) => {
    throw new Error('No se pudo abrir la hoja de cálculo ' + host.fileName + '.', { cause });
  });
  const drawings = await loadEmbeddedDrawings(model.sourceBytes).catch(() => undefined);
  const state = restore(path);
  let zoom = state.zoom;
  let sheets = model.book.worksheets;
  let sheet = sheets[Math.min(state.activeSheet, sheets.length - 1)];
  let projection: number[] | undefined;
  let view = viewFor(sheet);
  const perSheet = new Map<number, SheetView>([[sheet.id, view]]);
  const events = new AbortController();
  const { signal } = events;
  let busy = false, destroyed = false;
  let printContent: HTMLElement | undefined;
  let printTimer = 0;
  let panel: HTMLElement | undefined;
  let previousTrigger: HTMLElement | undefined;
  let matchIndex = -1;
  let matches: SearchMatch[] = [];
  let formulaOrigin = '';
  let formulaTarget = '';

  const root = element('section', 'root');
  root.dataset.theme = host.theme;
  const toolbar = element('div', 'toolbar');
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Herramientas de la hoja de cálculo');
  const formulaBar = element('div', 'formula-bar');
  const nameBox = field('Nombre o rango', 'A1');
  nameBox.classList.add('uvxls-name');
  const formulaField = textArea('Barra de fórmulas');
  formulaField.classList.add('uvxls-formula');
  const fx = element('span', 'fx', 'fx');
  fx.setAttribute('aria-hidden', 'true');
  formulaBar.append(nameBox, fx, formulaField);
  const tabs = element('div', 'tabs');
  const tabList = element('div', 'tab-list');
  const tabButtons = new Map<number, HTMLButtonElement>();
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Hojas del libro');
  const addSheet = button('Nueva hoja', 'plus');
  addSheet.classList.add('uvxls-add-sheet');
  tabs.append(tabList, addSheet);

  const search = element('div', 'search');
  search.setAttribute('role', 'search');
  search.setAttribute('aria-label', 'Buscar y reemplazar');
  search.hidden = true;
  const query = field('Buscar en las celdas');
  const replacement = field('Reemplazar por');
  const scope = select('Ámbito de búsqueda', ['Hoja actual', 'Todo el libro']);
  const searchCount = element('output', 'search-count', '0 de 0');
  searchCount.setAttribute('aria-live', 'polite');
  const findPrevious = button('Coincidencia anterior', 'up');
  const findNext = button('Coincidencia siguiente', 'down');
  const replaceOne = button('Reemplazar');
  const replaceAll = button('Reemplazar todo');
  const searchClose = button('Cerrar búsqueda', 'close');
  const searchLine = element('div', 'search-line');
  searchLine.append(query, searchCount, findPrevious, findNext, searchClose);
  const replacementLine = element('div', 'search-line');
  replacementLine.append(replacement, replaceOne, replaceAll);
  search.append(searchLine, scope, replacementLine);

  const grid = new Grid(model, sheet, {
    selected: selectionChanged,
    edited: (pos, value, wrap) => act(() => editValue(pos, value, wrap)),
    fill: (range, end) => act(() => {
      fillRange(model, sheet, range, end);
      grid.choose(end, true);
      changed();
    }),
    resized: (axis, sizes) => act(() => {
      model.batch(() => {
        for (const { index, pixels } of sizes) model.size(sheet, axis, index, axis === 'row' ? pixels * 3 / 4 : Math.max(1, (pixels - 5) / 7));
      });
      changed();
    }),
    objectChanged: (id, frame) => act(() => {
      model.updateImage(sheet, id, frame);
      changed();
    }),
    objectDownload: object => { void downloadObject(object); },
    context: cellMenu,
    filter: filterMenu,
    zoom: delta => setZoom(zoom + delta),
  }, drawings);

  function group(label: string) {
    const node = element('div', 'toolbar-group');
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', label);
    toolbar.append(node);
    return node;
  }
  function tool(group: HTMLElement, label: string, image: string | undefined, callback: (trigger: HTMLButtonElement) => void, text?: string) {
    const trigger = button(label, image, text);
    trigger.addEventListener('click', () => act(() => callback(trigger)));
    group.append(trigger);
    return trigger;
  }
  const file = group('Archivo');
  const saveButton = tool(file, 'Guardar (Ctrl+S)', 'save', () => { void save(false); });
  const fileMenu = tool(file, 'Guardar como, exportar e imprimir', 'down', fileOptions);
  fileMenu.classList.add('uvxls-split');
  tool(file, 'Deshacer (Ctrl+Z)', 'undo', () => history(false));
  tool(file, 'Rehacer (Ctrl+Y)', 'redo', () => history(true));

  const font = group('Fuente');
  const bold = tool(font, 'Negrita (Ctrl+B)', 'bold', () => toggleFont('bold'));
  const italic = tool(font, 'Cursiva (Ctrl+I)', 'italic', () => toggleFont('italic'));
  const underline = tool(font, 'Subrayado (Ctrl+U)', 'underline', () => toggleFont('underline'));
  tool(font, 'Color de relleno', 'fill', trigger => palette(trigger, 'fill'));
  tool(font, 'Color de texto', 'text', trigger => palette(trigger, 'text'));
  tool(font, 'Bordes', 'border', borderMenu);

  const align = group('Alineación');
  const left = tool(align, 'Alinear a la izquierda', 'left', () => alignment('left'));
  const center = tool(align, 'Centrar', 'center', () => alignment('center'));
  const right = tool(align, 'Alinear a la derecha', 'right', () => alignment('right'));
  const wrap = tool(align, 'Ajustar texto', 'wrap', () => {
    const wrapText = !sheet.findCell(grid.active.row, grid.active.col)?.master.alignment?.wrapText;
    applyStyle(cell => { cell.alignment = { ...cell.alignment, wrapText }; });
  });
  tool(align, 'Combinar o separar celdas', 'merge', () => {
    model.merge(sheet, grid.rect); changed();
  });

  const numbers = group('Formato numérico');
  const format = select('Formato numérico', Object.keys(formats));
  format.classList.add('uvxls-number-format');
  format.addEventListener('change', () => act(() => applyStyle(cell => { cell.numFmt = formats[format.value as keyof typeof formats]; })));
  numbers.append(format);
  tool(numbers, 'Aumentar decimales', undefined, () => applyStyle(cell => decimals(cell, 1)), '+0');
  tool(numbers, 'Reducir decimales', undefined, () => applyStyle(cell => decimals(cell, -1)), '−0');

  const data = group('Datos');
  const coloring = tool(data, 'Colorear por grupos', 'groups', groupMenu, 'Colorear por grupos');
  coloring.classList.add('uvxls-primary');
  tool(data, 'Autosuma', undefined, sumMenu, 'Σ');
  tool(data, 'Ordenar A → Z', 'ascending', () => sort(true));
  tool(data, 'Ordenar Z → A', 'descending', () => sort(false));
  const filterToggle = tool(data, 'Filtrar', 'filter', () => {
    view.filters = !view.filters;
    if (!view.filters) view.values.clear();
    renderGrid();
  });

  let pivotPanel: PivotPanel | undefined, chartPanel: ChartPanel | undefined, dashboard: DashboardView | undefined;
  let analysisRequest = 0;
  const analytics: AnalyticsContext = {
    root, host, model,
    sheet: () => sheet,
    selection: () => {
      const rect = grid.rect;
      return grid.selection === 'cells' && rect.bottom > rect.top && rect.right > rect.left ? rect : undefined;
    },
    theme: () => root.dataset.theme === 'dark' ? 'dark' : 'light',
    changed: id => changed(id ?? sheet.id),
    insertChart: (png, beside, title) => {
      const col = Math.min(MAX_COL, beside.right + 2);
      const row = model.images(sheet).reduce((next, image) =>
        image.col === col ? Math.max(next, image.row + Math.ceil(image.height / defaultRowPixels(sheet)) + 1) : next, beside.top);
      const id = model.insertImage(sheet, png, { col, row: Math.min(MAX_ROW, row), offsetX: 6, offsetY: 6, width: 640, height: 360 }, title);
      changed();
      grid.showObject(id);
    },
  };
  const analysis = group('Análisis');
  tool(analysis, 'Tabla dinámica', 'pivot', () => {
    void loadAnalysis(async () => {
      const { openPivotPanel } = await import('./pivot.ts');
      return () => { pivotPanel = openPivotPanel(analytics); };
    });
  }, 'Tabla dinámica');
  tool(analysis, 'Gráficos', 'chart', () => {
    void loadAnalysis(async () => {
      const { openChartPanel } = await import('./charts.ts');
      return () => { chartPanel = openChartPanel(analytics); };
    });
  }, 'Gráficos');
  const dashboardToggle = tool(analysis, 'Dashboard automático', 'dashboard', () => {
    if (dashboard && !dashboard.closed) { dashboard.close(); return; }
    void loadAnalysis(async () => {
      const { openDashboard } = await import('./dashboard.ts');
      return () => {
        dashboard = openDashboard(analytics, () => {
          dashboardToggle.setAttribute('aria-pressed', 'false');
          if (!destroyed) grid.focus();
        });
        dashboardToggle.setAttribute('aria-pressed', 'true');
      };
    });
  }, 'Dashboard');
  dashboardToggle.classList.add('uvxls-primary');
  async function loadAnalysis(load: () => Promise<() => void>) {
    closeAnalytics();
    grid.closeEditor(true);
    const request = analysisRequest;
    try {
      const open = await load();
      if (!destroyed && request === analysisRequest) act(open);
    } catch {
      if (!destroyed && request === analysisRequest) host.notify('No se pudo cargar la herramienta de análisis.', 'error');
    }
  }
  function closeAnalytics() {
    analysisRequest++;
    pivotPanel?.close(); chartPanel?.close(); dashboard?.close();
    pivotPanel = chartPanel = dashboard = undefined;
  }

  const viewTools = group('Vista');
  tool(viewTools, 'Inmovilizar paneles', 'pin', freezeMenu);
  tool(viewTools, 'Buscar (Ctrl+F)', 'find', () => openSearch(false));
  tool(viewTools, 'Reducir zoom', 'minus', () => setZoom(zoom - 10));
  const zoomLabel = tool(viewTools, 'Restablecer zoom', undefined, () => setZoom(100), zoom + ' %');
  zoomLabel.classList.add('uvxls-zoom-value');
  tool(viewTools, 'Ampliar zoom', 'plus', () => setZoom(zoom + 10));

  root.append(toolbar, formulaBar, grid.viewport, tabs, search);
  container.replaceChildren(root);

  function act(callback: () => void) {
    if (destroyed) return;
    try { callback(); }
    catch (error) {
      host.notify(error instanceof Error && error.message ? error.message : 'No se pudo completar la operación.', 'error');
    }
  }
  function persist() { remember(path, { zoom, activeSheet: sheets.findIndex(item => item.id === sheet.id) }); }
  function setZoom(value: number) {
    const next = Math.max(50, Math.min(200, value));
    if (next === zoom) return;
    zoom = next;
    zoomLabel.textContent = zoom + ' %';
    persist();
    renderGrid();
    grid.revealSelection();
  }
  function status() {
    const rect = grid.rect;
    const multi = rect.top !== rect.bottom || rect.left !== rect.right || grid.selection !== 'cells';
    let center = '';
    if (multi) {
      let count = 0, nums = 0, sum = 0, min = Infinity, max = -Infinity;
      const inspect = (row: number, col: number) => {
        if (row < rect.top || row > rect.bottom || col < rect.left || col > rect.right) return;
        const cell = sheet.findCell(row, col);
        if (!cell || (cell.isMerged && cell.address !== cell.master.address)) return;
        const value = model.value(sheet, row, col);
        if (value === null || value === '') return;
        count++;
        if (typeof value === 'number') { nums++; sum += value; min = Math.min(min, value); max = Math.max(max, value); }
      };
      if ((rect.bottom - rect.top + 1) * (rect.right - rect.left + 1) < 1500) each(rect, inspect, projection);
      else if (projection) {
        for (const row of projection) {
          if (row >= rect.top && row <= rect.bottom) sheet.findRow(row)?.eachCell(cell => inspect(row, Number(cell.col)));
        }
      }
      else {
        for (let row = rect.top, bottom = Math.min(sheet.rowCount, rect.bottom); row <= bottom; row++) {
          sheet.findRow(row)?.eachCell(cell => inspect(row, Number(cell.col)));
        }
      }
      center = 'Recuento ' + numeric.format(count) + ' · Suma ' + numeric.format(sum) + ' · Promedio ' +
        (nums ? numeric.format(sum / nums) : '—') + ' · Mín ' + (nums ? numeric.format(min) : '—') + ' · Máx ' + (nums ? numeric.format(max) : '—');
    }
    const rows = projection ? 'Mostrando ' + Math.max(0, projection.length - 1) + ' de ' + Math.max(0, sheet.rowCount - 1) + ' filas'
      : numeric.format(sheet.rowCount) + ' filas';
    host.setStatus({ left: sheet.name + ' · ' + rows, center, right: zoom + ' %' });
  }
  function selectionChanged() {
    const { active, rect } = grid;
    const start = address({ row: rect.top, col: rect.left }), end = address({ row: rect.bottom, col: rect.right });
    nameBox.value = grid.selection === 'column' ? letters(rect.left) + ':' + letters(rect.right)
      : grid.selection === 'row' ? rect.top + ':' + rect.bottom : start === end ? start : start + ':' + end;
    syncFormula();
    const cell = sheet.findCell(active.row, active.col)?.master;
    bold.setAttribute('aria-pressed', String(!!cell?.font?.bold));
    italic.setAttribute('aria-pressed', String(!!cell?.font?.italic));
    underline.setAttribute('aria-pressed', String(!!cell?.font?.underline));
    wrap.setAttribute('aria-pressed', String(!!cell?.alignment?.wrapText));
    left.setAttribute('aria-pressed', String(cell?.alignment?.horizontal === 'left'));
    center.setAttribute('aria-pressed', String(cell?.alignment?.horizontal === 'center'));
    right.setAttribute('aria-pressed', String(cell?.alignment?.horizontal === 'right'));
    format.value = Object.entries(formats).find(([, code]) => code === cell?.numFmt)?.[0] ?? 'General';
    status();
  }
  function renderGrid(reset = false) {
    projection = view.filters ? filterRows(model, sheet, view.values) : undefined;
    grid.filters = view.filters;
    grid.filteredColumns = new Set(view.values.keys());
    grid.freezeRow = view.freezeRow;
    grid.freezeCol = view.freezeCol;
    filterToggle.setAttribute('aria-pressed', String(view.filters));
    grid.update(sheet, zoom, root.dataset.theme === 'dark', projection, reset);
    if (projection && !projection.includes(grid.active.row)) {
      grid.choose({ row: projection[1] ?? 1, col: grid.active.col }, false);
    } else selectionChanged();
  }
  function renderTabs() {
    const ids = new Set(sheets.map(candidate => candidate.id));
    for (const [id, tab] of tabButtons) {
      if (!ids.has(id)) { tab.remove(); tabButtons.delete(id); }
    }
    sheets.forEach((candidate, index) => {
      const { id } = candidate;
      let tab = tabButtons.get(id);
      if (!tab) {
        const node = button('Hoja ' + candidate.name, undefined, candidate.name);
        node.classList.add('uvxls-tab');
        node.setAttribute('role', 'tab');
        node.addEventListener('click', () => switchSheet(id));
        node.addEventListener('contextmenu', event => {
          event.preventDefault();
          const current = model.book.getWorksheet(id);
          if (current) sheetMenu(current, node);
        });
        node.addEventListener('dblclick', () => {
          const current = model.book.getWorksheet(id);
          if (current) renameSheet(current, node);
        });
        tab = node;
        tabButtons.set(id, tab);
      }
      const label = 'Hoja ' + candidate.name;
      tab.title = label;
      tab.textContent = candidate.name;
      tab.setAttribute('aria-label', label);
      tab.setAttribute('aria-selected', String(candidate.id === sheet.id));
      if (tabList.children[index] !== tab) tabList.insertBefore(tab, tabList.children[index] ?? null);
    });
  }
  function switchSheet(id: number, searchJump = false) {
    if (sheet.id === id) return;
    grid.closeEditor(true);
    sheet = model.book.getWorksheet(id) ?? sheets[0];
    view = perSheet.get(sheet.id) ?? viewFor(sheet);
    perSheet.set(sheet.id, view);
    closePanel();
    pivotPanel?.close(); chartPanel?.close();
    pivotPanel = chartPanel = undefined;
    renderTabs();
    renderGrid(true);
    dashboard?.refresh();
    persist();
    if (!searchJump && !search.hidden) scan(false);
  }
  function changed(preferredId = sheet.id, reset = false) {
    sheets = model.book.worksheets;
    const previousId = sheet.id;
    sheet = model.book.getWorksheet(preferredId) ?? sheets[0];
    if (sheet.id !== previousId || reset) {
      view = perSheet.get(sheet.id) ?? viewFor(sheet);
      perSheet.set(sheet.id, view);
    }
    host.setDirty(model.dirty);
    renderTabs();
    renderGrid(previousId !== sheet.id);
    persist();
    if (!search.hidden) scan(false);
    dashboard?.refresh();
  }
  function editValue(pos: Position, text: string, wrap = false) {
    model.batch(() => {
      model.edit(sheet, change => change(pos.row, pos.col, cell => {
        cell.value = inputValue(text);
        if (cell.value instanceof Date && (!cell.numFmt || cell.numFmt === 'General')) cell.numFmt = formats.Fecha;
        if (cell.formula && /^(?:TODAY|HOY|NOW|AHORA)\s*\(/i.test(cell.formula) && (!cell.numFmt || cell.numFmt === 'General')) {
          cell.numFmt = /^(?:NOW|AHORA)/i.test(cell.formula) ? 'dd/mm/yyyy hh:mm' : formats.Fecha;
        }
        if (wrap) cell.alignment = { ...cell.alignment, wrapText: true };
      }));
      if (wrap) model.size(sheet, 'row', pos.row, grid.fittedRow(pos.row) * 3 / 4);
    });
    changed();
  }
  function syncFormula(force = false) {
    const at = sheet.id + ':' + address(grid.active);
    if (!force && at === formulaTarget && document.activeElement === formulaField && formulaField.value !== formulaOrigin) return;
    formulaField.value = model.input(sheet, grid.active.row, grid.active.col);
    formulaOrigin = formulaField.value;
    formulaTarget = at;
  }
  function commitFormula() {
    const text = formulaField.value;
    if (text !== formulaOrigin) {
      editValue(grid.active, text);
      syncFormula(true);
    }
  }
  function goTo() {
    const [first, last, extra] = nameBox.value.trim().split(':');
    const start = fromAddress(first.trim()), end = last === undefined ? undefined : fromAddress(last.trim());
    if (!start || extra !== undefined || (last !== undefined && !end)) {
      selectionChanged();
      throw new Error('Introduce una referencia como G50 o B2:D8.');
    }
    if (projection && (!projection.includes(start.row) || (end && !projection.includes(end.row)))) {
      view.values.clear(); renderGrid();
    }
    grid.choose(start, false, 'cells', true);
    if (end) grid.choose(end, true, 'cells', true);
    grid.focus();
  }
  nameBox.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); act(goTo); }
    else if (event.key === 'Escape') { selectionChanged(); grid.focus(); }
  }, { signal });
  formulaField.addEventListener('keydown', event => {
    if (event.isComposing || (event.altKey && event.key === 'Enter') || !['Enter', 'Tab', 'Escape'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    if (event.key === 'Escape') syncFormula(true);
    else {
      act(commitFormula);
      const delta = event.shiftKey ? -1 : 1;
      grid.step(event.key === 'Enter' ? delta : 0, event.key === 'Tab' ? delta : 0, false);
    }
    grid.focus();
  }, { signal });
  formulaField.addEventListener('blur', () => act(commitFormula), { signal });

  function applyStyle(apply: (cell: Cell, row: number, col: number) => void, rect = grid.rect) {
    cellLimit(rect, projection);
    model.edit(sheet, change => each(rect, (row, col) => change(row, col, cell => apply(cell, row, col), false), projection));
    changed();
  }
  function toggleFont(key: 'bold' | 'italic' | 'underline') {
    const current = !!sheet.findCell(grid.active.row, grid.active.col)?.master.font?.[key];
    applyStyle(cell => { cell.font = { ...cell.font, [key]: !current }; });
  }
  function alignment(value: 'left' | 'center' | 'right') {
    applyStyle(cell => { cell.alignment = { ...cell.alignment, horizontal: value }; });
  }
  function removeValues() {
    const rect = grid.rect;
    const visible = projection ? new Set(projection) : undefined;
    model.edit(sheet, change => {
      for (let row = rect.top, bottom = Math.min(rect.bottom, sheet.rowCount); row <= bottom; row++) {
        if (visible && !visible.has(row)) continue;
        sheet.findRow(row)?.eachCell(cell => {
          const col = Number(cell.col);
          if (col >= rect.left && col <= rect.right) change(row, col, target => { target.value = null; });
        });
      }
    });
    changed();
  }
  function history(redo: boolean) {
    if (redo ? model.redo() : model.undo()) changed();
  }
  function sort(ascending: boolean) {
    const col = grid.active.col;
    model.sort(sheet, col, ascending, view.filters || model.header(sheet, col));
    changed();
    grid.focus();
  }

  function closePanel(returnFocus = false) {
    const trigger = previousTrigger;
    trigger?.setAttribute('aria-expanded', 'false');
    panel?.remove();
    panel = undefined; previousTrigger = undefined;
    if (returnFocus) (trigger?.isConnected ? trigger : grid.viewport).focus({ preventScroll: true });
  }
  function popover(title: string, anchor?: HTMLElement, position?: { x: number; y: number }) {
    closePanel();
    panel = element('div', 'popover');
    panel.setAttribute('role', 'dialog');
    panel.tabIndex = -1;
    panel.setAttribute('aria-label', title);
    const heading = element('div', 'popover-title', title);
    const close = button('Cerrar ' + title.toLowerCase(), 'close');
    close.addEventListener('click', () => closePanel(true));
    heading.append(close);
    panel.append(heading);
    root.append(panel);
    previousTrigger = anchor;
    anchor?.setAttribute('aria-expanded', 'true');
    const rect = root.getBoundingClientRect(), point = anchor?.getBoundingClientRect();
    const x = (position?.x ?? point?.left ?? rect.left + 10) - rect.left;
    const y = (position?.y ?? point?.bottom ?? rect.top + 10) - rect.top;
    panel.style.setProperty('--uvxls-pop-x', Math.max(8, x) + 'px');
    panel.style.setProperty('--uvxls-pop-y', Math.max(8, y + 5) + 'px');
    panel.focus({ preventScroll: true });
    return panel;
  }
  function menuItem(parent: HTMLElement, text: string, action: () => void, image?: string) {
    const item = button(text, image, text);
    item.classList.add('uvxls-menu-item');
    item.addEventListener('click', () => act(() => { closePanel(true); action(); }));
    parent.append(item);
    return item;
  }
  function palette(anchor: HTMLElement, type: Tint) {
    const pane = popover(type === 'fill' ? 'Color de relleno' : 'Color de texto', anchor);
    const colors = element('div', 'swatches');
    const apply = (value: string | null) => {
      closePanel(true);
      applyStyle(cell => {
        if (type === 'fill') fill(cell, value);
        else cell.font = { ...cell.font, color: value ? { argb: 'FF' + value.slice(1).toUpperCase() } : undefined };
      });
    };
    for (const color of [...pastels, ...vivid]) {
      const swatch = button('Aplicar color ' + color);
      swatch.classList.add('uvxls-swatch');
      swatch.textContent = ''; swatch.style.backgroundColor = color;
      swatch.addEventListener('click', () => act(() => apply(color)));
      colors.append(swatch);
    }
    pane.append(colors);
    const custom = field('Color personalizado', '#86B6FF');
    custom.type = 'color';
    const applyCustom = button('Aplicar color personalizado', undefined, 'Aplicar');
    applyCustom.addEventListener('click', () => act(() => apply(custom.value)));
    const controls = element('div', 'panel-line');
    controls.append(custom, applyCustom);
    pane.append(controls);
    menuItem(pane, type === 'fill' ? 'Sin relleno' : 'Color automático', () => apply(null));
  }
  function borderMenu(anchor: HTMLElement) {
    const pane = popover('Bordes', anchor);
    for (const option of ['Todos', 'Exterior', 'Inferior', 'Sin bordes'] as const) {
      menuItem(pane, option, () => {
        const rect = grid.rect;
        applyStyle((cell, row, col) => borders(cell, row, col, rect, option), rect);
      });
    }
  }
  function groupMenu(anchor: HTMLElement) {
    const pane = popover('Colorear por grupos', anchor);
    const col = grid.active.col;
    const single = grid.rect.top === grid.rect.bottom && grid.rect.left === grid.rect.right;
    const useTable = grid.selection === 'column' || grid.selection === 'all' || single;
    const top = useTable ? (model.header(sheet, col) ? 2 : 1) : grid.rect.top;
    const bottom = useTable ? Math.max(top, sheet.rowCount) : grid.rect.bottom;
    const base = useTable ? { top, bottom, left: col, right: col } : grid.rect;
    const mode = select('Tipo de coloreado', ['Categorías', 'Bandas alternas', 'Escala de color', 'Duplicados', 'Regla', 'Limpiar colores']);
    const target = select('Alcance del coloreado', ['Solo la columna', 'Colorear toda la fila']);
    const strip = select('Paleta para bandas', Object.keys(zebra));
    const rule = select('Operador de la regla', ['Mayor que', 'Menor que', 'Igual a', 'Contiene texto']);
    const value = field('Valor de la regla');
    const custom = field('Color para resaltar', '#F6D6D1');
    custom.type = 'color';
    const legend = element('div', 'legend');
    const controls = element('div', 'panel-controls');
    const submit = button('Aplicar coloreado', undefined, 'Aplicar');
    submit.classList.add('uvxls-primary');
    const entries = categoryColors(model, sheet, col, top, bottom);
    for (const { color, label } of [...entries.values()].slice(0, 60)) {
      const item = element('div', 'legend-item');
      const marker = element('span', 'legend-swatch');
      marker.style.backgroundColor = color;
      item.append(marker, element('span', 'legend-label', label));
      legend.append(item);
    }
    if (!entries.size) legend.textContent = 'Sin categorías en la columna ' + letters(col);
    if (entries.size > 60) legend.append(element('div', 'hint', '+' + (entries.size - 60) + ' categorías'));
    const update = () => {
      target.hidden = legend.hidden = mode.value !== 'Categorías';
      strip.hidden = mode.value !== 'Bandas alternas';
      rule.hidden = value.hidden = mode.value !== 'Regla';
      custom.hidden = mode.value !== 'Regla' && mode.value !== 'Duplicados';
    };
    mode.addEventListener('change', update);
    update();
    controls.append(mode, target, strip, rule, value, custom, legend, submit);
    pane.append(controls);
    submit.addEventListener('click', () => act(() => {
      const wholeRow = target.value === 'Colorear toda la fila';
      let rect = base;
      let option: Coloring;
      switch (mode.value) {
        case 'Categorías':
          rect = wholeRow && useTable ? { ...base, left: 1, right: Math.max(1, col, sheet.columnCount) } : base;
          option = { kind: 'category', wholeRow }; break;
        case 'Bandas alternas':
          if (useTable) rect = { ...base, left: 1, right: Math.max(1, sheet.columnCount) };
          option = { kind: 'zebra', color: zebra[strip.value as keyof typeof zebra] }; break;
        case 'Escala de color': option = { kind: 'scale' }; break;
        case 'Duplicados': option = { kind: 'duplicate', color: custom.value }; break;
        case 'Regla': {
          const parsed = inputValue(value.value);
          const compare = parsed && typeof parsed === 'object' && !(parsed instanceof Date) ? value.value : parsed as Scalar;
          option = { kind: 'rule', operator: rule.value as Rule, compare, color: custom.value };
          break;
        }
        default: option = { kind: 'clear' };
      }
      cellLimit(rect);
      colorGroups(model, sheet, rect, col, option);
      closePanel(true);
      changed();
    }));
  }
  function sumMenu(anchor: HTMLElement) {
    const pane = popover('Autosuma', anchor);
    for (const [label, name] of [['Suma', 'SUMA'], ['Promedio', 'PROMEDIO'], ['Contar', 'CONTAR'], ['Máx', 'MAX'], ['Mín', 'MIN']]) {
      menuItem(pane, label, () => {
        const { target, formula } = autoFormula(model, sheet, grid.active, grid.rect, name);
        if (target.row > MAX_ROW || target.col > MAX_COL) throw new Error('No hay espacio para insertar la fórmula.');
        editValue(target, '=' + formula);
        grid.choose(target, false, 'cells', true);
        grid.focus();
      });
    }
  }
  function freezeMenu(anchor: HTMLElement) {
    const pane = popover('Inmovilizar paneles', anchor);
    const pin = (axis: 'freezeRow' | 'freezeCol') => {
      view[axis] = !view[axis];
      renderGrid();
    };
    menuItem(pane, view.freezeRow ? 'Liberar primera fila' : 'Fijar primera fila', () => pin('freezeRow'));
    menuItem(pane, view.freezeCol ? 'Liberar primera columna' : 'Fijar primera columna', () => pin('freezeCol'));
    if (view.freezeCol || view.freezeRow) menuItem(pane, 'Liberar ambos paneles', () => {
      view.freezeCol = view.freezeRow = false;
      renderGrid();
    });
  }
  function filterMenu(col: number, anchor: HTMLElement) {
    const pane = popover('Filtrar columna ' + letters(col), anchor);
    const entries = filterValues(model, sheet, col);
    const current = view.values.get(col);
    const included = new Set(current ?? entries.map(([key]) => key));
    const searchBox = field('Buscar valores');
    const all = element('input', 'check');
    all.type = 'checkbox';
    const allLabel = element('label', 'check-row');
    allLabel.append(all, element('span', 'check-label', 'Seleccionar todos los resultados'));
    const list = element('div', 'filter-values');
    const more = button('Ver más valores');
    more.classList.add('uvxls-menu-item');
    const submit = button('Aplicar filtro');
    submit.classList.add('uvxls-primary');
    let shown = 160;
    const hits = () => entries.filter(([, entry]) => entry.label.toLocaleLowerCase('es').includes(searchBox.value.trim().toLocaleLowerCase('es')));
    const updateAll = (visible = hits()) => {
      let count = 0;
      for (const [key] of visible) if (included.has(key)) count++;
      all.checked = visible.length > 0 && count === visible.length;
      all.indeterminate = count > 0 && count < visible.length;
    };
    const draw = () => {
      const visible = hits();
      list.replaceChildren();
      for (const [key, { label, count }] of visible.slice(0, shown)) {
        const row = element('label', 'check-row');
        const check = element('input', 'check');
        check.type = 'checkbox'; check.checked = included.has(key);
        check.addEventListener('change', () => {
          if (check.checked) included.add(key); else included.delete(key);
          updateAll(visible);
        });
        row.append(check, element('span', 'check-label', label), element('span', 'value-count', String(count)));
        list.append(row);
      }
      if (!visible.length) list.append(element('p', 'hint', 'Sin valores coincidentes'));
      more.hidden = visible.length <= shown;
      updateAll(visible);
    };
    searchBox.addEventListener('input', () => { shown = 160; draw(); });
    all.addEventListener('change', () => {
      for (const [key] of hits()) {
        if (all.checked) included.add(key); else included.delete(key);
      }
      draw();
    });
    more.addEventListener('click', () => { shown += 160; draw(); });
    submit.addEventListener('click', () => {
      if (included.size === entries.length) view.values.delete(col);
      else view.values.set(col, included);
      closePanel(true);
      renderGrid();
      grid.focus();
    });
    pane.append(searchBox, allLabel, list, more, submit);
    menuItem(pane, 'Quitar filtro de esta columna', () => {
      view.values.delete(col); renderGrid();
    });
    draw();
    searchBox.focus();
  }

  function cellMenu(pos: Position, x: number, y: number) {
    const pane = popover('Celda ' + address(pos), undefined, { x, y });
    menuItem(pane, 'Autoajustar ancho de columna', () => grid.autoFit('col', pos.col));
    menuItem(pane, 'Autoajustar alto de fila', () => grid.autoFit('row', pos.row));
    const insert = (axis: 'row' | 'col', index: number, inserting: boolean) => {
      model.splice(sheet, axis, index, inserting);
      if (axis === 'col') view.values.clear();
      changed();
    };
    menuItem(pane, 'Insertar fila arriba', () => insert('row', pos.row, true));
    menuItem(pane, 'Insertar fila abajo', () => insert('row', pos.row + 1, true));
    menuItem(pane, 'Eliminar fila', () => insert('row', pos.row, false));
    menuItem(pane, 'Insertar columna a la izquierda', () => insert('col', pos.col, true));
    menuItem(pane, 'Insertar columna a la derecha', () => insert('col', pos.col + 1, true));
    menuItem(pane, 'Eliminar columna', () => insert('col', pos.col, false));
    menuItem(pane, 'Copiar', () => { void clipboard('copy'); });
    menuItem(pane, 'Cortar', () => { void clipboard('cut'); });
    menuItem(pane, 'Pegar', () => { void clipboard('paste'); });
    menuItem(pane, 'Limpiar formato', () => applyStyle(cell => { cell.style = {}; }));
  }
  async function clipboard(action: 'copy' | 'cut' | 'paste') {
    const target = sheet.id, pos = { ...grid.active }, rect = grid.rect, selectedRows = projection;
    if (action === 'paste') {
      try {
        const text = await navigator.clipboard.readText();
        if (destroyed || sheet.id !== target || !text) return;
        pasteText(model, sheet, text, pos, MAX_ROW, MAX_COL); changed();
      } catch { host.notify('No se pudo leer el portapapeles. Usa Ctrl+V en la cuadrícula.', 'warning'); }
    } else {
      try {
        await navigator.clipboard.writeText(copyText(model, sheet, rect, selectedRows));
        if (action === 'cut' && !destroyed && sheet.id === target &&
          rect.top === grid.rect.top && rect.left === grid.rect.left && rect.bottom === grid.rect.bottom && rect.right === grid.rect.right) removeValues();
      } catch { host.notify('No se pudo escribir en el portapapeles. Usa Ctrl+C o Ctrl+X en la cuadrícula.', 'warning'); }
    }
  }
  for (const action of ['copy', 'cut', 'paste'] as const) {
    grid.viewport.addEventListener(action, event => {
      if (event.target !== grid.viewport || !event.clipboardData) return;
      event.preventDefault();
      act(() => {
        if (action === 'paste') {
          const text = event.clipboardData!.getData('text/plain');
          if (text) { pasteText(model, sheet, text, grid.active, MAX_ROW, MAX_COL); changed(); }
        } else {
          event.clipboardData!.setData('text/plain', copyText(model, sheet, grid.rect, projection));
          if (action === 'cut') removeValues();
        }
      });
    }, { signal });
  }

  addSheet.addEventListener('click', () => act(() => {
    const id = model.addSheet(model.newSheetName('Hoja ' + (sheets.length + 1)));
    changed(id);
  }), { signal });
  function sheetMenu(candidate: Worksheet, anchor: HTMLElement) {
    const pane = popover(candidate.name, anchor);
    const rename = button('Renombrar hoja');
    rename.classList.add('uvxls-menu-item');
    rename.addEventListener('click', () => renameSheet(candidate, anchor));
    pane.append(rename);
    menuItem(pane, 'Duplicar hoja', () => {
      const id = model.addSheet(model.newSheetName(candidate.name + ' (copia)'), candidate);
      changed(id);
    });
    const remove = button('Eliminar hoja');
    remove.classList.add('uvxls-menu-item', 'uvxls-danger');
    remove.disabled = sheets.length <= 1;
    remove.addEventListener('click', () => {
      const confirmation = popover('Eliminar ' + candidate.name, anchor);
      confirmation.append(element('p', 'hint', 'Puedes deshacer esta acción antes de cerrar el libro.'));
      menuItem(confirmation, 'Eliminar hoja', () => {
        const index = sheets.findIndex(item => item.id === candidate.id);
        model.updateSheet(candidate);
        const activeId = sheet.id === candidate.id ? sheets[index + 1]?.id ?? sheets[index - 1].id : sheet.id;
        changed(activeId);
      });
    });
    pane.append(remove);
  }
  function renameSheet(candidate: Worksheet, anchor: HTMLElement) {
    const pane = popover('Renombrar hoja', anchor);
    const input = field('Nombre de la hoja', candidate.name);
    const apply = button('Aplicar nombre', undefined, 'Renombrar');
    apply.classList.add('uvxls-primary');
    const rename = () => act(() => {
      const name = model.sheetName(input.value, candidate.id);
      if (name !== candidate.name) { model.updateSheet(candidate, name); changed(); }
      closePanel(true);
    });
    pane.append(input, apply);
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); rename(); }
    });
    apply.addEventListener('click', rename);
    input.focus(); input.select();
  }

  function openSearch(replace: boolean) {
    closePanel();
    search.hidden = false;
    replacementLine.hidden = !replace;
    if (query.value) scan(false);
    query.focus(); query.select();
  }
  const matcher = () => new RegExp(query.value.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&'), 'giu');
  function scan(jump: boolean) {
    const previous = matches[matchIndex];
    matches = [];
    if (query.value) {
      const match = matcher();
      for (const candidate of scope.selectedIndex === 0 ? [sheet] : sheets) {
        candidate.eachRow(row => row.eachCell(cell => {
          if (cell.isMerged && cell.address !== cell.master.address) return;
          const pos = fromAddress(cell.address)!;
          match.lastIndex = 0;
          if (match.test(model.input(candidate, pos.row, pos.col))) matches.push({ sheet: candidate.id, ...pos });
        }));
      }
    }
    matchIndex = previous ? matches.findIndex(item => item.sheet === previous.sheet && item.row === previous.row && item.col === previous.col) : -1;
    if (jump && matches.length) showMatch(matchIndex >= 0 ? matchIndex : 0);
    else if (!matches.length) searchCount.value = '0 de 0';
    else searchCount.value = (matchIndex + 1) + ' de ' + matches.length;
  }
  function showMatch(index: number) {
    if (!matches.length) return;
    matchIndex = (index + matches.length) % matches.length;
    const match = matches[matchIndex];
    switchSheet(match.sheet, true);
    if (projection && !projection.includes(match.row)) { view.values.clear(); renderGrid(); }
    grid.choose(match, false, 'cells', true);
    searchCount.value = (matchIndex + 1) + ' de ' + matches.length;
  }
  function replaceMatches(all: boolean) {
    if (!matches.length) return;
    const targets = all ? matches : [matches[Math.max(0, matchIndex)]];
    const bySheet = new Map<number, SearchMatch[]>();
    for (const target of targets) {
      const items = bySheet.get(target.sheet) ?? [];
      items.push(target); bySheet.set(target.sheet, items);
    }
    const match = matcher();
    model.batch(() => {
      for (const [id, items] of bySheet) {
        const target = model.book.getWorksheet(id)!;
        model.edit(target, change => {
          for (const { row, col } of items) change(row, col, cell => {
            cell.value = inputValue(model.input(target, row, col).replace(match, () => replacement.value));
          });
        });
      }
    });
    changed();
    if (!all) showMatch(matchIndex < 0 ? 0 : matchIndex);
  }
  query.addEventListener('input', () => scan(true), { signal });
  query.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); showMatch(matchIndex + (event.shiftKey ? -1 : 1)); }
  }, { signal });
  scope.addEventListener('change', () => scan(true), { signal });
  findPrevious.addEventListener('click', () => showMatch(matchIndex < 0 ? -1 : matchIndex - 1), { signal });
  findNext.addEventListener('click', () => showMatch(matchIndex + 1), { signal });
  replaceOne.addEventListener('click', () => act(() => replaceMatches(false)), { signal });
  replaceAll.addEventListener('click', () => act(() => replaceMatches(true)), { signal });
  const closeSearch = () => { search.hidden = true; grid.focus(); };
  searchClose.addEventListener('click', closeSearch, { signal });

  function fileOptions(anchor: HTMLElement) {
    const pane = popover('Archivo', anchor);
    menuItem(pane, 'Guardar como…', () => { void save(true); }, 'save');
    menuItem(pane, 'Exportar a XLSX…', () => { void save(true, 'xlsx'); }, 'export');
    menuItem(pane, 'Exportar hoja a CSV…', () => { void save(true, 'csv'); }, 'export');
    menuItem(pane, 'Exportar hoja a TSV…', () => { void save(true, 'tsv'); }, 'export');
    menuItem(pane, 'Imprimir hoja…', print, 'print');
  }
  async function downloadObject(object: SheetImage) {
    try {
      const name = (object.title || 'imagen').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').slice(0, 100);
      const target = await host.pickSavePath(name + '.png', [{ name: 'Imagen PNG', extensions: ['png'] }]);
      if (!target || destroyed) return;
      let bytes = object.bytes;
      if (object.extension !== 'png') {
        const image = new Image();
        image.src = object.dataUrl;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const graphics = canvas.getContext('2d');
        if (!graphics) throw new Error('No se pudo preparar la imagen.');
        graphics.drawImage(image, 0, 0);
        const encoded = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!encoded) throw new Error('No se pudo codificar el PNG.');
        bytes = new Uint8Array(await encoded.arrayBuffer());
      }
      if (destroyed) return;
      await host.saveFile(bytes, target);
      host.notify('Imagen guardada como PNG.', 'success');
    } catch { if (!destroyed) host.notify('No se pudo descargar la imagen.', 'error'); }
  }
  async function save(as: boolean, exported?: 'xlsx' | 'csv' | 'tsv') {
    if (busy || destroyed) return false;
    busy = true;
    if (document.activeElement === saveButton || document.activeElement === fileMenu) grid.focus();
    saveButton.disabled = fileMenu.disabled = true;
    try {
      grid.closeEditor(true);
      act(commitFormula);
      const containsImages = model.book.worksheets.some(item => item.getImages().length > 0);
      const conversion = legacy.has(extension) || ((extension === 'csv' || extension === 'tsv') && containsImages);
      const preferred = exported ?? (conversion ? 'xlsx' : extension);
      const filters = exported || conversion ? [preferred === 'xlsx' ? xlsxFilter : preferred === 'tsv' ? tsvFilter : csvFilter]
        : preferred === 'csv' ? [csvFilter, xlsxFilter, tsvFilter]
          : preferred === 'tsv' ? [tsvFilter, xlsxFilter, csvFilter] : [xlsxFilter, csvFilter, tsvFilter];
      let target = as || conversion ? await host.pickSavePath(docName(path, preferred), filters) : path;
      if (!target || destroyed) return false;
      if (!/\.[^.\\/]+$/.test(basename(target))) target += '.' + preferred;
      const output = extensionOf(target);
      if ((exported && output !== exported) || !filters.some(filter => filter.extensions.includes(output))) {
        throw new Error('Elige una extensión compatible con el formato de guardado.');
      }
      const revision = model.revision;
      const flat = output === 'csv' || output === 'tsv';
      const bytes = flat ? model.toCsv(sheet, output, output === extension) : await model.toXlsx();
      if (destroyed) return false;
      const savedPath = await host.saveFile(bytes, target);
      if (!destroyed && !exported) {
        if (output !== extension) model.csv = undefined;
        path = savedPath; extension = output;
        model.saved = revision;
        persist(); host.setDirty(model.dirty);
      }
      if (!destroyed) host.notify(flat ? 'Guardado como ' + output.toUpperCase() + '. El archivo contiene los datos de la hoja activa.'
        : exported ? 'Libro exportado a XLSX.' : 'Libro guardado.', 'success');
      return true;
    } catch (error) {
      if (!destroyed) host.notify(error instanceof Error && error.message.startsWith('Elige')
        ? error.message : 'No se pudo guardar la hoja de cálculo.', 'error');
      return false;
    } finally {
      busy = false;
      if (!destroyed) saveButton.disabled = fileMenu.disabled = false;
    }
  }
  function clearPrint() {
    printContent?.remove();
    printContent = undefined;
    if (printTimer) window.clearTimeout(printTimer);
    printTimer = 0;
  }
  function print() {
    grid.closeEditor(true);
    closePanel();
    clearPrint();
    const merges = model.merges(sheet);
    const same = (a: { top: number; left: number; bottom: number; right: number }, b: typeof a) =>
      a.top === b.top && a.left === b.left && a.bottom === b.bottom && a.right === b.right;
    // Una celda combinada seleccionada es una sola celda: no cuenta como rango a imprimir.
    const ranged = grid.selection === 'cells' && (grid.rect.bottom !== grid.rect.top || grid.rect.right !== grid.rect.left)
      && !merges.some(merge => same(merge, grid.rect));
    const rect = ranged ? grid.rect : { top: 1, left: 1, bottom: Math.max(1, sheet.rowCount), right: Math.max(1, sheet.columnCount) };
    cellLimit(rect, projection);
    const article = element('article', 'print');
    const table = element('table', 'print-table');
    const heading = element('h1', 'print-title', sheet.name);
    const head = element('thead', 'print-head');
    const labels = element('tr', 'print-row');
    labels.append(element('th', 'print-cell', ''));
    for (let col = rect.left; col <= rect.right; col++) labels.append(element('th', 'print-cell', letters(col)));
    head.append(labels); table.append(head);
    const tbody = element('tbody', 'print-body');
    let previous = 0, line: HTMLTableRowElement;
    each(rect, (row, col) => {
      if (row !== previous) {
        line = element('tr', 'print-row');
        line.append(element('th', 'print-cell', String(row)));
        tbody.append(line);
      }
      previous = row;
      // Celdas combinadas: solo la superior izquierda (recortada al rango) y con su extensión.
      const merge = merges.find(m => row >= m.top && row <= m.bottom && col >= m.left && col <= m.right);
      if (merge && (row !== Math.max(merge.top, rect.top) || col !== Math.max(merge.left, rect.left))) return;
      const td = element('td', 'print-cell', model.display(sheet, merge ? merge.top : row, merge ? merge.left : col));
      if (merge) {
        td.colSpan = Math.min(merge.right, rect.right) - Math.max(merge.left, rect.left) + 1;
        td.rowSpan = Math.min(merge.bottom, rect.bottom) - Math.max(merge.top, rect.top) + 1;
      }
      const cell = merge ? sheet.findCell(merge.top, merge.left) : sheet.findCell(row, col);
      const color = cell?.fill?.type === 'pattern' ? cell.fill.fgColor?.argb?.slice(-6) : undefined;
      if (color && /^[0-9a-f]{6}$/i.test(color)) td.style.backgroundColor = '#' + color;
      if (cell?.font?.bold) td.style.fontWeight = 'bold';
      line.append(td);
    }, projection);
    table.append(tbody); article.append(heading, table);
    document.body.append(article); printContent = article;
    window.print();
    printTimer = window.setTimeout(clearPrint, 60_000);
  }
  window.addEventListener('afterprint', clearPrint, { signal });

  root.addEventListener('pointerdown', event => {
    if (panel && !panel.contains(event.target as Node) && !previousTrigger?.contains(event.target as Node)) closePanel();
  }, { signal });
  root.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const editField = (event.target as HTMLElement).matches('input, textarea, select');
    const modifier = (event.ctrlKey || event.metaKey) && !event.altKey;
    const key = event.key.toLowerCase();
    let action: (() => void) | undefined;
    if (event.key === 'Escape' && panel) action = () => closePanel(true);
    else if (event.key === 'Escape' && !search.hidden) action = closeSearch;
    else if (modifier && key === 'f') action = () => openSearch(false);
    else if (modifier && key === 'h') action = () => openSearch(true);
    else if (modifier && key === 'g') action = () => { nameBox.focus(); nameBox.select(); };
    else if (modifier && key === 's') action = () => { void save(event.shiftKey); };
    else if (modifier && key === 'p' && !event.shiftKey) action = print;
    else if (modifier && key === '0') action = () => setZoom(100);
    else if (modifier && (key === '+' || key === '=' || key === '-')) action = () => setZoom(zoom + (key === '-' ? -10 : 10));
    else if (editField && modifier && ['z', 'y'].includes(key)) { event.stopPropagation(); return; }
    else if (event.target === grid.viewport) {
      if (modifier && key === 'a') action = () => grid.selectAll();
      else if (modifier && ['b', 'i', 'u'].includes(key)) action = () => toggleFont(key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline');
      else if (modifier && (key === 'z' || key === 'y')) action = () => history(key === 'y' || event.shiftKey);
      else if (!modifier && event.key === 'Delete') action = () => { if (!grid.deleteSelectedObject()) removeValues(); };
      else if (!modifier && event.key === 'F2') action = () => grid.openEditor();
      else if (!modifier && (event.key === 'Enter' || event.key === 'Tab')) {
        action = () => {
          const delta = event.shiftKey ? -1 : 1;
          grid.step(event.key === 'Enter' ? delta : 0, event.key === 'Tab' ? delta : 0, false);
        };
      } else if (!modifier && event.key.startsWith('Arrow')) {
        const shifts: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
        const delta = shifts[event.key];
        if (delta) action = () => grid.step(...delta, event.shiftKey);
      } else if (!modifier && !event.altKey && event.key.length === 1) action = () => grid.openEditor(event.key);
    }
    if (action) { event.preventDefault(); event.stopPropagation(); act(action); }
  }, { signal });
  renderTabs();
  renderGrid();
  grid.focus();

  return {
    save: () => save(false),
    saveAs: () => save(true),
    onCommand(command: string) {
      act(() => {
        switch (command) {
          case 'find': openSearch(false); break;
          case 'goto': nameBox.focus(); nameBox.select(); break;
          case 'zoom-in': setZoom(zoom + 10); break;
          case 'zoom-out': setZoom(zoom - 10); break;
          case 'zoom-reset': setZoom(100); break;
          case 'print': print(); break;
          case 'undo': history(false); break;
          case 'redo': history(true); break;
        }
      });
    },
    onThemeChange(theme: 'dark' | 'light') {
      root.dataset.theme = theme;
      renderGrid();
      pivotPanel?.onThemeChange(theme); chartPanel?.onThemeChange(theme); dashboard?.onThemeChange(theme);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      persist();
      events.abort();
      clearPrint();
      closePanel();
      closeAnalytics();
      grid.destroy();
      root.remove();
    },
  };
}

export default createPlugin;
