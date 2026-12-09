import { createDocumentState, zoomBetween } from './doc-state';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import { redo, undo, redoDepth, undoDepth } from '@codemirror/commands';
import type { Chart } from 'chart.js';
import type { Command, PluginHostContext, PluginInstance, Theme } from './contract';
import { button, element, escapeHtml } from './dom';
import { editorExtensions, formatLines, insertAtSelection, insertBlock, surround, type Match } from './editor';
import { createFind } from './find';

const docState = createDocumentState('uvmd:docState', state => ({
  zoom: zoomBetween(state.zoom, 50, 220, 100),
  viewMode: state.viewMode === 0 || state.viewMode === 2 ? state.viewMode : 1,
}));
const modes = ['Editor', 'Dividida', 'Vista previa'] as const;
const mdFilter = [{ name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd'] }];
const htmlFilter = [{ name: 'HTML', extensions: ['html', 'htm'] }];
const taskMarker = /^(?:[ \t]*>[ \t]*)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\]/;
const basename = (path: string) => path.split(/[\\/]/).pop() || 'documento.md';
const openExternal = (url: string) => {
  const invoke = (window as { __TAURI__?: { core?: { invoke?: (command: string, args?: unknown) => Promise<unknown> } } })
    .__TAURI__?.core?.invoke;
  if (invoke) void invoke('open_external_url', { url }).catch(() => window.open(url, '_blank', 'noopener,noreferrer'));
  else window.open(url, '_blank', 'noopener,noreferrer');
};

export async function createPlugin(container: HTMLElement, host: PluginHostContext): Promise<PluginInstance> {
  const bytes = await host.readFile();
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const initial = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const newline = initial.match(/\r\n|\n|\r/)?.[0] ?? '\n';
  const root = element('section', 'root');
  const chrome = element('header', 'chrome');
  const toolbar = element('div', 'toolbar');
  const formatbar = element('div', 'formatbar');
  const body = element('div', 'body');
  const sidebar = element('nav', 'sidebar');
  const outline = element('div', 'outline');
  const panes = element('div', 'panes');
  const editorPane = element('div', 'editor-pane');
  const previewScroll = element('div', 'preview-scroll');
  const preview = element('article', 'markdown-body');
  const divider = element('div', 'divider');
  const wrapConfig = new Compartment();
  let theme = host.theme;
  const restored = docState.restore(host.filePath);
  let mode = restored.viewMode;
  let zoom = restored.zoom;
  let wrap = true;
  let showFormat = true;
  let split = 50;
  let destroyed = false;
  let busy = false;
  let path = host.filePath;
  let clean: string;
  let charts: Chart[] = [];
  let urls = new Set<string>();
  let renderTimer = 0;
  let version = 0;
  let expectedEditor = -1;
  let expectedPreview = -1;
  let syncPausedUntil = 0;
  let syncFrame = 0;
  let statusFrame = 0;
  let activeDialog: HTMLDialogElement | undefined;
  let printFrame: HTMLIFrameElement | undefined;
  let printTimer = 0;
  let renderedSource = '';
  let countedText = '';
  let words = 0;
  let characters = 0;

  root.dataset.theme = theme;
  root.style.setProperty('--uvmd-zoom', String(zoom / 100));
  root.tabIndex = -1;
  sidebar.hidden = true;
  sidebar.setAttribute('aria-label', 'Índice del documento');
  const heading = element('div', 'outline-title');
  heading.textContent = 'Índice';
  sidebar.append(heading, outline);
  editorPane.setAttribute('aria-label', 'Editor');
  previewScroll.setAttribute('aria-label', 'Vista previa');
  previewScroll.tabIndex = 0;
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-orientation', 'vertical');
  divider.setAttribute('aria-label', 'Ancho del editor');
  divider.setAttribute('aria-valuemin', '25');
  divider.setAttribute('aria-valuemax', '75');
  divider.tabIndex = 0;
  previewScroll.append(preview);
  panes.append(editorPane, divider, previewScroll);
  body.append(sidebar, panes);
  chrome.append(toolbar, formatbar);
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
    editor.requestMeasure();
  }, 'index');
  toggleOutline.setAttribute('aria-expanded', 'false');
  const viewButtons = modes.map((label, index) => button(label, label, () => setMode(index),
    (['edit', 'split', 'preview'] as const)[index]));
  const modeGroup = group('Modo de vista (Ctrl+Mayús+M)', ...viewButtons);
  modeGroup.classList.add('uvmd-segmented');
  const toggleFormat = button('', 'Mostrar u ocultar barra de formato', () => {
    showFormat = !showFormat;
    updateMode();
  }, 'format');
  const toggleWrap = button('', 'Ajuste de línea', () => {
    wrap = !wrap;
    editor.dispatch({ effects: wrapConfig.reconfigure(wrap ? EditorView.lineWrapping : []) });
    toggleWrap.setAttribute('aria-pressed', String(wrap));
  }, 'wrap');
  const zoomLabel = button(zoom + '%', 'Restablecer zoom al 100%', () => changeZoom(0));
  zoomLabel.classList.add('uvmd-zoom');
  const saveButton = button('Guardar', 'Guardar (Ctrl+S)', () => { void save(false); }, 'save');
  const exportButton = button('Exportar HTML', 'Exportar HTML', () => { void exportHtml(); }, 'export');
  const printButton = button('', 'Imprimir (Ctrl+P)', () => { void print(); }, 'print');
  const mainActions = group('Acciones del documento',
    button('', 'Buscar y reemplazar (Ctrl+F / Ctrl+H)', () => find.open(true), 'find'),
    exportButton, saveButton, printButton);
  mainActions.classList.add('uvmd-actions');
  toolbar.append(group('Navegación', toggleOutline, modeGroup),
    group('Formato y zoom', toggleFormat, toggleWrap, button('', 'Alejar', () => changeZoom(-10), 'minus'),
      zoomLabel, button('', 'Acercar', () => changeZoom(10), 'plus')), mainActions);

  const undoButton = button('', 'Deshacer (Ctrl+Z)', () => { undo(editor); editor.focus(); }, 'undo');
  const redoButton = button('', 'Rehacer (Ctrl+Y)', () => { redo(editor); editor.focus(); }, 'redo');
  const listPattern = /^(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
  formatbar.append(
    group('Encabezados', ...[1, 2, 3].map(level =>
      button('H' + level, 'Encabezado ' + level, () => formatLines(editor, '#'.repeat(level) + ' ', /^#{1,6}\s+/)))),
    group('Texto',
      button('', 'Negrita (Ctrl+B)', () => surround(editor, '**'), 'bold'),
      button('', 'Cursiva (Ctrl+I)', () => surround(editor, '*'), 'italic'),
      button('', 'Tachado', () => surround(editor, '~~'), 'strike'),
      button('', 'Código en línea', () => surround(editor, '`'), 'code'),
      button('', 'Bloque de código', codeBlock, 'block'),
      button('', 'Cita', () => formatLines(editor, '> ', /^>\s?/), 'quote')),
    group('Listas y tablas',
      button('', 'Lista de viñetas', () => formatLines(editor, '- ', listPattern), 'list'),
      button('', 'Lista numerada', () => formatLines(editor, '1. ', listPattern, true), 'ordered'),
      button('', 'Lista de tareas', () => formatLines(editor, '- [ ] ', listPattern), 'task'),
      button('', 'Insertar vínculo (Ctrl+K)', linkDialog, 'link'),
      button('', 'Insertar tabla de 3 × 3', () => insertBlock(editor,
        '| Columna 1 | Columna 2 | Columna 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |',
        { start: 2, end: 11 }), 'table'),
      button('', 'Línea divisoria', () => insertBlock(editor, '---'), 'minus')),
    group('Historial', undoButton, redoButton));

  const find = createFind(() => editor, reveal);
  chrome.append(find.panel);
  const editor = new EditorView({
    parent: editorPane,
    state: EditorState.create({ doc: initial, extensions: [
      ...editorExtensions(), wrapConfig.of(EditorView.lineWrapping),
      EditorView.updateListener.of(onUpdate),
    ] }),
  });
  clean = editor.state.doc.toString();

  function status() {
    if (destroyed) return;
    const { doc, selection } = editor.state;
    const line = doc.lineAt(selection.main.head);
    const text = doc.toString();
    if (text !== countedText) {
      countedText = text;
      words = text.match(/\S+/gu)?.length ?? 0;
      characters = Array.from(text).length;
    }
    const dirty = text !== clean;
    host.setDirty(dirty);
    host.setStatus({
      left: 'Lín ' + line.number + ', Col ' + (selection.main.head - line.from + 1),
      center: words + ' palabras · ' + characters + ' caracteres',
      right: modes[mode] + ' · ' + zoom + '%',
    });
    saveButton.classList.toggle('uvmd-primary', dirty);
    undoButton.disabled = undoDepth(editor.state) === 0;
    redoButton.disabled = redoDepth(editor.state) === 0;
  }

  function onUpdate(update: ViewUpdate) {
    if (update.docChanged) {
      // Mark the tab immediately so that closing during the preview debounce still triggers the host prompt.
      host.setDirty(update.state.doc.toString() !== clean);
      clearTimeout(renderTimer);
      renderTimer = window.setTimeout(render, 150);
      find.changed();
    }
    if ((update.docChanged || update.selectionSet) && !statusFrame) {
      statusFrame = requestAnimationFrame(() => { statusFrame = 0; status(); });
    }
  }

  function changeZoom(delta: number) {
    zoom = delta ? Math.min(220, Math.max(50, zoom + delta)) : 100;
    root.style.setProperty('--uvmd-zoom', String(zoom / 100));
    zoomLabel.textContent = zoom + '%';
    docState.remember(path, { zoom, viewMode: mode });
    editor.requestMeasure();
    status();
  }

  function updateMode() {
    editorPane.hidden = mode === 2;
    previewScroll.hidden = mode === 0;
    divider.hidden = mode !== 1;
    toggleFormat.disabled = toggleWrap.disabled = mode === 2;
    toggleFormat.setAttribute('aria-pressed', String(showFormat && mode !== 2));
    toggleWrap.setAttribute('aria-pressed', String(wrap));
    formatbar.hidden = !showFormat || mode === 2;
    viewButtons.forEach((item, index) => item.setAttribute('aria-pressed', String(index === mode)));
    editor.requestMeasure();
    status();
  }

  function setMode(next: number) {
    mode = next;
    docState.remember(path, { zoom, viewMode: mode });
    updateMode();
    if (mode === 0) editor.focus();
    if (mode === 2) previewScroll.focus({ preventScroll: true });
  }

  function setSplit(value: number) {
    split = Math.max(25, Math.min(75, value));
    panes.style.setProperty('--uvmd-split', split + '%');
    divider.setAttribute('aria-valuenow', String(Math.round(split)));
    editor.requestMeasure();
  }
  divider.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    divider.setPointerCapture(event.pointerId);
  });
  divider.addEventListener('pointermove', event => {
    if (!divider.hasPointerCapture(event.pointerId)) return;
    const rect = panes.getBoundingClientRect();
    setSplit((event.clientX - rect.left) / rect.width * 100);
  });
  divider.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setSplit(split + (event.key === 'ArrowLeft' ? -3 : 3));
  });

  function disposeRender() {
    charts.forEach(chart => chart.destroy());
    charts = [];
    for (const url of urls) URL.revokeObjectURL(url);
    urls = new Set();
  }

  function render() {
    if (destroyed) return;
    clearTimeout(renderTimer);
    const stamp = ++version;
    const source = editor.state.doc.toString();
    const active = () => !destroyed && stamp === version;
    void import('./markdown').then(async markdown => {
      if (!active()) return;
      const fragment = await markdown.renderMarkdown(source);
      if (!active()) return;
      const oldScroll = previewScroll.scrollTop;
      disposeRender();
      renderedSource = source;
      preview.replaceChildren(fragment);
      buildOutline();
      previewScroll.scrollTop = oldScroll;
      void markdown.highlightCode(preview, active);
      void markdown.loadImages(preview, path, host, urls, active);
      if (preview.querySelector('.uvmd-mermaid-block,.uvmd-chart-block')) {
        const { renderCharts, renderMermaid } = await import('./diagrams');
        if (!active()) return;
        await Promise.all([
          renderCharts(preview, theme, active).then(result => {
            if (active()) charts = result;
            else result.forEach(chart => chart.destroy());
          }),
          renderMermaid(preview, theme, active),
        ]);
      }
    }).catch(() => {
      if (active()) host.notify('No se pudo actualizar la vista previa.', 'error');
    });
  }

  function buildOutline() {
    outline.replaceChildren();
    for (const title of preview.querySelectorAll<HTMLElement>(':is(h1,h2,h3,h4,h5,h6)[data-line]')) {
      const row = button(title.textContent || 'Encabezado', title.textContent || 'Ir al encabezado', () => {
        if (mode === 2 || mode === 1) movePreview(previewTop(title) - 16, true);
        if (mode !== 2) {
          const line = editor.state.doc.line(Math.min(editor.state.doc.lines, Number(title.dataset.line)));
          editor.dispatch({ selection: { anchor: line.from } });
          moveEditor(editor.lineBlockAt(line.from).top, true);
        }
      });
      row.style.setProperty('--uvmd-depth', String(Number(title.tagName[1]) - 1));
      outline.append(row);
    }
    if (!outline.childElementCount) {
      const empty = element('p', 'outline-empty');
      empty.textContent = 'Este documento no contiene encabezados.';
      outline.append(empty);
    }
  }

  function previewTop(node: Element) {
    return node.getBoundingClientRect().top - previewScroll.getBoundingClientRect().top + previewScroll.scrollTop;
  }

  function previewPosition(line: number) {
    const blocks = preview.querySelectorAll<HTMLElement>(':scope > [data-line]');
    let lastLine = 1;
    let lastTop = 0;
    for (const node of blocks) {
      const next = Number(node.dataset.line);
      const top = previewTop(node);
      if (next === line) return top;
      if (next > line) return lastTop + (top - lastTop) * (line - lastLine) / (next - lastLine);
      lastLine = next;
      lastTop = top;
    }
    const last = blocks.item(blocks.length - 1);
    return lastTop + (last?.offsetHeight ?? 0) * (line - lastLine) / Math.max(1, editor.state.doc.lines - lastLine + 1);
  }

  function movePreview(top: number, smooth = false) {
    const target = Math.max(0, Math.min(top, previewScroll.scrollHeight - previewScroll.clientHeight));
    expectedPreview = target;
    if (smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      syncPausedUntil = performance.now() + 500;
      previewScroll.scrollTo({ top: target, behavior: 'smooth' });
    } else previewScroll.scrollTop = target;
  }

  function moveEditor(top: number, smooth = false) {
    const scroller = editor.scrollDOM;
    const target = Math.max(0, Math.min(top + editor.documentTop - scroller.getBoundingClientRect().top +
      scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight));
    expectedEditor = target;
    if (smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      syncPausedUntil = performance.now() + 500;
      scroller.scrollTo({ top: target, behavior: 'smooth' });
    } else scroller.scrollTop = target;
  }

  function sync(fromEditor: boolean) {
    if (mode !== 1 || renderedSource !== editor.state.doc.toString() || performance.now() < syncPausedUntil) return;
    const source = fromEditor ? editor.scrollDOM : previewScroll;
    const expected = fromEditor ? expectedEditor : expectedPreview;
    if (fromEditor) expectedEditor = -1;
    else expectedPreview = -1;
    if (Math.abs(source.scrollTop - expected) < 1.5) return;
    cancelAnimationFrame(syncFrame);
    syncFrame = requestAnimationFrame(() => {
      if (mode !== 1 || destroyed) return;
      const doc = editor.state.doc;
      if (fromEditor) {
        const height = editor.scrollDOM.getBoundingClientRect().top - editor.documentTop;
        const line = doc.lineAt(editor.lineBlockAtHeight(Math.max(0, height)).from).number;
        movePreview(previewPosition(line) - 10);
      } else {
        const blocks = preview.querySelectorAll<HTMLElement>(':scope > [data-line]');
        let line = 1;
        for (const block of blocks) {
          const next = Number(block.dataset.line);
          if (previewTop(block) > source.scrollTop + 26) break;
          line = next;
        }
        moveEditor(editor.lineBlockAt(doc.line(Math.min(line, doc.lines)).from).top);
      }
    });
  }
  editor.scrollDOM.addEventListener('scroll', () => sync(true));
  previewScroll.addEventListener('scroll', () => sync(false));

  function reveal(match: Match) {
    const line = editor.state.doc.lineAt(match.from).number;
    editor.dispatch({ selection: { anchor: match.from, head: match.to },
      effects: mode === 2 ? [] : EditorView.scrollIntoView(match.from, { y: 'center' }) });
    if (mode !== 0) movePreview(previewPosition(line) - previewScroll.clientHeight / 3);
  }

  preview.addEventListener('change', event => {
    const box = event.target;
    if (!(box instanceof HTMLInputElement) || !box.classList.contains('uvmd-task-box')) return;
    if (renderedSource !== editor.state.doc.toString()) { render(); return; }
    const line = editor.state.doc.line(Number(box.dataset.taskLine));
    const marker = taskMarker.exec(line.text);
    if (!marker) return;
    const from = line.from + marker[0].length - 2;
    editor.dispatch({ changes: { from, to: from + 1, insert: box.checked ? 'x' : ' ' }, userEvent: 'input.task' });
    render();
    preview.querySelector<HTMLElement>('[data-task-line="' + line.number + '"]')?.focus({ preventScroll: true });
  });

  preview.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const copy = target.closest<HTMLButtonElement>('.uvmd-code-copy');
    if (copy) {
      const code = copy.closest('.uvmd-code-block')?.querySelector('code')?.textContent ?? '';
      void navigator.clipboard.writeText(code).then(() => { copy.textContent = 'Copiado'; },
        () => host.notify('No se pudo copiar el código.', 'error'));
      return;
    }
    const link = target.closest('a');
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute('href') ?? '';
    if (!href.startsWith('#')) {
      if (/^(?:https?:|mailto:)/i.test(href)) { openExternal(href); return; }
      if (href && navigator.clipboard) void navigator.clipboard.writeText(href).then(
        () => host.notify('Vínculo copiado.', 'success'), () => host.notify('No se pudo copiar el vínculo.', 'error'));
      return;
    }
    const anchor = [...preview.querySelectorAll('[id]')].find(item => '#' + item.id === href);
    if (anchor) movePreview(previewTop(anchor) - 16, true);
  });

  function codeBlock() {
    const { from, to } = editor.state.selection.main;
    const source = editor.state.sliceDoc(from, to);
    const longest = Math.max(2, ...Array.from(source.matchAll(/`+/g), match => match[0].length));
    const fence = '`'.repeat(longest + 1);
    insertBlock(editor, fence + '\n' + source + '\n' + fence,
      { start: fence.length + 1, end: fence.length + 1 + source.length });
  }

  function dialog(title: string, fields: HTMLInputElement[], submit: (values: string[]) => void) {
    if (activeDialog) return;
    const node = element('dialog', 'dialog');
    const form = element('form', 'dialog-form');
    const label = element('h2', 'dialog-title');
    label.textContent = title;
    const actions = element('div', 'dialog-actions');
    const ok = button('Aceptar', 'Aceptar', () => undefined);
    ok.type = 'submit';
    actions.append(button('Cancelar', 'Cancelar', () => node.close()), ok);
    form.append(label, ...fields.map(field => {
      const row = element('label', 'dialog-field');
      row.append(field.getAttribute('aria-label') ?? '', field);
      return row;
    }), actions);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = fields.map(field => field.value);
      node.close();
      submit(values);
    });
    node.addEventListener('close', () => { node.remove(); activeDialog = undefined; }, { once: true });
    node.append(form);
    root.append(node);
    activeDialog = node;
    node.showModal();
    fields[0]?.focus();
    fields[0]?.select();
  }

  function goto() {
    const input = element('input', 'field');
    input.type = 'number';
    input.min = '1';
    input.max = String(editor.state.doc.lines);
    input.value = String(editor.state.doc.lineAt(editor.state.selection.main.head).number);
    input.setAttribute('aria-label', 'Número de línea');
    input.required = true;
    dialog('Ir a línea', [input], ([value]) => {
      const line = editor.state.doc.line(Math.min(editor.state.doc.lines, Math.max(1, Number(value))));
      reveal({ from: line.from, to: line.from });
      if (mode !== 2) editor.focus();
    });
  }

  function linkDialog() {
    const { from, to } = editor.state.selection.main;
    const label = element('input', 'field');
    const address = element('input', 'field');
    label.value = editor.state.sliceDoc(from, to);
    label.setAttribute('aria-label', 'Texto del vínculo');
    address.setAttribute('aria-label', 'Dirección');
    address.placeholder = 'https://…';
    address.required = true;
    dialog('Insertar vínculo', [label, address], ([text, url]) => {
      const caption = (text || url).replace(/[\\[\]]/g, char => '\\' + char);
      insertAtSelection(editor, '[' + caption + '](<' + url.trim().replace(/[\s<>]/g, encodeURIComponent) + '>)');
    });
  }

  function setBusy(value: boolean) {
    busy = value;
    saveButton.disabled = exportButton.disabled = printButton.disabled = busy;
  }

  async function save(as: boolean) {
    if (busy || destroyed) return false;
    setBusy(true);
    try {
      const target = as ? await host.pickSavePath(basename(path), mdFilter) : path;
      if (!target || destroyed) return false;
      const snapshot = editor.state.doc.toString();
      const content = new TextEncoder().encode((bom ? '\uFEFF' : '') + snapshot.replaceAll('\n', newline));
      const newPath = await host.saveFile(content, target);
      if (destroyed) return true;
      const changedPath = newPath !== path;
      path = newPath;
      if (changedPath) docState.remember(path, { zoom, viewMode: mode });
      clean = snapshot;
      status();
      if (changedPath) render();
      host.notify('Markdown guardado correctamente.', 'success');
      return true;
    } catch {
      if (!destroyed) host.notify('No se pudo guardar el archivo Markdown.', 'error');
      return false;
    } finally { if (!destroyed) setBusy(false); }
  }

  async function standalone() {
    const article = element('article', 'markdown-body');
    const { renderMarkdown, highlightCode, loadImages } = await import('./markdown');
    article.append(await renderMarkdown(editor.state.doc.toString()));
    for (const control of article.querySelectorAll('.uvmd-code-copy')) control.remove();
    for (const box of article.querySelectorAll<HTMLInputElement>('.uvmd-task-box')) box.disabled = true;
    const [{ default: exportCss }] = await Promise.all([
      import('virtual:export-css'),
      highlightCode(article, () => !destroyed),
      renderExportDiagrams(article),
      loadImages(article, path, host, new Set(), () => !destroyed, true),
    ]);
    const title = escapeHtml(basename(path));
    return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">' +
      '<title>' + title + '</title><style>' + exportCss + '</style></head>' +
      '<body><main class="uvmd-root uvmd-export">' + article.outerHTML + '</main></body></html>';
  }

  async function renderExportDiagrams(article: HTMLElement) {
    if (!article.querySelector('.uvmd-mermaid-block,.uvmd-chart-block')) return;
    const { renderCharts, renderMermaid } = await import('./diagrams');
    await Promise.all([renderCharts(article, 'light', () => !destroyed, true), renderMermaid(article, 'light', () => !destroyed)]);
  }

  async function exportHtml() {
    if (busy || destroyed) return;
    setBusy(true);
    try {
      const destination = await host.pickSavePath(basename(path).replace(/\.[^.]+$/, '') + '.html', htmlFilter);
      if (!destination || destroyed) return;
      const comparable = (value: string) => {
        const posix = value.replaceAll('\\', '/');
        return /^(?:[a-z]:|\/\/)/i.test(posix) ? posix.toLowerCase() : posix;
      };
      if (!/\.html?$/i.test(destination) || comparable(destination) === comparable(path)) {
        host.notify('Elige otro archivo con extensión .html o .htm.', 'warning');
        return;
      }
      const html = await standalone();
      if (destroyed) return;
      await host.saveFile(new TextEncoder().encode(html), destination);
      if (!destroyed) host.notify('HTML exportado correctamente.', 'success');
    } catch {
      if (!destroyed) host.notify('No se pudo exportar el HTML.', 'error');
    } finally { if (!destroyed) setBusy(false); }
  }

  function cleanupPrint() {
    clearTimeout(printTimer);
    printFrame?.remove();
    printFrame = undefined;
  }

  async function print() {
    if (busy || destroyed || printFrame) return;
    setBusy(true);
    try {
      const html = await standalone();
      if (destroyed) return;
      const frame = printFrame = element('iframe', 'print-frame');
      frame.title = 'Vista de impresión';
      const loaded = new Promise<void>(resolve => frame.addEventListener('load', () => resolve(), { once: true }));
      frame.srcdoc = html;
      root.append(frame);
      await Promise.race([loaded, new Promise<void>(resolve => { printTimer = window.setTimeout(resolve, 3000); })]);
      clearTimeout(printTimer);
      if (destroyed || printFrame !== frame) return;
      const page = frame.contentWindow;
      if (!page) throw new Error();
      await frame.contentDocument?.fonts.ready;
      if (destroyed || printFrame !== frame) return;
      page.addEventListener('afterprint', cleanupPrint, { once: true });
      printTimer = window.setTimeout(cleanupPrint, 300000);
      page.focus();
      page.print();
    } catch {
      cleanupPrint();
      if (!destroyed) host.notify('No se pudo preparar la impresión.', 'error');
    } finally { if (!destroyed) setBusy(false); }
  }

  function onCommand(command: Command) {
    if (destroyed) return;
    switch (command) {
      case 'find': find.open(false); break;
      case 'goto': goto(); break;
      case 'zoom-in': changeZoom(10); break;
      case 'zoom-out': changeZoom(-10); break;
      case 'zoom-reset': changeZoom(0); break;
      case 'undo': undo(editor); break;
      case 'redo': redo(editor); break;
      case 'print': void print(); break;
    }
  }

  root.addEventListener('keydown', event => {
    if (event.defaultPrevented || (!event.ctrlKey && !event.metaKey) || event.altKey || activeDialog) return;
    const key = event.key.toLowerCase();
    const inEditor = editor.dom.contains(event.target as Node);
    if (key === 'm' && event.shiftKey) setMode((mode + 1) % modes.length);
    else if (key === 'f') find.open(false);
    else if (key === 'h') find.open(true);
    else if (key === 'g') goto();
    else if (key === 's') void save(event.shiftKey);
    else if (key === 'p') void print();
    else if (inEditor && key === 'b') surround(editor, '**');
    else if (inEditor && key === 'i') surround(editor, '*');
    else if (inEditor && key === 'k') linkDialog();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  render();
  setSplit(split);
  updateMode();

  return {
    save: () => save(false), saveAs: () => save(true), onCommand,
    onThemeChange(value) {
      if (destroyed || theme === value) return;
      theme = value;
      root.dataset.theme = theme;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimeout(renderTimer);
      cancelAnimationFrame(syncFrame);
      cancelAnimationFrame(statusFrame);
      find.destroy();
      cleanupPrint();
      activeDialog?.close();
      editor.destroy();
      disposeRender();
      root.remove();
    },
  };
}

export default createPlugin;
