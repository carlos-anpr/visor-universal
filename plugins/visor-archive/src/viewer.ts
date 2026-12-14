import type { PluginHostContext as ShellHostContext, PluginInstance } from '../../../ui/src/types.js';
import {
  baseName, buildTree, flattenTree, formatDate, formatRatio, formatSize, formatSummary,
  getBreadcrumbs, getFolderItems, kindOf, normalizePath, parentDir, searchEntries, sortItems,
  type ArchiveExtractResult, type ArchiveListing, type ArchiveTreeNode,
  type SortDirection, type SortKey,
} from './tree.js';

export type { ArchiveEntry, ArchiveExtractResult, ArchiveListing } from './tree.js';

interface ArchiveHostApi {
  list(path?: string): Promise<ArchiveListing>;
  extractEntryTemp(entryPath: string): Promise<string>;
  extractEntryTo(entryPath: string, destPath: string): Promise<string>;
  extractAll(destDir: string): Promise<ArchiveExtractResult>;
}

interface PluginHostContext extends ShellHostContext {
  archive?: ArchiveHostApi;
  openFile?(path: string, options?: { split?: boolean }): Promise<void>;
  pickFolder?(title?: string): Promise<string | null>;
}

const BLOCK = 300;

const iconPaths: Record<string, string> = {
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  pdf: 'M7 3h7l4 4v14H7zM14 3v4h4M9.5 17h5M9.5 13.5h3',
  word: 'M7 3h7l4 4v14H7zM14 3v4h4M9.5 10h5M9.5 13.5h5M9.5 17h3',
  sheet: 'M7 3h7l4 4v14H7zM14 3v4h4M7 12h11M7 17h11M12.5 12v9',
  image: 'M4 5h16v14H4zM4 17l5-5 3 3 3-3 5 5',
  code: 'M7 3h7l4 4v14H7zM14 3v4h4M9.5 12L7 14.5L9.5 17M14.5 12L17 14.5L14.5 17',
  archive: 'M4 8h16v11H4zM4 8l2-4h12l2 4M12 8v4M12 13v3',
  generic: 'M7 3h7l4 4v14H7zM14 3v4h4',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5zM12 15v2.5',
};

function svgIcon(kind: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', iconPaths[kind] ?? iconPaths.generic!);
  svg.append(path);
  if (kind === 'image') {
    const circle = document.createElementNS(svg.namespaceURI, 'circle');
    circle.setAttribute('cx', '9');
    circle.setAttribute('cy', '9.5');
    circle.setAttribute('r', '1.4');
    svg.append(circle);
  }
  return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeButton(text: string, className = '', title?: string): HTMLButtonElement {
  const node = el('button', ('uvarc-btn ' + className).trim(), text);
  node.type = 'button';
  if (title) node.title = title;
  return node;
}

export function createPlugin(container: HTMLElement, host: PluginHostContext): PluginInstance {
  const events = new AbortController();
  const root = el('div', 'uvarc-viewer');
  root.dataset.theme = host.theme;

  const toolbar = el('div', 'uvarc-toolbar');
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Controles del archivo comprimido');

  const upBtn = makeButton('↑', 'uvarc-up', 'Subir de carpeta');
  upBtn.setAttribute('aria-label', 'Subir de carpeta');

  const crumbs = el('nav', 'uvarc-breadcrumbs');
  crumbs.setAttribute('aria-label', 'Ruta dentro del archivo');

  const searchWrap = el('div', 'uvarc-search');
  const searchInput = el('input', 'uvarc-search-input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Buscar en el archivo…';
  searchInput.setAttribute('aria-label', 'Buscar en el archivo');
  const clearBtn = makeButton('×', 'uvarc-clear', 'Limpiar búsqueda');
  clearBtn.setAttribute('aria-label', 'Limpiar búsqueda');
  clearBtn.hidden = true;
  searchWrap.append(searchInput, clearBtn);

  const viewToggle = makeButton('Lista plana', '', 'Ver todos los archivos en una lista plana');
  viewToggle.setAttribute('aria-pressed', 'false');

  const summary = el('span', 'uvarc-summary');
  summary.setAttribute('role', 'status');

  const extractAllBtn = makeButton('Extraer todo…', 'uvarc-btn-primary', 'Extraer todo el archivo en una carpeta');

  toolbar.append(upBtn, crumbs, searchWrap, viewToggle, summary, extractAllBtn);

  const message = el('div', 'uvarc-message', 'Leyendo el archivo…');
  message.setAttribute('role', 'status');
  message.hidden = true;

  const scroll = el('div', 'uvarc-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('aria-label', 'Contenido del archivo');

  const table = el('table', 'uvarc-table');
  const head = el('thead', 'uvarc-thead');
  const headRow = el('tr', 'uvarc-head-row');
  const sortButtons = new Map<SortKey, { th: HTMLTableCellElement; arrow: HTMLSpanElement }>();
  const columns: Array<{ key: SortKey | null; label: string }> = [
    { key: 'name', label: 'Nombre' },
    { key: 'size', label: 'Tamaño' },
    { key: 'compressedSize', label: 'Comprimido' },
    { key: null, label: 'Ratio' },
    { key: 'modifiedMs', label: 'Modificado' },
    { key: null, label: 'Acciones' },
  ];
  for (const column of columns) {
    const th = el('th', 'uvarc-th');
    if (column.key) {
      const key = column.key;
      const btn = el('button', 'uvarc-sort-btn', column.label);
      btn.type = 'button';
      btn.dataset.sortKey = key;
      const arrow = el('span', 'uvarc-sort-arrow', '');
      btn.append(arrow);
      btn.addEventListener('click', () => {
        if (sortKey === key) {
          sortDir = sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          sortKey = key;
          sortDir = 'asc';
        }
        updateSortIndicators();
        renderRows();
      }, { signal: events.signal });
      th.append(btn);
      sortButtons.set(key, { th, arrow });
    } else {
      th.textContent = column.label;
    }
    headRow.append(th);
  }
  head.append(headRow);

  const tbody = el('tbody', 'uvarc-tbody');
  table.append(head, tbody);

  const more = el('div', 'uvarc-more', '');
  more.setAttribute('aria-hidden', 'true');
  scroll.append(table, more);

  root.append(toolbar, message, scroll);
  container.append(root);

  let listing: ArchiveListing | undefined;
  let tree: ArchiveTreeNode | undefined;
  let currentDir = '';
  let flat = false;
  let query = '';
  let sortKey: SortKey = 'name';
  let sortDir: SortDirection = 'asc';
  let rows: ArchiveTreeNode[] = [];
  let renderedCount = 0;
  let selectedPath: string | undefined;
  let destroyed = false;
  let busy = false;
  let opening = false;

  const on = <K extends keyof HTMLElementEventMap>(
    node: HTMLElement, type: K, handler: (event: HTMLElementEventMap[K]) => void,
  ) => node.addEventListener(type, handler, { signal: events.signal });

  const archiveName = () => host.fileName || baseName(host.filePath) || 'Archivo';

  function focusSearch() {
    searchInput.focus({ preventScroll: true });
    searchInput.select();
  }

  function updateSortIndicators() {
    for (const [key, { th, arrow }] of sortButtons) {
      if (key === sortKey) {
        th.setAttribute('aria-sort', sortDir === 'asc' ? 'ascending' : 'descending');
        arrow.textContent = sortDir === 'asc' ? ' ↑' : ' ↓';
      } else {
        th.removeAttribute('aria-sort');
        arrow.textContent = '';
      }
    }
  }

  function renderCrumbs() {
    crumbs.replaceChildren();
    const parts = getBreadcrumbs(currentDir, archiveName());
    parts.forEach((crumb, index) => {
      if (index > 0) crumbs.append(el('span', 'uvarc-crumb-sep', '/'));
      const btn = makeButton(crumb.label, 'uvarc-crumb', crumb.path || 'Raíz del archivo');
      btn.dataset.path = crumb.path;
      btn.setAttribute('aria-current', index === parts.length - 1 ? 'page' : 'false');
      if (index === parts.length - 1) btn.classList.add('uvarc-crumb-current');
      crumbs.append(btn);
    });
  }

  function showMessage(text: string | undefined) {
    if (text === undefined) {
      message.hidden = true;
      scroll.hidden = false;
    } else {
      message.textContent = text;
      message.hidden = false;
      scroll.hidden = true;
    }
  }

  function visibleRows(): ArchiveTreeNode[] {
    if (!tree) return [];
    const q = query.trim();
    if (q) return sortItems(searchEntries(flattenTree(tree), q), sortKey, sortDir);
    if (flat) return sortItems(flattenTree(tree).filter(node => !node.isDir), sortKey, sortDir);
    return sortItems(getFolderItems(tree, currentDir), sortKey, sortDir);
  }

  function updateToolbarState() {
    upBtn.disabled = !listing || !currentDir || Boolean(query.trim());
    viewToggle.disabled = !listing;
    viewToggle.textContent = flat ? 'Vista carpetas' : 'Lista plana';
    viewToggle.title = flat ? 'Volver a la vista por carpetas' : 'Ver todos los archivos en una lista plana';
    viewToggle.setAttribute('aria-pressed', String(flat));
    extractAllBtn.disabled = !listing || busy;
    searchInput.disabled = !listing;
    clearBtn.hidden = !query;
    summary.textContent = listing ? formatSummary(listing) : '';
    root.setAttribute('aria-busy', String(busy));
  }

  function selectedNode(): ArchiveTreeNode | undefined {
    if (!selectedPath) return undefined;
    return rows.find(node => node.path === selectedPath);
  }

  function updateStatus() {
    if (!listing) return;
    const selected = selectedNode();
    const center = query.trim()
      ? `${rows.length} resultado${rows.length === 1 ? '' : 's'}`
      : flat ? 'Lista plana' : currentDir || 'Raíz';
    host.setStatus({
      left: formatSummary(listing),
      center,
      right: selected ? selected.path : archiveName(),
    });
  }

  function paintSelection() {
    const trs = tbody.querySelectorAll<HTMLElement>('.uvarc-row');
    trs.forEach(tr => {
      const active = tr.dataset.path === selectedPath;
      tr.classList.toggle('uvarc-row-selected', active);
      tr.setAttribute('aria-selected', String(active));
    });
  }

  function buildRow(node: ArchiveTreeNode): HTMLTableRowElement {
    const tr = el('tr', 'uvarc-row');
    tr.dataset.path = node.path;
    tr.setAttribute('aria-selected', String(node.path === selectedPath));

    const nameCell = el('td', 'uvarc-cell uvarc-cell-name');
    const icon = el('span', 'uvarc-icon');
    icon.append(svgIcon(node.isDir ? 'folder' : kindOf(node.name)));
    const label = el('span', 'uvarc-name', node.name);
    if (node.isDir) label.classList.add('uvarc-name-dir');
    nameCell.append(icon, label);
    if (node.encrypted) {
      const lock = el('span', 'uvarc-lock');
      lock.title = 'Protegida con contraseña';
      lock.setAttribute('aria-label', 'Protegida con contraseña');
      lock.append(svgIcon('lock'));
      nameCell.append(lock);
    }
    if ((flat || query.trim()) && !node.isDir) {
      const parent = parentDir(node.path);
      if (parent) nameCell.append(el('span', 'uvarc-path', parent + '/'));
    }
    tr.append(nameCell);

    const sizeCell = el('td', 'uvarc-cell uvarc-num', formatSize(node.size));
    const compCell = el('td', 'uvarc-cell uvarc-num', formatSize(node.compressedSize));
    const ratioCell = el('td', 'uvarc-cell uvarc-num', formatRatio(node.size, node.compressedSize));
    const dateCell = el('td', 'uvarc-cell uvarc-num', formatDate(node.modifiedMs));
    tr.append(sizeCell, compCell, ratioCell, dateCell);

    const actions = el('td', 'uvarc-cell uvarc-cell-actions');
    const wrap = el('span', 'uvarc-actions');
    const openBtn = makeButton('Abrir', 'uvarc-action-btn');
    openBtn.dataset.action = 'open';
    openBtn.title = node.isDir ? 'Entrar en la carpeta' : 'Abrir el archivo';
    wrap.append(openBtn);
    if (!node.isDir) {
      const splitBtn = makeButton('Abrir al lado', 'uvarc-action-btn');
      splitBtn.dataset.action = 'split';
      splitBtn.title = 'Abrir al lado (pantalla dividida)';
      const extractBtn = makeButton('Extraer', 'uvarc-action-btn');
      extractBtn.dataset.action = 'extract';
      extractBtn.title = 'Extraer este archivo…';
      wrap.append(splitBtn, extractBtn);
    }
    actions.append(wrap);
    tr.append(actions);
    return tr;
  }

  function appendBlock() {
    const slice = rows.slice(renderedCount, renderedCount + BLOCK);
    if (!slice.length) return;
    const frag = document.createDocumentFragment();
    for (const node of slice) frag.append(buildRow(node));
    tbody.append(frag);
    renderedCount += slice.length;
    paintSelection();
    more.textContent = renderedCount < rows.length
      ? `Mostrando ${renderedCount} de ${rows.length}…`
      : rows.length ? `${rows.length} elemento${rows.length === 1 ? '' : 's'}` : '';
  }

  function renderUntil(count: number) {
    while (renderedCount < count && renderedCount < rows.length) appendBlock();
  }

  const observer = new IntersectionObserver(() => {
    if (!destroyed && renderedCount < rows.length) appendBlock();
  }, { root: scroll, threshold: 0 });
  observer.observe(more);

  function renderRows(resetScroll = false) {
    rows = visibleRows();
    renderedCount = 0;
    tbody.replaceChildren();
    if (selectedPath && !rows.some(node => node.path === selectedPath)) selectedPath = undefined;
    appendBlock();
    if (resetScroll) scroll.scrollTop = 0;
    if (!listing) showMessage('Leyendo el archivo…');
    else if (rows.length === 0) {
      showMessage(query.trim()
        ? `Sin resultados para «${query.trim()}».`
        : flat ? 'El archivo no contiene archivos.' : 'Esta carpeta está vacía.');
    } else {
      showMessage(undefined);
    }
    renderCrumbs();
    updateToolbarState();
    updateStatus();
  }

  function selectPath(path: string | undefined, scrollTo = false) {
    selectedPath = path;
    paintSelection();
    if (scrollTo && selectedPath) {
      const index = rows.findIndex(node => node.path === selectedPath);
      if (index >= 0) {
        renderUntil(index + 1);
        paintSelection();
        const rowEl = tbody.querySelector<HTMLElement>(`[data-path="${CSS.escape(selectedPath)}"]`);
        rowEl?.scrollIntoView({ block: 'nearest' });
      }
    }
    updateStatus();
  }

  function moveSelection(step: number) {
    if (!rows.length) return;
    const current = selectedPath ? rows.findIndex(node => node.path === selectedPath) : -1;
    const next = current < 0
      ? (step > 0 ? 0 : rows.length - 1)
      : Math.min(rows.length - 1, Math.max(0, current + step));
    selectPath(rows[next]!.path, true);
  }

  function enterDir(path: string) {
    currentDir = normalizePath(path);
    selectedPath = undefined;
    renderRows(true);
  }

  function goUp() {
    if (!currentDir) return;
    enterDir(parentDir(currentDir));
  }

  function notifyEncrypted() {
    host.notify('Esta entrada está protegida con contraseña', 'warning');
  }

  async function openEntry(node: ArchiveTreeNode, split: boolean) {
    if (node.isDir) {
      enterDir(node.path);
      return;
    }
    if (node.encrypted) {
      notifyEncrypted();
      return;
    }
    if (opening || destroyed) return;
    if (!host.archive?.extractEntryTemp) {
      host.notify('La apertura de archivos no está disponible en este host.', 'warning');
      return;
    }
    opening = true;
    try {
      const tempPath = await host.archive.extractEntryTemp(node.path);
      if (destroyed) return;
      if (!host.openFile) {
        host.notify('El host no permite abrir archivos extraídos.', 'warning');
        return;
      }
      await host.openFile(tempPath, split ? { split: true } : undefined);
    } catch {
      if (!destroyed) host.notify(`No se pudo abrir «${node.name}».`, 'error');
    } finally {
      opening = false;
    }
  }

  async function extractEntry(node: ArchiveTreeNode) {
    if (node.isDir) {
      enterDir(node.path);
      return;
    }
    if (node.encrypted) {
      notifyEncrypted();
      return;
    }
    if (busy || destroyed) return;
    if (!host.archive?.extractEntryTo) {
      host.notify('La extracción no está disponible en este host.', 'warning');
      return;
    }
    if (!host.pickSavePath) {
      host.notify('El host no permite elegir un destino.', 'warning');
      return;
    }
    const dest = await host.pickSavePath(node.name);
    if (!dest || destroyed) return;
    busy = true;
    updateToolbarState();
    try {
      await host.archive.extractEntryTo(node.path, dest);
      if (!destroyed) host.notify(`Extraído «${node.name}»`, 'success');
    } catch {
      if (!destroyed) host.notify(`No se pudo extraer «${node.name}».`, 'error');
    } finally {
      busy = false;
      if (!destroyed) updateToolbarState();
    }
  }

  async function extractAll() {
    if (busy || destroyed || !listing) return;
    if (!host.archive?.extractAll) {
      host.notify('La extracción no está disponible en este host.', 'warning');
      return;
    }
    if (!host.pickFolder) {
      host.notify('El host no permite elegir una carpeta de destino.', 'warning');
      return;
    }
    const dir = await host.pickFolder('Elegir carpeta de destino');
    if (!dir || destroyed) return;
    busy = true;
    updateToolbarState();
    try {
      const result = await host.archive.extractAll(dir);
      if (!destroyed) {
        const noun = result.extractedFiles === 1 ? 'archivo' : 'archivos';
        host.notify(
          `Extraídos ${result.extractedFiles} ${noun} (${formatSize(result.totalBytes)}) en ${result.destDir}`,
          'success',
        );
      }
    } catch {
      if (!destroyed) host.notify('No se pudo extraer el archivo.', 'error');
    } finally {
      busy = false;
      if (!destroyed) updateToolbarState();
    }
  }

  async function load() {
    if (!host.archive?.list) {
      showMessage('Este host no proporciona acceso a archivos comprimidos.');
      host.notify('El host no proporciona acceso a archivos comprimidos.', 'warning');
      updateToolbarState();
      return;
    }
    showMessage('Leyendo el archivo…');
    try {
      const data = await host.archive.list(host.filePath);
      if (destroyed) return;
      listing = data;
      tree = buildTree(data.entries ?? []);
      currentDir = '';
      selectedPath = undefined;
      updateSortIndicators();
      renderRows(true);
    } catch {
      if (destroyed) return;
      showMessage('No se pudo leer el archivo comprimido.');
      host.notify('No se pudo leer el archivo comprimido.', 'error');
      updateToolbarState();
    }
  }

  on(upBtn, 'click', goUp);
  on(crumbs, 'click', event => {
    const btn = (event.target as HTMLElement).closest<HTMLElement>('[data-path]');
    if (!btn) return;
    enterDir(btn.dataset.path ?? '');
  });
  on(viewToggle, 'click', () => {
    flat = !flat;
    selectedPath = undefined;
    renderRows(true);
  });
  on(extractAllBtn, 'click', () => void extractAll());
  on(clearBtn, 'click', () => {
    query = '';
    searchInput.value = '';
    selectedPath = undefined;
    renderRows(true);
    focusSearch();
  });
  on(searchInput, 'input', () => {
    query = searchInput.value;
    selectedPath = undefined;
    renderRows();
  });
  on(searchInput, 'keydown', event => {
    if (event.key === 'Escape') {
      if (query) {
        query = '';
        searchInput.value = '';
        selectedPath = undefined;
        renderRows(true);
      } else {
        scroll.focus({ preventScroll: true });
      }
    }
    if (event.key === 'Enter' && rows.length) {
      event.preventDefault();
      selectPath(rows[0]!.path, true);
      scroll.focus({ preventScroll: true });
    }
  });

  on(tbody, 'click', event => {
    const target = event.target as HTMLElement;
    const rowEl = target.closest<HTMLElement>('.uvarc-row');
    if (!rowEl?.dataset.path) return;
    const node = rows.find(item => item.path === rowEl.dataset.path);
    if (!node) return;
    selectedPath = node.path;
    paintSelection();
    updateStatus();
    const actionBtn = target.closest<HTMLElement>('[data-action]');
    if (!actionBtn) return;
    if (actionBtn.dataset.action === 'open') {
      if (node.isDir) enterDir(node.path);
      else void openEntry(node, false);
    } else if (actionBtn.dataset.action === 'split') {
      void openEntry(node, true);
    } else if (actionBtn.dataset.action === 'extract') {
      void extractEntry(node);
    }
  });

  on(tbody, 'dblclick', event => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-action]')) return;
    const rowEl = target.closest<HTMLElement>('.uvarc-row');
    if (!rowEl?.dataset.path) return;
    const node = rows.find(item => item.path === rowEl.dataset.path);
    if (!node) return;
    selectedPath = node.path;
    paintSelection();
    if (node.isDir) enterDir(node.path);
    else void openEntry(node, (event as MouseEvent).shiftKey);
  });

  on(tbody, 'mousedown', event => {
    const rowEl = (event.target as HTMLElement).closest<HTMLElement>('.uvarc-row');
    if (rowEl?.dataset.path) {
      selectedPath = rowEl.dataset.path;
      paintSelection();
    }
  });

  on(scroll, 'keydown', event => {
    const target = event.target as HTMLElement;
    if (target instanceof HTMLInputElement && target !== searchInput) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(-1);
    } else if (event.key === 'Enter') {
      const node = selectedNode();
      if (node) {
        event.preventDefault();
        if (node.isDir) enterDir(node.path);
        else void openEntry(node, event.shiftKey);
      }
    } else if (event.key === 'Backspace') {
      if (target === searchInput) return;
      event.preventDefault();
      goUp();
    }
  });

  on(root, 'keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      focusSearch();
    }
  });

  const onCommand: NonNullable<PluginInstance['onCommand']> = command => {
    if (destroyed) return;
    if (command === 'find') focusSearch();
  };

  updateSortIndicators();
  renderCrumbs();
  updateToolbarState();
  void load();

  return {
    onCommand,
    onThemeChange: theme => {
      root.dataset.theme = theme;
    },
    destroy() {
      destroyed = true;
      events.abort();
      observer.disconnect();
      root.remove();
      container.replaceChildren();
    },
  };
}

export default createPlugin;
