import type { PluginInstance } from '../../../ui/src/types.js';
import type { Book, PluginHostContext, TocEntry } from './types.js';
import { BlobUrlRegistry } from './urls.js';
import { isComic, loadBook } from './book.js';
import type { ComicBook } from './cbz.js';
import { searchChapters } from './search.js';
import type { SearchMatch } from './search.js';
import { escapeHtml, safeId } from './html.js';

const openExternal = (url: string) => {
  const invoke = (window as { __TAURI__?: { core?: { invoke?: (command: string, args?: unknown) => Promise<unknown> } } })
    .__TAURI__?.core?.invoke;
  if (invoke) void invoke('open_external_url', { url }).catch(() => window.open(url, '_blank', 'noopener,noreferrer'));
  else window.open(url, '_blank', 'noopener,noreferrer');
};

/* ------------------------------------------------------------------ */
/* Preferencias y posición de lectura                                  */
/* ------------------------------------------------------------------ */

type ReaderTheme = 'auto' | 'light' | 'sepia' | 'dark';
type ReaderFont = 'serif' | 'sans' | 'mono';
type ReaderWidth = 'narrow' | 'normal' | 'wide';
type ComicFit = 'width' | 'height' | 'original';
type ReaderLineHeight = 'compact' | 'comfortable' | 'wide';
type ReaderAlign = 'left' | 'justify';
type ReadingMode = 'paged' | 'continuous';

interface Settings {
  fontSize: number;
  font: ReaderFont;
  width: ReaderWidth;
  theme: ReaderTheme;
  fit: ComicFit;
  comicZoom: number;
  tocOpen: boolean;
  lineHeight: ReaderLineHeight;
  align: ReaderAlign;
  readingMode: ReadingMode;
}

interface Bookmark {
  id: string;
  chapter: number;
  scroll: number;
  title: string;
  snippet: string;
  created: number;
}

interface SavedPosition {
  chapter: number;
  scroll: number;
  progress: number;
  updated: number;
}

const SETTINGS_KEY = 'uv-epub:settings';
const POSITION_PREFIX = 'uv-epub:pos:';
const BOOKMARKS_PREFIX = 'uv-epub:bm:';
/** Velocidad media de lectura para el tiempo restante estimado. */
const WORDS_PER_MINUTE = 230;
const SECONDS_PER_COMIC_PAGE = 20;
const FONT_MIN = 70;
const FONT_MAX = 200;
const FONT_STEP = 10;
const ZOOM_MIN = 50;
const ZOOM_MAX = 300;

const DEFAULT_SETTINGS: Settings = {
  fontSize: 100,
  font: 'serif',
  width: 'normal',
  theme: 'auto',
  fit: 'width',
  comicZoom: 100,
  tocOpen: true,
  lineHeight: 'comfortable',
  align: 'justify',
  readingMode: 'paged'
};

function readJson<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Partial<T>) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Almacenamiento no disponible: la lectura sigue funcionando.
  }
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function loadSettings(): Settings {
  const raw = readJson<Settings>(SETTINGS_KEY) ?? {};
  return {
    fontSize: clamp(Number(raw.fontSize) || DEFAULT_SETTINGS.fontSize, FONT_MIN, FONT_MAX),
    font: pick(raw.font, ['serif', 'sans', 'mono'] as const, DEFAULT_SETTINGS.font),
    width: pick(raw.width, ['narrow', 'normal', 'wide'] as const, DEFAULT_SETTINGS.width),
    theme: pick(raw.theme, ['auto', 'light', 'sepia', 'dark'] as const, DEFAULT_SETTINGS.theme),
    fit: pick(raw.fit, ['width', 'height', 'original'] as const, DEFAULT_SETTINGS.fit),
    comicZoom: clamp(Number(raw.comicZoom) || DEFAULT_SETTINGS.comicZoom, ZOOM_MIN, ZOOM_MAX),
    tocOpen: typeof raw.tocOpen === 'boolean' ? raw.tocOpen : DEFAULT_SETTINGS.tocOpen,
    lineHeight: pick(raw.lineHeight, ['compact', 'comfortable', 'wide'] as const, DEFAULT_SETTINGS.lineHeight),
    align: pick(raw.align, ['left', 'justify'] as const, DEFAULT_SETTINGS.align),
    readingMode: pick(raw.readingMode, ['paged', 'continuous'] as const, DEFAULT_SETTINGS.readingMode)
  };
}

/* ------------------------------------------------------------------ */
/* Utilidades DOM                                                      */
/* ------------------------------------------------------------------ */

type Props = Record<string, string | number | boolean | undefined>;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  children: Array<Node | string> = []
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === false) {
      continue;
    }
    if (name === 'text') {
      element.textContent = String(value);
    } else if (name === 'className') {
      element.className = String(value);
    } else {
      element.setAttribute(name, value === true ? '' : String(value));
    }
  }
  for (const child of children) {
    element.append(child);
  }
  return element;
}

const ICONS = {
  toc: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h9" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>',
  prev: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  search: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="m12.5 12.5 4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  print: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 7V3.5h8V7M6 14H4.5A1.5 1.5 0 0 1 3 12.5v-4A1.5 1.5 0 0 1 4.5 7h11A1.5 1.5 0 0 1 17 8.5v4a1.5 1.5 0 0 1-1.5 1.5H14M6 11.5h8v5H6z" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9m0-9-9 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  up: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 12.5 10 7.5l5 5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  down: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 7.5 10 12.5l5-5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bookmark: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3.5h8a1 1 0 0 1 1 1v12l-5-3.2-5 3.2v-12a1 1 0 0 1 1-1z" stroke="currentColor" stroke-width="1.5" fill="var(--ue-bm-fill, none)" stroke-linejoin="round"/></svg>',
  focus: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevron: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 5 12.5 10l-5 5" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

function iconButton(icon: keyof typeof ICONS, label: string, extra: Props = {}): HTMLButtonElement {
  const button = h('button', { type: 'button', className: 'uv-epub-btn uv-epub-icon-btn', title: label, 'aria-label': label, ...extra });
  button.innerHTML = ICONS[icon];
  return button;
}

function textButton(text: string, label: string, extra: Props = {}): HTMLButtonElement {
  return h('button', { type: 'button', className: 'uv-epub-btn', title: label, 'aria-label': label, text, ...extra });
}

function selectControl<T extends string>(
  label: string,
  options: Array<[T, string]>,
  value: T,
  onChange: (value: T) => void
): HTMLSelectElement {
  const select = h('select', { className: 'uv-epub-select', title: label, 'aria-label': label });
  for (const [optionValue, optionLabel] of options) {
    select.append(h('option', { value: optionValue, text: optionLabel }));
  }
  select.value = value;
  select.addEventListener('change', () => onChange(select.value as T));
  return select;
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

function formatDuration(minutes: number): string {
  if (minutes < 1) {
    return 'menos de 1 min';
  }
  const rounded = Math.round(minutes);
  if (rounded < 60) {
    return `${rounded} min`;
  }
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

const FORMAT_LABEL: Record<Book['format'], string> = { epub: 'EPUB', fb2: 'FB2', cbz: 'CBZ' };

/* ------------------------------------------------------------------ */
/* Plugin                                                              */
/* ------------------------------------------------------------------ */

export function createPlugin(container: HTMLElement, host: PluginHostContext): PluginInstance {
  const urls = new BlobUrlRegistry();
  const settings = loadSettings();
  const positionKey = POSITION_PREFIX + host.filePath;
  let hostTheme = host.theme;
  let destroyed = false;
  let book: Book | ComicBook | null = null;
  let current = -1;
  let weights: number[] = [];
  let totalWeight = 1;
  let saveTimer = 0;
  let searchTimer = 0;
  let printFrame: HTMLIFrameElement | null = null;
  let printTimer = 0;
  let matches: SearchMatch[] = [];
  let matchIndex = -1;
  let lastQuery = '';
  let words: number[] = [];
  let focusMode = false;
  /** Modo continuo: una sección por capítulo/página, en orden. */
  let sections: HTMLElement[] = [];
  let pageObserver: IntersectionObserver | null = null;
  /** Mientras dura un scroll programático no se recalcula el capítulo activo. */
  let scrollLockUntil = 0;
  const pageAspect = new Map<number, number>();
  const bookmarksKey = BOOKMARKS_PREFIX + host.filePath;
  let bookmarks: Bookmark[] = loadBookmarks();
  const cleanups: Array<() => void> = [];

  const listen = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement | Document | Window,
    type: K | string,
    handler: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions
  ) => {
    target.addEventListener(type, handler as EventListener, options);
    cleanups.push(() => target.removeEventListener(type, handler as EventListener, options));
  };

  /* ---------------- Estructura ---------------- */

  const root = h('div', { className: 'uv-epub', tabindex: -1 });
  const toolbar = h('div', { className: 'uv-epub-toolbar', role: 'toolbar', 'aria-label': 'Lectura' });
  const tocButton = iconButton('toc', 'Mostrar u ocultar el índice', { 'aria-pressed': settings.tocOpen });
  const prevButton = iconButton('prev', 'Capítulo anterior (←)');
  const nextButton = iconButton('next', 'Capítulo siguiente (→)');
  const positionLabel = h('span', { className: 'uv-epub-position', 'aria-live': 'polite' });
  const fontDown = textButton('A−', 'Reducir texto (Ctrl+−)', { className: 'uv-epub-btn uv-epub-font-down' });
  const fontReset = textButton('100 %', 'Restablecer tamaño (Ctrl+0)', { className: 'uv-epub-btn uv-epub-font-reset' });
  const fontUp = textButton('A+', 'Aumentar texto (Ctrl++)', { className: 'uv-epub-btn uv-epub-font-up' });
  const fontSelect = selectControl<ReaderFont>(
    'Tipografía',
    [['serif', 'Serif'], ['sans', 'Sans'], ['mono', 'Mono']],
    settings.font,
    (value) => updateSettings({ font: value })
  );
  const widthSelect = selectControl<ReaderWidth>(
    'Ancho de lectura',
    [['narrow', 'Estrecho'], ['normal', 'Normal'], ['wide', 'Amplio']],
    settings.width,
    (value) => updateSettings({ width: value })
  );
  const lineSelect = selectControl<ReaderLineHeight>(
    'Interlineado',
    [['compact', 'Interlineado compacto'], ['comfortable', 'Interlineado cómodo'], ['wide', 'Interlineado amplio']],
    settings.lineHeight,
    (value) => updateSettings({ lineHeight: value })
  );
  const alignSelect = selectControl<ReaderAlign>(
    'Alineación del texto',
    [['justify', 'Justificado'], ['left', 'Izquierda']],
    settings.align,
    (value) => updateSettings({ align: value })
  );
  const fitSelect = selectControl<ComicFit>(
    'Ajuste de página',
    [['width', 'Ajustar ancho'], ['height', 'Ajustar alto'], ['original', 'Tamaño original']],
    settings.fit,
    (value) => updateSettings({ fit: value })
  );
  const themeGroup = h('div', { className: 'uv-epub-segmented', role: 'radiogroup', 'aria-label': 'Tema de lectura' });
  const themeButtons = (
    [['auto', 'Auto'], ['light', 'Claro'], ['sepia', 'Sepia'], ['dark', 'Oscuro']] as Array<[ReaderTheme, string]>
  ).map(([value, label]) => {
    const button = h('button', {
      type: 'button',
      className: `uv-epub-seg uv-epub-theme-${value}`,
      role: 'radio',
      'data-theme-value': value,
      title: value === 'auto' ? 'Automático: sigue el tema de la aplicación' : `Tema ${label.toLowerCase()}`,
      text: label
    });
    button.addEventListener('click', () => updateSettings({ theme: value }));
    themeGroup.append(button);
    return button;
  });
  const modeGroup = h('div', { className: 'uv-epub-segmented uv-epub-mode', role: 'radiogroup', 'aria-label': 'Modo de lectura' });
  const modeButtons = (
    [['paged', 'Capítulos'], ['continuous', 'Continuo']] as Array<[ReadingMode, string]>
  ).map(([value, label]) => {
    const button = h('button', {
      type: 'button',
      className: `uv-epub-seg uv-epub-mode-${value}`,
      role: 'radio',
      'data-mode-value': value,
      title: value === 'paged' ? 'Leer un capítulo cada vez' : 'Scroll continuo por todo el libro',
      text: label
    });
    button.addEventListener('click', () => setReadingMode(value));
    modeGroup.append(button);
    return button;
  });
  const searchButton = iconButton('search', 'Buscar en el libro (Ctrl+F)');
  const printButton = iconButton('print', 'Imprimir el capítulo actual');
  const bookmarkButton = iconButton('bookmark', 'Añadir marcador aquí (B)', { 'aria-pressed': 'false', className: 'uv-epub-btn uv-epub-icon-btn uv-epub-bookmark-btn' });
  const focusButton = iconButton('focus', 'Modo sin distracciones (F)', { 'aria-pressed': 'false', className: 'uv-epub-btn uv-epub-icon-btn uv-epub-focus-btn' });
  const focusExit = textButton('Salir del modo lectura', 'Salir del modo sin distracciones (F o Esc)', { className: 'uv-epub-btn uv-epub-focus-exit' });

  const textControls = h('div', { className: 'uv-epub-group uv-epub-text-controls' }, [
    fontDown,
    fontReset,
    fontUp,
    fontSelect,
    widthSelect,
    lineSelect,
    alignSelect
  ]);
  const comicControls = h('div', { className: 'uv-epub-group uv-epub-comic-controls' }, [fitSelect]);
  toolbar.append(
    h('div', { className: 'uv-epub-group' }, [tocButton]),
    h('div', { className: 'uv-epub-group uv-epub-nav' }, [prevButton, positionLabel, nextButton]),
    h('div', { className: 'uv-epub-group' }, [modeGroup]),
    textControls,
    comicControls,
    h('div', { className: 'uv-epub-group' }, [themeGroup]),
    h('div', { className: 'uv-epub-group uv-epub-end' }, [bookmarkButton, searchButton, focusButton, printButton])
  );

  const searchBar = h('div', { className: 'uv-epub-searchbar', role: 'search', hidden: true });
  const searchInput = h('input', {
    type: 'search',
    className: 'uv-epub-search-input',
    placeholder: 'Buscar en todo el libro…',
    'aria-label': 'Buscar en todo el libro',
    spellcheck: 'false',
    autocomplete: 'off'
  });
  const searchCount = h('span', { className: 'uv-epub-search-count', 'aria-live': 'polite' });
  const searchPrev = iconButton('up', 'Resultado anterior (Mayús+Intro)');
  const searchNext = iconButton('down', 'Resultado siguiente (Intro)');
  const searchClose = iconButton('close', 'Cerrar búsqueda (Esc)');
  const searchSnippet = h('div', { className: 'uv-epub-search-snippet' });
  searchBar.append(
    h('div', { className: 'uv-epub-search-row' }, [searchInput, searchCount, searchPrev, searchNext, searchClose]),
    searchSnippet
  );

  const sidebar = h('aside', { className: 'uv-epub-sidebar', 'aria-label': 'Índice del libro' });
  const metaBox = h('div', { className: 'uv-epub-meta' });
  const tocNav = h('nav', { className: 'uv-epub-toc', 'aria-label': 'Índice de capítulos' });
  const bookmarksBox = h('section', { className: 'uv-epub-bookmarks', 'aria-label': 'Marcadores' });
  sidebar.append(metaBox, tocNav, bookmarksBox);

  const scroller = h('div', { className: 'uv-epub-scroller', tabindex: 0 });
  const page = h('article', { className: 'uv-epub-page' });
  const content = h('div', { className: 'uv-epub-content' });
  const pageFooter = h('div', { className: 'uv-epub-page-footer' });
  const footerPrev = textButton('← Anterior', 'Capítulo anterior', { className: 'uv-epub-btn uv-epub-footer-btn' });
  const footerNext = textButton('Siguiente →', 'Capítulo siguiente', { className: 'uv-epub-btn uv-epub-footer-btn' });
  pageFooter.append(footerPrev, footerNext);
  page.append(content, pageFooter);
  scroller.append(page);

  const main = h('div', { className: 'uv-epub-main' }, [sidebar, scroller]);

  const progress = h('div', { className: 'uv-epub-progress' });
  const progressTrack = h('div', {
    className: 'uv-epub-progress-track',
    role: 'slider',
    tabindex: 0,
    'aria-label': 'Progreso del libro',
    'aria-valuemin': 0,
    'aria-valuemax': 100
  });
  const progressFill = h('div', { className: 'uv-epub-progress-fill' });
  progressTrack.append(progressFill);
  const progressLabel = h('span', { className: 'uv-epub-progress-label' });
  progress.append(progressTrack, progressLabel);

  const bookStyle = h('style', { className: 'uv-epub-book-css' });
  const overlay = h('div', { className: 'uv-epub-overlay', role: 'status' }, [
    h('div', { className: 'uv-epub-spinner', 'aria-hidden': 'true' }),
    h('p', { text: 'Abriendo libro…' })
  ]);

  root.append(bookStyle, toolbar, searchBar, main, progress, focusExit, overlay);
  container.replaceChildren(root);

  applySettings();

  /* ---------------- Ajustes ---------------- */

  function effectiveTheme(): 'light' | 'sepia' | 'dark' {
    return settings.theme === 'auto' ? hostTheme : settings.theme;
  }

  function applySettings(): void {
    root.dataset.uiTheme = hostTheme;
    root.dataset.readerTheme = effectiveTheme();
    root.dataset.font = settings.font;
    root.dataset.width = settings.width;
    root.dataset.fit = settings.fit;
    root.dataset.lineHeight = settings.lineHeight;
    root.dataset.align = settings.align;
    root.dataset.mode = settings.readingMode;
    root.classList.toggle('uv-epub-toc-open', settings.tocOpen);
    root.style.setProperty('--uv-epub-font-scale', String(settings.fontSize / 100));
    root.style.setProperty('--uv-epub-zoom', String(settings.comicZoom / 100));
    tocButton.setAttribute('aria-pressed', String(settings.tocOpen));
    const comic = book?.format === 'cbz';
    const scale = comic ? settings.comicZoom : settings.fontSize;
    fontReset.textContent = `${scale} %`;
    fontDown.disabled = scale <= (comic ? ZOOM_MIN : FONT_MIN);
    fontUp.disabled = scale >= (comic ? ZOOM_MAX : FONT_MAX);
    fontSelect.value = settings.font;
    widthSelect.value = settings.width;
    lineSelect.value = settings.lineHeight;
    alignSelect.value = settings.align;
    fitSelect.value = settings.fit;
    const comicBook = book?.format === 'cbz';
    for (const button of modeButtons) {
      const active = button.dataset.modeValue === settings.readingMode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-checked', String(active));
      if (button.dataset.modeValue === 'paged') {
        button.textContent = comicBook ? 'Páginas' : 'Capítulos';
        button.title = comicBook ? 'Ver una página cada vez' : 'Leer un capítulo cada vez';
      }
    }
    for (const button of themeButtons) {
      const active = button.dataset.themeValue === settings.theme;
      button.classList.toggle('active', active);
      button.setAttribute('aria-checked', String(active));
    }
  }

  function updateSettings(patch: Partial<Settings>): void {
    const scrollBefore = scrollFraction();
    Object.assign(settings, patch);
    writeJson(SETTINGS_KEY, settings);
    applySettings();
    const layoutKeys: Array<keyof Settings> = ['fontSize', 'font', 'width', 'fit', 'comicZoom', 'lineHeight', 'align'];
    if (layoutKeys.some((key) => key in patch)) {
      // Mantiene el punto de lectura al cambiar el tamaño del texto.
      requestAnimationFrame(() => setScrollFraction(scrollBefore));
    }
    if (matches.length > 0 && matchIndex >= 0) {
      requestAnimationFrame(() => highlightMatches(false));
    }
  }

  function changeScale(direction: -1 | 0 | 1): void {
    if (book?.format === 'cbz') {
      const next = direction === 0 ? 100 : clamp(settings.comicZoom + direction * 25, ZOOM_MIN, ZOOM_MAX);
      updateSettings({ comicZoom: next });
    } else {
      const next = direction === 0 ? 100 : clamp(settings.fontSize + direction * FONT_STEP, FONT_MIN, FONT_MAX);
      updateSettings({ fontSize: next });
    }
  }

  /* ---------------- Carga ---------------- */

  void (async () => {
    try {
      const bytes = await host.readFile();
      if (destroyed) {
        return;
      }
      // Cede un fotograma para pintar el indicador antes del parseo síncrono.
      await new Promise((resolve) => setTimeout(resolve, 16));
      if (destroyed) {
        return;
      }
      book = loadBook(bytes, { fileName: host.fileName, urls });
      if (destroyed) {
        urls.revokeAll();
        return;
      }
      setupBook(book);
    } catch (error) {
      if (destroyed) {
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      overlay.replaceChildren(
        h('div', { className: 'uv-epub-error' }, [
          h('strong', { text: 'No se pudo abrir el libro' }),
          h('p', { text: message })
        ])
      );
      host.setStatus({ left: 'Error al abrir el libro', center: host.fileName, right: '' });
      host.notify(`No se pudo abrir ${host.fileName}: ${message}`, 'error');
    }
  })();

  function setupBook(loaded: Book): void {
    root.dataset.format = loaded.format;
    const comic = loaded.format === 'cbz';
    textControls.hidden = comic;
    comicControls.hidden = !comic;
    searchButton.disabled = comic;
    searchButton.title = comic ? 'Los cómics no contienen texto para buscar' : 'Buscar en el libro (Ctrl+F)';
    prevButton.title = comic ? 'Página anterior (←)' : 'Capítulo anterior (←)';
    nextButton.title = comic ? 'Página siguiente (→)' : 'Capítulo siguiente (→)';
    prevButton.setAttribute('aria-label', prevButton.title);
    nextButton.setAttribute('aria-label', nextButton.title);
    footerPrev.textContent = comic ? '← Página anterior' : '← Anterior';
    footerNext.textContent = comic ? 'Página siguiente →' : 'Siguiente →';
    bookStyle.textContent = loaded.css;

    weights = loaded.chapters.map((chapter) => (comic ? 1 : Math.max(200, chapter.text.length)));
    words = loaded.chapters.map((chapter) => countWords(chapter.text));
    bookmarkButton.title = comic ? 'Añadir marcador en esta página (B)' : 'Añadir marcador aquí (B)';
    totalWeight = weights.reduce((sum, value) => sum + value, 0) || 1;

    renderMeta(loaded);
    renderToc(loaded.toc);
    bookmarks = bookmarks.filter((bookmark) => bookmark.chapter < loaded.chapters.length);
    renderBookmarks();
    applySettings();
    overlay.remove();

    const saved = readJson<SavedPosition>(positionKey);
    const chapter = clamp(Math.trunc(Number(saved?.chapter) || 0), 0, loaded.chapters.length - 1);
    const scroll = clamp(Number(saved?.scroll) || 0, 0, 1);
    if (settings.readingMode === 'continuous') {
      renderContinuous();
    }
    showChapter(chapter, { scroll });
    if (saved && (chapter > 0 || scroll > 0)) {
      host.notify(`Continuando donde lo dejaste (${Math.round(progressPercent())} %)`, 'info');
    }
    scroller.focus({ preventScroll: true });
  }

  function renderMeta(loaded: Book): void {
    metaBox.replaceChildren();
    if (loaded.coverUrl) {
      metaBox.append(h('img', { className: 'uv-epub-cover', src: loaded.coverUrl, alt: `Portada de ${loaded.title}` }));
    }
    const info = h('div', { className: 'uv-epub-meta-info' }, [h('h2', { className: 'uv-epub-meta-title', text: loaded.title })]);
    if (loaded.author) {
      info.append(h('p', { className: 'uv-epub-meta-author', text: loaded.author }));
    }
    const facts = [
      FORMAT_LABEL[loaded.format],
      loaded.format === 'cbz' ? `${loaded.chapters.length} páginas` : `${loaded.chapters.length} capítulos`,
      loaded.language?.toUpperCase(),
      loaded.publisher
    ].filter(Boolean);
    info.append(h('p', { className: 'uv-epub-meta-facts', text: facts.join(' · ') }));
    if (loaded.description) {
      info.append(h('p', { className: 'uv-epub-meta-desc', text: loaded.description, title: loaded.description }));
    }
    metaBox.append(info);
  }

  /* ---------------- Índice ---------------- */

  const tocItems: Array<{ entry: TocEntry; row: HTMLElement; parents: HTMLElement[] }> = [];

  function renderToc(entries: TocEntry[]): void {
    tocItems.length = 0;
    const build = (list: TocEntry[], parents: HTMLElement[], depth: number): HTMLUListElement => {
      const ul = h('ul', { className: 'uv-epub-toc-list', role: depth === 0 ? 'tree' : 'group' });
      for (const entry of list) {
        const li = h('li', { className: 'uv-epub-toc-item', role: 'treeitem' });
        const row = h('div', { className: 'uv-epub-toc-row' });
        row.style.setProperty('--depth', String(depth));
        const link = h('button', {
          type: 'button',
          className: 'uv-epub-toc-link',
          'data-chapter': entry.chapter,
          'data-fragment': entry.fragment,
          title: entry.title,
          text: entry.title
        });
        if (entry.children.length > 0) {
          const toggle = h('button', {
            type: 'button',
            className: 'uv-epub-toc-toggle',
            'aria-label': `Desplegar ${entry.title}`,
            'aria-expanded': 'false'
          });
          toggle.innerHTML = ICONS.chevron;
          toggle.addEventListener('click', () => setExpanded(li, toggle.getAttribute('aria-expanded') !== 'true'));
          row.append(toggle);
          li.setAttribute('aria-expanded', 'false');
        } else {
          row.append(h('span', { className: 'uv-epub-toc-spacer' }));
        }
        row.append(link);
        li.append(row);
        tocItems.push({ entry, row, parents });
        if (entry.children.length > 0) {
          li.append(build(entry.children, [...parents, li], depth + 1));
        }
        ul.append(li);
      }
      return ul;
    };
    tocNav.replaceChildren(build(entries, [], 0));
  }

  function setExpanded(li: HTMLElement, expanded: boolean): void {
    li.setAttribute('aria-expanded', String(expanded));
    li.classList.toggle('expanded', expanded);
    const toggle = li.querySelector<HTMLElement>(':scope > .uv-epub-toc-row > .uv-epub-toc-toggle');
    toggle?.setAttribute('aria-expanded', String(expanded));
  }

  function updateTocCurrent(): void {
    let best: (typeof tocItems)[number] | undefined;
    for (const item of tocItems) {
      item.row.classList.remove('current');
      item.row.querySelector('.uv-epub-toc-link')?.removeAttribute('aria-current');
      if (item.entry.chapter === current && !item.entry.group) {
        if (!best || (best.entry.fragment && !item.entry.fragment)) {
          best = item;
        }
      }
    }
    best ??= [...tocItems].reverse().find((item) => item.entry.chapter <= current);
    if (!best) {
      return;
    }
    best.row.classList.add('current');
    best.row.querySelector('.uv-epub-toc-link')?.setAttribute('aria-current', 'true');
    for (const parent of best.parents) {
      setExpanded(parent, true);
    }
    const navRect = tocNav.getBoundingClientRect();
    const rowRect = best.row.getBoundingClientRect();
    if (rowRect.top < navRect.top || rowRect.bottom > navRect.bottom) {
      tocNav.scrollTop += rowRect.top - navRect.top - navRect.height / 3;
    }
  }

  /* ---------------- Capítulos ---------------- */

  interface ShowOptions {
    scroll?: number | 'top' | 'bottom';
    fragment?: string;
    /** Desplazamiento suave (acciones del usuario en modo continuo). */
    smooth?: boolean;
  }

  const isContinuous = () => settings.readingMode === 'continuous' && sections.length > 0;

  /** Elemento que contiene el texto del capítulo (sin el separador del modo continuo). */
  function chapterRoot(index: number): HTMLElement {
    if (!isContinuous()) {
      return content;
    }
    const section = sections[index];
    return section?.querySelector<HTMLElement>('.uv-epub-chapter-body') ?? section ?? content;
  }

  function sectionTop(index: number): number {
    const section = sections[index];
    if (!section) {
      return 0;
    }
    return section.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  }

  /**
   * Línea de progreso del modo continuo: recorre el documento entero de forma
   * proporcional al scroll (arriba del todo = 0, abajo del todo = final), así
   * también los capítulos más cortos que la pantalla avanzan de 0 a 100 %.
   */
  function progressLine(): number {
    const max = scroller.scrollHeight - scroller.clientHeight;
    return max > 0 ? scroller.scrollTop + scroller.clientHeight * (scroller.scrollTop / max) : 0;
  }

  /** scrollTop que sitúa la línea de progreso en la fracción `fraction` de la sección. */
  function yForFraction(index: number, fraction: number): number {
    const max = scroller.scrollHeight - scroller.clientHeight;
    const line = sectionTop(index) + fraction * (sections[index]?.offsetHeight ?? 0);
    return max > 0 ? (line * max) / scroller.scrollHeight : 0;
  }

  const atBottom = () => scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 2;

  function scrollToY(top: number, smooth: boolean): void {
    const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const target = clamp(top, 0, max);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    scrollLockUntil = performance.now() + (smooth && !reduced ? 1500 : 250);
    scroller.scrollTo({ top: target, behavior: smooth && !reduced ? 'smooth' : 'auto' });
  }

  /** Capítulo/página bajo la «línea de lectura» (25 % superior de la vista). */
  function detectCurrent(): void {
    if (!book || !isContinuous() || performance.now() < scrollLockUntil) {
      return;
    }
    let found: number;
    if (atBottom() && scroller.scrollTop > 0) {
      found = sections.length - 1;
    } else {
      const line = scroller.scrollTop + scroller.clientHeight * 0.25;
      let low = 0;
      let high = sections.length - 1;
      found = 0;
      while (low <= high) {
        const mid = (low + high) >> 1;
        if (sectionTop(mid) <= line) {
          found = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
    }
    if (found !== current) {
      current = found;
      updateTocCurrent();
    }
  }

  function showContinuous(target: number, options: ShowOptions): void {
    current = target;
    const position = options.scroll ?? 'top';
    // El primer capítulo empieza en lo alto del todo (incluye el margen superior de la página).
    let top = target === 0 ? 0 : sectionTop(target);
    if (options.fragment) {
      const anchor = chapterRoot(target).querySelector<HTMLElement>(`#${CSS.escape(safeId(options.fragment))}`);
      if (anchor) {
        top = anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 12;
      }
    } else if (position === 'bottom') {
      top = yForFraction(target, 1);
    } else if (typeof position === 'number' && position > 0) {
      top = yForFraction(target, position);
    }
    scrollToY(top, options.smooth === true);
    updateTocCurrent();
    if (typeof position === 'number') {
      restoreAfterImages(position);
    }
    updateChrome();
    saveSoon();
  }

  function showChapter(index: number, options: ShowOptions = {}): void {
    if (!book || destroyed) {
      return;
    }
    const target = clamp(index, 0, book.chapters.length - 1);
    if (isContinuous()) {
      if (target !== current) {
        saveSoon.flush();
      }
      showContinuous(target, options);
      return;
    }
    if (target !== current) {
      saveSoon.flush();
      current = target;
      renderChapter();
    }
    const position = options.scroll ?? 'top';
    if (options.fragment) {
      const anchor = content.querySelector<HTMLElement>(`#${CSS.escape(safeId(options.fragment))}`);
      if (anchor) {
        scroller.scrollTop += anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
      } else {
        scroller.scrollTop = 0;
      }
    } else if (position === 'top') {
      scroller.scrollTop = 0;
    } else if (position === 'bottom') {
      scroller.scrollTop = scroller.scrollHeight;
    } else {
      setScrollFraction(position);
      restoreAfterImages(position);
    }
    updateChrome();
    saveSoon();
  }

  function renderChapter(): void {
    if (!book) {
      return;
    }
    const chapter = book.chapters[current]!;
    clearHighlights();
    if (chapter.kind === 'image' && isComic(book)) {
      const url = book.pageUrl(current);
      content.replaceChildren(
        h('img', { className: 'uv-epub-comic-page', src: url, alt: chapter.title, draggable: 'false' })
      );
      // Precarga la página siguiente.
      const nextUrl = book.pageUrl(current + 1);
      if (nextUrl) {
        const preload = new Image();
        preload.src = nextUrl;
      }
    } else {
      // HTML ya saneado (lista blanca estricta) en el parseo.
      content.innerHTML = chapter.html;
    }
    content.setAttribute('lang', book.language ?? '');
    footerPrev.disabled = current <= 0;
    footerNext.disabled = current >= book.chapters.length - 1;
    updateTocCurrent();
  }

  /* ---------------- Modo continuo ---------------- */

  function teardownContinuous(): void {
    pageObserver?.disconnect();
    pageObserver = null;
    sections = [];
  }

  /** Renderiza todo el libro en un flujo vertical (cómics: páginas con carga diferida). */
  function renderContinuous(): void {
    if (!book) {
      return;
    }
    teardownContinuous();
    clearHighlights();
    const loaded = book;
    if (isComic(loaded)) {
      const fragment = document.createDocumentFragment();
      loaded.chapters.forEach((chapter, index) => {
        const slot = h('div', {
          className: 'uv-epub-chapter uv-epub-cbz-slot',
          'data-index': index,
          role: 'img',
          'aria-label': chapter.title
        });
        const aspect = pageAspect.get(index);
        if (aspect) {
          slot.style.setProperty('--ar', String(aspect));
        }
        const image = h('img', { className: 'uv-epub-cbz-image', alt: chapter.title, draggable: 'false', decoding: 'async' });
        image.addEventListener('load', () => {
          if (image.naturalWidth > 0 && image.naturalHeight > 0) {
            const ratio = image.naturalWidth / image.naturalHeight;
            pageAspect.set(index, ratio);
            slot.style.setProperty('--ar', String(ratio));
            slot.style.setProperty('--nw', `${image.naturalWidth}px`);
            slot.classList.add('loaded');
          }
        });
        slot.append(image);
        fragment.append(slot);
      });
      content.replaceChildren(fragment);
      sections = Array.from(content.querySelectorAll<HTMLElement>('.uv-epub-cbz-slot'));
      // Solo se mantienen decodificadas las páginas cercanas a la vista.
      pageObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const slot = entry.target as HTMLElement;
            const index = Number(slot.dataset.index);
            const image = slot.querySelector('img');
            if (!image) {
              continue;
            }
            if (entry.isIntersecting) {
              if (!image.getAttribute('src')) {
                const url = loaded.pageUrl(index);
                if (url) {
                  image.src = url;
                }
              }
            } else if (image.getAttribute('src')) {
              image.removeAttribute('src');
              slot.classList.remove('loaded');
              loaded.releasePage(index);
            }
          }
        },
        { root: scroller, rootMargin: '150% 0px' }
      );
      for (const section of sections) {
        pageObserver.observe(section);
      }
    } else {
      // HTML de cada capítulo ya saneado en el parseo; solo se añaden separadores.
      content.innerHTML = loaded.chapters
        .map((chapter, index) => {
          const separator =
            index > 0
              ? `<div class="uv-epub-chapter-sep" role="separator" aria-label="${escapeHtml(chapter.title)}"><span>${escapeHtml(chapter.title)}</span></div>`
              : '';
          return `<section class="uv-epub-chapter" data-index="${index}">${separator}<div class="uv-epub-chapter-body">${chapter.html}</div></section>`;
        })
        .join('');
      sections = Array.from(content.querySelectorAll<HTMLElement>(':scope > .uv-epub-chapter'));
    }
    content.setAttribute('lang', book.language ?? '');
  }

  function setReadingMode(mode: ReadingMode): void {
    if (mode === settings.readingMode) {
      return;
    }
    const chapter = current;
    const fraction = scrollFraction();
    saveSoon.flush();
    settings.readingMode = mode;
    writeJson(SETTINGS_KEY, settings);
    applySettings();
    if (!book || chapter < 0) {
      return;
    }
    if (mode === 'continuous') {
      renderContinuous();
    } else {
      teardownContinuous();
      renderChapter();
    }
    showChapter(chapter, { scroll: fraction });
    if (matches.length > 0 && matchIndex >= 0) {
      highlightMatches(false);
    }
    scroller.focus({ preventScroll: true });
  }

  function restoreAfterImages(fraction: number): void {
    const images = Array.from(chapterRoot(current).querySelectorAll('img')).filter((image) => !image.complete);
    if (images.length === 0 || fraction <= 0) {
      return;
    }
    const chapterAtStart = current;
    let userScrolled = false;
    const markScrolled = () => {
      userScrolled = true;
    };
    scroller.addEventListener('wheel', markScrolled, { once: true, passive: true });
    scroller.addEventListener('keydown', markScrolled, { once: true });
    void Promise.race([
      Promise.all(images.map((image) => image.decode().catch(() => undefined))),
      new Promise((resolve) => setTimeout(resolve, 2000))
    ]).then(() => {
      scroller.removeEventListener('wheel', markScrolled);
      scroller.removeEventListener('keydown', markScrolled);
      if (!destroyed && !userScrolled && current === chapterAtStart) {
        setScrollFraction(fraction);
        updateChrome();
      }
    });
  }

  /**
   * Fracción leída del capítulo actual (0–1). En modo continuo se mide dentro de
   * su sección, de modo que la posición guardada vale para ambos modos.
   */
  function scrollFraction(): number {
    if (isContinuous()) {
      if (atBottom() && current === sections.length - 1) {
        return 1;
      }
      const height = sections[current]?.offsetHeight ?? 0;
      return height > 0 ? clamp((progressLine() - sectionTop(current)) / height, 0, 1) : 0;
    }
    const max = scroller.scrollHeight - scroller.clientHeight;
    return max > 1 ? clamp(scroller.scrollTop / max, 0, 1) : 0;
  }

  function setScrollFraction(fraction: number): void {
    if (isContinuous()) {
      scrollToY(yForFraction(current, fraction), false);
      return;
    }
    const max = scroller.scrollHeight - scroller.clientHeight;
    scroller.scrollTop = max > 0 ? fraction * max : 0;
  }

  function progressPercent(): number {
    if (!book || current < 0) {
      return 0;
    }
    let before = 0;
    for (let index = 0; index < current; index += 1) {
      before += weights[index] ?? 0;
    }
    const isLast = current === book.chapters.length - 1;
    if (isContinuous() && isLast && atBottom()) {
      return 100;
    }
    const within = book.format === 'cbz' && !isContinuous() ? (isLast ? 1 : 0) : scrollFraction();
    return clamp(((before + (weights[current] ?? 0) * within) / totalWeight) * 100, 0, 100);
  }

  function updateChrome(): void {
    if (!book || current < 0) {
      return;
    }
    const chapter = book.chapters[current]!;
    const count = book.chapters.length;
    const comic = book.format === 'cbz';
    const percent = progressPercent();
    const rounded = Math.round(percent);
    positionLabel.textContent = comic ? `${current + 1} / ${count}` : `${current + 1} / ${count}`;
    positionLabel.title = chapter.title;
    prevButton.disabled = current <= 0;
    nextButton.disabled = current >= count - 1;
    progressFill.style.width = `${percent}%`;
    progressTrack.setAttribute('aria-valuenow', String(rounded));
    progressTrack.setAttribute('aria-valuetext', `${rounded} % · ${chapter.title}`);
    const remaining = remainingLabel();
    progressLabel.textContent = `${rounded} % · ${chapter.title}${remaining ? ` · ${remaining}` : ''}`;
    progressLabel.title = progressLabel.textContent;
    updateBookmarkButton();
    host.setStatus({
      left: `${FORMAT_LABEL[book.format]} · ${comic ? `página ${current + 1} de ${count}` : `capítulo ${current + 1} de ${count}`}`,
      center: chapter.title,
      right: `${rounded} % leído${remaining ? ` · ${remaining}` : ''}`
    });
  }

  /** Tiempo estimado para terminar el libro (≈230 palabras/min; 20 s por página de cómic). */
  function remainingLabel(): string {
    if (!book || current < 0) {
      return '';
    }
    let minutes: number;
    if (book.format === 'cbz') {
      minutes = ((book.chapters.length - current - 1) * SECONDS_PER_COMIC_PAGE) / 60;
    } else {
      let left = (words[current] ?? 0) * (1 - scrollFraction());
      for (let index = current + 1; index < words.length; index += 1) {
        left += words[index] ?? 0;
      }
      if (left <= 0) {
        return 'libro terminado';
      }
      minutes = left / WORDS_PER_MINUTE;
    }
    return minutes <= 0 ? 'última página' : `quedan ${formatDuration(minutes)}`;
  }

  /* ---------------- Marcadores ---------------- */

  function loadBookmarks(): Bookmark[] {
    const raw = (readJson<{ items: unknown }>(bookmarksKey) as { items?: unknown } | null)?.items;
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw
      .filter((item): item is Bookmark => {
        const b = item as Partial<Bookmark>;
        return typeof b?.id === 'string' && Number.isInteger(b.chapter) && typeof b.scroll === 'number';
      })
      .map((b) => ({ ...b, title: String(b.title ?? ''), snippet: String(b.snippet ?? '').slice(0, 160) }))
      .slice(0, 500);
  }

  function saveBookmarks(): void {
    writeJson(bookmarksKey, { items: bookmarks });
  }

  function bookmarkAtCurrent(): Bookmark | undefined {
    const fraction = scrollFraction();
    return bookmarks.find((bookmark) => bookmark.chapter === current && Math.abs(bookmark.scroll - fraction) < 0.03);
  }

  /** Texto visible arriba de la página para identificar el marcador. */
  function visibleSnippet(): string {
    if (!book || book.chapters[current]?.kind === 'image') {
      return '';
    }
    const box = scroller.getBoundingClientRect();
    const walker = document.createTreeWalker(chapterRoot(current), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (!node.data.trim()) {
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (rect.bottom > box.top + 8) {
        return node.data.replace(/\s+/g, ' ').trim().slice(0, 120);
      }
    }
    return '';
  }

  function toggleBookmark(): void {
    if (!book || current < 0) {
      return;
    }
    const existing = bookmarkAtCurrent();
    if (existing) {
      bookmarks = bookmarks.filter((bookmark) => bookmark !== existing);
      host.notify('Marcador eliminado', 'info');
    } else {
      bookmarks.push({
        id: `bm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        chapter: current,
        scroll: Number(scrollFraction().toFixed(4)),
        title: book.chapters[current]?.title ?? '',
        snippet: visibleSnippet(),
        created: Date.now()
      });
      bookmarks.sort((a, b) => a.chapter - b.chapter || a.scroll - b.scroll);
      host.notify('Marcador añadido', 'success');
    }
    saveBookmarks();
    renderBookmarks();
    updateBookmarkButton();
  }

  function updateBookmarkButton(): void {
    const active = Boolean(bookmarkAtCurrent());
    bookmarkButton.setAttribute('aria-pressed', String(active));
    const label = active ? 'Quitar el marcador de aquí (B)' : 'Añadir marcador aquí (B)';
    bookmarkButton.title = label;
    bookmarkButton.setAttribute('aria-label', label);
  }

  function renderBookmarks(): void {
    const header = h('h3', { className: 'uv-epub-bookmarks-title', text: `Marcadores (${bookmarks.length})` });
    if (bookmarks.length === 0) {
      bookmarksBox.replaceChildren(
        header,
        h('p', { className: 'uv-epub-bookmarks-empty', text: 'Pulsa B o el botón del marcador para guardar un punto del libro.' })
      );
      return;
    }
    const list = h('ul', { className: 'uv-epub-bookmark-list' });
    for (const bookmark of bookmarks) {
      const percent = Math.round(bookmark.scroll * 100);
      const open = h('button', {
        type: 'button',
        className: 'uv-epub-bookmark-open',
        'data-bookmark': bookmark.id,
        title: `Ir al marcador: ${bookmark.title}`
      });
      open.append(
        h('span', { className: 'uv-epub-bookmark-name', text: `${bookmark.title || `Sección ${bookmark.chapter + 1}`}${book?.format === 'cbz' ? '' : ` · ${percent} %`}` }),
        ...(bookmark.snippet ? [h('span', { className: 'uv-epub-bookmark-snippet', text: bookmark.snippet })] : [])
      );
      const remove = iconButton('close', 'Eliminar marcador', { 'data-remove-bookmark': bookmark.id, className: 'uv-epub-btn uv-epub-icon-btn uv-epub-bookmark-remove' });
      list.append(h('li', { className: 'uv-epub-bookmark' }, [open, remove]));
    }
    bookmarksBox.replaceChildren(header, list);
  }

  /* ---------------- Modo sin distracciones ---------------- */

  function setFocusMode(on: boolean): void {
    focusMode = on;
    root.classList.toggle('uv-epub-focus', on);
    focusButton.setAttribute('aria-pressed', String(on));
    if (on && !searchBar.hidden) {
      closeSearch();
    }
    scroller.focus({ preventScroll: true });
  }

  function go(delta: -1 | 1): void {
    if (!book) {
      return;
    }
    if (isContinuous()) {
      // ← vuelve primero al inicio del capítulo actual si ya se ha avanzado en él.
      // En cómics, ← es siempre la página anterior.
      const intoChapter = scroller.scrollTop - (current === 0 ? 0 : sectionTop(current));
      const backToStart = delta < 0 && book.format !== 'cbz' && intoChapter > 24;
      const target = backToStart ? current : current + delta;
      if (target >= 0 && target < book.chapters.length) {
        showChapter(target, { scroll: 'top', smooth: true });
      }
      return;
    }
    const target = current + delta;
    if (target < 0 || target >= book.chapters.length) {
      return;
    }
    showChapter(target, { scroll: 'top' });
  }

  /* ---------------- Persistencia de la posición ---------------- */

  const saveSoon = Object.assign(
    () => {
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => savePosition(), 400);
    },
    {
      flush: () => {
        if (saveTimer) {
          window.clearTimeout(saveTimer);
          saveTimer = 0;
          savePosition();
        }
      }
    }
  );

  function savePosition(): void {
    saveTimer = 0;
    if (!book || current < 0) {
      return;
    }
    writeJson(positionKey, {
      chapter: current,
      scroll: Number(scrollFraction().toFixed(4)),
      progress: Number(progressPercent().toFixed(2)),
      updated: Date.now()
    } satisfies SavedPosition);
  }

  /* ---------------- Búsqueda ---------------- */

  function openSearch(): void {
    if (!book || book.format === 'cbz') {
      if (book?.format === 'cbz') {
        host.notify('Los cómics no contienen texto en el que buscar.', 'info');
      }
      return;
    }
    searchBar.hidden = false;
    searchButton.setAttribute('aria-pressed', 'true');
    const selection = window.getSelection()?.toString().trim();
    if (selection && selection.length < 80 && !selection.includes('\n')) {
      searchInput.value = selection;
    }
    searchInput.focus();
    searchInput.select();
    if (searchInput.value.trim() && searchInput.value !== lastQuery) {
      runSearch();
    }
  }

  function closeSearch(): void {
    searchBar.hidden = true;
    searchButton.setAttribute('aria-pressed', 'false');
    clearHighlights();
    matches = [];
    matchIndex = -1;
    lastQuery = '';
    searchCount.textContent = '';
    searchSnippet.textContent = '';
    scroller.focus({ preventScroll: true });
  }

  function runSearch(): void {
    window.clearTimeout(searchTimer);
    searchTimer = 0;
    if (!book) {
      return;
    }
    const query = searchInput.value;
    lastQuery = query;
    if (!query.trim()) {
      matches = [];
      matchIndex = -1;
      clearHighlights();
      searchCount.textContent = '';
      searchSnippet.textContent = '';
      return;
    }
    matches = searchChapters(book.chapters, query);
    if (matches.length === 0) {
      matchIndex = -1;
      clearHighlights();
      searchCount.textContent = 'Sin resultados';
      searchSnippet.textContent = '';
      searchBar.classList.add('uv-epub-no-results');
      return;
    }
    searchBar.classList.remove('uv-epub-no-results');
    // Primer resultado desde la posición de lectura actual.
    const first = matches.findIndex((match) => match.chapter >= current);
    showMatch(first >= 0 ? first : 0);
  }

  function stepMatch(delta: -1 | 1): void {
    if (searchInput.value !== lastQuery || matches.length === 0) {
      runSearch();
      return;
    }
    showMatch((matchIndex + delta + matches.length) % matches.length);
  }

  function showMatch(index: number): void {
    const match = matches[index];
    if (!match) {
      return;
    }
    matchIndex = index;
    if (isContinuous()) {
      // El scroll (suave) hasta la coincidencia lo hace highlightMatches.
      if (match.chapter !== current) {
        saveSoon.flush();
        current = match.chapter;
        updateTocCurrent();
      }
    } else if (match.chapter !== current) {
      showChapter(match.chapter, { scroll: 'top' });
    }
    searchCount.textContent = `${index + 1}/${matches.length}`;
    const chapterTitle = book?.chapters[match.chapter]?.title ?? '';
    searchSnippet.textContent = `${chapterTitle} — …${match.snippet}…`;
    highlightMatches(true);
  }

  type HighlightCtor = new (...ranges: Range[]) => unknown;
  type HighlightRegistryLike = { set(name: string, value: unknown): void; delete(name: string): void };
  const highlightApi = (() => {
    const Ctor = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;
    const registry = (CSS as unknown as { highlights?: HighlightRegistryLike }).highlights;
    return Ctor && registry ? { Ctor, registry } : null;
  })();

  function rangesForChapter(): Map<SearchMatch, Range> {
    const out = new Map<SearchMatch, Range>();
    const chapter = isContinuous() ? (matches[matchIndex]?.chapter ?? current) : current;
    const inChapter = matches.filter((match) => match.chapter === chapter);
    if (inChapter.length === 0) {
      return out;
    }
    const walker = document.createTreeWalker(chapterRoot(chapter), NodeFilter.SHOW_TEXT);
    let offset = 0;
    let node = walker.nextNode() as Text | null;
    const locate = (target: number, preferNext: boolean): [Text, number] | null => {
      while (node) {
        const length = node.data.length;
        if (target < offset + length || (!preferNext && target === offset + length)) {
          return [node, target - offset];
        }
        offset += length;
        node = walker.nextNode() as Text | null;
      }
      return null;
    };
    for (const match of inChapter) {
      const start = locate(match.start, true);
      if (!start) {
        break;
      }
      const [startNode, startOffset] = start;
      const savedNode = node;
      const savedOffset = offset;
      const end = locate(match.end, false);
      if (!end) {
        break;
      }
      const range = document.createRange();
      range.setStart(startNode, startOffset);
      range.setEnd(end[0], end[1]);
      out.set(match, range);
      // La siguiente coincidencia puede empezar en el mismo nodo.
      node = savedNode;
      offset = savedOffset;
    }
    return out;
  }

  function clearHighlights(): void {
    highlightApi?.registry.delete('uv-epub-search');
    highlightApi?.registry.delete('uv-epub-search-current');
  }

  function highlightMatches(scrollIntoView: boolean): void {
    clearHighlights();
    const ranges = rangesForChapter();
    const active = matches[matchIndex];
    const activeRange = active ? ranges.get(active) : undefined;
    if (highlightApi) {
      const others = [...ranges.entries()].filter(([match]) => match !== active).map(([, range]) => range);
      highlightApi.registry.set('uv-epub-search', new highlightApi.Ctor(...others));
      if (activeRange) {
        highlightApi.registry.set('uv-epub-search-current', new highlightApi.Ctor(activeRange));
      }
    } else if (activeRange) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(activeRange);
    }
    if (scrollIntoView && activeRange) {
      const rect = activeRange.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      if (rect.top < box.top + 40 || rect.bottom > box.bottom - 40) {
        const top = rect.top - box.top + scroller.scrollTop - scroller.clientHeight / 3;
        if (isContinuous()) {
          scrollToY(top, true);
        } else {
          scroller.scrollTop = top;
        }
      }
      updateChrome();
      saveSoon();
    }
  }

  /* ---------------- Impresión ---------------- */

  function cleanupPrint(): void {
    window.clearTimeout(printTimer);
    printFrame?.remove();
    printFrame = null;
  }

  function print(): void {
    if (!book || current < 0 || printFrame) {
      return;
    }
    const chapter = book.chapters[current]!;
    const frame = h('iframe', { className: 'uv-epub-print-frame', 'aria-hidden': 'true', tabindex: -1 });
    printFrame = frame;
    const pageHtml =
      chapter.kind === 'image' && isComic(book)
        ? `<img class="uv-epub-comic-page" src="${book.pageUrl(current) ?? ''}" alt="">`
        : chapter.html;
    const title = `${book.title} — ${chapter.title}`.replace(/[<>&]/g, '');
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>
      body { font: 12pt/1.55 Georgia, "Times New Roman", serif; color: #000; margin: 0; }
      .uv-epub-content { max-width: 40em; margin: 0 auto; }
      img { max-width: 100%; height: auto; page-break-inside: avoid; }
      .uv-epub-comic-page { display: block; margin: 0 auto; max-height: 100vh; }
      a[data-chapter], a[data-external] { color: inherit; text-decoration: none; }
      .fb2-title-line { display: block; }
      ${book.css}
    </style></head><body><div class="uv-epub-content">${pageHtml}</div></body></html>`;
    frame.addEventListener(
      'load',
      () => {
        const win = frame.contentWindow;
        if (destroyed || frame !== printFrame || !win) {
          cleanupPrint();
          return;
        }
        win.addEventListener('afterprint', cleanupPrint, { once: true });
        printTimer = window.setTimeout(cleanupPrint, 300_000);
        const images = Array.from(frame.contentDocument?.images ?? []);
        void Promise.race([
          Promise.all(images.map((image) => image.decode().catch(() => undefined))),
          new Promise((resolve) => setTimeout(resolve, 3000))
        ]).then(() => {
          if (!destroyed && frame === printFrame) {
            win.focus();
            win.print();
          }
        });
      },
      { once: true }
    );
    root.append(frame);
  }

  /* ---------------- Eventos ---------------- */

  listen(tocButton, 'click', () => updateSettings({ tocOpen: !settings.tocOpen }));
  listen(prevButton, 'click', () => go(-1));
  listen(nextButton, 'click', () => go(1));
  listen(footerPrev, 'click', () => go(-1));
  listen(footerNext, 'click', () => go(1));
  listen(fontDown, 'click', () => changeScale(-1));
  listen(fontUp, 'click', () => changeScale(1));
  listen(fontReset, 'click', () => changeScale(0));
  listen(searchButton, 'click', () => (searchBar.hidden ? openSearch() : closeSearch()));
  listen(printButton, 'click', () => print());
  listen(bookmarkButton, 'click', () => toggleBookmark());
  listen(focusButton, 'click', () => setFocusMode(!focusMode));
  listen(focusExit, 'click', () => setFocusMode(false));
  listen<'click'>(bookmarksBox, 'click', (event) => {
    const target = event.target as HTMLElement;
    const removeId = target.closest<HTMLElement>('[data-remove-bookmark]')?.dataset.removeBookmark;
    if (removeId) {
      bookmarks = bookmarks.filter((bookmark) => bookmark.id !== removeId);
      saveBookmarks();
      renderBookmarks();
      updateBookmarkButton();
      return;
    }
    const openId = target.closest<HTMLElement>('[data-bookmark]')?.dataset.bookmark;
    const bookmark = bookmarks.find((item) => item.id === openId);
    if (bookmark) {
      showChapter(bookmark.chapter, { scroll: bookmark.scroll, smooth: true });
      scroller.focus({ preventScroll: true });
    }
  });
  listen(searchClose, 'click', () => closeSearch());
  listen(searchPrev, 'click', () => stepMatch(-1));
  listen(searchNext, 'click', () => stepMatch(1));
  listen(searchInput, 'input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(runSearch, 220);
  });
  listen<'keydown'>(searchInput, 'keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      stepMatch(event.shiftKey ? -1 : 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
    }
  });

  listen<'click'>(tocNav, 'click', (event) => {
    const link = (event.target as HTMLElement).closest<HTMLElement>('.uv-epub-toc-link');
    if (!link) {
      return;
    }
    const chapter = Number(link.dataset.chapter);
    if (Number.isFinite(chapter)) {
      showChapter(chapter, { fragment: link.dataset.fragment || undefined, scroll: 'top', smooth: true });
      if (root.clientWidth < 720) {
        updateSettings({ tocOpen: false });
      }
      scroller.focus({ preventScroll: true });
    }
  });

  const followLink = (target: HTMLElement): boolean => {
    const link = target.closest<HTMLElement>('[data-chapter], [data-external]');
    if (!link || !content.contains(link)) {
      return false;
    }
    if (link.dataset.external) {
      const url = link.dataset.external;
      if (/^(https?:|mailto:)/i.test(url)) {
        openExternal(url);
      }
      return true;
    }
    const chapter = Number(link.dataset.chapter);
    if (Number.isFinite(chapter)) {
      showChapter(chapter, { fragment: link.dataset.fragment || undefined, scroll: 'top', smooth: true });
    }
    return true;
  };
  listen<'click'>(content, 'click', (event) => {
    if (followLink(event.target as HTMLElement)) {
      event.preventDefault();
    }
  });
  listen<'keydown'>(content, 'keydown', (event) => {
    if (event.key === 'Enter' && followLink(event.target as HTMLElement)) {
      event.preventDefault();
    }
  });

  listen(scroller, 'scroll', () => {
    detectCurrent();
    updateChrome();
    saveSoon();
  }, { passive: true });

  // Al terminar cualquier scroll (también uno programático) se sincroniza el capítulo activo.
  listen(scroller, 'scrollend', () => {
    scrollLockUntil = 0;
    if (isContinuous()) {
      detectCurrent();
      updateChrome();
      saveSoon();
    }
  });

  const seekFromPointer = (clientX: number) => {
    if (!book) {
      return;
    }
    const rect = progressTrack.getBoundingClientRect();
    const target = clamp((clientX - rect.left) / rect.width, 0, 1) * totalWeight;
    let acc = 0;
    for (let index = 0; index < weights.length; index += 1) {
      const weight = weights[index]!;
      if (target <= acc + weight || index === weights.length - 1) {
        showChapter(index, { scroll: book.format === 'cbz' ? 'top' : clamp((target - acc) / weight, 0, 1) });
        return;
      }
      acc += weight;
    }
  };
  listen<'click'>(progressTrack, 'click', (event) => seekFromPointer(event.clientX));
  listen<'keydown'>(progressTrack, 'keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      go(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });

  const isActivePane = () => root.isConnected && root.offsetParent !== null;

  listen<'keydown'>(document, 'keydown', (event) => {
    if (!book || event.defaultPrevented || !isActivePane() || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    const target = event.target as Node | null;
    const inside = target instanceof Node && root.contains(target);
    const onBody = target === document.body || target === document.documentElement;
    if ((!inside && !onBody) || isEditable(event.target)) {
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      go(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      go(1);
    } else if (event.key === 'Escape' && !searchBar.hidden) {
      event.preventDefault();
      closeSearch();
    } else if (event.key === 'Escape' && focusMode) {
      event.preventDefault();
      setFocusMode(false);
    } else if (event.key === 'f' || event.key === 'F') {
      event.preventDefault();
      setFocusMode(!focusMode);
    } else if (event.key === 'b' || event.key === 'B') {
      event.preventDefault();
      toggleBookmark();
    } else if (book.format === 'cbz' && (event.key === 'PageDown' || event.key === ' ')) {
      // En cómics, avanzar página cuando ya se ve el final de la actual.
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
        event.preventDefault();
        go(1);
      }
    }
  });

  listen(window, 'pagehide', () => saveSoon.flush());

  /* ---------------- Instancia ---------------- */

  return {
    onCommand(command) {
      switch (command) {
        case 'find':
          openSearch();
          break;
        case 'goto':
          updateSettings({ tocOpen: true });
          (tocNav.querySelector<HTMLElement>('.uv-epub-toc-row.current .uv-epub-toc-link') ??
            tocNav.querySelector<HTMLElement>('.uv-epub-toc-link'))?.focus();
          break;
        case 'zoom-in':
          changeScale(1);
          break;
        case 'zoom-out':
          changeScale(-1);
          break;
        case 'zoom-reset':
          changeScale(0);
          break;
        case 'print':
          print();
          break;
        default:
          break;
      }
    },
    onThemeChange(theme) {
      hostTheme = theme;
      applySettings();
    },
    destroy() {
      if (destroyed) {
        return;
      }
      saveSoon.flush();
      destroyed = true;
      window.clearTimeout(searchTimer);
      window.clearTimeout(saveTimer);
      cleanupPrint();
      clearHighlights();
      teardownContinuous();
      for (const cleanup of cleanups.splice(0)) {
        cleanup();
      }
      container.replaceChildren();
      urls.revokeAll();
      book = null;
    }
  };
}

export default createPlugin;
