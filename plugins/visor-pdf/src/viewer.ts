import * as pdfjs from 'pdfjs-dist';
import { createDocumentState, zoomBetween } from './doc-state';
import type { PDFDocumentProxy, PDFPageProxy, RenderTask, PageViewport } from 'pdfjs-dist';
import type { Command, PluginHostContext, PluginInstance } from './contract';
import { applyEditsToPdf, rotation } from './pdf-saver';
import type { EditPage, Mark, PdfEditState, Point, Tool } from './pdf-saver';
import { button, outlineTree } from './sidebar';
import { icon } from './icons';

const docState = createDocumentState('uvpdf:docState', state => ({
  zoom: state.zoom === 'width' || state.zoom === 'page' ? state.zoom as 'width' | 'page' : zoomBetween(state.zoom, 0.2, 5, 1),
  mode: state.mode === 1 || state.mode === 2 ? state.mode : 0,
  cover: state.cover === true,
  page: typeof state.page === 'number' && Number.isSafeInteger(state.page) && state.page >= 1 ? state.page : 1,
}));
const filters = [{ name: 'PDF', extensions: ['pdf'] }];
// WebKitGTK reduce los lienzos sobremuestreados con un filtro pobre (bordes dentados):
// allí se pinta a la resolución real de la pantalla, como un visor nativo. Chromium
// (WebView2) sí reduce con calidad, y el sobremuestreo le da texto más nítido.
const downscalesWell = !/AppleWebKit/.test(navigator.userAgent) || /Chrome|Edg\//.test(navigator.userAgent);
const canvasRatio = (minimum: number) => {
  const device = window.devicePixelRatio || 1;
  return downscalesWell ? Math.max(device, minimum) : device;
};
const modes = ['Una página', 'Dos páginas', 'Dos páginas (al revés)'];
const zooms = [50, 75, 100, 125, 150, 200, 300];
const labels: Record<Tool, string> = {
  read: 'Seleccionar / Leer', text: 'Añadir texto', cover: 'Tapar / Corrector',
  highlight: 'Resaltar', ink: 'Lápiz / Firma', note: 'Nota adhesiva',
};
const palettes: Record<Tool, [string, string][]> = {
  read: [], note: [],
  text: [['Negro', '#000000'], ['Azul', '#174eb4'], ['Rojo', '#b61828'], ['Verde', '#13753c']],
  cover: [['Blanco', '#ffffff'], ['Negro', '#000000']],
  highlight: [['Amarillo', '#ffdf00'], ['Verde', '#55d95a'], ['Rosa', '#ff71aa'], ['Azul', '#55b9ff']],
  ink: [['Negro', '#000000'], ['Azul', '#174eb4'], ['Rojo', '#b61828']],
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string) => {
  const node = document.createElement(tag);
  node.className = 'uvpdf-' + name;
  return node;
};
const option = (label: string, value: string) => new Option(label, value);
const svg = <K extends keyof SVGElementTagNameMap>(tag: K) => document.createElementNS('http://www.w3.org/2000/svg', tag);
type Hit = { page: number; start: number; end: number };
type View = { entry: EditPage; node: HTMLElement; scale: number; task?: RenderTask; token?: symbol;
  viewport?: PageViewport; textLayer?: pdfjs.TextLayer; spans?: HTMLElement[]; thumb?: HTMLButtonElement;
  imageUrl?: string };
type History = { pages: EditPage[]; current: number };

export async function createPlugin(container: HTMLElement, host: PluginHostContext): Promise<PluginInstance> {
  const workerUrl = host.assetBaseUrl + 'pdf.worker.mjs';
  const documents: PDFDocumentProxy[] = [];
  // Poppler (solo Linux): pinta las páginas igual que Okular. pdf.js sigue a cargo de la
  // capa de texto y la edición, y vuelve a pintar si Poppler no está o falla.
  const native = host.nativePdf;
  const nativeIds = new WeakMap<PDFDocumentProxy, Promise<number | undefined>>();
  const openNative = new Set<number>();
  const tasks = new Set<pdfjs.PDFDocumentLoadingTask>();
  const auxiliary = new Set<RenderTask>();
  let destroyed = false;
  let saving = false;
  let printing = false;
  let targetPath: string | undefined;
  let uid = 0;
  let original: Uint8Array;
  let pages: EditPage[] = [];
  let clean: EditPage[];
  const attachments: Uint8Array[] = [];
  const past: History[] = [];
  const future: History[] = [];
  const restored = docState.restore(host.filePath);
  let current = restored.page - 1;
  let mode: number = restored.mode;
  let { cover, zoom } = restored;
  let lastState = '';
  let tool: Tool = 'read';
  let selection: { page: number; mark: number } | undefined;
  let views: View[] = [];
  let frame = 0;
  let syncFrame = 0;
  let pendingScroll: number | undefined;
  let needsScrollRestore = false;
  let lastSize = { width: 0, height: 0 };
  let editorCommit: (() => void) | undefined;

  const root = el('section', 'root');
  const chrome = el('header', 'chrome');
  const toolbar = el('div', 'toolbar');
  const editing = el('div', 'editbar');
  editing.hidden = true;
  const find = el('div', 'find');
  const body = el('div', 'body');
  const sidebar = el('aside', 'sidebar');
  const sidebarTabs = el('div', 'segmented');
  sidebarTabs.classList.add('uvpdf-side-tabs');
  sidebarTabs.setAttribute('role', 'group');
  sidebarTabs.setAttribute('aria-label', 'Contenido del panel lateral');
  const sidebarContent = el('div', 'side-content');
  const sidebarFooter = el('div', 'side-footer');
  const scroll = el('div', 'scroll');
  const spread = el('div', 'spread');
  const loading = el('div', 'message');
  loading.textContent = 'Abriendo PDF…';
  root.tabIndex = -1;
  root.dataset.theme = host.theme;
  root.dataset.tool = tool;
  find.hidden = true;
  sidebar.hidden = true;
  sidebar.append(sidebarTabs, sidebarContent, sidebarFooter);
  scroll.append(spread, loading);
  body.append(sidebar, scroll);
  chrome.append(toolbar, editing, find);
  root.append(chrome, body);
  container.append(root);

  function report(message: string) {
    if (!destroyed) host.notify(message, 'error');
  }

  async function load(bytes: Uint8Array) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const task = pdfjs.getDocument({
      data: bytes.slice(), cMapUrl: host.assetBaseUrl + 'cmaps/', cMapPacked: true,
      standardFontDataUrl: host.assetBaseUrl + 'standard_fonts/', useWorkerFetch: false,
      isEvalSupported: false, enableXfa: false,
    });
    tasks.add(task);
    try {
      const doc = await task.promise;
      if (native) {
        const id = native.open(bytes).then(id => {
          if (destroyed) { native.close(id); return undefined; }
          openNative.add(id);
          return id;
        }, () => undefined);
        nativeIds.set(doc, id);
        const destroyDoc = doc.destroy.bind(doc);
        doc.destroy = () => {
          void id.then(value => { if (value !== undefined && openNative.delete(value)) native.close(value); });
          return destroyDoc();
        };
      }
      return doc;
    } catch (error) {
      await task.destroy().catch(() => undefined);
      tasks.delete(task);
      throw error;
    }
  }

  /** Pinta con Poppler la página `index` de `doc` en `canvas`; false si no se pudo. */
  async function paintNative(doc: PDFDocumentProxy | undefined, index: number, rotation: number, canvas: HTMLCanvasElement) {
    const id = doc && await nativeIds.get(doc);
    if (id === undefined || !native || destroyed) return false;
    try {
      const rgba = await native.render(id, index, rotation, canvas.width, canvas.height);
      if (rgba.length !== canvas.width * canvas.height * 4) return false;
      canvas.getContext('2d', { alpha: false })!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, canvas.width, canvas.height), 0, 0);
      return true;
    } catch {
      return false;
    }
  }

  async function describe(doc: PDFDocumentProxy, source: number): Promise<EditPage[]> {
    const first = await doc.getPage(1);
    const viewport = first.getViewport({ scale: 1 });
    return Array.from({ length: doc.numPages }, (_, index) => ({
      id: ++uid, source, index, rotation: 0, marks: [], width: viewport.width, height: viewport.height,
    }));
  }

  const pageInput = el('input', 'page-input');
  pageInput.type = 'number';
  pageInput.min = '1';
  pageInput.setAttribute('aria-label', 'Ir a página');
  const total = el('span', 'total');
  const scrollInside = (target: HTMLElement | undefined, block: 'start' | 'center') => {
    if (!target) return;
    const sc = scroll.getBoundingClientRect();
    const tr = target.getBoundingClientRect();
    const offsetTop = tr.top - sc.top + scroll.scrollTop;
    const nextTop = block === 'center'
      ? Math.max(0, offsetTop - (scroll.clientHeight - tr.height) / 2)
      : Math.max(0, offsetTop - 12);
    scroll.scrollTop = nextTop;
  };
  const go = (index: number) => {
    if (!pages.length || !Number.isFinite(index)) return;
    current = Math.max(0, Math.min(pages.length - 1, index));
    if (scroll.clientWidth === 0 || scroll.clientHeight === 0) {
      needsScrollRestore = true;
      status();
      return;
    }
    needsScrollRestore = false;
    pendingScroll = current;
    scrollInside(views[current]?.node, 'start');
    syncVisible();
    status();
  };
  pageInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') { go(pageInput.valueAsNumber - 1); pageInput.value = String(current + 1); }
  });

  const zoomSelect = el('select', 'select');
  zoomSelect.setAttribute('aria-label', 'Zoom');
  zoomSelect.append(option('Ajustar al ancho', 'width'), option('Ajustar a la página', 'page'),
    ...zooms.map(value => option(value + '%', String(value))));
  const customZoom = option('', 'custom');
  zoomSelect.append(customZoom);
  customZoom.hidden = true;
  zoomSelect.addEventListener('change', () => {
    const value = zoomSelect.value;
    setZoom(value === 'width' || value === 'page' ? value : Number(value) / 100);
  });
  // Cuadro combinado: se puede escribir cualquier porcentaje; la flecha abre los valores fijos.
  zoomSelect.setAttribute('aria-label', 'Valores de zoom');
  const zoomInput = el('input', 'zoom-input');
  Object.assign(zoomInput, { type: 'text', inputMode: 'decimal', autocomplete: 'off', spellcheck: false,
    title: 'Escribe un porcentaje (20–500) y pulsa Intro' });
  zoomInput.setAttribute('aria-label', 'Zoom en porcentaje');
  const zoomBox = el('div', 'zoom');
  zoomBox.append(zoomSelect, zoomInput);
  const zoomText = () => typeof zoom === 'number'
    ? Math.round((views[current]?.scale ?? zoom) * 100) + '%'
    : zoom === 'width' ? 'Ajustar al ancho' : 'Ajustar a la página';
  let zoomTyped = false;
  const commitZoomInput = () => {
    if (!zoomTyped) return;
    zoomTyped = false;
    const text = zoomInput.value.trim().replace(/\s*%$/, '').replace(',', '.');
    const percent = Number(text);
    if (text && Number.isFinite(percent) && percent > 0) setZoom(percent / 100);
    zoomInput.value = zoomText();
  };
  // El clic que da el foco selecciona todo el valor (si no, el cursor se coloca en medio
  // y lo que se escribe se mezcla con el porcentaje anterior).
  let focusingClick = false;
  zoomInput.addEventListener('mousedown', () => { focusingClick = document.activeElement !== zoomInput; });
  zoomInput.addEventListener('mouseup', event => {
    if (focusingClick) { event.preventDefault(); zoomInput.select(); }
    focusingClick = false;
  });
  zoomInput.addEventListener('focus', () => zoomInput.select());
  zoomInput.addEventListener('input', () => { zoomTyped = true; });
  zoomInput.addEventListener('blur', commitZoomInput);
  zoomInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); commitZoomInput(); zoomInput.select(); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); zoomTyped = false; zoomInput.value = zoomText(); zoomInput.blur(); }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault(); zoomTyped = false;
      stepZoom(event.key === 'ArrowUp' ? 1.15 : 1 / 1.15);
      zoomInput.value = zoomText(); zoomInput.select();
    }
  });
  const modeButtons = modes.map((label, index) => {
    const captions = ['1 Pág.', '2 Pág.', 'Al revés'];
    const glyphs = ['single', 'spread', 'reverse'] as const;
    return button(captions[index], label, () => { mode = index; layout(); }, glyphs[index]);
  });
  const segmented = el('div', 'segmented');
  segmented.setAttribute('role', 'group');
  segmented.setAttribute('aria-label', 'Modo de vista');
  segmented.append(...modeButtons);
  const coverButton = button('Portada',
    'Incluir la página de portada por separado en la vista de dos páginas ([1], [2|3], [4|5]...)',
    () => {
      // Desde la vista de una página, un solo clic activa dos páginas con portada.
      if (mode === 0) { mode = 1; cover = true; } else { cover = !cover; }
      layout();
    }, 'coverPage');
  const sidebarButton = button('', 'Mostrar u ocultar panel lateral', () => {
    sidebar.hidden = !sidebar.hidden;
    sidebarButton.setAttribute('aria-expanded', String(!sidebar.hidden));
    layout();
  }, 'sidebar');
  sidebarButton.setAttribute('aria-expanded', 'false');

  function group(label: string, ...controls: HTMLElement[]) {
    const section = el('div', 'group');
    section.setAttribute('role', 'group');
    section.setAttribute('aria-label', label);
    section.append(...controls);
    return section;
  }

  function separator() {
    const element = el('span', 'sep');
    element.setAttribute('aria-hidden', 'true');
    return element;
  }

  const navigation = group('Navegación de páginas', sidebarButton, separator(),
    button('', 'Primera página', () => go(0), 'first'),
    button('', 'Página anterior', () => go(current - 1), 'previous'), pageInput, total,
    button('', 'Página siguiente', () => go(current + 1), 'next'),
    button('', 'Última página', () => go(pages.length - 1), 'last'));
  const viewControls = group('Vista del documento', segmented, coverButton);
  const zoomControls = group('Zoom', button('', 'Alejar', () => stepZoom(1 / 1.15), 'minus'),
    zoomBox, button('', 'Acercar', () => stepZoom(1.15), 'plus'));
  const rotationControls = group('Rotación',
    button('', 'Rotar página a la izquierda', () => rotatePage(current, -90), 'rotateLeft'),
    button('', 'Rotar página a la derecha', () => rotatePage(current, 90), 'rotateRight'));
  const viewSettings = group('Controles de vista', viewControls, separator(), zoomControls, separator(), rotationControls);
  viewSettings.classList.add('uvpdf-view-settings');

  const editToggle = button('Editar', 'Editar', () => setEditing(editing.hidden), 'pencil');
  editToggle.classList.add('uvpdf-edit-toggle');
  editToggle.setAttribute('aria-expanded', 'false');
  function setEditing(open: boolean) {
    if (!open) setTool('read');
    editing.hidden = !open;
    editToggle.setAttribute('aria-expanded', String(open));
    editToggle.title = open ? 'Cerrar barra de edición (Esc)' : 'Abrir herramientas de edición';
  }

  const saveMain = button('Guardar', 'Guardar (Ctrl+S)', () => { void save(false); }, 'save');
  const mainActions = group('Acciones del documento',
    button('', 'Buscar (Ctrl+F)', openFind, 'search'), editToggle, saveMain,
    button('', 'Imprimir (Ctrl+P)', () => { void print(); }, 'print'));
  mainActions.classList.add('uvpdf-main-actions');
  toolbar.append(navigation, viewSettings, mainActions);

  const commands = {
    read: ['Seleccionar', 'select'], text: ['Texto', 'text'], cover: ['Corrector', 'eraser'],
    highlight: ['Resaltar', 'highlight'], ink: ['Firma', 'signature'], note: ['Nota', 'note'],
  } as const;
  const toolButtons = new Map((Object.keys(commands) as Tool[]).map(kind => {
    const [caption, glyph] = commands[kind];
    const title = labels[kind] + (kind === 'text' ? ' (T)' : '');
    return [kind, button(caption, title, () => setTool(kind), glyph)] as const;
  }));
  const swatches = el('div', 'swatches');
  swatches.setAttribute('role', 'group');
  swatches.setAttribute('aria-label', 'Color');
  let activeColor = '';
  const sizeSelect = el('select', 'select');
  sizeSelect.setAttribute('aria-label', 'Tamaño o grosor');
  const deleteMark = button('Eliminar', 'Eliminar anotación (Supr)', removeMark, 'trash');
  sizeSelect.addEventListener('change', () => updateSelected({ size: Number(sizeSelect.value) }));
  const undoButton = button('', 'Deshacer (Ctrl+Z)', () => undo(false), 'undo');
  const redoButton = button('', 'Rehacer (Ctrl+Y)', () => undo(true), 'redo');
  const saveButton = button('Guardar', 'Guardar (Ctrl+S)', () => { void save(false); }, 'save');
  const saveAsButton = button('Guardar como…', 'Guardar como', () => { void save(true); }, 'saveAs');
  const closeEditButton = button('Cerrar', 'Cerrar barra de edición (Esc)', () => setEditing(false), 'close');
  closeEditButton.classList.add('uvpdf-edit-close');
  const styleControls = group('Estilo de la anotación', swatches, sizeSelect, deleteMark);
  editing.append(group('Herramientas de edición', ...toolButtons.values()), styleControls,
    group('Historial y guardado', undoButton, redoButton, saveButton, saveAsButton, closeEditButton));

  let sideMode: 'thumbs' | 'outline' = 'thumbs';
  const thumbsTab = button('Miniaturas', 'Miniaturas', () => { sideMode = 'thumbs'; refreshSidebar(); });
  const outlineTab = button('Índice', 'Índice', () => { sideMode = 'outline'; refreshSidebar(); });
  sidebarTabs.append(thumbsTab, outlineTab);
  sidebarFooter.append(button('Página en blanco', 'Insertar página en blanco', blank, 'plus'),
    button('Anexar otro PDF…', 'Anexar otro PDF', () => { void appendPdf(); }, 'attach'));

  const query = el('input', 'query');
  query.type = 'search';
  query.placeholder = 'Buscar en el documento…';
  query.setAttribute('aria-label', 'Buscar en el documento');
  const matchCase = el('input', 'case');
  matchCase.type = 'checkbox';
  matchCase.setAttribute('aria-label', 'Coincidir mayúsculas');
  const caseLabel = el('label', 'case-label');
  caseLabel.title = 'Coincidir mayúsculas';
  caseLabel.append(matchCase, 'Aa');
  const counter = el('span', 'counter');
  counter.setAttribute('aria-live', 'polite');
  find.append(query, counter, button('', 'Coincidencia anterior (Mayús+Enter)', () => nextHit(-1), 'previous'),
    button('', 'Coincidencia siguiente (Enter)', () => nextHit(1), 'next'), caseLabel, button('', 'Cerrar búsqueda (Esc)', closeFind, 'close'));
  let hits: Hit[] = [];
  let hitsByPage = new Map<number, Hit[]>();
  let activeHit = -1;
  let searchVersion = 0;
  let searchTimer = 0;
  const textCache = new Map<number, Promise<Awaited<ReturnType<PDFPageProxy['getTextContent']>>>>();
  query.addEventListener('input', () => queueSearch());
  matchCase.addEventListener('change', () => queueSearch());
  query.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); nextHit(event.shiftKey ? -1 : 1); }
  });

  function status() {
    if (!pages.length) return;
    const path = targetPath ?? host.filePath;
    const state = { zoom, mode, cover, page: current + 1 };
    const snapshot = JSON.stringify([path, state]);
    if (snapshot !== lastState) {
      lastState = snapshot;
      docState.remember(path, state);
    }
    if (document.activeElement !== pageInput) pageInput.value = String(current + 1);
    pageInput.max = String(pages.length);
    total.textContent = '/ ' + pages.length;
    const percent = Math.round((views[current]?.scale ?? 1) * 100);
    customZoom.textContent = percent + '%';
    zoomSelect.value = typeof zoom === 'number' ? (zooms.includes(percent) ? String(percent) : 'custom') : zoom;
    if (document.activeElement !== zoomInput || !zoomTyped) zoomInput.value = zoomText();
    modeButtons.forEach((entry, i) => entry.setAttribute('aria-pressed', String(i === mode)));
    coverButton.setAttribute('aria-pressed', String(mode !== 0 && cover));
    undoButton.disabled = !past.length || saving;
    redoButton.disabled = !future.length || saving;
    saveMain.disabled = saveButton.disabled = saveAsButton.disabled = saving;
    for (const control of [saveMain, saveButton]) control.classList.toggle('uvpdf-primary', pages !== clean);
    for (const [index, view] of views.entries()) {
      if (view.thumb) view.thumb.setAttribute('aria-current', String(index === current));
    }
    host.setStatus({ left: 'Página ' + (current + 1) + ' de ' + pages.length, center: percent + '%',
      right: modes[mode] + (mode && cover ? ' · Portada' : '') });
  }

  function record(next: EditPage[], nextCurrent = current, rebuild = true) {
    if (saving || destroyed) return;
    past.push({ pages, current });
    future.length = 0;
    pages = next;
    current = nextCurrent;
    host.setDirty(pages !== clean);
    if (rebuild) layout();
    else {
      views.forEach((view, index) => { view.entry = pages[index]; });
      redrawMarks();
      status();
    }
  }

  function undo(redo: boolean) {
    if (saving) return;
    editorCommit?.();
    const from = redo ? future : past;
    const to = redo ? past : future;
    const snapshot = from.pop();
    if (!snapshot) return;
    to.push({ pages, current });
    ({ pages, current } = snapshot);
    selection = undefined;
    syncStyle();
    host.setDirty(pages !== clean);
    layout();
  }

  function mutatePage(id: number, mutate: (page: EditPage) => EditPage, rebuild = false) {
    record(pages.map(page => page.id === id ? mutate(page) : page), current, rebuild);
  }
  function rotatePage(index: number, angle: number) {
    if (pages[index]) mutatePage(pages[index].id, page => ({ ...page, rotation: rotation(page.rotation + angle) }), true);
  }
  function movePage(index: number, delta: number) {
    const next = index + delta;
    if (!pages[next]) return;
    const copy = [...pages];
    [copy[index], copy[next]] = [copy[next], copy[index]];
    record(copy, copy.indexOf(pages[current]));
  }
  function removePage(index: number) {
    if (pages.length <= 1) return;
    const next = pages.filter((_, position) => position !== index);
    record(next, Math.max(0, Math.min(next.length - 1, current - Number(index < current))));
  }
  function blank() {
    if (!pages.length) return;
    const entry = { id: ++uid, source: -1, index: 0, width: 595, height: 842, rotation: 0, marks: [] };
    const next = [...pages];
    next.splice(current + 1, 0, entry);
    record(next, current + 1);
  }
  async function appendPdf() {
    if (saving || !pages.length) return;
    try {
      const path = await host.pickFile(filters);
      if (!path || destroyed) return;
      const bytes = await host.readFile(path);
      if (destroyed) return;
      const doc = await load(bytes);
      const entries = await describe(doc, 0);
      if (saving || destroyed) { await doc.destroy(); return; }
      attachments.push(bytes);
      documents.push(doc);
      for (const entry of entries) entry.source = documents.length - 1;
      record([...pages, ...entries], pages.length);
    } catch { report('No se pudo anexar el PDF.'); }
  }

  const RENDER_MARGIN = 650;
  function syncVisible() {
    if (destroyed || !views.length) return;
    if (scroll.clientWidth === 0 || scroll.clientHeight === 0) return;
    const bounds = scroll.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return;
    const top = bounds.top - RENDER_MARGIN;
    const bottom = bounds.bottom + RENDER_MARGIN;
    const left = bounds.left - RENDER_MARGIN;
    const right = bounds.right + RENDER_MARGIN;
    for (const view of views) {
      const rect = view.node.getBoundingClientRect();
      const visible = rect.bottom >= top && rect.top <= bottom && rect.right >= left && rect.left <= right;
      if (visible) {
        if (!view.token) void render(view);
      } else if (view.token) {
        release(view);
      }
    }
  }
  function scheduleSync() {
    if (syncFrame || destroyed) return;
    syncFrame = requestAnimationFrame(() => {
      syncFrame = 0;
      syncVisible();
    });
  }
  let thumbObserver: IntersectionObserver | undefined;
  const thumbnailTasks = new Set<RenderTask>();
  let sideVersion = 0;
  const dimensions = new Map<number, { width: number; height: number }>();

  function release(view: View) {
    view.token = undefined;
    view.task?.cancel();
    view.task = undefined;
    view.textLayer?.cancel();
    view.textLayer = undefined;
    view.viewport = undefined;
    view.spans = undefined;
    if (view.imageUrl) {
      URL.revokeObjectURL(view.imageUrl);
      view.imageUrl = undefined;
    }
    for (const canvas of view.node.querySelectorAll('canvas')) {
      canvas.width = 0;
      canvas.height = 0;
    }
    if (view.node.contains(document.activeElement) && editorCommit) editorCommit();
    view.node.replaceChildren();
  }

  function sizeFor(page: EditPage) {
    const base = dimensions.get(page.id) ?? page;
    return page.rotation % 180 ? { width: base.height, height: base.width } : base;
  }

  function scaleFor(size: { width: number; height: number }) {
    if (typeof zoom === 'number') return zoom;
    const width = Math.max(120, (scroll.clientWidth - (mode ? 52 : 36)) / (mode ? 2 : 1));
    const fit = width / size.width;
    return zoom === 'page' ? Math.min(fit, Math.max(120, scroll.clientHeight - 36) / size.height) : fit;
  }

  function frameSize(view: View) {
    const size = sizeFor(view.entry);
    view.scale = scaleFor(size);
    // Píxeles CSS enteros: evita el reescalado fraccional que difumina el texto.
    view.node.style.width = Math.round(size.width * view.scale) + 'px';
    view.node.style.height = Math.round(size.height * view.scale) + 'px';
  }

  function layout(keepPage = true) {
    if (destroyed || !pages.length) return;
    editorCommit?.();
    views.forEach(release);
    views = pages.map((entry, index) => {
      const node = el('article', 'page');
      node.setAttribute('aria-label', 'Página ' + (index + 1));
      const view: View = { entry, node, scale: 1 };
      frameSize(view);
      node.addEventListener('pointerdown', event => startMark(view, event));
      return view;
    });
    const rows: HTMLElement[] = [];
    for (let index = 0; index < views.length;) {
      const row = el('div', 'row');
      const count = mode && !(cover && index === 0) ? 2 : 1;
      const pair = views.slice(index, index + count);
      if (mode === 2) pair.reverse();
      row.append(...pair.map(view => view.node));
      rows.push(row);
      index += count;
    }
    spread.replaceChildren(...rows);
    if (scroll.clientWidth > 0 && scroll.clientHeight > 0) {
      lastSize = { width: scroll.clientWidth, height: scroll.clientHeight };
    }
    if (keepPage) go(current);
    syncVisible();
    scheduleSync();
    refreshSidebar();
    status();
    if (query.value && !find.hidden) queueSearch(false);
  }

  const resize = new ResizeObserver(() => {
    const width = scroll.clientWidth;
    const height = scroll.clientHeight;
    if (!width || !height || !pages.length) return;
    const changed = width !== lastSize.width || height !== lastSize.height;
    lastSize = { width, height };
    if (typeof zoom !== 'number' && changed) {
      layout();
    } else {
      if (needsScrollRestore) {
        needsScrollRestore = false;
        go(current);
      }
      syncVisible();
      scheduleSync();
    }
  });
  resize.observe(scroll);
  const onWindowResize = () => scheduleSync();
  window.addEventListener('resize', onWindowResize);

  scroll.addEventListener('scroll', () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      syncVisible();
      if (pendingScroll !== undefined) { pendingScroll = undefined; return; }
      const bounds = scroll.getBoundingClientRect();
      let largest = 0;
      let next = current;
      views.forEach((view, index) => {
        const rect = view.node.getBoundingClientRect();
        const area = Math.max(0, Math.min(rect.bottom, bounds.bottom) - Math.max(rect.top, bounds.top)) *
          Math.max(0, Math.min(rect.right, bounds.right) - Math.max(rect.left, bounds.left));
        if (area > largest || (area === largest && index === current)) { largest = area; next = index; }
      });
      if (largest && next !== current) { current = next; status(); }
    });
  });

  async function pdfPage(entry: EditPage) {
    return entry.source < 0 ? undefined : documents[entry.source].getPage(entry.index + 1);
  }
  function blankViewport(entry: EditPage, scale: number) {
    return pdfjs.getXfaPageViewport({ attributes: { style: { width: entry.width, height: entry.height } } },
      { scale, rotation: entry.rotation });
  }
  function getText(entry: EditPage, page: PDFPageProxy) {
    let promise = textCache.get(entry.id);
    if (!promise) {
      const pending = page.getTextContent();
      textCache.set(entry.id, pending);
      void pending.catch(() => { if (textCache.get(entry.id) === pending) textCache.delete(entry.id); });
      promise = pending;
    }
    return promise;
  }

  async function render(view: View) {
    if (view.token || destroyed) return;
    const token = view.token = Symbol();
    try {
      const page = await pdfPage(view.entry);
      if (view.token !== token) return;
      if (page) {
        const base = page.getViewport({ scale: 1 });
        dimensions.set(view.entry.id, { width: base.width, height: base.height });
        const prevW = view.node.style.width;
        const prevH = view.node.style.height;
        frameSize(view);
        if (prevW !== view.node.style.width || prevH !== view.node.style.height) scheduleSync();
        if (views[current] === view) status();
      }
      const viewport = page ? page.getViewport({ scale: view.scale,
        rotation: rotation(page.rotate + view.entry.rotation) }) : blankViewport(view.entry, view.scale);
      view.viewport = viewport;
      if (page) {
        const canvas = el('canvas', 'canvas');
        // Supersampling mínimo 2x donde el navegador lo reduce bien (límite ~24 Mpx por página).
        const baseRatio = canvasRatio(2);
        const maxRatio = Math.sqrt(24000000 / Math.max(1, viewport.width * viewport.height));
        const ratio = Math.max(1, Math.min(baseRatio, maxRatio));
        const cssW = Math.round(viewport.width);
        const cssH = Math.round(viewport.height);
        canvas.width = Math.round(cssW * ratio);
        canvas.height = Math.round(cssH * ratio);
        // Lienzo opaco: WebView2 puede usar antialiasing de texto sin difuminar el fondo.
        const ctx = canvas.getContext('2d', { alpha: false })!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const painted = await paintNative(documents[view.entry.source], view.entry.index, view.entry.rotation, canvas);
        if (view.token !== token) { canvas.width = 0; canvas.height = 0; return; }
        if (painted) {
          // En WebKitGTK varios <canvas> grandes simultáneos (vista dividida + 2 páginas)
          // pueden quedarse en blanco por el compositor/límite de Canvas2D; pasar a <img>
          // libera el lienzo al instante y evita páginas en blanco.
          const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
          if (view.token !== token) { canvas.width = 0; canvas.height = 0; return; }
          if (blob) {
            canvas.width = 0;
            canvas.height = 0;
            const url = URL.createObjectURL(blob);
            const image = el('img', 'canvas');
            image.alt = '';
            image.draggable = false;
            image.src = url;
            await image.decode().catch(() => undefined);
            if (view.token !== token) { URL.revokeObjectURL(url); return; }
            view.imageUrl = url;
            view.node.prepend(image);
          } else {
            view.node.prepend(canvas);
          }
        } else {
          view.node.prepend(canvas);
          const task = view.task = page.render({ canvasContext: ctx, viewport,
            transform: [canvas.width / viewport.width, 0, 0, canvas.height / viewport.height, 0, 0] });
          await task.promise;
          if (view.token !== token) { canvas.width = 0; canvas.height = 0; return; }
          view.task = undefined;
        }
      }
      drawMarks(view);
      if (!page) return;
      const text = await getText(view.entry, page);
      if (view.token !== token) return;
      const layer = el('div', 'text-layer');
      layer.style.setProperty('--scale-factor', String(view.scale * page.userUnit));
      view.node.append(layer);
      const textLayer = view.textLayer = new pdfjs.TextLayer({ textContentSource: text, container: layer, viewport });
      await textLayer.render();
      if (view.token !== token) return;
      view.spans = textLayer.textDivs;
      paintHits(view);
    } catch {
      if (view.token === token) {
        const error = el('div', 'message');
        error.textContent = 'No se pudo mostrar esta página.';
        view.node.append(error);
      }
    }
  }

  function setZoom(value: typeof zoom, anchor?: { x: number; y: number }) {
    if (typeof value === 'number' && !Number.isFinite(value)) return;
    const previous = views[current]?.node.getBoundingClientRect();
    zoom = typeof value === 'number' ? Math.max(0.2, Math.min(5, value)) : value;
    layout(!anchor);
    const next = views[current]?.node.getBoundingClientRect();
    if (anchor && previous && next) {
      scroll.scrollLeft += next.left + (anchor.x - previous.left) * next.width / previous.width - anchor.x;
      scroll.scrollTop += next.top + (anchor.y - previous.top) * next.height / previous.height - anchor.y;
    }
    syncVisible();
  }
  function stepZoom(factor: number) { setZoom((views[current]?.scale ?? 1) * factor); }
  scroll.addEventListener('wheel', event => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    setZoom((views[current]?.scale ?? 1) * Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) / 500),
      { x: event.clientX, y: event.clientY });
  }, { passive: false });

  function openFind() {
    find.hidden = false;
    query.focus();
    query.select();
    queueSearch(false);
  }
  function closeFind() {
    find.hidden = true;
    searchVersion++;
    hits = [];
    hitsByPage.clear();
    activeHit = -1;
    views.forEach(paintHits);
    root.focus();
  }
  function queueSearch(jump = true) {
    clearTimeout(searchTimer);
    const version = ++searchVersion;
    if (find.hidden) return;
    if (jump) counter.textContent = query.value ? 'Buscando…' : '';
    searchTimer = window.setTimeout(() => { void search(version, jump); }, 140);
  }
  async function search(version: number, jump: boolean) {
    const needle = query.value;
    const sensitive = matchCase.checked;
    const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), sensitive ? 'gu' : 'giu');
    const found: Hit[] = [];
    try {
      if (needle) for (const entry of pages) {
        if (version !== searchVersion || destroyed) return;
        const page = await pdfPage(entry);
        if (!page) continue;
        const content = await getText(entry, page);
        const text = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? ' ' : '') : '').join('');
        for (const match of text.matchAll(pattern)) {
          found.push({ page: entry.id, start: match.index!, end: match.index! + match[0].length });
        }
      }
      if (version !== searchVersion || destroyed) return;
      const previous = hits[activeHit];
      hits = found;
      hitsByPage = new Map<number, Hit[]>();
      for (const hit of hits) {
        const group = hitsByPage.get(hit.page);
        if (group) group.push(hit);
        else hitsByPage.set(hit.page, [hit]);
      }
      activeHit = jump ? 0 : Math.max(0, hits.findIndex(hit => hit.page === previous?.page && hit.start === previous?.start));
      updateFind(jump);
    } catch { if (version === searchVersion) counter.textContent = 'No se pudo completar la búsqueda'; }
  }
  function nextHit(delta: number) {
    if (!hits.length) return;
    activeHit = (activeHit + delta + hits.length) % hits.length;
    updateFind(true);
  }
  let scrollToHit: Hit | undefined;
  function updateFind(jump: boolean) {
    counter.textContent = hits.length ? (activeHit + 1) + ' de ' + hits.length : query.value ? 'Sin resultados' : '';
    scrollToHit = jump ? hits[activeHit] : undefined;
    if (scrollToHit) go(pages.findIndex(page => page.id === scrollToHit!.page));
    views.forEach(paintHits);
  }
  function paintHits(view: View) {
    view.node.querySelector('.uvpdf-hits')?.remove();
    if (!view.spans || !hitsByPage.has(view.entry.id)) return;
    const overlay = el('div', 'hits');

    const found = hitsByPage.get(view.entry.id)!;
    let offset = 0;
    const content = textCache.get(view.entry.id);
    void content?.then(text => {
      if (!view.spans || !overlay.isConnected) return;
      const origin = view.node.getBoundingClientRect();
      const items = text.items.filter(item => 'str' in item);
      let active: HTMLElement | undefined;
      let first = 0;
      for (const [index, span] of view.spans.entries()) {
        const item = items[index];
        const node = span.firstChild;
        const length = item?.str.length ?? 0;
        while (first < found.length && found[first].end <= offset) first++;
        if (node?.nodeType === Node.TEXT_NODE) {
          for (let i = first; i < found.length && found[i].start < offset + length; i++) {
            const hit = found[i];
            const range = document.createRange();
            range.setStart(node, Math.max(0, hit.start - offset));
            range.setEnd(node, Math.min(length, hit.end - offset));
            for (const rect of range.getClientRects()) {
              const mark = el('span', 'hit');
              mark.dataset.active = String(hit === hits[activeHit]);
              Object.assign(mark.style, { left: rect.left - origin.left + 'px', top: rect.top - origin.top + 'px',
                width: rect.width + 'px', height: rect.height + 'px' });
              overlay.append(mark);
              if (hit === scrollToHit) active ??= mark;
            }
          }
        }
        offset += length + Number(Boolean(item?.hasEOL));
      }
      if (active) {
        scrollToHit = undefined;
        scrollInside(active, 'center');
      }
    }).catch(() => undefined);
    view.node.append(overlay);
  }

  async function jumpDestination(destination: string | unknown[] | null) {
    try {
      const doc = documents[0];
      const dest = typeof destination === 'string' ? await doc.getDestination(destination) : destination;
      if (!dest || destroyed) return;
      const ref = dest[0] as Parameters<PDFDocumentProxy['getPageIndex']>[0] | number;
      const index = typeof ref === 'number' ? ref : await doc.getPageIndex(ref);
      const position = pages.findIndex(page => page.source === 0 && page.index === index);
      if (position < 0) { host.notify('La página del marcador se ha eliminado.', 'info'); return; }
      go(position);
      const view = views[position];
      const page = await doc.getPage(index + 1);
      if (destroyed || views[position] !== view) return;
      const viewport = page.getViewport({ scale: view.scale, rotation: rotation(page.rotate + view.entry.rotation) });
      const type = (dest[1] as { name?: string })?.name;
      const x = type === 'XYZ' || type === 'FitV' || type === 'FitR' || type === 'FitBV' ? dest[2] : null;
      const y = type === 'XYZ' ? dest[3] : type === 'FitR' ? dest[5] :
        type === 'FitH' || type === 'FitBH' ? dest[2] : null;
      if (typeof x === 'number' || typeof y === 'number') {
        const [left, top] = viewport.convertToViewportPoint(typeof x === 'number' ? x : page.view[0],
          typeof y === 'number' ? y : page.view[3]);
        scroll.scrollLeft += left;
        scroll.scrollTop += top;
      }
    } catch { report('No se pudo abrir el marcador.'); }
  }

  function refreshSidebar() {
    const version = ++sideVersion;
    thumbObserver?.disconnect();
    thumbnailTasks.forEach(task => task.cancel());
    sidebarContent.replaceChildren();
    if (sidebar.hidden || !documents[0]) return;
    thumbsTab.setAttribute('aria-pressed', String(sideMode === 'thumbs'));
    outlineTab.setAttribute('aria-pressed', String(sideMode === 'outline'));
    sidebarFooter.hidden = sideMode !== 'thumbs';
    if (sideMode === 'outline') {
      void documents[0].getOutline().then(entries => {
        if (version !== sideVersion || destroyed) return;
        sidebarContent.append(entries?.length ? outlineTree(entries, entry => { void jumpDestination(entry.dest); }) :
          'Este documento no contiene índice');
      }).catch(() => { if (version === sideVersion) sidebarContent.textContent = 'No se pudo cargar el índice.'; });
      return;
    }
    const items = new Map<Element, EditPage>();
    thumbObserver = new IntersectionObserver(records => {
      for (const { target, isIntersecting } of records) {
        if (!isIntersecting) continue;
        thumbObserver?.unobserve(target);
        void drawThumb(target as HTMLElement, items.get(target)!, version);
      }
    }, { root: sidebarContent, rootMargin: '180px' });
    views.forEach((view, index) => {
      const item = el('div', 'thumb');
      const actions = el('div', 'thumb-actions');
      const select = view.thumb = button('', 'Página ' + (index + 1), () => go(index));
      select.classList.add('uvpdf-thumb-card');
      const badge = el('span', 'thumb-number');
      badge.textContent = String(index + 1);
      const preview = el('span', 'preview');
      select.append(preview, badge);
      select.setAttribute('aria-current', String(index === current));
      const up = button('', 'Subir página', () => movePage(index, -1), 'up');
      const down = button('', 'Bajar página', () => movePage(index, 1), 'down');
      const remove = button('', 'Eliminar página', () => removePage(index), 'trash');
      up.disabled = index === 0;
      down.disabled = index === pages.length - 1;
      remove.disabled = pages.length === 1;
      actions.append(button('', 'Rotar 90°', () => rotatePage(index, 90), 'rotateRight'), up, down, remove);
      item.append(select, actions);
      sidebarContent.append(item);
      items.set(preview, view.entry);
      thumbObserver!.observe(preview);
    });
  }
  async function drawThumb(target: HTMLElement, entry: EditPage, version: number) {
    try {
      const page = await pdfPage(entry);
      if (!page || version !== sideVersion || destroyed) return;
      const angle = rotation(page.rotate + entry.rotation);
      const size = page.getViewport({ scale: 1, rotation: angle });
      const viewport = page.getViewport({ scale: Math.min(115 / size.width, 145 / size.height), rotation: angle });
      const canvas = document.createElement('canvas');
      const dpr = Math.min(canvasRatio(1.5), 2);
      const cssW = Math.ceil(viewport.width);
      const cssH = Math.ceil(viewport.height);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.width = cssW + 'px'; // la altura sigue la proporción (height: auto)
      const ctx = canvas.getContext('2d', { alpha: false })!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (!await paintNative(documents[entry.source], entry.index, entry.rotation, canvas)) {
        if (version !== sideVersion || destroyed) return;
        const task = page.render({ canvasContext: ctx, viewport,
          transform: [canvas.width / viewport.width, 0, 0, canvas.height / viewport.height, 0, 0] });
        auxiliary.add(task);
        thumbnailTasks.add(task);
        try { await task.promise; } finally { auxiliary.delete(task); thumbnailTasks.delete(task); }
      }
      if (version === sideVersion) target.replaceChildren(canvas);
    } catch { if (version === sideVersion && !destroyed) target.textContent = 'Sin vista previa'; }
  }

  function selected() {
    return pages.find(page => page.id === selection?.page)?.marks.find(mark => mark.id === selection?.mark);
  }
  function setTool(next: Tool) {
    editorCommit?.();
    tool = next;
    selection = undefined;
    if (next !== 'read' && editing.hidden) setEditing(true);
    root.dataset.tool = tool;
    syncStyle();
    redrawMarks();
  }
  function syncStyle() {
    const mark = selected();
    const kind = mark?.kind ?? tool;
    toolButtons.forEach((control, value) => control.setAttribute('aria-pressed', String(value === tool)));
    activeColor = mark?.color ?? palettes[kind][0]?.[1] ?? '';
    const choices = palettes[kind].map(([label, color]) => {
      const swatch = button('', label, () => {
        activeColor = color;
        updateSelected({ color });
        for (const choice of choices) choice.setAttribute('aria-pressed', String(choice === swatch));
      });
      swatch.classList.add('uvpdf-swatch');
      swatch.style.setProperty('--uvpdf-swatch-color', color);
      swatch.setAttribute('aria-pressed', String(color === activeColor));
      return swatch;
    });
    swatches.replaceChildren(...choices);
    swatches.hidden = !choices.length;
    const sizes = kind === 'text' ? Array.from({ length: 27 }, (_, i) => option(i + 10 + ' pt', String(i + 10))) :
      kind === 'ink' ? [option('Fino', '1'), option('Medio', '2.5'), option('Grueso', '5')] : [];
    sizeSelect.replaceChildren(...sizes);
    styleControls.hidden = !choices.length && !sizes.length && !mark;
    sizeSelect.hidden = !sizeSelect.length;
    sizeSelect.value = String(mark?.size ?? (kind === 'text' ? 16 : 2.5));

    deleteMark.hidden = !mark;
  }
  function updateSelected(change: Partial<Mark>) {
    const mark = selected();
    if (!mark || !selection) return;
    const id = selection.page;
    mutatePage(id, page => ({ ...page, marks: page.marks.map(item => item.id === mark.id ? { ...item, ...change } : item) }));
  }
  function removeMark() {
    const mark = selected();
    if (!mark || !selection || saving) return;
    const id = selection.page;
    selection = undefined;
    mutatePage(id, page => ({ ...page, marks: page.marks.filter(item => item.id !== mark.id) }));
    syncStyle();
  }
  function redrawMarks() { views.forEach(view => { if (view.viewport) drawMarks(view); }); }
  function drawMarks(view: View, draft?: Mark) {
    view.node.querySelector('.uvpdf-marks')?.remove();
    const viewport = view.viewport;
    if (!viewport) return;
    const overlay = el('div', 'marks');
    const marks = draft ? [...view.entry.marks.filter(mark => mark.id !== draft.id), draft] : view.entry.marks;
    for (const mark of marks) {
      const points = mark.points.map(point => viewport.convertToViewportPoint(point.x, point.y));
      const [[x, y], [x2, y2] = [x, y]] = points;
      const width = Math.abs(x2 - x);
      const height = Math.abs(y2 - y);
      let node: HTMLElement | SVGElement;
      const vectors = svg('svg');
      if (mark.kind !== 'text' && mark.kind !== 'note') {
        vectors.setAttribute('class', 'uvpdf-vectors');
        vectors.setAttribute('aria-hidden', 'true');
        overlay.append(vectors);
      }
      if (mark.kind === 'cover' || mark.kind === 'highlight') {
        const rect = svg('rect');
        rect.setAttribute('x', String(Math.min(x, x2)));
        rect.setAttribute('y', String(Math.min(y, y2)));
        rect.setAttribute('width', String(width));
        rect.setAttribute('height', String(height));
        rect.setAttribute('fill', mark.color);
        rect.setAttribute('fill-opacity', mark.kind === 'highlight' ? '0.35' : '1');
        vectors.append(rect);
        node = rect;
      } else if (mark.kind === 'ink') {
        const line = svg('polyline');
        line.setAttribute('points', points.map(point => point.join(',')).join(' '));
        line.setAttribute('fill', 'none');
        line.setAttribute('stroke', mark.color);
        line.setAttribute('stroke-width', String(mark.size * viewport.scale * viewport.userUnit));
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('stroke-linejoin', 'round');
        vectors.append(line);
        node = line;
      } else {
        const box = el('button', mark.kind === 'note' ? 'note' : 'text-mark');
        box.type = 'button';
        if (mark.kind === 'note') box.append(icon('note'));
        else box.textContent = mark.text;
        box.title = mark.kind === 'note' ? (mark.text || 'Nota adhesiva') : 'Doble clic para editar';
        const angle = rotation(viewport.rotation - mark.angle);
        Object.assign(box.style, { left: x + 'px', top: y + 'px', color: mark.color,
          fontSize: mark.size * viewport.scale * viewport.userUnit + 'px', transform: 'rotate(' + angle + 'deg)' });
        overlay.append(box);
        node = box;
      }
      node.classList.add('uvpdf-mark');
      if (selection?.mark === mark.id) node.classList.add('uvpdf-selected');
      if (mark !== draft) {
        node.addEventListener('pointerdown', event => {
          if (tool !== 'read' || saving) return;
          event.stopPropagation();
          moveMark(view, mark, event as PointerEvent);
        });
        if (mark.kind === 'note' || mark.kind === 'text') {
          node.addEventListener(mark.kind === 'note' ? 'click' : 'dblclick', () => {
            if (tool === 'read' && !saving) editText(view, mark);
          });
        }
      }
    }
    view.node.append(overlay);
  }
  function editText(view: View, mark: Mark) {
    editorCommit?.();
    if (!view.viewport) return;
    selection = { page: view.entry.id, mark: mark.id };
    syncStyle();
    const [x, y] = view.viewport.convertToViewportPoint(mark.points[0].x, mark.points[0].y);
    const editor = el('textarea', 'editor');
    editor.value = mark.text;
    editor.placeholder = mark.kind === 'note' ? 'Escribir nota…' : 'Escribir texto…';
    editor.setAttribute('aria-label', editor.placeholder);
    const fontSize = Math.max(10, mark.size * view.viewport.scale * view.viewport.userUnit);
    Object.assign(editor.style, { left: Math.min(x, Math.max(0, view.node.clientWidth - 180)) + 'px',
      top: y + 'px', fontSize: fontSize + 'px', color: mark.color });
    function commit() {
      if (!editor.isConnected) return;
      editorCommit = undefined;
      editor.remove();
      if (editor.value !== mark.text) updateSelected({ text: editor.value });
    }
    editorCommit = commit;
    editor.addEventListener('blur', commit);
    editor.addEventListener('keydown', event => {
      if (event.key === 'Escape' || (event.key === 'Enter' && event.ctrlKey)) {
        event.stopPropagation();
        commit();
        root.focus();
      }
    });
    view.node.append(editor);
    editor.focus();
  }

  function coordinates(view: View, event: PointerEvent): Point {
    const bounds = view.node.getBoundingClientRect();
    const [x, y] = view.viewport!.convertToPdfPoint(
      Math.min(bounds.width, Math.max(0, event.clientX - bounds.left)),
      Math.min(bounds.height, Math.max(0, event.clientY - bounds.top)));
    return { x, y };
  }

  function drag(view: View, event: PointerEvent, move: (event: PointerEvent) => void, end: (commit: boolean) => void) {
    const node = view.node;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const finish = (commit: boolean) => { controller.abort(); end(commit); };
    node.setPointerCapture(event.pointerId);
    node.addEventListener('pointermove', next => { if (next.pointerId === event.pointerId && view.viewport) move(next); }, options);
    node.addEventListener('pointerup', next => { if (next.pointerId === event.pointerId) finish(true); }, options);
    node.addEventListener('lostpointercapture', next => { if (next.pointerId === event.pointerId) finish(false); }, options);
  }
  function startMark(view: View, event: PointerEvent) {
    if (event.button !== 0 || !view.viewport || saving || event.target instanceof HTMLTextAreaElement) return;
    current = views.indexOf(view);
    status();
    if (tool === 'read') {
      if (selection) { selection = undefined; syncStyle(); redrawMarks(); }
      return;
    }
    event.preventDefault();
    root.focus();
    const start = coordinates(view, event);
    const mark: Mark = { id: ++uid, kind: tool, points: [start], angle: view.viewport.rotation,
      text: '', color: activeColor || '#000000', size: Number(sizeSelect.value) || 12 };
    const add = () => {
      selection = { page: view.entry.id, mark: mark.id };
      mutatePage(view.entry.id, page => ({ ...page, marks: [...page.marks, mark] }));
      syncStyle();
    };
    if (tool === 'text' || tool === 'note') {
      add();
      editText(view, mark);
      return;
    }
    let last = start;
    drag(view, event, next => {
      const point = coordinates(view, next);
      if (mark.kind === 'ink') {
        if (Math.hypot(point.x - last.x, point.y - last.y) < 0.6) return;
        mark.points.push({ x: (last.x + point.x) / 2, y: (last.y + point.y) / 2 });
        last = point;
      } else mark.points[1] = point;
      drawMarks(view, mark);
    }, commit => {
      if (commit && mark.points.length > 1) {
        if (mark.kind === 'ink') mark.points.push(last);
        add();
      } else drawMarks(view);
    });
  }
  let lastTextClick: { id: number; time: number } | undefined;
  function moveMark(view: View, mark: Mark, event: PointerEvent) {
    selection = { page: view.entry.id, mark: mark.id };
    syncStyle();
    const start = coordinates(view, event);
    let moved: Mark | undefined;
    let dragging = false;
    drag(view, event, next => {
      if (!dragging && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 4) return;
      dragging = true;
      const point = coordinates(view, next);
      moved = { ...mark, points: mark.points.map(value => ({
        x: value.x + point.x - start.x, y: value.y + point.y - start.y,
      })) };
      drawMarks(view, moved);
    }, commit => {
      if (commit && moved) updateSelected({ points: moved.points });
      else if (commit && mark.kind === 'note') editText(view, mark);
      else if (commit && mark.kind === 'text' && lastTextClick?.id === mark.id && performance.now() - lastTextClick.time < 450) {
        lastTextClick = undefined;
        editText(view, mark);
      }
      else {
        if (commit && mark.kind === 'text') lastTextClick = { id: mark.id, time: performance.now() };
        view.node.querySelectorAll('.uvpdf-selected').forEach(node => node.classList.remove('uvpdf-selected'));
        (event.target as Element).classList.add('uvpdf-selected');
      }
    });
  }

  function state(): PdfEditState { return { pages, attachments }; }

  async function save(as: boolean): Promise<boolean> {
    if (saving || destroyed || !pages.length) return false;
    editorCommit?.();
    saving = true;
    root.inert = true;
    status();
    let prepared: PDFDocumentProxy | undefined;
    try {
      const path = as ? await host.pickSavePath(targetPath?.split(/[\\/]/).pop() || host.fileName, filters) : targetPath;
      if ((as && !path) || destroyed) return false;
      const bytes = pages === clean ? original : await applyEditsToPdf(original, state());
      prepared = await load(bytes);
      const next = await describe(prepared, 0);
      if (destroyed) return false;
      targetPath = await host.saveFile(bytes, path || undefined);
      if (destroyed) return true;
      const old = documents.splice(0, documents.length, prepared);
      prepared = undefined;
      original = bytes;
      pages = clean = next;
      current = Math.min(current, pages.length - 1);
      past.length = future.length = attachments.length = 0;
      selection = undefined;
      dimensions.clear();
      textCache.clear();
      syncStyle();
      host.setDirty(false);
      layout();
      await Promise.allSettled(old.map(disposeDocument));
      if (!destroyed) host.notify('PDF guardado correctamente', 'success');
      return true;
    } catch {
      report('No se pudo guardar el PDF.');
      return false;
    } finally {
      if (prepared) await disposeDocument(prepared);
      saving = false;
      root.inert = false;
      if (!destroyed) status();
    }
  }

  async function disposeDocument(doc: PDFDocumentProxy) {
    for (const task of tasks) {
      if (task === doc.loadingTask) tasks.delete(task);
    }
    await doc.destroy().catch(() => undefined);
  }

  let clearPrint: (() => void) | undefined;
  async function print() {
    if (printing || saving || destroyed) return;
    editorCommit?.();
    printing = true;
    let doc: PDFDocumentProxy | undefined;
    const iframe = el('iframe', 'print-frame');
    const urls: string[] = [];
    let timer = 0;
    const cleanup = () => {
      clearTimeout(timer);
      iframe.remove();
      urls.forEach(url => URL.revokeObjectURL(url));
      clearPrint = undefined;
      printing = false;
    };
    clearPrint = cleanup;
    try {
      const bytes = pages === clean ? original : await applyEditsToPdf(original, state());
      if (destroyed) return;
      doc = await load(bytes);
      if (destroyed) return;
      root.append(iframe);
      const printDoc = iframe.contentDocument!;
      printDoc.title = host.fileName;
      const style = printDoc.createElement('style');
      style.textContent = '@page { margin: 8mm } body { margin: 0 } img { display: block; width: auto; height: auto; max-width: 100%; max-height: 92vh; margin: auto; break-after: page } img:last-child { break-after: auto }';
      printDoc.head.append(style);
      for (let index = 1; index <= doc.numPages; index++) {
        const page = await doc.getPage(index);
        if (destroyed) return;
        const viewport = page.getViewport({ scale: 1.7 });
        const canvas = el('canvas', 'canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        if (!await paintNative(doc, index - 1, 0, canvas)) {
          const task = page.render({ canvasContext: canvas.getContext('2d')!, viewport });
          auxiliary.add(task);
          try { await task.promise; } finally { auxiliary.delete(task); }
        }
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
        if (destroyed) return;
        if (!blob) throw new Error('Imagen de impresión no disponible');
        const image = printDoc.createElement('img');
        const url = URL.createObjectURL(blob);
        urls.push(url);
        image.src = url;
        printDoc.body.append(image);
        await image.decode();
      }
      const win = iframe.contentWindow!;
      win.addEventListener('afterprint', cleanup, { once: true });
      timer = window.setTimeout(cleanup, 300000);
      win.focus();
      win.print();
    } catch {
      cleanup();
      report('No se pudo preparar el PDF para imprimir.');
    } finally {
      if (doc) await disposeDocument(doc);
    }
  }

  function onCommand(command: Command) {
    switch (command) {
      case 'find': openFind(); break;
      case 'goto': pageInput.focus(); pageInput.select(); break;
      case 'zoom-in': stepZoom(1.15); break;
      case 'zoom-out': stepZoom(1 / 1.15); break;
      case 'zoom-reset': setZoom(1); break;
      case 'undo': undo(false); break;
      case 'redo': undo(true); break;
      case 'print': void print(); break;
    }
  }
  root.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLSelectElement;
    if (key === 'escape' && !find.hidden) { event.stopPropagation(); closeFind(); return; }
    if (key === 'escape' && !typing && !editing.hidden) { event.stopPropagation(); setEditing(false); return; }
    if (!typing && key === 'delete' && selection) { event.preventDefault(); removeMark(); return; }
    if (!typing && !event.ctrlKey && key === 't') { setTool('text'); return; }
    if (!event.ctrlKey && !event.metaKey) return;
    const command = key === 'f' ? 'find' : key === 'g' ? 'goto' : key === 'p' ? 'print' :
      key === 'z' && !typing ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' && !typing ? 'redo' : undefined;
    if (key === 's' || command) {
      event.preventDefault();
      event.stopPropagation();
      if (command) onCommand(command);
      else void save(event.shiftKey);
    }
  });

  async function destroy() {
    if (destroyed) return;
    destroyed = true;
    openNative.forEach(id => native?.close(id));
    openNative.clear();
    searchVersion++;
    sideVersion++;
    clearTimeout(searchTimer);
    cancelAnimationFrame(frame);
    cancelAnimationFrame(syncFrame);
    window.removeEventListener('resize', onWindowResize);
    thumbObserver?.disconnect();
    resize.disconnect();
    clearPrint?.();
    editorCommit = undefined;
    views.forEach(release);
    auxiliary.forEach(task => task.cancel());
    root.remove();
    await Promise.allSettled([...tasks].map(task => task.destroy()));
    tasks.clear();
    documents.length = 0;
  }

  try {
    original = await host.readFile();
    const doc = await load(original);
    documents.push(doc);
    pages = clean = await describe(doc, 0);
    current = Math.min(current, pages.length - 1);
    loading.remove();
    syncStyle();
    layout();
    host.setDirty(false);
  } catch {
    loading.textContent = 'No se pudo abrir el PDF. Puede estar dañado, protegido o no haberse iniciado el motor de PDF.';
    report(loading.textContent);
  }

  return { save: () => save(false), saveAs: () => save(true), onCommand,
    onThemeChange: theme => { root.dataset.theme = theme; }, destroy };
}

export default createPlugin;

