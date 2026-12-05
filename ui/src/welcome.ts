import type { InstalledPluginInfo } from './types.js';
import { fileIconSvg, fileKindClass, icons } from './icons.js';
import {
  baseName,
  dirName,
  escapeAttr,
  escapeHtml,
  extensionOf,
  humanList,
  plural
} from './util.js';

export interface WelcomeActions {
  openDocument(): void;
  createDocument(anchor: HTMLElement): void;
  openPlugins(): void;
  openRecent(path: string): void;
  clearRecent(): void;
}

function renderRecent(recent: string[]): string {
  if (recent.length === 0) {
    return '';
  }
  const items = recent
    .map((path) => {
      const extension = extensionOf(path);
      return `
        <button type="button" class="uv-recent-item" data-recent="${escapeAttr(path)}" title="${escapeAttr(path)}">
          <span class="uv-file-tile ${fileKindClass(extension)}">${fileIconSvg(extension)}</span>
          <span class="uv-recent-info">
            <span class="uv-recent-name">${escapeHtml(baseName(path))}</span>
            <span class="uv-recent-path">${escapeHtml(dirName(path) || path)}</span>
          </span>
          <span class="uv-recent-arrow">${icons.arrowRight}</span>
        </button>`;
    })
    .join('');

  return `
    <section class="uv-recent" aria-label="Archivos recientes">
      <div class="uv-recent-header">
        <h2 class="uv-recent-title">Archivos recientes</h2>
        <button type="button" class="uv-link-btn" data-action="clear-recent">Limpiar lista</button>
      </div>
      <div class="uv-recent-list">${items}</div>
    </section>`;
}

/** Dibuja la pantalla de bienvenida con formatos dinámicos y archivos recientes. */
export function renderWelcome(
  root: HTMLElement,
  plugins: InstalledPluginInfo[],
  recent: string[],
  actions: WelcomeActions
): void {
  const enabledPlugins = plugins.filter((plugin) => plugin.enabled);
  const extensions = Array.from(
    new Set(enabledPlugins.flatMap((plugin) => plugin.manifest.extensions))
  ).sort((a, b) => a.localeCompare(b, 'es'));

  const formatsText = extensions.length
    ? humanList(extensions.map((extension) => `.${extension}`))
    : '';

  const subtitle = formatsText
    ? `Abre y edita documentos ${formatsText} con plugins instalables, 100% offline.`
    : 'Instala tu primer plugin para empezar a abrir documentos, 100% offline.';

  const formatChips = extensions.length
    ? `<span class="uv-formats-label">Formatos compatibles</span>${extensions
        .map((extension) => `<span class="uv-format-chip">.${escapeHtml(extension)}</span>`)
        .join('')}`
    : '<span class="uv-formats-empty">Aún no hay formatos compatibles</span>';

  const pluginSummary = enabledPlugins.length
    ? `${enabledPlugins.length} ${plural(enabledPlugins.length, 'plugin activo', 'plugins activos')} · ${extensions.length} ${plural(extensions.length, 'formato', 'formatos')}`
    : 'Ningún plugin activo';

  root.innerHTML = `
    <div class="uv-welcome-inner">
      <div class="uv-logo" aria-hidden="true">${icons.appMark}</div>
      <h1 class="uv-welcome-title">Visor Universal</h1>
      <p class="uv-welcome-subtitle">${escapeHtml(subtitle)}</p>

      <div class="uv-formats">${formatChips}</div>
      <div class="uv-plugin-summary">${escapeHtml(pluginSummary)}</div>

      <div class="uv-welcome-actions">
        <button type="button" class="uv-btn uv-btn-primary uv-btn-lg" data-action="open">
          ${icons.open}
          <span>Abrir documento…</span>
          <kbd class="uv-kbd">Ctrl+O</kbd>
        </button>
        <button type="button" class="uv-btn uv-btn-lg" data-action="new" aria-haspopup="menu" aria-controls="uv-newdoc-menu" aria-expanded="false">
          ${icons.plus}
          <span>Nuevo documento…</span>
          <kbd class="uv-kbd">Ctrl+N</kbd>
        </button>
        <button type="button" class="uv-btn uv-btn-lg" data-action="plugins">
          ${icons.plugins}
          <span>Gestionar plugins…</span>
        </button>
      </div>

      <button type="button" class="uv-dropzone" data-action="dropzone">
        <span class="uv-dropzone-icon">${icons.package}</span>
        <span class="uv-dropzone-title">Arrastra aquí un documento o un paquete <code>.uvplugin</code></span>
        <span class="uv-dropzone-hint">También puedes hacer clic para buscar un archivo</span>
      </button>

      ${renderRecent(recent)}

      <p class="uv-welcome-footnote">Todo se procesa localmente en tu equipo. Sin conexión y sin conversiones.</p>
    </div>`;

  root.querySelector<HTMLElement>('[data-action="open"]')?.addEventListener('click', () => {
    actions.openDocument();
  });
  root.querySelector<HTMLElement>('[data-action="dropzone"]')?.addEventListener('click', () => {
    actions.openDocument();
  });
  root.querySelector<HTMLElement>('[data-action="new"]')?.addEventListener('click', (event) => {
    const anchor = event.currentTarget as HTMLElement | null;
    if (anchor) {
      actions.createDocument(anchor);
    }
  });
  root.querySelectorAll<HTMLElement>('[data-action="plugins"]').forEach((element) => {
    element.addEventListener('click', () => actions.openPlugins());
  });
  root
    .querySelector<HTMLElement>('[data-action="clear-recent"]')
    ?.addEventListener('click', () => actions.clearRecent());
  root.querySelectorAll<HTMLElement>('[data-recent]').forEach((element) => {
    element.addEventListener('click', () => {
      const path = element.dataset.recent;
      if (path) {
        actions.openRecent(path);
      }
    });
  });
}
