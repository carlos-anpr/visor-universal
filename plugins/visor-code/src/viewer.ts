import type { Text } from '@codemirror/state';
import type { ViewUpdate } from '@codemirror/view';
import { undo, redo } from '@codemirror/commands';
import { basename, type Host, type Theme } from './contract.ts';
import { convertText, validateText } from './load-data.ts';
import type { DataResult } from './data-types.ts';
import { remember, restore, type Mode } from './doc-state.ts';
import { button, clipboard, element, field, icon, select, zoomField } from './dom.ts';
import { editor, reveal } from './editor.ts';
import { formatSource } from './format-source.ts';
import { detectLanguage, formatable, languages, type LanguageId } from './languages.ts';
import { searchBar } from './search-ui.ts';
import { readText, writeText, type Encoding, type Eol, type TextFormat } from './text-file.ts';
import { treeView } from './tree-view.ts';
import { webPreview } from './web-preview.ts';

const encoderLabels = ['UTF-8', 'UTF-8 con BOM', 'UTF-16 LE', 'UTF-16 LE con BOM', 'UTF-16 BE', 'UTF-16 BE con BOM', 'Windows-1252'];
const numeric = new Intl.NumberFormat('es-ES');
const collator = new Intl.Collator('es', { numeric: true });
const codeModes: readonly Mode[] = ['code'];
const dataModes: readonly Mode[] = ['code', 'split', 'tree'];
const webModes: readonly Mode[] = ['code', 'split', 'preview'];
const modesFor = (id: LanguageId) => languages[id].family === 'data' ? dataModes : languages[id].family === 'web' ? webModes : codeModes;
const encodingLabel = (format: TextFormat) => format.encoding + (format.bom ? ' con BOM' : '');
const equalFormat = (a: TextFormat, b: TextFormat) => a.encoding === b.encoding && a.bom === b.bom && a.eol === b.eol;
const modeNames = { code: 'Código', split: 'Dividida', tree: 'Árbol', preview: 'Vista previa' };
const modeIcons = { code: 'code', split: 'split', tree: 'tree', preview: 'preview' };

function size(bytes: number) {
  return bytes < 1024 ? numeric.format(bytes) + ' B' : bytes < 1024 * 1024
    ? (bytes / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' KiB'
    : (bytes / (1024 * 1024)).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' MiB';
}

export async function createPlugin(container: HTMLElement, host: Host) {
  let path = host.filePath;
  let language = detectLanguage(path), theme = host.theme;
  const readSyntax = (id: LanguageId) => Promise.resolve(languages[id].syntax()).catch(() => {
    host.notify('No se pudo cargar el resaltado de ' + languages[id].label + '.', 'warning');
    return [];
  });
  const [initialBytes, initialSyntax] = await Promise.all([host.readFile(), readSyntax(language)]);
  let originalBytes = initialBytes;
  const opened = readText(originalBytes);
  let currentFormat = opened.format, savedFormat = opened.format;
  const state = restore(path, modesFor(language), modesFor(language) === webModes ? 'split' : 'code');
  let words = 0, byteCount = originalBytes.byteLength, splitRatio = 50;
  let validation: DataResult | undefined, validationPending = false;
  let syntaxRequest = 0;
  let validationRequest = 0;
  let clean: Text;
  let disposed = false, saving = false, formatting = false;
  let updateTimer: ReturnType<typeof setTimeout> | undefined;
  let printTimer: ReturnType<typeof setTimeout> | undefined;
  let printed: HTMLElement | undefined;
  let pop: HTMLElement | undefined, popAnchor: HTMLElement | undefined;
  const lifetime = new AbortController();
  const { signal } = lifetime;

  const root = element('section', 'root');
  root.dataset.theme = theme;
  const chrome = element('div', 'chrome');
  const top = element('div', 'toolbar');
  top.setAttribute('role', 'toolbar');
  top.setAttribute('aria-label', 'Herramientas de código y datos');
  const secondary = element('div', 'context');
  const modes = element('div', 'modes');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', 'Modo de vista');
  const contextActions = element('div', 'context-actions');
  const badge = button('Validación');
  badge.classList.add('uvcode-badge');
  const errorNote = element('output', 'validation-note');
  errorNote.hidden = true;
  errorNote.setAttribute('aria-live', 'polite');
  secondary.append(modes, contextActions, badge, errorNote);
  chrome.append(top, secondary);
  const body = element('div', 'body');
  body.style.setProperty('--uvcode-split', splitRatio + '%');
  const codePane = element('section', 'source');
  codePane.setAttribute('aria-label', 'Código fuente');
  const divider = element('div', 'divider');
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-orientation', 'vertical');
  divider.setAttribute('aria-label', 'Cambiar ancho de las vistas');
  divider.setAttribute('aria-valuemin', '20'); divider.setAttribute('aria-valuemax', '80');
  divider.setAttribute('aria-valuenow', '50');
  divider.tabIndex = 0;
  const tree = treeView(copy);
  const preview = webPreview(host.assetBaseUrl, () => {
    if (svgPreviewOnly()) syncZoomDisplay();
  });
  const edit = editor(codePane, opened.text, initialSyntax, theme, state.wrap, onEditorUpdate);
  const { view } = edit;
  clean = view.state.doc;
  const search = searchBar(view, showSource);
  body.append(codePane, divider, tree.pane, preview.pane);
  root.append(chrome, body, search.pane);
  container.replaceChildren(root);

  function group(label: string) {
    const node = element('div', 'group');
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', label);
    top.append(node);
    return node;
  }
  function tool(where: HTMLElement, label: string, image: string | undefined, action: (trigger: HTMLButtonElement) => void, value?: string) {
    const trigger = button(label, image, value);
    trigger.addEventListener('click', () => action(trigger), { signal });
    where.append(trigger);
    return trigger;
  }
  const file = group('Archivo');
  const saveButton = tool(file, 'Guardar (Ctrl+S)', 'save', () => { void save(false); });
  const fileButton = tool(file, 'Opciones de archivo', 'down', fileMenu);
  fileButton.classList.add('uvcode-small');
  tool(file, 'Deshacer (Ctrl+Z)', 'undo', () => { showSource(); undo(view); view.focus(); });
  tool(file, 'Rehacer (Ctrl+Y)', 'redo', () => { showSource(); redo(view); view.focus(); });
  const navigation = group('Navegación');
  tool(navigation, 'Buscar y reemplazar (Ctrl+F)', 'find', () => search.show());
  const gotoButton = tool(navigation, 'Ir a línea (Ctrl+G)', 'goto', goto);
  const wrapButton = tool(navigation, 'Ajuste de línea', 'wrap', () => {
    state.wrap = !state.wrap;
    edit.setWrap(state.wrap);
    wrapButton.setAttribute('aria-pressed', String(state.wrap));
    remember(path, state);
  });
  wrapButton.setAttribute('aria-pressed', String(state.wrap));
  const languageGroup = group('Formato');
  const languagePicker = element('select', 'field');
  languagePicker.setAttribute('aria-label', 'Lenguaje');
  for (const [id, info] of Object.entries(languages)) languagePicker.add(new Option(info.label, id));
  languagePicker.value = language;
  languagePicker.addEventListener('change', () => switchLanguage(languagePicker.value as LanguageId), { signal });
  languageGroup.append(languagePicker);
  const utilities = tool(languageGroup, 'Utilidades de texto', 'more', textMenu, 'Utilidades de texto');

  const sizing = group('Zoom');
  tool(sizing, 'Reducir zoom', 'minus', () => zoom(-10));
  const zoomInput = zoomField('Zoom', state.zoom, percent => setZoomPercent(percent), activeZoom);
  sizing.append(zoomInput);
  tool(sizing, 'Ampliar zoom', 'plus', () => zoom(10));

  function svgPreviewOnly() { return language === 'svg' && state.viewMode === 'preview'; }
  function activeZoom() { return svgPreviewOnly() ? preview.getZoom() : state.zoom; }
  function syncZoomDisplay() {
    zoomInput.value = activeZoom() + ' %';
    status();
  }
  function content() { return view.state.doc.toString(); }
  function dirty() { return !view.state.doc.eq(clean) || !equalFormat(currentFormat, savedFormat); }
  function status() {
    const data = view.state.doc, caret = view.state.selection.main.head;
    const line = data.lineAt(caret);
    const mark = validationPending ? ' · Validando…' : validation?.error ? ' · Error (lín. ' + validation.error.line + ')'
      : validation ? ' · Válido' : ' · ' + size(byteCount);
    host.setStatus({
      left: 'Lín ' + numeric.format(line.number) + ', Col ' + numeric.format(caret - line.from + 1) +
        ' · ' + numeric.format(data.lines) + ' líneas · ' + numeric.format(words) + ' palabras',
      center: languages[language].label + mark,
      right: encodingLabel(currentFormat) + ' · ' + currentFormat.eol + ' · ' + activeZoom() + '%',
    });
  }
  async function validateNow() {
    clearTimeout(updateTimer);
    const request = ++validationRequest;
    const doc = view.state.doc, id = language;
    const text = content();
    words = 0;
    for (const ignored of text.matchAll(/\S+/gu)) { void ignored; words++; }
    try { byteCount = writeText(text, currentFormat).byteLength; }
    catch { byteCount = new TextEncoder().encode(text).byteLength; }
    const dataDocument = languages[id].family === 'data';
    validationPending = dataDocument;
    renderBadge();
    status();
    const next = dataDocument ? await validateText(text, id) : undefined;
    if (disposed || request !== validationRequest || id !== language || doc !== view.state.doc) return;
    validationPending = false;
    validation = next;
    if (!tree.pane.hidden) tree.update(validation?.root, validation?.error);
    renderBadge();
    preview.update(text, language === 'svg', theme, languages[language].family === 'web' && state.viewMode !== 'code');
    status();
  }
  function renderBadge() {
    badge.hidden = languages[language].family !== 'data';
    const issue = validation?.error;
    const text = validationPending ? 'Validando…' : issue ? 'Error (lín. ' + issue.line + ')' : 'Válido';
    badge.replaceChildren(icon(issue && !validationPending ? 'alert' : 'check'), document.createTextNode(text));
    badge.title = issue && !validationPending ? issue.text + ' Ir a la línea ' + issue.line + '.' : text;
    badge.setAttribute('aria-label', text);
    badge.dataset.state = validationPending ? 'pending' : issue ? 'error' : 'valid';
    badge.disabled = validationPending || !issue;
  }
  badge.addEventListener('click', () => {
    const issue = validation?.error;
    if (!issue) return;
    jump(issue.line, issue.column);
    errorNote.value = issue.text;
    errorNote.hidden = false;
  }, { signal });
  function onEditorUpdate(update: ViewUpdate) {
    if (disposed || !update.docChanged && !update.selectionSet) return;
    if (update.docChanged) {
      host.setDirty(dirty());
      errorNote.hidden = true;
      validationPending = languages[language].family === 'data';
      renderBadge();
      clearTimeout(updateTimer);
      updateTimer = setTimeout(validateNow, 200);
      queueMicrotask(() => { if (!disposed) search.changed(); });
    }
    status();
  }
  function showSource() {
    if (state.viewMode === 'tree' || state.viewMode === 'preview') mode('split', false);
  }
  function mode(value: Mode, focus = true) {
    if (!modesFor(language).includes(value)) return;
    state.viewMode = value;
    root.dataset.mode = value;
    codePane.hidden = value !== 'code' && value !== 'split';
    tree.pane.hidden = languages[language].family !== 'data' || (value !== 'tree' && value !== 'split');
    preview.pane.hidden = languages[language].family !== 'web' || (value !== 'preview' && value !== 'split');
    divider.hidden = value !== 'split';
    if (!tree.pane.hidden) tree.update(validation?.root, validation?.error);
    for (const child of modes.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      child.setAttribute('aria-pressed', String(child.dataset.mode === value));
    }
    if (codePane.hidden && !search.pane.hidden) search.hide(false);
    preview.update(preview.pane.hidden ? '' : content(), language === 'svg', theme, !preview.pane.hidden);
    syncZoomDisplay();
    if (!codePane.hidden) {
      view.requestMeasure();
      if (focus) view.focus();
    }
    remember(path, state);
  }
  function setZoomPercent(percent: number) {
    if (svgPreviewOnly()) {
      preview.setZoomPercent(percent);
      syncZoomDisplay();
      return;
    }
    const next = Math.max(50, Math.min(200, Math.round(percent)));
    if (next !== state.zoom) {
      state.zoom = next;
      root.style.setProperty('--uvcode-zoom', String(state.zoom / 100));
      remember(path, state);
      view.requestMeasure();
    }
    syncZoomDisplay();
  }
  function zoom(delta: number) {
    if (svgPreviewOnly()) {
      if (delta === 0) preview.resetZoom();
      else preview.stepZoom(delta > 0 ? .25 : -.25);
      syncZoomDisplay();
      return;
    }
    setZoomPercent(delta === 0 ? 100 : state.zoom + delta);
  }
  function switchLanguage(id: LanguageId) {
    if (id === language) return;
    const previous = modesFor(language);
    language = id;
    const request = ++syntaxRequest;
    edit.setLanguage([]);
    void readSyntax(id).then(syntax => {
      if (!disposed && request === syntaxRequest) edit.setLanguage(syntax);
    });
    validation = undefined;
    renderTools();
    const available = modesFor(language);
    const next = available.includes(state.viewMode) && previous === available ? state.viewMode : available === webModes ? 'split' : 'code';
    mode(next, false);
    errorNote.hidden = true;
    validateNow();
    view.focus();
  }
  function renderTools() {
    modes.replaceChildren();
    contextActions.replaceChildren();
    const available = modesFor(language);
    modes.hidden = available.length === 1;
    utilities.hidden = languages[language].family !== 'text';
    if (!modes.hidden) for (const id of available) {
      const item = tool(modes, modeNames[id], modeIcons[id], () => mode(id), modeNames[id]);
      item.dataset.mode = id;
      item.setAttribute('aria-pressed', String(id === state.viewMode));
    }
    if (!formatable(language)) {
      secondary.hidden = modes.hidden;
      return;
    }
    secondary.hidden = false;
    if (language === 'json' || language === 'jsonc') {
      const pretty = tool(contextActions, 'Pretty Print', 'format', () => { void format(false); }, 'Pretty Print');
      pretty.classList.add('uvcode-primary');
    }
    const formatButton = tool(contextActions, 'Formatear', undefined, () => { void format(false); });
    if (language === 'yaml' || language === 'toml') formatButton.title = 'Normaliza los datos y conserva los valores. Los comentarios del documento se eliminan.';
    if (language === 'json' || language === 'jsonc' || language === 'xml') {
      const min = tool(contextActions, 'Minificar', 'min', () => { void format(true); }, 'Minificar');
      if (language === 'jsonc') min.title = 'Minificar en una línea eliminando los comentarios';
    }
    if (language === 'json' || language === 'jsonc' || language === 'yaml') {
      const label = language === 'yaml' ? 'Copiar como JSON' : 'Copiar como YAML';
      tool(contextActions, label, 'copy', async () => {
        try {
          const id = language as 'json' | 'jsonc' | 'yaml';
          const value = await convertText(content(), id);
          if (!disposed && id === language) void copy(value, 'Copiado como ' + (id === 'yaml' ? 'JSON.' : 'YAML.'));
        } catch (error) {
          if (!disposed) host.notify(error instanceof Error && !('mark' in error) ? error.message : 'El documento no se pudo convertir. Revisa la validación.', 'error');
        }
      }, label);
    }
  }

  function replaceText(text: string, kind: string) {
    if (text === content()) return;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: kind });
  }
  async function format(minify: boolean) {
    if (formatting || !formatable(language)) return;
    formatting = true;
    const before = view.state.doc, id = language;
    try {
      const after = await formatSource(before.toString(), id, minify);
      if (disposed || before !== view.state.doc || id !== language) return;
      replaceText(after, 'input.format');
      validateNow();
      if (!codePane.hidden) view.focus();
    } catch (error) {
      if (!disposed) {
        validateNow();
        host.notify(error instanceof Error ? error.message : 'No se pudo formatear el documento.', 'error');
      }
    } finally { formatting = false; }
  }
  async function copy(value: string | (() => string), notice: string) {
    try {
      await clipboard(typeof value === 'string' ? value : value(), root);
      if (!disposed) host.notify(notice, 'success');
    } catch { if (!disposed) host.notify('No se pudo copiar al portapapeles.', 'error'); }
  }
  function jump(line: number, col = 1) {
    showSource();
    const target = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, line)));
    reveal(view, Math.min(target.to, target.from + Math.max(0, col - 1)), undefined, true);
  }
  function closePopover(focus = false) {
    const trigger = popAnchor;
    popAnchor?.setAttribute('aria-expanded', 'false');
    pop?.remove(); pop = undefined; popAnchor = undefined;
    if (focus) (trigger?.isConnected ? trigger : view.contentDOM).focus({ preventScroll: true });
  }
  function popover(anchor: HTMLElement, title: string) {
    closePopover();
    const frame = root.getBoundingClientRect(), bounds = anchor.getBoundingClientRect();
    const box = element('section', 'popover');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', title);
    box.style.setProperty('--uvcode-menu-x', Math.max(8, bounds.left - frame.left) + 'px');
    box.style.setProperty('--uvcode-menu-y', bounds.bottom - frame.top + 6 + 'px');
    const heading = element('header', 'popover-title', title);
    const close = button('Cerrar', 'close');
    close.addEventListener('click', () => closePopover(true));
    heading.append(close); box.append(heading); root.append(box);
    popAnchor = anchor; pop = box;
    anchor.setAttribute('aria-expanded', 'true');
    return box;
  }
  function goto(anchor = gotoButton) {
    const box = popover(anchor, 'Ir a línea');
    const line = view.state.doc.lineAt(view.state.selection.main.head).number;
    const loc = field('Línea o línea:columna', String(line));
    const message = element('output', 'goto-limit', '1–' + numeric.format(view.state.doc.lines));
    const go = button('Ir');
    go.classList.add('uvcode-primary');
    const submit = () => {
      const parts = /^(\d+)(?::(\d+))?$/.exec(loc.value.trim());
      if (!parts || Number(parts[1]) < 1 || Number(parts[1]) > view.state.doc.lines) {
        message.value = 'Introduce una línea entre 1 y ' + numeric.format(view.state.doc.lines) + '.';
        return;
      }
      closePopover();
      jump(Number(parts[1]), Number(parts[2] ?? 1));
    };
    loc.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); submit(); } });
    go.addEventListener('click', submit);
    box.append(loc, message, go);
    loc.focus(); loc.select();
  }
  function menuItem(box: HTMLElement, name: string, callback: () => void, glyph?: string) {
    const item = button(name, glyph, name);
    item.classList.add('uvcode-menu-item');
    item.addEventListener('click', () => { closePopover(); callback(); });
    box.append(item);
    return item;
  }
  function textMenu(anchor: HTMLElement) {
    const box = popover(anchor, 'Utilidades de texto');
    const apply = (transform: (lines: string[]) => string[]) => {
      const text = content();
      const last = text.endsWith('\n');
      const lines = (last ? text.slice(0, -1) : text).split('\n');
      replaceText(transform(lines).join('\n') + (last ? '\n' : ''), 'input.transform');
      showSource();
      view.focus();
    };
    menuItem(box, 'Ordenar líneas A→Z', () => apply(lines => lines.sort(collator.compare)));
    menuItem(box, 'Ordenar líneas Z→A', () => apply(lines => lines.sort((a, b) => collator.compare(b, a))));
    menuItem(box, 'Eliminar líneas duplicadas', () => apply(lines => [...new Set(lines)]));
    menuItem(box, 'Recortar espacios al final', () => apply(lines => lines.map(line => line.replace(/[ \t]+$/, ''))));
    menuItem(box, 'Convertir a MAYÚSCULAS', () => apply(lines => lines.map(line => line.toLocaleUpperCase('es'))));
    menuItem(box, 'Convertir a minúsculas', () => apply(lines => lines.map(line => line.toLocaleLowerCase('es'))));
    box.querySelector<HTMLButtonElement>('.uvcode-menu-item')?.focus();
  }
  function fileMenu(anchor: HTMLElement) {
    const box = popover(anchor, 'Archivo');
    menuItem(box, 'Guardar como…', () => { void save(true); }, 'save');
    menuItem(box, 'Imprimir…', print, 'print');
    const enc = select('Codificación', encoderLabels);
    const eol = select('Fin de línea', ['LF', 'CRLF', 'CR']);
    enc.value = encodingLabel(currentFormat); eol.value = currentFormat.eol;
    const label = element('label', 'menu-field', 'Codificación');
    label.append(enc);
    const endings = element('label', 'menu-field', 'Fin de línea');
    endings.append(eol);
    box.append(label, endings);
    const update = () => {
      currentFormat = { encoding: enc.value.replace(/ con BOM$/, '') as Encoding,
        bom: enc.value.endsWith(' con BOM'), eol: eol.value as Eol };
      host.setDirty(dirty()); validateNow();
    };
    enc.addEventListener('change', update); eol.addEventListener('change', update);
    box.querySelector<HTMLButtonElement>('.uvcode-menu-item')?.focus();
  }

  async function save(as: boolean) {
    if (disposed || saving) return false;
    saving = true; saveButton.disabled = true;
    try {
      const target = as ? await host.pickSavePath(basename(path)) : path;
      if (!target || disposed) return false;
      const snapshot = view.state.doc, format = { ...currentFormat };
      const unchanged = snapshot.eq(clean) && equalFormat(format, savedFormat);
      const bytes = unchanged ? originalBytes : writeText(snapshot.toString(), format);
      const newPath = await host.saveFile(bytes, target);
      if (disposed) return true;
      path = newPath; clean = snapshot; savedFormat = format; originalBytes = bytes;
      remember(path, state); host.setDirty(dirty());
      host.notify('Archivo guardado.', 'success');
      return true;
    } catch (error) {
      if (!disposed) host.notify(error instanceof Error && error.message.startsWith('El texto contiene')
        ? error.message : 'No se pudo guardar el archivo.', 'error');
      return false;
    } finally { saving = false; if (!disposed) saveButton.disabled = false; }
  }
  function clearPrint() {
    clearTimeout(printTimer);
    printed?.remove(); printed = undefined;
  }
  function print() {
    clearPrint();
    const article = element('article', 'print');
    article.append(element('h1', 'print-title', basename(path)), element('pre', 'print-source', content()));
    document.body.append(article); printed = article;
    window.print();
    if (printed) printTimer = setTimeout(clearPrint, 60_000);
  }
  window.addEventListener('afterprint', clearPrint, { signal });

  let drag: number | undefined;
  const moveDivider = (value: number) => {
    splitRatio = Math.max(20, Math.min(80, value));
    body.style.setProperty('--uvcode-split', splitRatio + '%');
    divider.setAttribute('aria-valuenow', String(Math.round(splitRatio)));
    view.requestMeasure();
  };
  divider.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    drag = event.pointerId;
    divider.setPointerCapture(drag);
    divider.focus();
    event.preventDefault();
  }, { signal });
  divider.addEventListener('pointermove', event => {
    if (event.pointerId === drag) {
      const box = body.getBoundingClientRect();
      moveDivider((event.clientX - box.left) * 100 / box.width);
    }
  }, { signal });
  divider.addEventListener('lostpointercapture', () => { drag = undefined; }, { signal });
  divider.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    moveDivider(splitRatio + (event.key === 'ArrowLeft' ? -5 : 5));
  }, { signal });
  root.addEventListener('pointerdown', event => {
    if (pop && !pop.contains(event.target as Node) && !popAnchor?.contains(event.target as Node)) closePopover();
  }, { signal });
  root.addEventListener('wheel', event => {
    if (!event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    zoom(event.deltaY > 0 ? -10 : 10);
  }, { signal, passive: false });
  root.addEventListener('keydown', event => {
    if (event.isComposing) return;
    const key = event.key.toLowerCase();
    if (key === 'escape' && pop) { event.preventDefault(); closePopover(true); return; }
    if (key === 'escape' && !search.pane.hidden) { event.preventDefault(); search.hide(); return; }
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const editField = (event.target as HTMLElement).matches('input,textarea,select');
    let action: (() => void) | undefined;
    if (key === 's') action = () => { void save(event.shiftKey); };
    else if (key === 'f') action = () => search.show();
    else if (key === 'h') action = () => search.show(true);
    else if (key === 'g') action = () => goto();
    else if (key === 'p' && !event.shiftKey) action = print;
    else if (key === '0') action = () => zoom(0);
    else if (key === '+' || key === '=') action = () => zoom(10);
    else if (key === '-') action = () => zoom(-10);
    else if (key === 'z' || key === 'y') {
      event.stopPropagation();
      if (event.defaultPrevented || editField) return;
      action = () => { showSource(); if (key === 'y' || event.shiftKey) redo(view); else undo(view); };
    }
    if (action) { event.preventDefault(); event.stopPropagation(); action(); }
  }, { signal });

  renderTools();
  root.style.setProperty('--uvcode-zoom', String(state.zoom / 100));
  mode(state.viewMode, false);
  await validateNow();
  if (!codePane.hidden) view.focus();

  return {
    save: () => save(false),
    saveAs: () => save(true),
    onCommand(command: string) {
      if (disposed) return;
      switch (command) {
        case 'find': search.show(); break;
        case 'goto': goto(); break;
        case 'zoom-in': zoom(10); break;
        case 'zoom-out': zoom(-10); break;
        case 'zoom-reset': zoom(0); break;
        case 'print': print(); break;
        case 'undo': showSource(); undo(view); break;
        case 'redo': showSource(); redo(view); break;
      }
    },
    onThemeChange(next: Theme) {
      if (disposed) return;
      theme = next;
      root.dataset.theme = theme;
      edit.setTheme(theme);
      preview.update(preview.pane.hidden ? '' : content(), language === 'svg', theme, !preview.pane.hidden);
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      remember(path, state);
      lifetime.abort();
      clearTimeout(updateTimer); clearPrint(); closePopover();
      search.destroy(); tree.destroy(); preview.destroy(); view.destroy(); root.remove();
    },
  };
}

export default createPlugin;
