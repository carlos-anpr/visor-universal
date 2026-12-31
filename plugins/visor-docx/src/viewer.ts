import { createDocumentState, zoomBetween } from './doc-state';
import type { Command, PluginHostContext, PluginInstance } from './contract';
import { button, element } from './dom';
import { addParagraph, addTableRow, containing, formatText, paragraphText, paragraphs, parseDocument,
  printXml, readDocx, replaceText, saveDocxEdits, setAlignment, splitParagraph, textPieces, type InlineProperty } from './ooxml-editor';
import { loadMedia, renderEdit, selectionOffsets, textRange, type EditNodes } from './edit-view';
import { renderReading, standalone } from './read-view';
import { prepareWord } from './legacy-word';

const docState = createDocumentState('uvdocx:docState', state => ({
  zoom: state.zoom === 'width' ? 'width' as const : zoomBetween(state.zoom, 0.5, 2, 1),
}));
const docxFilter = [{ name: 'Documento Word (.docx)', extensions: ['docx'] }];
const htmlFilter = [{ name: 'HTML', extensions: ['html', 'htm'] }];
const basename = (path: string) => path.split(/[\\/]/).at(-1) || 'documento.docx';
const zoomLevels = [50, 75, 100, 125, 150, 175, 200];
const pathKey = (path: string) => {
  const posix = path.replace(/[\\/]+/g, '/');
  return /^(?:[a-z]:|\/\/)/i.test(posix) ? posix.toLowerCase() : posix;
};
const openExternal = (url: string) => {
  const invoke = (window as { __TAURI__?: { core?: { invoke?: (command: string, args?: unknown) => Promise<unknown> } } })
    .__TAURI__?.core?.invoke;
  if (invoke) void invoke('open_external_url', { url }).catch(() => window.open(url, '_blank', 'noopener,noreferrer'));
  else window.open(url, '_blank', 'noopener,noreferrer');
};
let serial = 0;
type Spot = { index: number; from: number; to: number };
type Revision = { xml: string; spot?: Spot };

export async function createPlugin(container: HTMLElement, host: PluginHostContext): Promise<PluginInstance> {
  const wordLayout = host.wordLayout?.bind(host);
  const source = await prepareWord(await host.readFile());
  let original = source.bytes;
  const opened = await readDocx(original);
  const media = await loadMedia(opened.zip);
  const wordStyles = opened.styles;
  let doc = opened.doc;
  let blocks = paragraphs(doc);
  let currentXml = printXml(doc);
  let savedXml = currentXml;
  let path = host.filePath;
  const sourcePath = path;
  let converting = source.format !== 'docx' || !/\.docx$/i.test(path);
  let editing = false;
  let { zoom } = docState.restore(path);
  let actualZoom = 100;
  let destroyed = false;
  let busy = false;
  let generation = 0;
  let readXml = '';
  let pageCount = 0;
  let currentPage = 1;
  let pageFrame = 0;
  let readNodes = new Map<number, HTMLElement>();
  let editNodes: EditNodes = new Map();
  let caret: Spot | undefined;
  let typing: { index: number; time: number } | undefined;
  let printFrame: HTMLIFrameElement | undefined;
  let printTimer = 0;
  let finishPrintLoad: (() => void) | undefined;
  let pending = new Map<InlineProperty, string>();
  const past: Revision[] = [];
  const future: Revision[] = [];
  const id = 'uvdocx-' + ++serial;
  const bookmarkPrefix = id + '-paragraph-';
  const hitName = id + '-hits';

  const root = element('section', 'root');
  const chrome = element('header', 'chrome');
  const toolbar = element('div', 'toolbar');
  const editbar = element('div', 'editbar');
  const body = element('div', 'body');
  const sidebar = element('nav', 'sidebar');
  const outline = element('div', 'outline');
  const scroll = element('div', 'scroll');
  const reader = element('div', 'reader');
  const shadow = reader.attachShadow({ mode: 'open' });
  const canvas = element('div', 'canvas');
  const editPaper = element('div', 'edit-stage');
  const message = element('p', 'message');
  message.textContent = 'Abriendo documento Word…';
  root.dataset.theme = host.theme;
  root.tabIndex = -1;
  sidebar.hidden = true;
  sidebar.setAttribute('aria-label', 'Índice del documento');
  const label = element('div', 'outline-title');
  label.textContent = 'Índice';
  sidebar.append(label, outline);
  shadow.append(canvas);
  editPaper.hidden = true;
  scroll.append(reader, editPaper, message);
  body.append(sidebar, scroll);
  editbar.hidden = true;
  chrome.append(toolbar, editbar);
  root.append(chrome, body);
  container.append(root);

  function group(label: string, ...children: Node[]) {
    const node = element('div', 'group');
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', label);
    node.append(...children);
    return node;
  }

  const toggleOutline = button('Índice', 'Mostrar u ocultar índice', () => {
    sidebar.hidden = !sidebar.hidden;
    toggleOutline.setAttribute('aria-expanded', String(!sidebar.hidden));
    applyZoom();
  }, 'index');
  toggleOutline.setAttribute('aria-expanded', 'false');
  const pageInfo = element('output', 'page-info');
  const zoomSelect = element('select', 'field');
  zoomSelect.setAttribute('aria-label', 'Zoom');
  zoomSelect.append(new Option('Ajustar al ancho', 'width'), ...zoomLevels.map(level => new Option(level + '%', String(level))));
  const customZoom = new Option('', 'custom');
  customZoom.hidden = true;
  zoomSelect.append(customZoom);
  zoomSelect.value = '100';
  zoomSelect.addEventListener('change', () => setZoom(zoomSelect.value === 'width' ? 'width' : Number(zoomSelect.value) / 100));
  const editToggle = button('Editar', 'Editar', () => setEditing(!editing), 'edit');
  editToggle.classList.add('uvdocx-edit-toggle');
  editToggle.setAttribute('aria-expanded', 'false');
  const saveButton = button('Guardar', 'Guardar (Ctrl+S)', () => { void save(false); }, 'save');
  const exportButton = button('Exportar HTML', 'Exportar HTML', () => { void exportHtml(); }, 'export');
  const printButton = button('', 'Imprimir (Ctrl+P)', () => { void print(); }, 'print');
  const actionGroup = group('Acciones del documento',
    button('', 'Buscar y reemplazar (Ctrl+F / Ctrl+H)', () => openFind(true), 'find'),
    editToggle, saveButton, exportButton, printButton);
  actionGroup.classList.add('uvdocx-actions');
  toolbar.append(group('Documento', toggleOutline, pageInfo),
    group('Zoom', button('', 'Alejar', () => changeZoom(-10), 'minus'), zoomSelect, button('', 'Acercar', () => changeZoom(10), 'plus')),
    actionGroup);

  const blockStyle = element('select', 'field');
  blockStyle.setAttribute('aria-label', 'Estilo de párrafo');
  blockStyle.append(new Option('Normal', '0'), ...[1, 2, 3].map(level => new Option('Título ' + level, String(level))));
  blockStyle.addEventListener('change', () => changeBlock(node => wordStyles.setHeading(node, Number(blockStyle.value))));
  const inlineTools = group('Formato de texto',
    button('', 'Negrita (Ctrl+B)', () => inline('b'), 'bold'),
    button('', 'Cursiva (Ctrl+I)', () => inline('i'), 'italic'),
    button('', 'Subrayado (Ctrl+U)', () => inline('u'), 'underline'),
    button('', 'Tachado', () => inline('strike'), 'strike'),
    button('', 'Resaltado amarillo', () => inline('highlight'), 'highlight'));
  const colors = [['Negro', '000000'], ['Azul', '174EB4'], ['Rojo', 'B61828'], ['Verde', '13753C']];
  const swatches = group('Color de texto', ...colors.map(([name, value]) => {
    const node = button('', 'Color ' + name.toLowerCase(), () => inline('color', value));
    node.classList.add('uvdocx-swatch');
    node.style.setProperty('--uvdocx-color', '#' + value);
    return node;
  }));
  const alignment = group('Alineación',
    button('', 'Alinear a la izquierda', () => changeBlock(node => setAlignment(node, 'left')), 'left'),
    button('', 'Centrar', () => changeBlock(node => setAlignment(node, 'center')), 'center'),
    button('', 'Alinear a la derecha', () => changeBlock(node => setAlignment(node, 'right')), 'right'),
    button('', 'Justificar', () => changeBlock(node => setAlignment(node, 'both')), 'justify'));
  const addRow = button('Fila', 'Añadir fila a tabla', () => insertBlock(true), 'table');
  const undoButton = button('', 'Deshacer (Ctrl+Z)', () => restore(false), 'undo');
  const redoButton = button('', 'Rehacer (Ctrl+Y)', () => restore(true), 'redo');
  const editSave = button('Guardar', 'Guardar (Ctrl+S)', () => { void save(false); }, 'save');
  const saveAsButton = button('Guardar como…', 'Guardar como', () => { void save(true); });
  const closeEdit = button('', 'Cerrar edición (Esc)', () => setEditing(false), 'close');
  closeEdit.classList.add('uvdocx-close-edit');
  editbar.append(group('Estilo', blockStyle), inlineTools, swatches, alignment,
    group('Estructura', button('Párrafo', 'Añadir párrafo', () => insertBlock(false), 'plus'), addRow),
    group('Historial', undoButton, redoButton), group('Guardar documento', editSave, saveAsButton), closeEdit);
  editbar.addEventListener('pointerdown', event => {
    if (event.target instanceof Element && event.target.closest('button')) event.preventDefault();
  });

  const find = element('section', 'find');
  find.setAttribute('role', 'search');
  find.setAttribute('aria-label', 'Buscar y reemplazar');
  find.hidden = true;
  const query = element('input', 'field');
  query.type = 'search';
  query.placeholder = 'Buscar en el documento…';
  query.setAttribute('aria-label', 'Buscar en el documento');
  const replacement = element('input', 'field');
  replacement.placeholder = 'Reemplazar por…';
  replacement.setAttribute('aria-label', 'Reemplazar por');
  const counter = element('output', 'counter');
  counter.setAttribute('aria-live', 'polite');
  const caseButton = button('Aa', 'Coincidir mayúsculas', () => {
    matchCase = !matchCase;
    caseButton.setAttribute('aria-pressed', String(matchCase));
    refreshSearch(true);
  });
  caseButton.setAttribute('aria-pressed', 'false');
  const prev = button('', 'Coincidencia anterior (Mayús+Enter)', () => step(-1), 'prev');
  const next = button('', 'Coincidencia siguiente (Enter)', () => step(1), 'next');
  const replace = button('Reemplazar', 'Reemplazar coincidencia', () => substitute(false));
  const replaceAll = button('Reemplazar todo', 'Reemplazar todas las coincidencias', () => substitute(true));
  const replaceRow = element('div', 'find-row');
  const searchRow = element('div', 'find-row');
  searchRow.append(query, counter, caseButton, prev, next, button('', 'Cerrar búsqueda (Esc)', closeFind, 'close'));
  replaceRow.append(replacement, replace, replaceAll);
  find.append(searchRow, replaceRow);
  chrome.append(find);
  let matchCase = false;
  let matches: Spot[] = [];
  let activeHit = -1;
  let focusBeforeFind: HTMLElement | null = null;
  let counts = { words: 0, characters: 0 };
  let countedXml = '';

  function updateToolbar() {
    if (destroyed) return;
    if (countedXml !== currentXml) {
      countedXml = currentXml;
      const text = blocks.map(paragraphText).join('\n');
      counts = { words: text.match(/\S+/gu)?.length ?? 0, characters: Array.from(text).length };
    }
    const size = editing ? blocks.length + ' párrafos' : pageCount ? pageCount + (pageCount === 1 ? ' página' : ' páginas') : 'Documento';
    pageInfo.textContent = size + ' · ' + counts.words + ' palabras';
    pageInfo.title = converting ? 'Formato de origen: ' + source.format.toUpperCase() + ' · Guardar como DOCX' : '';
    const dirty = savedXml !== currentXml;
    saveButton.classList.toggle('uvdocx-primary', dirty);
    editSave.classList.toggle('uvdocx-primary', dirty);
    const paragraph = caret && blocks[caret.index];
    addRow.disabled = !paragraph || !containing(paragraph, 'tr');
    if (document.activeElement !== blockStyle) blockStyle.value = String(paragraph ? Math.min(3, wordStyles.heading(paragraph)) : 0);
    saveButton.disabled = editSave.disabled = saveAsButton.disabled = printButton.disabled = exportButton.disabled = busy;
    undoButton.disabled = !past.length;
    redoButton.disabled = !future.length;
    host.setDirty(dirty);
    host.setStatus({ left: counts.words + ' palabras · ' + counts.characters + ' caracteres',
      center: !editing && pageCount ? 'Página ' + currentPage + ' de ' + pageCount : size, right: (editing ? 'Edición' : 'Lectura') + ' · ' + Math.round(actualZoom) + '%' });
  }

  function applyZoom() {
    const stage = editing ? editPaper : canvas;
    const paper = editing ? editPaper.querySelector<HTMLElement>('.uvdocx-edit-paper') :
      canvas.querySelector<HTMLElement>('section.uvdocx-doc');
    const pageWidth = paper?.offsetWidth || 816;
    actualZoom = zoom === 'width' ? Math.min(200, Math.max(25, (scroll.clientWidth - 38) / pageWidth * 100)) : zoom * 100;
    stage.style.zoom = String(actualZoom / 100);
    zoomSelect.value = zoom === 'width' ? 'width' : zoomLevels.includes(actualZoom) ? String(actualZoom) : 'custom';
    customZoom.textContent = Math.round(actualZoom) + '%';
    updateToolbar();
  }

  function setZoom(value: typeof zoom, anchor?: { x: number; y: number }) {
    if (typeof value === 'number' && !Number.isFinite(value)) return;
    const previous = actualZoom;
    const left = scroll.scrollLeft;
    const top = scroll.scrollTop;
    zoom = value === 'width' ? value : Math.min(2, Math.max(0.5, value));
    docState.remember(path, { zoom });
    applyZoom();
    const relative = actualZoom / previous;
    scroll.scrollLeft = (left + (anchor?.x ?? 0)) * relative - (anchor?.x ?? 0);
    scroll.scrollTop = (top + (anchor?.y ?? 0)) * relative - (anchor?.y ?? 0);
    updateCurrentPage();
  }
  scroll.addEventListener('scroll', () => {
    if (editing || pageFrame) return;
    pageFrame = requestAnimationFrame(() => { pageFrame=0; updateCurrentPage(); });
  }, { passive: true });
  function updateCurrentPage() {
    if (editing || destroyed || !pageCount) return;
    const bounds=scroll.getBoundingClientRect();
    const center=bounds.top+(bounds.bottom-bounds.top)*.5;
    let nearest=Infinity;
    let page=currentPage;
    for (const [index,sheet] of [...canvas.querySelectorAll('section.uvdocx-doc')].entries()) {
      const area=sheet.getBoundingClientRect();
      const distance=Math.max(0,area.top-center,center-area.bottom);
      if(distance<nearest){nearest=distance;page=index+1;}
    }
    if(page!==currentPage){currentPage=page;updateToolbar();}
  }
  function changeZoom(delta: number) { setZoom((actualZoom + delta) / 100); }
  const resize = new ResizeObserver(() => { if (zoom === 'width') applyZoom(); });
  resize.observe(scroll);
  scroll.addEventListener('wheel', event => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const bounds = scroll.getBoundingClientRect();
    const factor = Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) / 500);
    setZoom(actualZoom * factor / 100, { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  }, { passive: false });

  function navigate(node: HTMLElement, smooth = false) {
    const top = scroll.scrollTop + node.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 20;
    scroll.scrollTo({ top, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  }

  function buildOutline() {
    outline.replaceChildren();
    for (const [index, paragraph] of blocks.entries()) {
      const level = wordStyles.heading(paragraph);
      const text = paragraphText(paragraph).trim();
      if (!level || !text) continue;
      const row = button(text, 'Ir a ' + text, () => {
        const node = (editing ? editNodes : readNodes).get(index);
        if (!node) return;
        if (editing) place({ index, from: 0, to: 0 });
        navigate(node, true);
      });
      row.style.setProperty('--uvdocx-depth', String(level - 1));
      outline.append(row);
    }
    if (!outline.childElementCount) {
      const empty = element('p', 'outline-empty');
      empty.textContent = 'Este documento no contiene encabezados.';
      outline.append(empty);
    }
  }

  async function renderRead() {
    if (destroyed || editing) return;
    if (readXml === currentXml && canvas.childElementCount) { paintHits(); applyZoom(); return; }
    const stamp = ++generation;
    const xml = currentXml;
    try {
      const result = await renderReading(original, doc, bookmarkPrefix, hitName, wordLayout);
      if (destroyed || editing || stamp !== generation) return;
      canvas.replaceChildren(result.styles, result.page);
      readNodes = result.nodes;
      pageCount = result.pages;
      currentPage = Math.min(currentPage,Math.max(1,pageCount));
      readXml = xml;
      message.hidden = true;
      applyZoom();
      updateCurrentPage();
      paintHits();
    } catch {
      if (destroyed || editing || stamp !== generation) return;
      message.textContent = 'No se pudo mostrar el documento Word.';
      message.hidden = false;
      host.notify(message.textContent, 'error');
    }
  }

  function redrawEdit(focus?: Spot) {
    const next = renderEdit(doc, wordStyles, media);
    editPaper.replaceChildren(next.paper);
    editNodes = next.nodes;
    if (focus) place(focus);
    applyZoom();
    paintHits();
  }

  function setEditing(value: boolean) {
    if (value === editing || destroyed) return;
    const position = scroll.scrollTop;
    editing = value;
    generation++;
    pending.clear();
    typing = undefined;
    editbar.hidden = editPaper.hidden = !value;
    reader.hidden = value;
    editToggle.setAttribute('aria-expanded', String(value));
    message.hidden = true;
    if (value) redrawEdit(caret);
    else {
      void renderRead();
      editToggle.focus({ preventScroll: true });
    }
    scroll.scrollTop = position;
    updateToolbar();
  }

  function currentSelection(): Spot | undefined {
    const selection = document.getSelection();
    if (!selection?.rangeCount) return caret;
    const range = selection.getRangeAt(0);
    const start = range.startContainer;
    const holder = (start instanceof Element ? start : start.parentElement)?.closest<HTMLElement>('.uvdocx-paragraph');
    if (!holder || !editPaper.contains(holder) || !holder.contains(range.endContainer)) return caret;
    return { index: Number(holder.dataset.paragraph), ...selectionOffsets(holder, range) };
  }

  function place(spot: Spot) {
    const node = editNodes.get(spot.index);
    if (!node) return;
    const length = node.textContent?.length ?? 0;
    caret = { index: spot.index, from: Math.min(length, spot.from), to: Math.min(length, spot.to) };
    const range = textRange(node, caret.from, caret.to);
    node.focus({ preventScroll: true });
    if (range) {
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    updateToolbar();
  }

  function record(before: Revision, typingIndex?: number) {
    const next = printXml(doc);
    if (next === currentXml) return false;
    const now = performance.now();
    if (typingIndex === undefined || typing?.index !== typingIndex || now - typing.time > 700) {
      past.push(before);
      if (past.length > 65) past.shift();
    }
    typing = typingIndex === undefined ? undefined : { index: typingIndex, time: now };
    future.length = 0;
    currentXml = next;
    blocks = paragraphs(doc);
    buildOutline();
    updateToolbar();
    refreshSearch(false);
    return true;
  }

  function restore(redo: boolean) {
    const from = redo ? future : past;
    const to = redo ? past : future;
    const revision = from.pop();
    if (!revision) return;
    to.push({ xml: currentXml, spot: caret });
    doc = parseDocument(revision.xml);
    currentXml = revision.xml;
    caret = revision.spot;
    blocks = paragraphs(doc);
    typing = undefined;
    pending.clear();
    buildOutline();
    if (editing) redrawEdit(caret);
    else void renderRead();
    updateToolbar();
    refreshSearch(false);
  }

  function changeBlock(change: (p: Element) => void) {
    const spot = currentSelection() ?? (blocks.length ? { index: 0, from: 0, to: 0 } : undefined);
    const paragraph = spot && blocks[spot.index];
    if (!paragraph || !spot) return;
    const before = { xml: currentXml, spot };
    change(paragraph);
    if (record(before)) redrawEdit(spot);
  }

  function inline(property: InlineProperty, value?: string) {
    const spot = currentSelection();
    const paragraph = spot && blocks[spot.index];
    if (!spot || !paragraph) return;
    let { from, to } = spot;
    const content = paragraphText(paragraph);
    if (from === to) {
      const word = [...content.matchAll(/[\p{L}\p{N}\p{M}_]+/gu)]
        .find(match => match.index! <= from && match.index! + match[0].length >= from);
      if (word) { from = word.index!; to = from + word[0].length; }
    }
    const pieces = textPieces(paragraph).filter(piece => piece.to > from && piece.from < to);
    const enabled = pieces.length > 0 && pieces.every(piece => {
      const run = containing(piece.node, 'r')!;
      const current = wordStyles.inline(paragraph, run, property);
      return current !== undefined && !['0', 'false', 'off', 'none'].includes(current);
    });
    const on = property === 'u' ? 'single' : property === 'highlight' ? 'yellow' : '1';
    const off = property === 'u' || property === 'highlight' ? 'none' : '0';
    const style = value ?? (enabled ? off : on);
    if (from === to) {
      pending.set(property, pending.get(property) === style && !value ? off : style);
      place(spot);
      return;
    }
    formatText(paragraph, from, to, property, style);
    if (record({ xml: currentXml, spot })) redrawEdit(spot);
  }

  function insertBlock(row: boolean, split = false) {
    const spot = currentSelection();
    const anchor = (spot && blocks[spot.index]) ?? blocks.at(-1);
    const before = { xml: currentXml, spot };
    const target = row ? (anchor && addTableRow(anchor)) :
      split && anchor && spot ? splitParagraph(anchor, spot, doc) : addParagraph(anchor, doc);
    if (!target || !record(before)) return;
    const index = blocks.indexOf(target);
    const cursor = { index, from: 0, to: 0 };
    pending.clear();
    redrawEdit(cursor);
    const node = editNodes.get(index);
    if (node) navigate(node);
  }

  function updateText(index: number, previous: string, next: string, point: Spot, keepNative: boolean) {
    if (previous === next) return;
    const paragraph = blocks[index];
    let from = 0;
    while (from < previous.length && from < next.length && previous[from] === next[from]) from++;
    let suffix = 0;
    while (suffix < previous.length - from && suffix < next.length - from &&
      previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++;
    const text = next.slice(from, next.length - suffix);
    const before = { xml: currentXml, spot: { index, from, to: from } };
    replaceText(paragraph, { from, to: previous.length - suffix, text });
    for (const [key, val] of pending) {
      if (text) formatText(paragraph, from, from + text.length, key, val);
    }
    caret = point;
    if (record(before, index) && (!keepNative || pending.size)) redrawEdit(point);
  }

  editPaper.addEventListener('focusin', event => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches('.uvdocx-paragraph')) return;
    const index = Number(target.dataset.paragraph);
    if (caret?.index !== index) { pending.clear(); caret = { index, from: 0, to: 0 }; }
    updateToolbar();
  });
  const rememberSelection = () => {
    if (!editing) return;
    const next = currentSelection();
    if (next) caret = next;
  };
  document.addEventListener('selectionchange', rememberSelection);
  function syncInput(event: Event) {
    if (destroyed || (event instanceof InputEvent && event.isComposing)) return;
    const node = event.target;
    if (!(node instanceof HTMLElement) || !node.matches('.uvdocx-paragraph')) return;
    const index = Number(node.dataset.paragraph);
    const next = node.textContent ?? '';
    const point = currentSelection() ?? { index, from: next.length, to: next.length };
    const xml = blocks[index];
    const pictures = editNodes.get(index)?.querySelectorAll('img').length ?? 0;
    const projectedPictures = [...xml.getElementsByTagNameNS('*', 'blip'), ...xml.getElementsByTagNameNS('*', 'imagedata')]
      .filter(item => containing(item, 'p') === xml).length;
    const previous = paragraphText(xml);
    const keepNative = pictures >= projectedPictures;
    updateText(index, previous, next, point, keepNative);
    if (!keepNative && previous === next) redrawEdit(point);
  }
  editPaper.addEventListener('input', syncInput);
  editPaper.addEventListener('compositionend', event => queueMicrotask(() => syncInput(event)));
  editPaper.addEventListener('beforeinput', event => {
    if (!(event instanceof InputEvent)) return;
    if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') {
      event.preventDefault();
      insertBlock(false, true);
    }
    if (event.inputType === 'insertFromDrop') event.preventDefault();
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      event.preventDefault();
      restore(event.inputType === 'historyRedo');
    }
  });
  editPaper.addEventListener('paste', event => {
    event.preventDefault();
    const spot = currentSelection();
    if (!spot) return;
    const text = event.clipboardData?.getData('text/plain').replace(/\r?\n/g, ' ') ?? '';
    const previous = paragraphText(blocks[spot.index]);
    const next = previous.slice(0, spot.from) + text + previous.slice(spot.to);
    const end = spot.from + text.length;
    updateText(spot.index, previous, next, { index: spot.index, from: end, to: end }, false);
  });

  function clearHits() {
    CSS.highlights?.delete(hitName);
    CSS.highlights?.delete(hitName + '-active');
  }

  function paintHits(jump = false) {
    clearHits();
    if (find.hidden || !matches.length) return;
    const visible = editing ? editNodes : readNodes;
    const all: Range[] = [];
    let selected: Range | undefined;
    const active = matches[activeHit];
    for (const [index, hit] of matches.entries()) {
      if (index >= 5000 && index !== activeHit) continue;
      const node = visible.get(hit.index);
      const range = node && textRange(node, hit.from, hit.to);
      if (!range) continue;
      if (index === activeHit) selected = range;
      else all.push(range);
    }
    if (CSS.highlights && typeof Highlight !== 'undefined') {
      CSS.highlights.set(hitName, new Highlight(...all));
      if (selected) {
        const highlight = new Highlight(selected);
        highlight.priority = 1;
        CSS.highlights.set(hitName + '-active', highlight);
      }
    }
    if (jump && active) {
      const node = visible.get(active.index);
      if (!node) return;
      if (selected) {
        const result = selected.getBoundingClientRect();
        scroll.scrollTop += result.top - scroll.getBoundingClientRect().top - scroll.clientHeight / 3;
      } else navigate(node);
    }
  }

  function refreshSearch(jump: boolean) {
    if (find.hidden) return;
    const previous = matches[activeHit];
    matches = [];
    if (query.value) {
      const literal = query.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(literal, matchCase ? 'gu' : 'giu');
      for (const [index, paragraph] of blocks.entries()) {
        for (const match of paragraphText(paragraph).matchAll(re)) {
          matches.push({ index, from: match.index!, to: match.index! + match[0].length });
        }
      }
    }
    const selected = !jump && previous ? matches.findIndex(match =>
      match.index > previous.index || (match.index === previous.index && match.from >= previous.from)) : 0;
    activeHit = matches.length ? (selected < 0 ? 0 : selected) : -1;
    updateSearch(jump);
  }

  function updateSearch(jump: boolean) {
    counter.textContent = matches.length ? (activeHit + 1) + ' de ' + matches.length : query.value ? 'Sin resultados' : '';
    prev.disabled = next.disabled = replace.disabled = replaceAll.disabled = !matches.length;
    paintHits(jump);
  }

  function step(direction: number) {
    if (!matches.length) return;
    activeHit = (activeHit + direction + matches.length) % matches.length;
    updateSearch(true);
  }

  function openFind(replaceMode: boolean) {
    if (find.hidden && document.activeElement instanceof HTMLElement) focusBeforeFind = document.activeElement;
    find.hidden = false;
    replaceRow.hidden = !replaceMode;
    if (replaceMode && query.value) replacement.focus();
    else { query.focus(); query.select(); }
    refreshSearch(false);
  }

  function closeFind() {
    find.hidden = true;
    clearHits();
    if (focusBeforeFind?.isConnected && !focusBeforeFind.closest('[hidden]')) focusBeforeFind.focus({ preventScroll: true });
    else root.focus({ preventScroll: true });
    focusBeforeFind = null;
  }

  function substitute(all: boolean) {
    if (!matches[activeHit]) return;
    const text = replacement.value;
    const before = { xml: currentXml, spot: caret };
    const selected = all ? [...matches].reverse() : [matches[activeHit]];
    for (const { index, from, to } of selected) replaceText(blocks[index], { from, to, text });
    if (!record(before)) return;
    if (editing) redrawEdit();
    else void renderRead();
  }

  query.addEventListener('input', () => refreshSearch(true));
  find.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    if (event.target === replacement) substitute(event.ctrlKey);
    else step(event.shiftKey ? -1 : 1);
  });

  // Prevent external navigation from the document. Resolve only in-document bookmarks inside the reading view.
  shadow.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest('a[href]');
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      const destination = shadow.getElementById(href.slice(1));
      if (destination instanceof HTMLElement) navigate(destination, true);
    } else if (/^(?:https?:|mailto:)/i.test(href)) {
      openExternal(href);
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(href).then(() => host.notify('Vínculo copiado.', 'success'),
        () => host.notify('No se pudo copiar el vínculo.', 'error'));
    }
  });

  function setBusy(value: boolean) {
    busy = value;
    updateToolbar();
  }

  async function bytesFor(xml: string) {
    return xml === savedXml ? original : saveDocxEdits(original, xml);
  }

  async function save(as: boolean) {
    if (busy || destroyed) return false;
    setBusy(true);
    try {
      if (converting) host.notify(source.format === 'doc' ?
        'Los archivos .doc antiguos se guardan como .docx moderno' :
        'Este documento se guardará como .docx moderno', 'info');
      const suggestedName = basename(path).replace(/\.[^.]+$/, '') + '.docx';
      const destination = as || converting ? await host.pickSavePath(suggestedName, docxFilter) : path;
      if (!destination || destroyed) return false;
      if (!/\.docx$/i.test(destination)) {
        host.notify('Elige un archivo con extensión .docx.', 'warning');
        return false;
      }
      if (converting && pathKey(destination) === pathKey(sourcePath)) {
        host.notify('Elige otro nombre para conservar el archivo original.', 'warning');
        return false;
      }
      const xml = currentXml;
      const bytes = await bytesFor(xml);
      if (destroyed) return false;
      const savedPath = await host.saveFile(bytes, destination);
      if (savedPath !== path) docState.remember(savedPath, { zoom });
      path = savedPath;
      converting = false;
      original = bytes;
      savedXml = xml;
      if (!destroyed) {
        updateToolbar();
        host.notify('Documento Word guardado correctamente', 'success');
      }
      return true;
    } catch {
      if (!destroyed) host.notify('No se pudo guardar el documento Word.', 'error');
      return false;
    } finally { if (!destroyed) setBusy(false); }
  }

  async function exportHtml() {
    if (busy || destroyed) return;
    setBusy(true);
    try {
      const destination = await host.pickSavePath(basename(path).replace(/\.[^.]+$/, '') + '.html', htmlFilter);
      if (!destination || destroyed) return;
      if (!/\.html?$/i.test(destination)) {
        host.notify('Elige un archivo con extensión .html o .htm.', 'warning');
        return;
      }
      const html = await standalone(await bytesFor(currentXml), basename(path), wordLayout);
      if (destroyed) return;
      await host.saveFile(new TextEncoder().encode(html), destination);
      if (!destroyed) host.notify('HTML exportado correctamente.', 'success');
    } catch {
      if (!destroyed) host.notify('No se pudo exportar el HTML.', 'error');
    } finally { if (!destroyed) setBusy(false); }
  }

  function cleanPrint() {
    clearTimeout(printTimer);
    finishPrintLoad?.();
    finishPrintLoad = undefined;
    printFrame?.remove();
    printFrame = undefined;
  }

  async function print() {
    if (busy || destroyed || printFrame) return;
    setBusy(true);
    try {
      const html = await standalone(await bytesFor(currentXml), basename(path), wordLayout);
      if (destroyed) return;
      const frame = printFrame = element('iframe', 'print-frame');
      frame.title = 'Vista de impresión';
      const loaded = new Promise<void>(resolve => {
        finishPrintLoad = resolve;
        frame.addEventListener('load', () => resolve(), { once: true });
        printTimer = globalThis.setTimeout(resolve, 4000);
      });
      frame.srcdoc = html;
      root.append(frame);
      await loaded;
      clearTimeout(printTimer);
      finishPrintLoad = undefined;
      if (destroyed || printFrame !== frame) return;
      await frame.contentDocument?.fonts.ready;
      if (destroyed || printFrame !== frame) return;
      const window = frame.contentWindow;
      if (!window) throw new Error();
      // WebKit (Linux) no respeta @page: se escala cada hoja al área imprimible.
      if (/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent)) {
        fitSheetsToWebKitPrint(frame.contentDocument);
      }
      window.addEventListener('afterprint', cleanPrint, { once: true });
      printTimer = globalThis.setTimeout(cleanPrint, 300000);
      window.focus();
      window.print();
    } catch {
      cleanPrint();
      if (!destroyed) host.notify('No se pudo preparar la impresión.', 'error');
    } finally { if (!destroyed) setBusy(false); }
  }

  function onCommand(command: Command) {
    if (destroyed) return;
    switch (command) {
      case 'find': openFind(false); break;
      case 'goto':
        if (sidebar.hidden) toggleOutline.click();
        outline.querySelector('button')?.focus({ preventScroll: true });
        break;
      case 'zoom-in': changeZoom(10); break;
      case 'zoom-out': changeZoom(-10); break;
      case 'zoom-reset': setZoom(1); break;
      case 'undo': restore(false); break;
      case 'redo': restore(true); break;
      case 'print': void print(); break;
    }
  }

  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && (!find.hidden || editing)) {
      event.preventDefault();
      event.stopPropagation();
      if (!find.hidden) closeFind();
      else setEditing(false);
      return;
    }
    if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.isComposing) return;
    const key = event.key.toLowerCase();
    const typingInFind = event.target instanceof HTMLInputElement;
    if (key === 'f') openFind(false);
    else if (key === 'h') openFind(true);
    else if (key === 's') void save(event.shiftKey);
    else if (key === 'p') void print();
    else if (key === 'z' && !typingInFind) restore(event.shiftKey);
    else if (key === 'y' && !typingInFind) restore(true);
    else if (editing && !typingInFind && key === 'b') inline('b');
    else if (editing && !typingInFind && key === 'i') inline('i');
    else if (editing && !typingInFind && key === 'u') inline('u');
    else return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  const highlightStyle = document.createElement('style');
  highlightStyle.textContent = '.uvdocx-root ::highlight(' + hitName + '){background:#ffe156;color:#201900}' +
    '.uvdocx-root ::highlight(' + hitName + '-active){background:#ff993b;color:#271000}';
  root.prepend(highlightStyle);
  buildOutline();
  await renderRead();
  updateToolbar();

  return {
    save: () => save(false), saveAs: () => save(true), onCommand,
    onThemeChange(theme) { if (!destroyed) root.dataset.theme = theme; },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      generation++;
      resize.disconnect();
      cancelAnimationFrame(pageFrame);
      document.removeEventListener('selectionchange', rememberSelection);
      clearHits();
      cleanPrint();
      media.clear();
      root.remove();
    },
  };
}

export default createPlugin;
export { saveDocxEdits } from './ooxml-editor';

/** WebKitGTK no respeta `@page` (ni tamaño ni márgenes): imprime con los márgenes de GTK y
 *  a 0,8 pt por píxel CSS (factor mínimo de encogimiento 1,25), así que una hoja de tamaño
 *  exacto desborda y deja una página en blanco detrás de cada hoja. Se escala cada hoja para
 *  que quepa en el área imprimible por defecto de A4 y de Carta (medida en WebKitGTK 2.52:
 *  ≈ 721 × 917 px útiles en el peor caso de ambos papeles). */
const WEBKIT_PRINTABLE_PX = { width: 721, height: 917 };
function fitSheetsToWebKitPrint(doc: Document | null) {
  if (!doc) return;
  const rules: string[] = [];
  doc.querySelectorAll<HTMLElement>('section.uvdocx-doc').forEach((sheet, index) => {
    const { offsetWidth: width, offsetHeight: height } = sheet;
    if (!width || !height) return;
    const zoom = Math.min(1, 0.98 * Math.min(WEBKIT_PRINTABLE_PX.width / width, WEBKIT_PRINTABLE_PX.height / height));
    sheet.dataset.printSheet = String(index);
    rules.push(`section[data-print-sheet="${index}"]{zoom:${zoom.toFixed(4)}}`);
  });
  const style = doc.createElement('style');
  style.textContent = '@media print{' + rules.join('') + '}';
  doc.head.append(style);
}
