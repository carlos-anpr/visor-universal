import type { PluginHostContext as ShellHostContext, PluginInstance } from '../../../ui/src/types.js';
import { button, el, field, group, select } from './dom.js';
import { dragCrop, startingCrop, type Corner, type CropDrag } from './crop.js';
import {
  clamp, decode, encode, extensionOf, extensions, fileName, ImageDocument, makeCanvas,
  maxSide, mimeTypes, paint, pathKey, type Annotation, type DrawingTool, type ExportMime,
  type Extension, type Point, type Rect,
} from './pixels.js';

interface PluginHostContext extends ShellHostContext {
  listSiblingFiles?(extensions: string[]): Promise<string[]>;
  copyImage?(pngBytes: Uint8Array, options?: { fileName?: string; sourcePath?: string }): Promise<void>;
}
type Tool = DrawingTool | 'pan' | 'crop';
type Gesture =
  | { kind: 'pan'; start: Point; offset: Point }
  | { kind: 'crop'; drag: CropDrag }
  | { kind: 'drawing'; annotation: Annotation };
type Transform = 'left' | 'right' | 'horizontal' | 'vertical';

const backgrounds = { checker: 'Ajedrezado', dark: 'Oscuro', light: 'Claro' };
const colors = { rojo: '#e83848', amarillo: '#ffd43a', verde: '#15a166', azul: '#367cf5', blanco: '#ffffff', negro: '#151923' };
const toolLabels = { pan: 'Desplazar', pen: 'Lápiz', arrow: 'Flecha', rectangle: 'Rectángulo', text: 'Texto' } as const;

export function createPlugin(container: HTMLElement, host: PluginHostContext): PluginInstance {
  const events = new AbortController();
  const root = el('div', 'viewer');
  root.dataset.theme = host.theme;
  const toolbar = el('div', 'toolbar');
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Controles de imagen');
  const previous = button('Anterior', 'left');
  const next = button('Siguiente', 'right');
  const counter = el('span', 'counter');
  const navigation = group(previous, counter, next);
  const zoomOut = button('Alejar', 'minus');
  const zoomIn = button('Acercar', 'plus');
  const zoomLabel = el('output', 'zoom');
  const fit = button('Ajustar', 'fit', true);
  const actual = button('1:1');
  actual.title = 'Tamaño real (100 %)';
  const background = select('Fondo', backgrounds);
  const thumbnails = button('Miniaturas', 'strip');
  const edit = button('Editar', 'pen', true);
  const copy = button('Copiar imagen', 'copy');
  const actions = group(background, thumbnails, copy, edit);
  actions.classList.add('uvimg-actions');
  toolbar.append(navigation, group(zoomOut, zoomLabel, zoomIn, fit, actual), actions);

  const editbar = el('div', 'editbar');
  editbar.setAttribute('role', 'group');
  editbar.setAttribute('aria-label', 'Edición de imagen');
  const left = button('Rotar 90° a la izquierda', 'rotateLeft');
  const right = button('Rotar 90° a la derecha', 'rotateRight');
  const flipX = button('Voltear horizontal', 'flipX');
  const flipY = button('Voltear vertical', 'flipY');
  const cropButton = button('Recortar', 'crop', true);
  const resizeButton = button('Redimensionar', 'resize');
  const undo = button('Deshacer', 'undo');
  const redo = button('Rehacer', 'redo');
  const closeEdit = button('Cerrar edición', 'close');
  closeEdit.title = 'Cerrar edición (Esc)';

  const tools = {
    pan: button(toolLabels.pan), pen: button(toolLabels.pen, 'pen'),
    arrow: button(toolLabels.arrow, 'arrow'), rectangle: button(toolLabels.rectangle, 'rectangle'),
    text: button(toolLabels.text, 'text'),
  };
  const drawingOptions = el('div', 'options');
  const palette = group();
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Color de anotación');
  const swatches = Object.entries(colors).map(([name, value]) => {
    const swatch = button(name);
    swatch.classList.add('uvimg-swatch');
    swatch.style.setProperty('--uvimg-swatch', value);
    swatch.textContent = '';
    palette.append(swatch);
    return { swatch, value };
  });
  const weight = select('Grosor', { 2: '2 px', 4: '4 px', 8: '8 px', 16: '16 px', 32: '32 px' });
  weight.value = '4';
  const fill = el('input', 'check');
  fill.type = 'checkbox';
  const fillField = field('Relleno sólido', fill);
  drawingOptions.append(palette, field('Grosor', weight), fillField);
  editbar.append(group(left, right, flipX, flipY, cropButton, resizeButton),
    group(...Object.values(tools)), drawingOptions, group(undo, redo, closeEdit));

  const stage = el('div', 'stage');
  stage.tabIndex = 0;
  stage.setAttribute('aria-label', 'Escenario de imagen');
  stage.dataset.background = background.value;
  const surface = el('div', 'surface');
  const content = el('div', 'content');
  const preview = el('canvas', 'preview');
  preview.setAttribute('aria-hidden', 'true');
  preview.hidden = true;
  const cropOutline = el('div', 'crop');
  const cropHandles = ['nw', 'ne', 'sw', 'se'].map(corner => {
    const node = el('span', 'handle');
    node.dataset.corner = corner;
    return node;
  });
  cropOutline.append(...cropHandles);
  cropOutline.hidden = true;
  const message = el('div', 'message', 'Cargando imagen…');
  message.setAttribute('role', 'status');
  surface.append(content, preview, cropOutline);
  stage.append(surface, message);

  const panel = el('form', 'panel');
  const cropPanel = group();
  const ratios = select('Proporción de recorte', { free: 'Libre', '1': '1:1', '1.7777777777777777': '16:9', '1.3333333333333333': '4:3' });
  const applyCrop = button('Aplicar recorte');
  applyCrop.classList.add('uvimg-primary');
  cropPanel.append(field('Proporción', ratios), applyCrop, button('Cancelar recorte'));

  const resizePanel = group();
  const widthInput = el('input', 'input uvimg-number');
  const heightInput = el('input', 'input uvimg-number');
  for (const input of [widthInput, heightInput]) {
    input.type = 'number';
    input.min = '1';
    input.max = String(maxSide);
    input.required = true;
  }
  const lock = el('input', 'check');
  lock.type = 'checkbox';
  lock.checked = true;
  const presets = [
    { control: button('50 %'), width: 0 },
    ...[1920, 1280, 800].map(width => ({ control: button(width + ' px'), width })),
  ];
  const applyResize = button('Aplicar tamaño');
  applyResize.classList.add('uvimg-primary');
  resizePanel.append(field('Ancho (px)', widthInput), field('Alto (px)', heightInput),
    field('Mantener proporción', lock), ...presets.map(({ control }) => control), applyResize, button('Cancelar tamaño'));

  const textPanel = group();
  const textInput = el('textarea', 'input uvimg-text');
  textInput.rows = 2;
  textInput.maxLength = 1000;
  const applyText = button('Añadir texto');
  applyText.classList.add('uvimg-primary');
  textPanel.append(field('Texto de la anotación', textInput), applyText, button('Cancelar texto'));
  const panels = { crop: cropPanel, resize: resizePanel, text: textPanel };
  panel.append(...Object.values(panels));
  const strip = el('div', 'strip');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Imágenes de la carpeta');
  strip.hidden = true;
  root.append(toolbar, editbar, panel, stage, strip);
  container.append(root);

  let documentImage: ImageDocument | undefined;
  let siblings: string[] = [];
  let siblingIndex = -1;
  let stripOpen = false;
  let thumbnailObserver: IntersectionObserver | undefined;
  const thumbnailUrls = new Set<string>();
  let thumbnailGeneration = 0;
  let editing = false;
  let activePanel: keyof typeof panels | undefined;
  let tool: Tool = 'pan';
  let color: string = colors.rojo;
  let cropped: Rect | undefined;
  let textPoint: Point | undefined;
  let gesture: Gesture | undefined;
  let pointer: number | undefined;
  let fitting = true;
  let scale = 1;
  let offset = { x: 0, y: 0 };
  let busy = false;
  let copying = false;
  let destroyed = false;
  let printFrame: HTMLIFrameElement | undefined;
  let printUrl: string | undefined;
  let printTimer = 0;

  const on = <K extends keyof HTMLElementEventMap>(
    node: HTMLElement, type: K, handler: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) => node.addEventListener(type, handler, { ...options, signal: events.signal });
  const click = (node: HTMLElement, handler: () => void) => on(node, 'click', handler);
  const pressed = (node: HTMLElement, value: boolean) => node.setAttribute('aria-pressed', String(value));
  const fitScale = () => documentImage ? Math.min(
    1, Math.max(1, stage.clientWidth - 44) / documentImage.width,
    Math.max(1, stage.clientHeight - 44) / documentImage.height,
  ) : 1;

  function status() {
    const image = documentImage;
    if (!image) return;
    const position = siblingIndex >= 0 && siblings.length > 1 ? ` · ${siblingIndex + 1} de ${siblings.length} en carpeta` : '';
    const format = extensionOf(image.path).replace(/^JPG$/i, 'JPEG').toUpperCase();
    const size = image.size < 1024 ? `${image.size} B` :
      `${(image.size / 1024).toLocaleString('es', { maximumFractionDigits: 1 })} KB`;
    host.setStatus({
      left: `${image.width} × ${image.height} px · ${format} · ${size}${position}`,
      center: fitting ? 'Ajustar' : `${Math.round(scale * 100)} %`,
      right: `${fileName(image.path)} · ${editing ? 'Edición' : 'Lectura'}`,
    });
  }

  function controls() {
    const ready = Boolean(documentImage) && !busy;
    previous.disabled = !ready || siblingIndex <= 0;
    next.disabled = !ready || siblingIndex < 0 || siblingIndex >= siblings.length - 1;
    navigation.hidden = siblings.length < 2;
    counter.textContent = `${siblingIndex + 1} / ${siblings.length}`;
    thumbnails.disabled = !ready || siblings.length < 2;
    edit.disabled = copy.disabled = fit.disabled = actual.disabled = !ready;
    zoomOut.disabled = !ready || scale <= 0.1;
    zoomIn.disabled = !ready || scale >= 8;
    undo.disabled = !ready || !documentImage?.canUndo;
    redo.disabled = !ready || !documentImage?.canRedo;
    root.setAttribute('aria-busy', String(busy));
    pressed(fit, fitting);
    pressed(actual, !fitting && scale === 1);
    pressed(edit, editing);
    pressed(thumbnails, stripOpen);
    pressed(cropButton, activePanel === 'crop');
    pressed(resizeButton, activePanel === 'resize');
    for (const name of Object.keys(tools) as Array<keyof typeof tools>) pressed(tools[name], tool === name);
    for (const { swatch, value } of swatches) pressed(swatch, color === value);
    drawingOptions.hidden = tool === 'pan' || tool === 'crop';
    fillField.hidden = tool !== 'rectangle';
    editbar.hidden = !editing;
    editbar.inert = busy;
    panel.hidden = !activePanel;
    panel.inert = busy;
    for (const name of Object.keys(panels) as Array<keyof typeof panels>) panels[name].hidden = activePanel !== name;
    stage.dataset.tool = tool;
  }

  function layout() {
    const image = documentImage;
    surface.hidden = !image;
    if (!image) return;
    if (fitting) {
      scale = fitScale();
      offset = { x: 0, y: 0 };
    }
    const width = image.width * scale;
    const height = image.height * scale;
    const limitX = Math.max(0, (width - stage.clientWidth) / 2);
    const limitY = Math.max(0, (height - stage.clientHeight) / 2);
    offset.x = clamp(offset.x, -limitX, limitX);
    offset.y = clamp(offset.y, -limitY, limitY);
    stage.dataset.pannable = String(Boolean(limitX || limitY));
    surface.style.width = width + 'px';
    surface.style.height = height + 'px';
    surface.style.transform = `translate3d(${offset.x - width / 2}px,${offset.y - height / 2}px,0)`;
    zoomLabel.value = `${Math.round(scale * 100)} %`;
  }

  function zoom(target: number | 'fit', anchor?: Point) {
    if (!documentImage || busy || gesture) return;
    const nextScale = target === 'fit' ? fitScale() : clamp(target, 0.1, 8);
    fitting = target === 'fit';
    if (anchor) {
      const x = anchor.x - stage.clientWidth / 2;
      const y = anchor.y - stage.clientHeight / 2;
      const ratio = nextScale / scale;
      offset = { x: x - (x - offset.x) * ratio, y: y - (y - offset.y) * ratio };
    }
    scale = nextScale;
    layout();
    controls();
    status();
  }

  function showCrop() {
    const image = documentImage;
    const box = cropped;
    cropOutline.hidden = !box;
    if (!image || !box) return;
    cropOutline.style.left = `${box.x / image.width * 100}%`;
    cropOutline.style.top = `${box.y / image.height * 100}%`;
    cropOutline.style.width = `${box.width / image.width * 100}%`;
    cropOutline.style.height = `${box.height / image.height * 100}%`;
  }

  function render() {
    const image = documentImage;
    if (image && content.firstChild !== image.source) {
      if (image.source instanceof HTMLImageElement) image.source.alt = fileName(image.path);
      else {
        image.source.setAttribute('role', 'img');
        image.source.setAttribute('aria-label', fileName(image.path));
      }
      content.replaceChildren(image.source);
    }
    layout();
    showCrop();
    controls();
    status();
  }

  function setBusy(value: boolean) {
    busy = value;
    controls();
  }

  function clearStrip() {
    thumbnailGeneration++;
    thumbnailObserver?.disconnect();
    for (const url of thumbnailUrls) URL.revokeObjectURL(url);
    thumbnailUrls.clear();
    strip.replaceChildren();
  }

  function renderStrip() {
    clearStrip();
    strip.hidden = !stripOpen || siblings.length < 2;
    if (strip.hidden) return;
    const generation = thumbnailGeneration;
    const paths = new Map<HTMLElement, string>();
    const observer = thumbnailObserver = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !(target instanceof HTMLElement)) continue;
        observer.unobserve(target);
        const path = paths.get(target)!;
        void host.readFile(path).then(bytes => {
          if (destroyed || generation !== thumbnailGeneration) return;
          const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {
            type: mimeTypes[extensionOf(path) as Extension],
          }));
          thumbnailUrls.add(url);
          const thumb = el('img', 'thumb-media');
          thumb.alt = '';
          thumb.decoding = 'async';
          thumb.src = url;
          thumb.addEventListener('error', () => thumb.remove(), { once: true });
          target.prepend(thumb);
        }).catch(() => { /* The filename remains available if a preview cannot load. */ });
      }
    }, { root: strip });
    siblings.forEach((path, index) => {
      const tile = button(fileName(path));
      tile.classList.add('uvimg-thumb');
      tile.setAttribute('aria-current', String(index === siblingIndex));
      tile.addEventListener('click', () => void openImage(path));
      paths.set(tile, path);
      strip.append(tile);
      observer.observe(tile);
    });
    revealThumbnail();
  }

  function revealThumbnail() {
    const tile = strip.children[siblingIndex];
    if (!(tile instanceof HTMLElement) || strip.hidden) return;
    const stripBounds = strip.getBoundingClientRect();
    const bounds = tile.getBoundingClientRect();
    if (bounds.left < stripBounds.left) strip.scrollLeft += bounds.left - stripBounds.left - 10;
    if (bounds.right > stripBounds.right) strip.scrollLeft += bounds.right - stripBounds.right + 10;
  }

  function updateSiblingIndex() {
    const key = documentImage ? pathKey(documentImage.path) : '';
    siblingIndex = siblings.findIndex(path => pathKey(path) === key);
    Array.from(strip.children).forEach((tile, index) => tile.setAttribute('aria-current', String(index === siblingIndex)));
    revealThumbnail();
  }

  async function loadSiblings() {
    try {
      const paths = await host.listSiblingFiles?.(extensions);
      if (destroyed || !paths) return;
      const unique = new Map(paths.map(path => [pathKey(path), path]));
      siblings = [...unique.values()];
      updateSiblingIndex();
      renderStrip();
      render();
    } catch { /* Older hosts can still open and edit a single image. */ }
  }

  async function openImage(path: string, initial = false) {
    if (!path || busy || destroyed || (documentImage && pathKey(path) === pathKey(documentImage.path))) return;
    if (documentImage?.dirty && !window.confirm('Hay cambios sin guardar. ¿Descartarlos y cambiar de imagen?')) return;
    finishGesture();
    setBusy(true);
    try {
      const bytes = await host.readFile(path);
      if (destroyed) return;
      const ext = extensionOf(path);
      const decoded = await decode(bytes, ext);
      if (destroyed) {
        URL.revokeObjectURL(decoded.url);
        return;
      }
      documentImage?.destroy();
      documentImage = new ImageDocument(path, ext, bytes, bytes.byteLength, decoded.image, decoded.url);
      fitting = true;
      editing = false;
      setTool('pan');
      background.value = ['png', 'webp', 'gif', 'ico', 'avif'].includes(ext) ? 'checker' : 'dark';
      stage.dataset.background = background.value;
      message.hidden = true;
      host.setDirty(false);
      updateSiblingIndex();
      render();
      if (initial) void loadSiblings();
    } catch {
      if (destroyed) return;
      const error = 'No se pudo abrir la imagen «' + fileName(path) + '».';
      if (!documentImage) {
        message.textContent = error;
        host.setStatus({ left: '', center: '', right: fileName(path) });
      }
      host.notify(error, 'error');
    } finally {
      if (!destroyed) setBusy(false);
    }
  }

  function navigate(step: number) {
    if (siblingIndex >= 0) void openImage(siblings[siblingIndex + step] ?? '');
  }

  function setTool(selected: Tool) {
    finishGesture();
    activePanel = undefined;
    cropped = undefined;
    textPoint = undefined;
    tool = selected;
    render();
  }

  function toggleEdit(value: boolean) {
    if (!documentImage || busy) return;
    editing = value;
    setTool('pan');
    (value ? stage : edit).focus({ preventScroll: true });
  }

  function updateAfterEdit() {
    host.setDirty(Boolean(documentImage?.dirty));
    render();
  }

  function mutate(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
    if (busy || !documentImage) return false;
    try {
      const { canvas, context } = makeCanvas(width, height);
      draw(context);
      documentImage.commit(canvas);
      updateAfterEdit();
      return true;
    } catch (error) {
      host.notify(error instanceof Error ? error.message : 'No se pudo editar la imagen.', 'error');
      return false;
    }
  }

  function transform(kind: Transform) {
    const image = documentImage;
    if (!image || busy) return;
    setTool('pan');
    const rotate = kind === 'left' || kind === 'right';
    const width = rotate ? image.height : image.width;
    const height = rotate ? image.width : image.height;
    mutate(width, height, context => {
      context.translate(width / 2, height / 2);
      if (rotate) context.rotate(kind === 'left' ? -Math.PI / 2 : Math.PI / 2);
      else context.scale(kind === 'horizontal' ? -1 : 1, kind === 'vertical' ? -1 : 1);
      context.drawImage(image.source, -image.width / 2, -image.height / 2);
    });
  }

  function history(step: 'undo' | 'redo') {
    if (!documentImage || busy) return;
    setTool('pan');
    documentImage[step]();
    updateAfterEdit();
  }

  function startCrop() {
    if (!documentImage) return;
    if (activePanel === 'crop') return setTool('pan');
    setTool('crop');
    activePanel = 'crop';
    ratios.value = 'free';
    resetCrop();
    controls();
  }

  function resetCrop() {
    if (!documentImage) return;
    cropped = startingCrop(documentImage.width, documentImage.height, Number(ratios.value) || 0);
    showCrop();
  }

  function commitCrop() {
    const image = documentImage;
    if (!cropped || !image) return;
    const x = Math.min(image.width - 1, Math.round(cropped.x));
    const y = Math.min(image.height - 1, Math.round(cropped.y));
    const width = clamp(Math.round(cropped.x + cropped.width) - x, 1, image.width - x);
    const height = clamp(Math.round(cropped.y + cropped.height) - y, 1, image.height - y);
    if (mutate(width, height, ctx => ctx.drawImage(image.source, x, y, width, height, 0, 0, width, height))) {
      setTool('pan');
      stage.focus({ preventScroll: true });
    }
  }

  function startResize() {
    if (!documentImage) return;
    if (activePanel === 'resize') return setTool('pan');
    setTool('pan');
    activePanel = 'resize';
    lock.checked = true;
    widthInput.value = String(documentImage.width);
    heightInput.value = String(documentImage.height);
    controls();
    widthInput.focus({ preventScroll: true });
    widthInput.select();
  }

  function syncSize(from: HTMLInputElement, to: HTMLInputElement, ratio: number) {
    if (lock.checked && Number.isFinite(from.valueAsNumber)) {
      to.value = String(Math.max(1, Math.round(from.valueAsNumber * ratio)));
    }
  }

  function commitResize() {
    const image = documentImage;
    if (!image || !panel.reportValidity()) return;
    const width = widthInput.valueAsNumber;
    const height = heightInput.valueAsNumber;
    if (width === image.width && height === image.height ||
      mutate(width, height, ctx => ctx.drawImage(image.source, 0, 0, width, height))) {
      setTool('pan');
      stage.focus({ preventScroll: true });
    }
  }

  function toImagePoint(event: PointerEvent): Point {
    const box = surface.getBoundingClientRect();
    const image = documentImage!;
    return {
      x: clamp((event.clientX - box.left) / scale, 0, image.width),
      y: clamp((event.clientY - box.top) / scale, 0, image.height),
    };
  }

  function drawPreview(item: Annotation) {
    if (preview.hidden) {
      const bounds = surface.getBoundingClientRect();
      preview.width = clamp(Math.ceil(bounds.width), 1, 2048);
      preview.height = clamp(Math.ceil(bounds.height), 1, 2048);
      preview.hidden = false;
    }
    const ctx = preview.getContext('2d');
    if (!ctx || !documentImage) return;
    ctx.resetTransform();
    ctx.clearRect(0, 0, preview.width, preview.height);
    ctx.scale(preview.width / documentImage.width, preview.height / documentImage.height);
    paint(ctx, item);
  }

  function annotation(kind: DrawingTool, point: Point): Annotation {
    return { tool: kind, from: point, to: point, stroke: [], color, weight: Number(weight.value), fill: fill.checked, text: '' };
  }

  function commitAnnotation(item: Annotation) {
    const image = documentImage;
    return image && mutate(image.width, image.height, ctx => {
      ctx.drawImage(image.source, 0, 0);
      paint(ctx, item);
    });
  }

  function commitText() {
    if (!textPoint || !textInput.value.trim()) return;
    const item = annotation('text', textPoint);
    item.text = textInput.value;
    if (commitAnnotation(item)) {
      setTool('text');
      stage.focus({ preventScroll: true });
    }
  }

  function startPointer(event: PointerEvent) {
    if (event.button !== 0 || busy || !documentImage || pointer !== undefined) return;
    const target = event.target as HTMLElement;
    const inImage = surface.contains(target);
    if (!inImage && tool !== 'pan') return;
    const point = toImagePoint(event);
    stage.focus({ preventScroll: true });
    event.preventDefault();
    if (tool === 'text') {
      textPoint = point;
      activePanel = 'text';
      textInput.value = '';
      controls();
      textInput.focus({ preventScroll: true });
      return;
    }
    if (tool === 'crop') {
      if (!cropped || !cropOutline.contains(target)) return;
      const handle = (target.dataset.corner as Corner | undefined) ?? 'move';
      gesture = { kind: 'crop', drag: { original: { ...cropped }, start: point, handle } };
    } else if (tool === 'pan') {
      if (stage.dataset.pannable !== 'true') return;
      gesture = { kind: 'pan', start: { x: event.clientX, y: event.clientY }, offset: { ...offset } };
    } else {
      gesture = { kind: 'drawing', annotation: annotation(tool, point) };
    }
    pointer = event.pointerId;
    stage.setPointerCapture(pointer);
    stage.dataset.dragging = 'true';
  }

  function movePointer(event: PointerEvent) {
    if (!documentImage || pointer !== event.pointerId || !gesture) return;
    if (gesture.kind === 'pan') {
      offset.x = gesture.offset.x + event.clientX - gesture.start.x;
      offset.y = gesture.offset.y + event.clientY - gesture.start.y;
      layout();
    } else if (gesture.kind === 'crop') {
      cropped = dragCrop(gesture.drag, toImagePoint(event), documentImage.width,
        documentImage.height, Number(ratios.value) || 0);
      showCrop();
    } else {
      const item = gesture.annotation;
      item.to = toImagePoint(event);
      if (item.tool === 'pen') {
        const last = item.stroke[item.stroke.length - 1] ?? item.from;
        if (Math.hypot(last.x - item.to.x, last.y - item.to.y) >= 0.4) item.stroke.push(item.to);
      }
      drawPreview(item);
    }
  }

  function finishGesture() {
    const captured = pointer;
    pointer = undefined;
    gesture = undefined;
    preview.hidden = true;
    delete stage.dataset.dragging;
    if (captured !== undefined && stage.hasPointerCapture(captured)) stage.releasePointerCapture(captured);
  }

  function endPointer(event: PointerEvent, commit: boolean) {
    if (event.pointerId !== pointer) return;
    const item = gesture?.kind === 'drawing' ? gesture.annotation : undefined;
    if (commit && gesture?.kind !== 'pan') movePointer(event);
    if (!commit && gesture?.kind === 'crop') cropped = gesture.drag.original;
    finishGesture();
    showCrop();
    if (commit && item && (item.tool === 'pen' ||
      (item.tool === 'arrow' && Math.hypot(item.to.x - item.from.x, item.to.y - item.from.y) >= 1) ||
      (item.tool === 'rectangle' && Math.abs(item.to.x - item.from.x) >= 1 && Math.abs(item.to.y - item.from.y) >= 1))) {
      commitAnnotation(item);
    }
  }

  function exportType(ext: string): ExportMime {
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    return ext === 'webp' ? 'image/webp' : 'image/png';
  }

  async function save(asCopy: boolean): Promise<boolean> {
    const image = documentImage;
    if (!image || busy || destroyed) return false;
    finishGesture();
    setBusy(true);
    try {
      const ext = extensionOf(image.path);
      const type = exportType(ext);
      const conversion = mimeTypes[ext as Extension] !== type;
      let target = image.path;
      if (asCopy || conversion) {
        const outputExt = conversion ? 'png' : ext;
        const defaultName = conversion ? fileName(image.path).replace(/\.[^.]+$/, '.png') : fileName(image.path);
        const chosen = await host.pickSavePath(defaultName, [{ name: 'Imagen ' + outputExt.toUpperCase(), extensions: [outputExt] }]);
        if (!chosen || destroyed) return false;
        const chosenExt = extensionOf(chosen);
        if (mimeTypes[chosenExt as Extension] !== type) {
          host.notify('Usa la extensión .' + outputExt + ' para este formato de guardado.', 'warning');
          return false;
        }
        target = chosen;
      }
      const bytes = !image.frame.canvas && mimeTypes[image.originalExtension as Extension] === type
        ? image.bytes : new Uint8Array(await (await encode(image.rasterize(type), type)).arrayBuffer());
      if (destroyed) return false;
      const destination = await host.saveFile(bytes, target);
      if (destroyed) return true;
      const moved = pathKey(image.path) !== pathKey(destination);
      image.path = destination;
      image.size = bytes.byteLength;
      image.markSaved();
      updateAfterEdit();
      if (moved) {
        const directory = (path: string) => pathKey(path).replace(/[^/]+$/, '');
        if (directory(host.filePath) === directory(destination)) await loadSiblings();
        else {
          siblings = [];
          updateSiblingIndex();
          renderStrip();
          render();
        }
      }
      host.notify('Imagen guardada.', 'success');
      return true;
    } catch {
      if (!destroyed) host.notify('No se pudo guardar la imagen.', 'error');
      return false;
    } finally {
      if (!destroyed) setBusy(false);
    }
  }

  async function copyImage() {
    const image = documentImage;
    if (!image || busy || copying || destroyed) return;
    copying = true;
    const originalPng = image.originalExtension === 'png' && !image.frame.canvas ? image.bytes : undefined;
    const encodePng = () => originalPng
      ? Promise.resolve(new Blob([new Uint8Array(originalPng)], { type: 'image/png' }))
      : encode(image.rasterize(), 'image/png');
    try {
      if (host.copyImage) {
        try {
          const options = { fileName: fileName(image.path), sourcePath: image.dirty ? undefined : image.path };
          const bytes = originalPng ?? new Uint8Array(await (await encodePng()).arrayBuffer());
          if (destroyed) return;
          await host.copyImage(bytes, options);
          if (!destroyed) host.notify('Imagen copiada (pega con Ctrl+V en apps o carpetas)', 'success');
          return;
        } catch {
          // Host sin portapapeles (Linux): se intenta el camino del navegador.
        }
      }
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error();
      const blob = encodePng();
      void blob.catch(() => undefined);
      // Keep the clipboard call inside the user activation.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      if (!destroyed) host.notify('Imagen copiada', 'success');
    } catch {
      if (!destroyed) host.notify('El portapapeles no está disponible. Puedes guardar la imagen con Ctrl+Mayús+S.', 'warning');
    } finally {
      copying = false;
    }
  }

  function cleanupPrint() {
    clearTimeout(printTimer);
    printFrame?.remove();
    if (printUrl) URL.revokeObjectURL(printUrl);
    printFrame = undefined;
    printUrl = undefined;
  }

  async function print() {
    if (!documentImage || busy || printFrame) return;
    setBusy(true);
    try {
      const blob = await encode(documentImage.rasterize(), 'image/png');
      if (destroyed) return;
      printUrl = URL.createObjectURL(blob);
      const frame = printFrame = el('iframe', 'print-frame');
      frame.title = 'Impresión de imagen';
      await new Promise<void>(resolve => {
        const done = () => {
          events.signal.removeEventListener('abort', done);
          resolve();
        };
        frame.addEventListener('load', done, { once: true });
        events.signal.addEventListener('abort', done, { once: true });
        frame.srcdoc = '<!doctype html><html lang="es"><meta charset="utf-8"><title>Imprimir imagen</title><style>@page { margin: 8mm }</style><body></body></html>';
        root.append(frame);
        printTimer = window.setTimeout(done, 3000);
      });
      clearTimeout(printTimer);
      if (destroyed || frame !== printFrame) return;
      const page = frame.contentWindow;
      const doc = frame.contentDocument;
      if (!page || !doc) throw new Error();
      const image = doc.createElement('img');
      doc.body.style.setProperty('margin', '0');
      doc.body.style.setProperty('height', '92vh');
      doc.body.style.setProperty('display', 'grid');
      doc.body.style.setProperty('place-items', 'center');
      image.style.setProperty('max-width', '100%');
      image.style.setProperty('max-height', '92vh');
      image.src = printUrl;
      doc.body.append(image);
      await image.decode();
      if (destroyed || frame !== printFrame) return;
      page.addEventListener('afterprint', cleanupPrint, { once: true });
      printTimer = window.setTimeout(cleanupPrint, 300000);
      page.focus();
      page.print();
    } catch {
      cleanupPrint();
      if (!destroyed) host.notify('No se pudo preparar la impresión.', 'error');
    } finally {
      if (!destroyed) setBusy(false);
    }
  }

  const onCommand: NonNullable<PluginInstance['onCommand']> = command => {
    if (destroyed || busy) return;
    if (command === 'zoom-in') zoom(scale * 1.25);
    if (command === 'zoom-out') zoom(scale / 1.25);
    if (command === 'zoom-reset') zoom('fit');
    if (command === 'undo' || command === 'redo') history(command);
    if (command === 'print') void print();
  };

  click(previous, () => navigate(-1));
  click(next, () => navigate(1));
  click(zoomOut, () => zoom(scale / 1.25));
  click(zoomIn, () => zoom(scale * 1.25));
  click(fit, () => zoom('fit'));
  click(actual, () => zoom(1));
  click(thumbnails, () => {
    stripOpen = !stripOpen;
    renderStrip();
    controls();
  });
  click(edit, () => toggleEdit(!editing));
  click(closeEdit, () => toggleEdit(false));
  click(copy, () => void copyImage());
  click(left, () => transform('left'));
  click(right, () => transform('right'));
  click(flipX, () => transform('horizontal'));
  click(flipY, () => transform('vertical'));
  click(undo, () => history('undo'));
  click(redo, () => history('redo'));
  click(cropButton, startCrop);
  click(resizeButton, startResize);
  click(applyCrop, commitCrop);
  click(applyResize, commitResize);
  click(applyText, commitText);
  for (const area of Object.values(panels)) click(area.lastElementChild as HTMLElement, () => {
    setTool(tool === 'text' ? 'text' : 'pan');
    stage.focus({ preventScroll: true });
  });
  for (const name of Object.keys(tools) as Array<keyof typeof tools>) click(tools[name], () => {
    setTool(name);
    stage.focus({ preventScroll: true });
  });
  for (const { swatch, value } of swatches) click(swatch, () => {
    color = value;
    controls();
  });
  on(background, 'change', () => { stage.dataset.background = background.value; });
  on(ratios, 'change', resetCrop);
  on(widthInput, 'input', () => {
    if (documentImage) syncSize(widthInput, heightInput, documentImage.height / documentImage.width);
  });
  on(heightInput, 'input', () => {
    if (documentImage) syncSize(heightInput, widthInput, documentImage.width / documentImage.height);
  });
  on(lock, 'change', () => {
    if (documentImage) syncSize(widthInput, heightInput, documentImage.height / documentImage.width);
  });
  for (const preset of presets) click(preset.control, () => {
    if (!documentImage) return;
    const width = preset.width || Math.max(1, Math.round(documentImage.width / 2));
    widthInput.value = String(width);
    heightInput.value = String(Math.max(1, Math.round(width * documentImage.height / documentImage.width)));
  });
  on(panel, 'submit', event => event.preventDefault());
  on(resizePanel, 'keydown', event => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.type === 'number') {
      event.preventDefault();
      commitResize();
    }
  });
  on(textInput, 'keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      commitText();
    }
  });
  on(stage, 'wheel', event => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    const bounds = stage.getBoundingClientRect();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1);
    zoom(scale * Math.exp(clamp(-delta * 0.002, -0.5, 0.5)),
      { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  }, { passive: false });
  on(stage, 'pointerdown', startPointer);
  on(stage, 'pointermove', movePointer);
  on(stage, 'pointerup', event => endPointer(event, true));
  on(stage, 'pointercancel', event => endPointer(event, false));
  on(stage, 'lostpointercapture', event => endPointer(event, false));

  // The host handles global save, print and history shortcuts. Keep native undo
  // inside the plugin's own text and numeric fields.
  on(root, 'keydown', event => {
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase()) &&
      (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) {
      event.stopPropagation();
    }
  });

  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || busy || !root.getClientRects().length ||
      document.querySelector('.uv-modal-backdrop') || event.altKey) return;
    const fieldFocused = event.target instanceof HTMLElement &&
      event.target.closest('input, textarea, select, [contenteditable], [role="menu"]');
    if (event.ctrlKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'c' &&
      !fieldFocused && documentImage) {
      event.preventDefault();
      if (!event.repeat) void copyImage();
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape' && editing) {
      event.preventDefault();
      // Close the contextual bar consistently, including while a tool is open.
      toggleEdit(false);
      return;
    }
    if (fieldFocused) return;
    if (event.key === 'ArrowLeft' && !previous.disabled) {
      event.preventDefault();
      navigate(-1);
    }
    if (event.key === 'ArrowRight' && !next.disabled) {
      event.preventDefault();
      navigate(1);
    }
  }, { signal: events.signal });

  const resizeObserver = new ResizeObserver(() => {
    layout();
    controls();
    status();
  });
  resizeObserver.observe(stage);
  render();
  void openImage(host.filePath, true);

  return {
    save: () => save(false),
    saveAs: () => save(true),
    onCommand,
    onThemeChange: theme => { root.dataset.theme = theme; },
    destroy() {
      destroyed = true;
      finishGesture();
      events.abort();
      resizeObserver.disconnect();
      clearStrip();
      cleanupPrint();
      documentImage?.destroy();
      root.remove();
    },
  };
}

export default createPlugin;
