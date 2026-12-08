import type { TabGroupColor } from './types.js';
import { fileIconSvg, fileKindClass, icons } from './icons.js';
import { escapeAttr, escapeHtml } from './util.js';

export type PaletteItemKind = 'tab' | 'group' | 'recent' | 'action';

export interface PaletteTabItem {
  id: string;
  fileName: string;
  filePath: string;
  extension: string;
  active: boolean;
  dirty: boolean;
  groupTitle?: string;
  groupColor?: TabGroupColor;
  groupCollapsed?: boolean;
}

export interface PaletteGroupItem {
  id: string;
  title: string;
  color: TabGroupColor;
  collapsed: boolean;
  tabCount: number;
}

export interface PaletteRecentItem {
  filePath: string;
  fileName: string;
  extension: string;
}

export interface PaletteActionItem {
  id: string;
  label: string;
  hint?: string;
  shortcut?: string;
  keywords?: string;
}

export interface CommandPaletteData {
  tabs: readonly PaletteTabItem[];
  groups: readonly PaletteGroupItem[];
  recent: readonly PaletteRecentItem[];
  actions: readonly PaletteActionItem[];
}

export interface CommandPaletteCallbacks {
  getData(): CommandPaletteData;
  onSelectTab(tabId: string): void;
  onToggleGroup(groupId: string): void;
  onOpenRecent(filePath: string): void;
  onRunAction(actionId: string): void;
  onClose?(): void;
}

interface PaletteEntry {
  kind: PaletteItemKind;
  id: string;
  score: number;
  tab?: PaletteTabItem;
  group?: PaletteGroupItem;
  recent?: PaletteRecentItem;
  action?: PaletteActionItem;
}

const KIND_ORDER: Record<PaletteItemKind, number> = {
  tab: 0,
  group: 1,
  recent: 2,
  action: 3
};

const SECTION_LABELS: Record<PaletteItemKind, string> = {
  tab: 'Pestañas',
  group: 'Grupos',
  recent: 'Recientes',
  action: 'Acciones'
};

let paletteSequence = 0;

const SEARCH_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.4 15.4 4.1 4.1"/></svg>';

/** Minúsculas y sin diacríticos para búsquedas tolerantes a acentos. */
export function normalizeSearchText(text: string): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function normalizeForScore(text: string): string {
  return normalizeSearchText(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function scoreOne(query: string, candidate: string): number {
  if (!query) {
    return 1;
  }
  if (!candidate) {
    return 0;
  }

  if (candidate === query) {
    return 1000;
  }
  if (candidate.startsWith(query)) {
    return 800;
  }

  const words = candidate.split(' ');
  if (words.some((word) => word.startsWith(query))) {
    return 600;
  }

  if (candidate.includes(query)) {
    return 400;
  }

  // Coincidencia difusa: todas las letras de la consulta aparecen en orden.
  let queryIndex = 0;
  let first = -1;
  let last = -1;
  let gaps = 0;
  for (let index = 0; index < candidate.length && queryIndex < query.length; index += 1) {
    if (candidate[index] !== query[queryIndex]) {
      continue;
    }
    if (queryIndex === 0) {
      first = index;
    } else if (index > last + 1) {
      gaps += 1;
    }
    last = index;
    queryIndex += 1;
  }

  if (queryIndex < query.length) {
    return 0;
  }

  const span = Math.max(1, last - first + 1);
  const density = query.length / span;
  const score =
    100 +
    Math.round(density * 100) -
    Math.min(40, first) -
    Math.min(50, gaps * 5);
  return Math.max(1, Math.min(300, score));
}

/**
 * Puntúa una coincidencia de paleta.
 * exact > prefijo > inicio de palabra > subcadena > difusa.
 * El texto secundario (ruta, pista, palabras clave) puntúa más bajo.
 */
export function scorePaletteMatch(query: string, candidate: string, secondary?: string): number {
  const raw = String(query ?? '').trim();
  const actionMode = raw.startsWith('>');
  const effective = actionMode ? raw.slice(1).trim() : raw;
  const normalizedQuery = normalizeForScore(effective);
  if (!normalizedQuery) {
    return 1;
  }

  const primary = scoreOne(normalizedQuery, normalizeForScore(candidate));
  const secondaryText = normalizeForScore(secondary ?? '');
  let secondaryScore = 0;
  if (secondaryText) {
    const rawSecondary = scoreOne(normalizedQuery, secondaryText);
    secondaryScore = Math.min(350, Math.floor(rawSecondary * 0.4));
  }
  return Math.max(primary, secondaryScore);
}

/**
 * Paleta rápida estilo Chrome: pestañas, grupos, recientes y acciones con `>`.
 * El controlador sólo pide datos y recibe la selección; el estado vive fuera.
 */
export class CommandPaletteUI {
  private readonly root: HTMLElement;
  private readonly callbacks: CommandPaletteCallbacks;
  private readonly instanceId = ++paletteSequence;
  private overlay: HTMLElement | null = null;
  private input: HTMLInputElement | null = null;
  private list: HTMLElement | null = null;
  private entries: PaletteEntry[] = [];
  private selectedIndex = -1;
  private session: AbortController | null = null;
  private previouslyFocused: HTMLElement | null = null;
  private destroyed = false;

  constructor(root: HTMLElement, callbacks: CommandPaletteCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
  }

  open(initialQuery?: string): void {
    if (this.destroyed) {
      return;
    }

    if (this.isOpen()) {
      if (initialQuery !== undefined && this.input) {
        this.input.value = initialQuery;
        this.render();
      }
      this.focusInput();
      return;
    }

    const doc = this.root.ownerDocument;
    this.previouslyFocused =
      doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    this.session = new AbortController();

    const overlay = doc.createElement('div');
    overlay.className = 'uv-palette-backdrop';
    overlay.innerHTML = `
      <div class="uv-palette" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
        <div class="uv-palette-input-wrap">
          <span class="uv-palette-input-icon" aria-hidden="true">${SEARCH_ICON}</span>
          <input type="text" class="uv-palette-input" placeholder="Buscar pestañas, grupos y recientes… (usa &gt; para acciones)" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="uv-palette-list-${this.instanceId}" autocomplete="off" spellcheck="false">
        </div>
        <div class="uv-palette-list" id="uv-palette-list-${this.instanceId}" role="listbox" aria-label="Resultados"></div>
        <div class="uv-palette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> navegar</span>
          <span><kbd>Enter</kbd> abrir</span>
          <span><kbd>Esc</kbd> cerrar</span>
          <span class="uv-palette-footer-spacer"></span>
          <span><kbd>&gt;</kbd> acciones</span>
        </div>
      </div>`;

    this.root.appendChild(overlay);
    this.overlay = overlay;
    this.input = overlay.querySelector<HTMLInputElement>('.uv-palette-input');
    this.list = overlay.querySelector<HTMLElement>('.uv-palette-list');
    if (this.input) {
      this.input.value = initialQuery ?? '';
    }

    this.bindSessionEvents();
    this.render();
    this.focusInput();
  }

  close(restoreFocus = true): void {
    if (!this.overlay) {
      return;
    }
    const previouslyFocused = this.previouslyFocused;
    this.previouslyFocused = null;
    this.session?.abort();
    this.session = null;
    this.overlay.remove();
    this.overlay = null;
    this.input = null;
    this.list = null;
    this.entries = [];
    this.selectedIndex = -1;

    this.callbacks.onClose?.();

    if (restoreFocus) {
      previouslyFocused?.focus?.();
    }
  }

  toggle(): void {
    if (this.isOpen()) {
      this.close(true);
    } else {
      this.open();
    }
  }

  isOpen(): boolean {
    return this.overlay !== null;
  }

  refresh(): void {
    if (!this.isOpen()) {
      return;
    }
    const previousIndex = this.selectedIndex;
    this.render();
    if (this.entries.length > 0) {
      this.setSelected(Math.max(0, Math.min(previousIndex, this.entries.length - 1)));
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.close(false);
  }

  private bindSessionEvents(): void {
    const signal = this.session?.signal;
    const overlay = this.overlay;
    const input = this.input;
    const list = this.list;
    if (!signal || !overlay || !input || !list) {
      return;
    }

    input.addEventListener(
      'input',
      () => {
        this.render();
      },
      { signal }
    );

    input.addEventListener(
      'keydown',
      (event) => this.onInputKeyDown(event),
      { signal }
    );

    overlay.addEventListener(
      'click',
      (event) => {
        if (event.target === overlay) {
          this.close(true);
        }
      },
      { signal }
    );

    list.addEventListener(
      'click',
      (event) => {
        const item = (event.target as HTMLElement | null)?.closest<HTMLElement>(
          '.uv-palette-item'
        );
        if (!item) {
          return;
        }
        const index = Number(item.dataset.index);
        if (Number.isInteger(index)) {
          this.activate(index);
        }
      },
      { signal }
    );

    list.addEventListener(
      'pointermove',
      (event) => {
        const item = (event.target as HTMLElement | null)?.closest<HTMLElement>(
          '.uv-palette-item'
        );
        if (!item) {
          return;
        }
        const index = Number(item.dataset.index);
        if (Number.isInteger(index) && index !== this.selectedIndex) {
          this.setSelected(index);
        }
      },
      { signal }
    );

    const doc = this.root.ownerDocument;
    doc.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && this.isOpen()) {
          event.preventDefault();
          event.stopPropagation();
          this.close(true);
        }
      },
      { capture: true, signal }
    );

    window.addEventListener(
      'blur',
      () => {
        if (this.isOpen()) {
          this.close(false);
        }
      },
      { signal }
    );
  }

  private focusInput(): void {
    const input = this.input;
    if (!input) {
      return;
    }
    window.setTimeout(() => {
      if (this.input !== input || !this.isOpen()) {
        return;
      }
      input.focus();
      input.select();
    }, 20);
  }

  private onInputKeyDown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      this.moveSelection(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      this.moveSelection(-1);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      this.setSelected(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      this.setSelected(this.entries.length - 1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      this.activate(this.selectedIndex);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    }
  }

  private moveSelection(delta: number): void {
    const count = this.entries.length;
    if (count === 0) {
      return;
    }
    if (this.selectedIndex < 0) {
      this.setSelected(delta > 0 ? 0 : count - 1);
      return;
    }
    const next = (this.selectedIndex + delta + count) % count;
    this.setSelected(next);
  }

  private setSelected(index: number): void {
    const list = this.list;
    if (!list) {
      return;
    }
    const previous = list.querySelector<HTMLElement>('.uv-palette-item.selected');
    if (previous) {
      previous.classList.remove('selected');
      previous.setAttribute('aria-selected', 'false');
    }

    if (index < 0 || index >= this.entries.length) {
      this.selectedIndex = -1;
      this.input?.removeAttribute('aria-activedescendant');
      return;
    }

    this.selectedIndex = index;
    const option = list.querySelector<HTMLElement>(
      `.uv-palette-item[data-index="${index}"]`
    );
    if (!option) {
      return;
    }
    option.classList.add('selected');
    option.setAttribute('aria-selected', 'true');
    const optionId = option.id || `uv-palette-option-${this.instanceId}-${index}`;
    option.id = optionId;
    this.input?.setAttribute('aria-activedescendant', optionId);

    const optionRect = option.getBoundingClientRect();
    const listRect = list.getBoundingClientRect();
    if (optionRect.top < listRect.top) {
      list.scrollTop -= listRect.top - optionRect.top + 4;
    } else if (optionRect.bottom > listRect.bottom) {
      list.scrollTop += optionRect.bottom - listRect.bottom + 4;
    }
  }

  private activate(index: number): void {
    const entry = this.entries[index];
    if (!entry) {
      return;
    }
    this.close(false);

    switch (entry.kind) {
      case 'tab':
        this.callbacks.onSelectTab(entry.id);
        break;
      case 'group':
        this.callbacks.onToggleGroup(entry.id);
        break;
      case 'recent':
        if (entry.recent) {
          this.callbacks.onOpenRecent(entry.recent.filePath);
        }
        break;
      case 'action':
        this.callbacks.onRunAction(entry.id);
        break;
    }
  }

  private readData(): CommandPaletteData {
    try {
      const data = this.callbacks.getData();
      return {
        tabs: Array.isArray(data?.tabs) ? data.tabs : [],
        groups: Array.isArray(data?.groups) ? data.groups : [],
        recent: Array.isArray(data?.recent) ? data.recent : [],
        actions: Array.isArray(data?.actions) ? data.actions : []
      };
    } catch (error) {
      console.warn('No se pudieron leer los datos de la paleta', error);
      return { tabs: [], groups: [], recent: [], actions: [] };
    }
  }

  private render(): void {
    const list = this.list;
    const input = this.input;
    if (!list || !input) {
      return;
    }

    const raw = input.value;
    const actionMode = raw.startsWith('>');
    const data = this.readData();
    const entries: PaletteEntry[] = [];

    if (actionMode) {
      for (const action of data.actions) {
        const score = scorePaletteMatch(raw, action.label, joinSearch(action.hint, action.keywords));
        if (score > 0) {
          entries.push({ kind: 'action', id: action.id, score, action });
        }
      }
    } else {
      for (const tab of data.tabs) {
        const secondary = joinSearch(tab.filePath, tab.groupTitle);
        const score = scorePaletteMatch(raw, tab.fileName, secondary);
        if (score > 0) {
          entries.push({ kind: 'tab', id: tab.id, score, tab });
        }
      }
      for (const group of data.groups) {
        const label = group.title.trim() || 'Sin nombre';
        const score = scorePaletteMatch(raw, label, 'grupo');
        if (score > 0) {
          entries.push({ kind: 'group', id: group.id, score, group });
        }
      }
      for (const recent of data.recent) {
        const score = scorePaletteMatch(raw, recent.fileName, recent.filePath);
        if (score > 0) {
          entries.push({ kind: 'recent', id: recent.filePath, score, recent });
        }
      }
    }

    entries.sort(
      (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.score - a.score
    );
    this.entries = entries;

    if (entries.length === 0) {
      list.innerHTML = `<div class="uv-palette-empty">${actionMode ? 'No hay acciones que coincidan' : 'Sin resultados'}</div>`;
      list.scrollTop = 0;
      this.setSelected(-1);
      return;
    }

    const html: string[] = [];
    let currentKind: PaletteItemKind | null = null;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index]!;
      if (entry.kind !== currentKind) {
        currentKind = entry.kind;
        html.push(
          `<div class="uv-palette-section" role="presentation">${SECTION_LABELS[entry.kind]}</div>`
        );
      }
      html.push(this.renderEntry(entry, index));
    }
    list.innerHTML = html.join('');
    list.scrollTop = 0;
    this.setSelected(0);
  }

  private renderEntry(entry: PaletteEntry, index: number): string {
    const selected = index === 0;
    const optionId = `uv-palette-option-${this.instanceId}-${index}`;
    const baseAttrs = `class="uv-palette-item${selected ? ' selected' : ''}" role="option" id="${optionId}" data-index="${index}" aria-selected="${selected}"`;

    if (entry.kind === 'tab' && entry.tab) {
      const tab = entry.tab;
      const groupBadge = tab.groupTitle
        ? `<span class="uv-palette-badge uv-palette-group-badge" data-group-color="${escapeAttr(tab.groupColor ?? 'grey')}"><span class="uv-palette-group-dot"></span>${escapeHtml(tab.groupTitle)}</span>`
        : '';
      return `<div ${baseAttrs}>
        <span class="uv-palette-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
        <span class="uv-palette-main">
          <span class="uv-palette-title">${escapeHtml(tab.fileName)}${tab.dirty ? '<span class="uv-palette-dirty" title="Cambios sin guardar">•</span>' : ''}</span>
          <span class="uv-palette-sub">${escapeHtml(tab.filePath)}</span>
        </span>
        ${tab.active ? '<span class="uv-palette-badge uv-palette-badge-accent">Activa</span>' : ''}
        ${groupBadge}
      </div>`;
    }

    if (entry.kind === 'group' && entry.group) {
      const group = entry.group;
      const title = group.title.trim() || 'Sin nombre';
      const count = `${group.tabCount} ${group.tabCount === 1 ? 'pestaña' : 'pestañas'}`;
      return `<div ${baseAttrs}>
        <span class="uv-palette-icon uv-palette-group-icon" data-group-color="${escapeAttr(group.color)}"><span class="uv-palette-group-dot"></span></span>
        <span class="uv-palette-main">
          <span class="uv-palette-title">${escapeHtml(title)}</span>
          <span class="uv-palette-sub">${escapeHtml(count)}${group.collapsed ? ' · Contraído' : ''}</span>
        </span>
        <span class="uv-palette-badge">${group.collapsed ? 'Expandir' : 'Contraer'}</span>
      </div>`;
    }

    if (entry.kind === 'recent' && entry.recent) {
      const recent = entry.recent;
      return `<div ${baseAttrs}>
        <span class="uv-palette-icon ${fileKindClass(recent.extension)}">${fileIconSvg(recent.extension)}</span>
        <span class="uv-palette-main">
          <span class="uv-palette-title">${escapeHtml(recent.fileName)}</span>
          <span class="uv-palette-sub">${escapeHtml(recent.filePath)}</span>
        </span>
      </div>`;
    }

    if (entry.kind === 'action' && entry.action) {
      const action = entry.action;
      return `<div ${baseAttrs}>
        <span class="uv-palette-icon uv-palette-action-icon" aria-hidden="true">${icons.chevronRight}</span>
        <span class="uv-palette-main">
          <span class="uv-palette-title">${escapeHtml(action.label)}</span>
          ${action.hint ? `<span class="uv-palette-sub">${escapeHtml(action.hint)}</span>` : ''}
        </span>
        ${action.shortcut ? `<kbd class="uv-palette-shortcut">${escapeHtml(action.shortcut)}</kbd>` : ''}
      </div>`;
    }

    return '';
  }
}

function joinSearch(...parts: Array<string | undefined>): string {
  return parts.filter((part): part is string => typeof part === 'string' && part.length > 0).join(' ');
}