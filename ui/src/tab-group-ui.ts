import type { TabGroup, TabGroupColor } from './types.js';
import { TAB_GROUP_COLORS } from './tab-groups.js';
import { escapeAttr, escapeHtml } from './util.js';

export interface GroupPopoverCallbacks {
  onRename(groupId: string, title: string): void;
  onColorChange(groupId: string, color: TabGroupColor | null): void;
  onToggleCollapse(groupId: string): void;
  onUngroup(groupId: string): void;
  onCloseGroup(groupId: string): void;
  onClose?(): void;
}

export interface TabContextMenuCallbacks {
  onAddToNewGroup(tabId: string): void;
  onAddToGroup(tabId: string, groupId: string): void;
  onRemoveFromGroup(tabId: string): void;
  onEditGroup(groupId: string): void;
  onOpenInSplit?(tabId: string): void;
  onOpenFileLocation?(tabId: string): void;
  onSendToDevice?(tabId: string, deviceId: string): void;
  onQuickShareQr?(tabId: string): void;
  onOpenShareDevices?(): void;
  onCloseTab(tabId: string): void;
  onCloseOtherTabs(tabId: string): void;
  onClose?(): void;
}

export interface TabContextMenuShareDevice {
  id: string;
  name: string;
  online: boolean;
}

export interface TabContextMenuInput {
  tabId: string;
  tabName: string;
  groupId: string | null;
  groups: readonly TabGroup[];
  hasOtherTabs: boolean;
  shareEnabled?: boolean;
  shareDevices?: readonly TabContextMenuShareDevice[];
}

interface GroupPopoverState {
  element: HTMLElement;
  input: HTMLInputElement;
  collapseButton: HTMLButtonElement;
  anchor: HTMLElement;
  groupId: string;
  collapsed: boolean;
  callbacks: GroupPopoverCallbacks;
  controller: AbortController;
}

interface TabContextMenuState {
  element: HTMLElement;
  anchorPoint: { x: number; y: number };
  callbacks: TabContextMenuCallbacks;
  controller: AbortController;
}

const VIEWPORT_MARGIN = 8;
const MENU_GAP = 6;

function containsTarget(element: HTMLElement | null, target: Node | null): boolean {
  return !!element && !!target && element.contains(target);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

/**
 * Popovers de edición de grupo y menús contextuales de pestaña.
 * No conoce el estado del shell: sólo dibuja y emite callbacks.
 */
export class TabGroupUI {
  private readonly root: HTMLElement;
  private readonly controller = new AbortController();
  private popover: GroupPopoverState | null = null;
  private contextMenu: TabContextMenuState | null = null;
  private destroyed = false;

  constructor(root?: HTMLElement) {
    this.root = root ?? document.body;
    const signal = this.controller.signal;
    document.addEventListener('pointerdown', this.onDocumentPointerDown, {
      capture: true,
      signal
    });
    document.addEventListener('keydown', this.onDocumentKeyDown, {
      capture: true,
      signal
    });
    window.addEventListener('resize', this.onWindowResize, { signal });
    window.addEventListener('blur', this.onWindowBlur, { signal });
    document.addEventListener('scroll', this.onDocumentScroll, {
      capture: true,
      signal
    });
  }

  /* ------------------------------------------------------------------ */
  /* Popover de grupo                                                    */
  /* ------------------------------------------------------------------ */

  openGroupPopover(
    anchor: HTMLElement,
    group: TabGroup,
    callbacks: GroupPopoverCallbacks
  ): void {
    if (this.destroyed) {
      return;
    }
    this.closeTabContextMenu();

    const existing = this.popover;
    if (existing) {
      existing.controller.abort();
      existing.callbacks.onClose?.();
      existing.element.remove();
      this.popover = null;
    }

    const element = document.createElement('div');
    element.className = 'uv-tab-group-popover';
    element.setAttribute('role', 'dialog');
    element.setAttribute('aria-label', 'Editar grupo');
    element.dataset.groupId = group.id;
    element.dataset.groupColor = group.color;

    const swatches = TAB_GROUP_COLORS.map(
      (spec) => `
        <button type="button" class="uv-group-swatch" data-color="${spec.id}" title="${escapeAttr(spec.label)}" aria-label="${escapeHtml(spec.label)}" aria-pressed="${spec.id === group.color}"></button>`
    ).join('');

    element.innerHTML = `
      <div class="uv-group-popover-input-wrap">
        <input type="text" class="uv-tab-group-input" placeholder="Nombre del grupo" aria-label="Nombre del grupo" autocomplete="off" spellcheck="false">
      </div>
      <div class="uv-group-swatches" role="group" aria-label="Color del grupo">
        ${swatches}
        <button type="button" class="uv-group-swatch-auto" title="Color automático">Auto</button>
      </div>
      <div class="uv-group-popover-sep" role="separator"></div>
      <div class="uv-group-popover-actions">
        <button type="button" class="uv-group-popover-btn" data-action="collapse"></button>
        <button type="button" class="uv-group-popover-btn" data-action="ungroup">Desagrupar</button>
        <button type="button" class="uv-group-popover-btn danger" data-action="close-group">Cerrar grupo</button>
      </div>`;

    const input = element.querySelector<HTMLInputElement>('.uv-tab-group-input');
    const collapseButton = element.querySelector<HTMLButtonElement>(
      '[data-action="collapse"]'
    );
    if (!input || !collapseButton) {
      return;
    }
    input.value = group.title;

    const popoverController = new AbortController();
    this.root.appendChild(element);
    this.popover = {
      element,
      input,
      collapseButton,
      anchor,
      groupId: group.id,
      collapsed: group.collapsed,
      callbacks,
      controller: popoverController
    };

    this.updateGroupPopover(group);
    this.positionGroupPopover();
    this.bindGroupPopoverEvents(element, popoverController.signal);

    window.setTimeout(() => {
      if (this.popover?.element !== element) {
        return;
      }
      input.focus();
      input.select();
    }, 20);
  }

  updateGroupPopover(group: TabGroup): void {
    const state = this.popover;
    if (!state || state.groupId !== group.id) {
      return;
    }
    // El shell re-renderiza la barra al renombrar/colorear/contraer: el ancla
    // anterior queda desconectada y hay que reenlazarla.
    const freshAnchor = Array.from(
      document.querySelectorAll<HTMLElement>('.uv-tab-group-header')
    ).find((element) => element.dataset.groupId === group.id);
    if (freshAnchor) {
      state.anchor = freshAnchor;
    }
    state.collapsed = group.collapsed;
    state.element.dataset.groupColor = group.color;
    state.element.setAttribute(
      'aria-label',
      group.title ? `Editar grupo «${group.title}»` : 'Editar grupo sin nombre'
    );
    state.collapseButton.textContent = group.collapsed
      ? 'Expandir grupo'
      : 'Contraer grupo';
    state.element
      .querySelectorAll<HTMLButtonElement>('.uv-group-swatch[data-color]')
      .forEach((swatch) => {
        swatch.setAttribute('aria-pressed', String(swatch.dataset.color === group.color));
      });
    if (document.activeElement !== state.input && state.input.value !== group.title) {
      state.input.value = group.title;
    }
    this.positionGroupPopover();
  }

  updateGroupPopoverAnchor(anchor: HTMLElement | null): void {
    if (!this.popover || !anchor) {
      return;
    }
    this.popover.anchor = anchor;
    this.positionGroupPopover();
  }

  closeGroupPopover(restoreFocus = false): void {
    const state = this.popover;
    if (!state) {
      return;
    }
    this.popover = null;
    state.controller.abort();
    state.element.remove();
    state.callbacks.onClose?.();
    if (restoreFocus && state.anchor.isConnected) {
      state.anchor.focus();
    }
  }

  isGroupPopoverOpen(): boolean {
    return this.popover !== null;
  }

  getOpenPopoverGroupId(): string | null {
    return this.popover?.groupId ?? null;
  }

  private bindGroupPopoverEvents(element: HTMLElement, signal: AbortSignal): void {
    const input = element.querySelector<HTMLInputElement>('.uv-tab-group-input');
    const swatches = element.querySelector<HTMLElement>('.uv-group-swatches');
    const actions = element.querySelector<HTMLElement>('.uv-group-popover-actions');

    input?.addEventListener(
      'input', () => {
        const state = this.popover;
        if (!state || state.element !== element) {
          return;
        }
        state.callbacks.onRename(state.groupId, input.value);
      },
      { signal }
    );

    input?.addEventListener(
      'keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          this.closeGroupPopover(true);
        }
      },
      { signal }
    );

    swatches?.addEventListener(
      'click', (event) => {
        const target = event.target as HTMLElement | null;
        const button = target?.closest<HTMLButtonElement>('button');
        const state = this.popover;
        if (!button || !state || state.element !== element) {
          return;
        }
        if (button.classList.contains('uv-group-swatch-auto')) {
          state.callbacks.onColorChange(state.groupId, null);
          return;
        }
        const color = button.dataset.color;
        if (isKnownColor(color)) {
          this.updatePopoverSwatches(element, color);
          state.callbacks.onColorChange(state.groupId, color);
        }
      },
      { signal }
    );

    actions?.addEventListener(
      'click', (event) => {
        const target = event.target as HTMLElement | null;
        const button = target?.closest<HTMLButtonElement>('[data-action]');
        const state = this.popover;
        if (!button || !state || state.element !== element) {
          return;
        }
        const action = button.dataset.action;
        if (action === 'collapse') {
          state.collapsed = !state.collapsed;
          state.collapseButton.textContent = state.collapsed
            ? 'Expandir grupo'
            : 'Contraer grupo';
          state.callbacks.onToggleCollapse(state.groupId);
          return;
        }
        if (action === 'ungroup') {
          state.callbacks.onUngroup(state.groupId);
          this.closeGroupPopover();
          return;
        }
        if (action === 'close-group') {
          state.callbacks.onCloseGroup(state.groupId);
          this.closeGroupPopover();
        }
      },
      { signal }
    );
  }

  private updatePopoverSwatches(element: HTMLElement, color: TabGroupColor): void {
    element
      .querySelectorAll<HTMLButtonElement>('.uv-group-swatch[data-color]')
      .forEach((swatch) => {
        swatch.setAttribute('aria-pressed', String(swatch.dataset.color === color));
      });
  }

  private positionGroupPopover(): void {
    const state = this.popover;
    if (!state || !state.anchor.isConnected) {
      return;
    }
    const anchorRect = state.anchor.getBoundingClientRect();
    const element = state.element;
    const width = Math.min(300, window.innerWidth - VIEWPORT_MARGIN * 2);
    element.style.width = `${width}px`;
    element.style.maxHeight = '';

    const height = element.offsetHeight;
    const spaceBelow = window.innerHeight - anchorRect.bottom - MENU_GAP - VIEWPORT_MARGIN;
    const spaceAbove = anchorRect.top - MENU_GAP - VIEWPORT_MARGIN;

    let top = anchorRect.bottom + MENU_GAP;
    let maxHeight = Math.max(180, spaceBelow);
    if (height > spaceBelow && spaceAbove > spaceBelow) {
      maxHeight = Math.max(180, spaceAbove);
      top = Math.max(VIEWPORT_MARGIN, anchorRect.top - Math.min(height, maxHeight) - MENU_GAP);
    }

    element.style.maxHeight = `${maxHeight}px`;
    element.style.left = `${clamp(
      anchorRect.left,
      VIEWPORT_MARGIN,
      window.innerWidth - width - VIEWPORT_MARGIN
    )}px`;
    element.style.top = `${Math.max(VIEWPORT_MARGIN, top)}px`;
  }

  /* ------------------------------------------------------------------ */
  /* Menú contextual de pestaña                                          */
  /* ------------------------------------------------------------------ */

  openTabContextMenu(
    x: number,
    y: number,
    input: TabContextMenuInput,
    callbacks: TabContextMenuCallbacks
  ): void {
    if (this.destroyed) {
      return;
    }
    this.closeGroupPopover();

    const previous = this.contextMenu;
    if (previous) {
      previous.callbacks.onClose?.();
      previous.element.remove();
      this.contextMenu = null;
    }

    const element = document.createElement('div');
    element.className = 'uv-tab-context-menu';
    element.setAttribute('role', 'menu');
    element.setAttribute('aria-label', `Opciones de ${input.tabName}`);
    element.tabIndex = -1;

    const otherGroups = input.groups.filter((group) => group.id !== input.groupId);
    const activate = (callback: () => void): (() => void) => {
      return () => {
        this.closeTabContextMenu();
        callback();
      };
    };

    appendContextItem(
      element,
      'Añadir a un nuevo grupo',
      activate(() => {
        callbacks.onAddToNewGroup(input.tabId);
      })
    );

    if (!input.groupId && input.groups.length > 0) {
      appendContextSection(element, 'Añadir al grupo');
      for (const group of input.groups) {
        appendContextGroupItem(
          element,
          group,
          activate(() => {
            callbacks.onAddToGroup(input.tabId, group.id);
          })
        );
      }
    } else if (input.groupId) {
      if (otherGroups.length > 0) {
        appendContextSection(element, 'Mover al grupo');
        for (const group of otherGroups) {
          appendContextGroupItem(
            element,
            group,
            activate(() => {
              callbacks.onAddToGroup(input.tabId, group.id);
            })
          );
        }
      }
      appendContextItem(
        element,
        'Quitar del grupo',
        activate(() => {
          callbacks.onRemoveFromGroup(input.tabId);
        })
      );
      const currentGroupId = input.groupId;
      appendContextItem(
        element,
        'Editar grupo…',
        activate(() => {
          callbacks.onEditGroup(currentGroupId);
        })
      );
    }

    appendContextSeparator(element);
    if (callbacks.onOpenInSplit && input.hasOtherTabs) {
      const openInSplit = callbacks.onOpenInSplit;
      appendContextItem(
        element,
        'Abrir en vista dividida',
        activate(() => {
          openInSplit(input.tabId);
        })
      );
    }
    if (callbacks.onOpenFileLocation) {
      const openLocation = callbacks.onOpenFileLocation;
      appendContextItem(
        element,
        'Abrir ubicación del archivo',
        activate(() => {
          openLocation(input.tabId);
        })
      );
    }

    if (input.shareEnabled) {
      const devices = input.shareDevices ?? [];
      appendContextSeparator(element);
      if (devices.length > 0 && callbacks.onSendToDevice) {
        const sendToDevice = callbacks.onSendToDevice;
        appendContextSection(element, 'Enviar a dispositivo');
        for (const dev of devices) {
          appendShareDeviceItem(
            element,
            dev.name,
            dev.online,
            activate(() => {
              sendToDevice(input.tabId, dev.id);
            })
          );
        }
      } else if (callbacks.onOpenShareDevices) {
        const openDevices = callbacks.onOpenShareDevices;
        appendContextItem(
          element,
          'Emparejar dispositivo…',
          activate(() => {
            openDevices();
          })
        );
      }
      if (callbacks.onQuickShareQr) {
        const quickQr = callbacks.onQuickShareQr;
        appendContextItem(
          element,
          'Compartir por QR rápido…',
          activate(() => {
            quickQr(input.tabId);
          })
        );
      }
    }

    if (callbacks.onOpenFileLocation || input.shareEnabled) {
      appendContextSeparator(element);
    }
    appendContextItem(
      element,
      'Cerrar pestaña',
      activate(() => {
        callbacks.onCloseTab(input.tabId);
      })
    );
    appendContextItem(
      element,
      'Cerrar otras pestañas',
      activate(() => {
        callbacks.onCloseOtherTabs(input.tabId);
      }),
      !input.hasOtherTabs
    );

    const menuController = new AbortController();
    this.root.appendChild(element);
    this.contextMenu = {
      element,
      anchorPoint: { x, y },
      callbacks,
      controller: menuController
    };

    this.positionContextMenu();
    this.bindContextMenuEvents(element, menuController.signal);

    requestAnimationFrame(() => {
      if (this.contextMenu?.element !== element) {
        return;
      }
      this.contextMenuItems()[0]?.focus();
    });
  }

  closeTabContextMenu(): void {
    const state = this.contextMenu;
    if (!state) {
      return;
    }
    this.contextMenu = null;
    state.controller.abort();
    state.element.remove();
    state.callbacks.onClose?.();
  }

  isTabContextMenuOpen(): boolean {
    return this.contextMenu !== null;
  }

  closeAll(): void {
    this.closeGroupPopover();
    this.closeTabContextMenu();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.controller.abort();
    this.popover?.element.remove();
    this.contextMenu?.element.remove();
    this.popover = null;
    this.contextMenu = null;
  }

  private contextMenuItems(): HTMLButtonElement[] {
    const element = this.contextMenu?.element;
    if (!element) {
      return [];
    }
    return Array.from(
      element.querySelectorAll<HTMLButtonElement>('.uv-tab-context-item:not([disabled])')
    );
  }

  private bindContextMenuEvents(element: HTMLElement, signal: AbortSignal): void {
    element.addEventListener(
      'keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          this.closeTabContextMenu();
          return;
        }

        const items = this.contextMenuItems();
        if (items.length === 0) {
          return;
        }
        const current = (event.target as HTMLElement).closest<HTMLButtonElement>(
          '.uv-tab-context-item'
        );
        const index = current ? items.indexOf(current) : -1;

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (index === -1) {
            items[event.key === 'ArrowDown' ? 0 : items.length - 1]?.focus();
            return;
          }
          const nextIndex =
            event.key === 'ArrowDown'
              ? (index + 1) % items.length
              : (index - 1 + items.length) % items.length;
          items[nextIndex]?.focus();
          return;
        }

        if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          items[event.key === 'Home' ? 0 : items.length - 1]?.focus();
          return;
        }

        if (event.key === 'Enter' || event.key === ' ') {
          if (!current || current.disabled) {
            return;
          }
          event.preventDefault();
          current.click();
        }
      },
      { signal }
    );
  }

  private positionContextMenu(): void {
    const state = this.contextMenu;
    if (!state) {
      return;
    }
    const element = state.element;
    const width = element.offsetWidth;
    const height = element.offsetHeight;

    let left = state.anchorPoint.x;
    let top = state.anchorPoint.y;

    if (left + width > window.innerWidth - VIEWPORT_MARGIN) {
      left = state.anchorPoint.x - width;
    }
    if (top + height > window.innerHeight - VIEWPORT_MARGIN) {
      top = state.anchorPoint.y - height;
    }

    element.style.left = `${clamp(
      left,
      VIEWPORT_MARGIN,
      Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)
    )}px`;
    element.style.top = `${clamp(
      top,
      VIEWPORT_MARGIN,
      Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN)
    )}px`;
  }

  /* ------------------------------------------------------------------ */
  /* Eventos globales                                                    */
  /* ------------------------------------------------------------------ */

  private readonly onDocumentPointerDown = (event: PointerEvent): void => {
    const target = event.target as Node | null;
    if (!target) {
      return;
    }

    const popover = this.popover;
    if (
      popover &&
      !containsTarget(popover.element, target) &&
      !containsTarget(popover.anchor, target)
    ) {
      this.closeGroupPopover();
    }

    const menu = this.contextMenu;
    if (menu && !containsTarget(menu.element, target)) {
      this.closeTabContextMenu();
    }
  };

  private readonly onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') {
      return;
    }
    if (this.contextMenu) {
      event.preventDefault();
      event.stopPropagation();
      this.closeTabContextMenu();
      return;
    }
    if (this.popover) {
      event.preventDefault();
      event.stopPropagation();
      this.closeGroupPopover(true);
    }
  };

  private readonly onWindowResize = (): void => {
    if (this.popover) {
      this.positionGroupPopover();
    }
    if (this.contextMenu) {
      this.positionContextMenu();
    }
  };

  private readonly onWindowBlur = (): void => {
    this.closeAll();
  };

  private readonly onDocumentScroll = (event: Event): void => {
    const target = event.target as Node | null;
    if (
      (this.popover && containsTarget(this.popover.element, target)) ||
      (this.contextMenu && containsTarget(this.contextMenu.element, target))
    ) {
      return;
    }
    if (target instanceof HTMLElement && target.classList.contains('uv-tabs')) {
      if (this.popover && this.popover.anchor.isConnected) {
        this.positionGroupPopover();
      }
      if (this.contextMenu) {
        this.closeTabContextMenu();
      }
      return;
    }
    if (this.popover) {
      this.closeGroupPopover();
    }
    if (this.contextMenu) {
      this.closeTabContextMenu();
    }
  };
}

function isKnownColor(value: string | undefined): value is TabGroupColor {
  return TAB_GROUP_COLORS.some((spec) => spec.id === value);
}

function appendContextItem(
  menu: HTMLElement,
  label: string,
  onActivate: () => void,
  disabled = false
): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'uv-tab-context-item';
  button.setAttribute('role', 'menuitem');
  button.tabIndex = -1;
  button.textContent = label;
  button.disabled = disabled;
  button.addEventListener('click', () => {
    if (!button.disabled) {
      onActivate();
    }
  });
  menu.appendChild(button);
}

function appendContextGroupItem(
  menu: HTMLElement,
  group: TabGroup,
  onActivate: () => void
): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'uv-tab-context-item uv-tab-context-group-item';
  button.setAttribute('role', 'menuitem');
  button.tabIndex = -1;
  button.dataset.groupColor = group.color;

  const dot = document.createElement('span');
  dot.className = 'uv-tab-context-dot';
  dot.setAttribute('aria-hidden', 'true');

  const name = document.createElement('span');
  name.className = 'uv-tab-context-item-label';
  name.textContent = group.title || 'Sin nombre';

  button.append(dot, name);
  button.addEventListener('click', onActivate);
  menu.appendChild(button);
}

function appendContextSection(menu: HTMLElement, label: string): void {
  const section = document.createElement('div');
  section.className = 'uv-tab-context-section';
  section.setAttribute('role', 'presentation');
  section.textContent = label;
  menu.appendChild(section);
}

function appendContextSeparator(menu: HTMLElement): void {
  const separator = document.createElement('div');
  separator.className = 'uv-tab-context-sep';
  separator.setAttribute('role', 'separator');
  menu.appendChild(separator);
}

function appendShareDeviceItem(
  menu: HTMLElement,
  name: string,
  online: boolean,
  onActivate: () => void
): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'uv-tab-context-item uv-tab-context-group-item';
  button.setAttribute('role', 'menuitem');
  button.tabIndex = -1;

  const dot = document.createElement('span');
  dot.className = `uv-tab-context-share-dot${online ? ' online' : ''}`;
  dot.setAttribute('aria-hidden', 'true');

  const label = document.createElement('span');
  label.className = 'uv-tab-context-item-label';
  label.textContent = name;

  button.append(dot, label);
  button.addEventListener('click', onActivate);
  menu.appendChild(button);
}