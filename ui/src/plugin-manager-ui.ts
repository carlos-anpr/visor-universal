import type { InstalledPluginInfo } from './types.js';
import { icons } from './icons.js';
import { escapeAttr, escapeHtml, plural } from './util.js';

export interface PluginManagerHost {
  listPlugins(): InstalledPluginInfo[];
  installPackageDialog(): Promise<void>;
  installFolderDialog(): Promise<void>;
  setEnabled(plugin: InstalledPluginInfo, enabled: boolean): Promise<void>;
  uninstall(plugin: InstalledPluginInfo): Promise<void>;
}

type InstallKind = 'package' | 'folder';

const CAPABILITY_LABELS: Record<string, string> = {
  read: 'lectura',
  write: 'edición',
  search: 'búsqueda',
  print: 'impresión',
  export: 'exportación',
  backend: 'motor nativo',
  share: 'compartir en red local'
};

function capabilityLabel(capability: string): string {
  return CAPABILITY_LABELS[capability.toLowerCase()] ?? capability;
}

/**
 * Gestor visual de plugins: lista, activa/desactiva, desinstala con
 * confirmación en línea e instala desde paquete o carpeta. Se refresca solo.
 */
export class PluginManagerUI {
  private readonly root: HTMLElement;
  private readonly host: PluginManagerHost;
  private overlay: HTMLElement | null = null;
  private previouslyFocused: HTMLElement | null = null;
  private pending = new Set<string>();
  private confirming = new Set<string>();
  private busy = false;

  constructor(root: HTMLElement, host: PluginManagerHost) {
    this.root = root;
    this.host = host;
    document.addEventListener('keydown', this.handleKeyDown, true);
  }

  isOpen(): boolean {
    return this.overlay !== null;
  }

  toggle(): void {
    if (this.isOpen()) {
      this.close();
    } else {
      this.open();
    }
  }

  open(): void {
    if (this.overlay) {
      return;
    }
    this.previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const overlay = document.createElement('div');
    overlay.className = 'uv-modal-backdrop uv-plugin-manager-backdrop';
    overlay.innerHTML = `
      <div class="uv-modal uv-plugin-manager" role="dialog" aria-modal="true" aria-labelledby="uv-pm-title">
        <header class="uv-modal-header">
          <div class="uv-modal-heading">
            <div class="uv-modal-icon">${icons.plugins}</div>
            <div class="uv-modal-heading-text">
              <h2 class="uv-modal-title" id="uv-pm-title">Gestión de plugins</h2>
              <p class="uv-modal-subtitle">Instala, activa o desinstala extensiones sin reiniciar Visor Universal.</p>
            </div>
          </div>
          <button type="button" class="uv-modal-close" data-action="close" title="Cerrar (Esc)" aria-label="Cerrar gestor de plugins">${icons.close}</button>
        </header>

        <div class="uv-pm-toolbar">
          <button type="button" class="uv-btn uv-btn-primary" data-action="install-package">
            ${icons.package}<span>Instalar paquete .uvplugin…</span>
          </button>
          <button type="button" class="uv-btn" data-action="install-folder">
            ${icons.folder}<span>Instalar desde carpeta…</span>
          </button>
          <span class="uv-pm-count" data-ref="count"></span>
        </div>

        <div class="uv-pm-list" data-ref="list" role="list"></div>

        <footer class="uv-modal-footer">
          <span>Los cambios se aplican al instante, también en las pestañas abiertas.</span>
          <span class="uv-modal-footer-hint"><kbd class="uv-kbd">Esc</kbd> para cerrar</span>
        </footer>
      </div>`;

    this.root.appendChild(overlay);
    this.overlay = overlay;

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        this.close();
      }
    });
    overlay.addEventListener('click', this.handleClick);
    overlay.addEventListener('change', this.handleChange);
    overlay.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') {
        return;
      }
      const focusables = Array.from(
        overlay.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.offsetParent !== null);
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) {
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    this.render();
    window.setTimeout(() => {
      this.overlay
        ?.querySelector<HTMLElement>('[data-action="close"]')
        ?.focus();
    }, 30);
  }

  close(): void {
    if (!this.overlay) {
      return;
    }
    this.overlay.remove();
    this.overlay = null;
    this.pending.clear();
    this.confirming.clear();
    window.setTimeout(() => this.previouslyFocused?.focus?.(), 30);
  }

  /** Vuelve a pintar la lista si el gestor está abierto. */
  refresh(): void {
    this.render();
  }

  private render(): void {
    if (!this.overlay) {
      return;
    }

    const plugins = this.host.listPlugins();
    const enabledCount = plugins.filter((plugin) => plugin.enabled).length;
    const count = this.overlay.querySelector<HTMLElement>('[data-ref="count"]');
    if (count) {
      count.textContent = `${plugins.length} ${plural(plugins.length, 'plugin instalado', 'plugins instalados')} · ${enabledCount} ${plural(enabledCount, 'activo', 'activos')}`;
    }

    const list = this.overlay.querySelector<HTMLElement>('[data-ref="list"]');
    if (!list) {
      return;
    }

    const packageButton = this.overlay.querySelector<HTMLButtonElement>(
      '[data-action="install-package"]'
    );
    const folderButton = this.overlay.querySelector<HTMLButtonElement>(
      '[data-action="install-folder"]'
    );
    if (packageButton) {
      packageButton.disabled = this.busy;
    }
    if (folderButton) {
      folderButton.disabled = this.busy;
    }

    const scrollTop = list.scrollTop;

    if (plugins.length === 0) {
      list.innerHTML = `
        <div class="uv-pm-empty">
          <div class="uv-pm-empty-icon">${icons.plugins}</div>
          <h3>No hay plugins instalados</h3>
          <p>Instala un paquete <code>.uvplugin</code> o una carpeta con <code>manifest.json</code> para empezar a abrir documentos.</p>
        </div>`;
      return;
    }

    list.innerHTML = plugins.map((plugin) => this.renderCard(plugin)).join('');
    list.scrollTop = scrollTop;
  }

  private renderCard(plugin: InstalledPluginInfo): string {
    const manifest = plugin.manifest;
    const pending = this.pending.has(manifest.id) || this.busy;
    const confirming = this.confirming.has(manifest.id);
    const extensions = manifest.extensions.length
      ? manifest.extensions
          .map((extension) => `<span class="uv-chip">.${escapeHtml(extension)}</span>`)
          .join('')
      : manifest.kind === 'extension'
        ? '<span class="uv-chip">Extensión del shell</span>'
        : '<span class="uv-pm-noext">Sin extensiones declaradas</span>';

    const capabilities = manifest.capabilities.length
      ? `<span class="uv-pm-caps">${manifest.capabilities
          .map((cap) => escapeHtml(capabilityLabel(cap)))
          .join(' · ')}</span>`
      : '';

    return `
      <article class="uv-pm-card${plugin.enabled ? '' : ' uv-pm-card-disabled'}" data-plugin-id="${escapeAttr(manifest.id)}" role="listitem">
        <div class="uv-pm-avatar">${icons.plugins}</div>
        <div class="uv-pm-info">
          <div class="uv-pm-heading">
            <h3 class="uv-pm-name">${escapeHtml(manifest.name)}</h3>
            <span class="uv-pm-version">v${escapeHtml(manifest.version)}</span>
            <span class="uv-pill ${plugin.enabled ? 'uv-pill-success' : 'uv-pill-muted'}">${plugin.enabled ? 'Activo' : 'Desactivado'}</span>
            ${plugin.bundled ? '<span class="uv-pill uv-pill-neutral">Incluido</span>' : ''}
          </div>
          <p class="uv-pm-author">por ${escapeHtml(manifest.author || 'Autor desconocido')}</p>
          <p class="uv-pm-desc">${escapeHtml(manifest.description || 'Sin descripción.')}</p>
          <div class="uv-pm-meta">
            <div class="uv-pm-chips">${extensions}</div>
            ${capabilities}
          </div>
        </div>
        <div class="uv-pm-actions">
          <label class="uv-switch" title="${plugin.enabled ? 'Desactivar plugin' : 'Activar plugin'}">
            <input
              type="checkbox"
              data-action="toggle"
              ${plugin.enabled ? 'checked' : ''}
              ${pending ? 'disabled' : ''}
              aria-label="${plugin.enabled ? 'Desactivar' : 'Activar'} ${escapeAttr(manifest.name)}"
            >
            <span class="uv-switch-track"><span class="uv-switch-thumb"></span></span>
          </label>
          ${
            confirming
              ? `<div class="uv-pm-confirm">
                   <span class="uv-pm-confirm-text">¿Desinstalar «${escapeHtml(manifest.name)}»?</span>
                   <div class="uv-pm-confirm-actions">
                     <button type="button" class="uv-btn-sm uv-btn-danger" data-action="confirm-uninstall" ${pending ? 'disabled' : ''}>Sí, desinstalar</button>
                     <button type="button" class="uv-btn-sm" data-action="cancel-uninstall">Cancelar</button>
                   </div>
                 </div>`
              : `<button type="button" class="uv-btn-sm uv-btn-danger-ghost" data-action="uninstall" ${pending ? 'disabled' : ''}>
                   ${icons.trash}<span>Desinstalar</span>
                 </button>`
          }
        </div>
      </article>`;
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !this.overlay) {
      return;
    }
    const overlays = document.querySelectorAll<HTMLElement>('.uv-modal-backdrop');
    if (overlays.length > 0 && overlays[overlays.length - 1] !== this.overlay) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.close();
  };

  private handleClick = (event: Event): void => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!target) {
      return;
    }
    const action = target.dataset.action;

    if (action === 'close') {
      this.close();
      return;
    }
    if (action === 'install-package') {
      void this.runInstall('package');
      return;
    }
    if (action === 'install-folder') {
      void this.runInstall('folder');
      return;
    }

    const card = target.closest<HTMLElement>('[data-plugin-id]');
    const pluginId = card?.dataset.pluginId;
    if (!pluginId) {
      return;
    }
    const plugin = this.host.listPlugins().find((item) => item.manifest.id === pluginId);
    if (!plugin) {
      return;
    }

    if (action === 'uninstall') {
      this.confirming.add(pluginId);
      this.render();
    } else if (action === 'cancel-uninstall') {
      this.confirming.delete(pluginId);
      this.render();
    } else if (action === 'confirm-uninstall') {
      void this.runUninstall(plugin);
    }
  };

  private handleChange = (event: Event): void => {
    const input = event.target as HTMLInputElement;
    if (!input.matches('input[data-action="toggle"]')) {
      return;
    }
    const card = input.closest<HTMLElement>('[data-plugin-id]');
    const pluginId = card?.dataset.pluginId;
    if (!pluginId) {
      return;
    }
    const plugin = this.host.listPlugins().find((item) => item.manifest.id === pluginId);
    if (!plugin) {
      return;
    }

    const enabled = input.checked;
    this.pending.add(pluginId);
    input.disabled = true;

    void (async () => {
      try {
        await this.host.setEnabled(plugin, enabled);
      } catch {
        // El host ya muestra el toast de error; se restaura el estado visual.
      } finally {
        this.pending.delete(pluginId);
        this.render();
      }
    })();
  };

  private async runInstall(kind: InstallKind): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.render();
    try {
      if (kind === 'package') {
        await this.host.installPackageDialog();
      } else {
        await this.host.installFolderDialog();
      }
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async runUninstall(plugin: InstalledPluginInfo): Promise<void> {
    const pluginId = plugin.manifest.id;
    this.pending.add(pluginId);
    this.confirming.delete(pluginId);
    this.render();
    try {
      await this.host.uninstall(plugin);
    } catch {
      // El host ya muestra el toast de error.
    } finally {
      this.pending.delete(pluginId);
      this.render();
    }
  }
}
