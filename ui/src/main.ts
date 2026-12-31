import type {
  ArchiveExtractResult,
  ArchiveHostApi,
  ArchiveListing,
  EffectiveTheme,
  FileFilter,
  FileMeta,
  InstalledPluginInfo,
  NativePdfRenderer,
  PluginCommand,
  PluginInstance,
  StatusItems,
  TabGroup,
  TabGroupColor,
  ThemeMode
} from './types.js';
import { fileIconSvg, fileKindClass, icons } from './icons.js';
import {
  bytesToBase64,
  errorMessage,
  fallbackFileMeta,
  hasTauri,
  invoke,
  invokeBytes,
  listen,
  normalizeAppState,
  normalizeFileMeta,
  normalizePluginInfo,
  toUint8Array
} from './ipc.js';
import {
  baseName,
  dirName,
  escapeAttr,
  escapeHtml,
  extensionLabel,
  extensionOf,
  plural,
  samePath
} from './util.js';
import { isLinuxHost, PluginLoader, setHostPlatform } from './plugin-loader.js';
import { HostContext } from './host-sdk.js';
import { notify } from './toast.js';
import { showConfirm, showExitDialog, showSaveDiscardCancel } from './dialogs.js';
import { renderWelcome } from './welcome.js';
import { PluginManagerUI } from './plugin-manager-ui.js';
import {
  ShareDevicesUI,
  type QuickQrInfo,
  type ShareStatus,
  type SharedNote
} from './share-ui.js';
import { CommandPaletteUI, type CommandPaletteData } from './command-palette.js';
import {
  addTabToGroup,
  createGroupWithTab,
  getGroupById,
  getGroupTabs,
  isTabGroupColor,
  moveGroupBlock,
  moveTabWithGroups,
  pruneEmptyGroups,
  removeTabFromGroup,
  renameGroup,
  restoreTabGroups,
  serializeTabGroups,
  setGroupCollapsed,
  setGroupColor,
  ungroupTabs
} from './tab-groups.js';
import { TabGroupUI } from './tab-group-ui.js';
import type { GroupPopoverCallbacks, TabContextMenuCallbacks } from './tab-group-ui.js';

type TabMode = 'deferred' | 'loading' | 'ready' | 'unsupported' | 'error';

type NewDocumentKindName = 'md' | 'txt' | 'docx' | 'xlsx' | 'json' | 'html';

interface NewDocumentKind {
  kind: NewDocumentKindName;
  label: string;
  extension: string;
  defaultName: string;
  filterName: string;
  iconExtension: string;
}

/** Catálogo de documentos en blanco que crea el host (`create_new_document`). */
const NEW_DOCUMENT_KINDS: readonly NewDocumentKind[] = [
  {
    kind: 'md',
    label: 'Markdown',
    extension: 'md',
    defaultName: 'nuevo-documento.md',
    filterName: 'Markdown',
    iconExtension: 'md'
  },
  {
    kind: 'docx',
    label: 'Word',
    extension: 'docx',
    defaultName: 'nuevo-documento.docx',
    filterName: 'Documento de Word',
    iconExtension: 'docx'
  },
  {
    kind: 'xlsx',
    label: 'Excel',
    extension: 'xlsx',
    defaultName: 'nueva-hoja.xlsx',
    filterName: 'Hoja de cálculo de Excel',
    iconExtension: 'xlsx'
  },
  {
    kind: 'txt',
    label: 'Texto plano',
    extension: 'txt',
    defaultName: 'nueva-nota.txt',
    filterName: 'Texto plano',
    iconExtension: 'txt'
  },
  {
    kind: 'json',
    label: 'JSON',
    extension: 'json',
    defaultName: 'datos.json',
    filterName: 'JSON',
    iconExtension: 'json'
  },
  {
    kind: 'html',
    label: 'HTML',
    extension: 'html',
    defaultName: 'pagina.html',
    filterName: 'Página HTML',
    iconExtension: 'html'
  }
];

interface Tab {
  id: string;
  filePath: string;
  fileName: string;
  extension: string;
  mode: TabMode;
  plugin: InstalledPluginInfo | null;
  instance: PluginInstance | null;
  host: HostContext | null;
  dirty: boolean;
  status: StatusItems;
  pane: HTMLDivElement;
  container: HTMLDivElement | null;
  errorMessage?: string;
  closed: boolean;
  busy?: boolean;
  loadPromise?: Promise<void>;
  deferredQuiet?: boolean;
  /** Grupo de pestañas al que pertenece (estilo Chrome); `null` si no está agrupada. */
  groupId?: string | null;
}

interface ShellState {
  tabs: Tab[];
  activeTabId: string | null;
  splitLeftTabId: string | null;
  splitRightTabId: string | null;
  splitRatio: number;
  plugins: InstalledPluginInfo[];
  theme: ThemeMode;
  effectiveTheme: EffectiveTheme;
  recent: string[];
  lastTabs: string[];
  tabGroups: TabGroup[];
  /** Grupos leídos de app-state, pendientes de aplicar al restaurar la sesión. */
  savedTabGroups: TabGroup[];
  savedTabGroupMap: Record<string, string>;
}

const STORAGE_SPLIT_RATIO = 'uv-split-ratio';

const state: ShellState = {
  tabs: [],
  activeTabId: null,
  splitLeftTabId: null,
  splitRightTabId: null,
  splitRatio: 0.5,
  plugins: [],
  theme: 'system',
  effectiveTheme: 'light',
  recent: [],
  lastTabs: [],
  tabGroups: [],
  savedTabGroups: [],
  savedTabGroupMap: {}
};

const loader = new PluginLoader();

let appEl!: HTMLElement;
let titlebarEl!: HTMLElement;
let tabsEl!: HTMLElement;
let welcomeEl!: HTMLElement;
let panesEl!: HTMLElement;
let statusLeftEl!: HTMLElement;
let statusCenterEl!: HTMLElement;
let statusRightEl!: HTMLElement;
let statusPluginEl!: HTMLElement;
let openBtn!: HTMLButtonElement;
let saveBtn!: HTMLButtonElement;
let splitBtn!: HTMLButtonElement;
let splitDividerEl!: HTMLElement;
let pluginsBtn!: HTMLButtonElement;
let devicesBtn!: HTMLButtonElement;
let pluginsBadgeEl!: HTMLElement;
let themeToggleBtn!: HTMLButtonElement;
let themeIconEl!: HTMLElement;
let newTabBtn!: HTMLButtonElement;
let tabsPrevBtn!: HTMLButtonElement;
let tabsNextBtn!: HTMLButtonElement;
let tabsMenuBtn!: HTMLButtonElement;
let tabsMenuEl!: HTMLElement;
let newDocMenuEl!: HTMLElement;
let bootScreenEl!: HTMLElement;
let modalRootEl!: HTMLElement;

let pluginManager: PluginManagerUI | null = null;
let tabGroupUI: TabGroupUI | null = null;
let shareDevicesUI: ShareDevicesUI | null = null;
let commandPalette: CommandPaletteUI | null = null;
let shareStatus: ShareStatus | null = null;
const SHARE_PLUGIN_ID = 'visor-share';
const GROUP_COLLAPSE_ANIM_MS = 170;
const collapsingGroupTimers = new Map<string, number>();
/** Hasta restaurar la sesión no se sobrescribe la caché local de grupos. */
let tabGroupsRestored = false;

let systemQuery!: MediaQueryList;
/** Último tema enviado a la ventana nativa (para no repetir ni realimentar matchMedia). */
let lastWindowTheme: string | null = null;
let tabSequence = 0;
let refreshSequence = 0;
let persistTimer: number | null = null;
let installInProgress = false;
let domDragDepth = 0;
let startupPending = true;
const pendingOpenPaths: string[] = [];
let resolveStartupDone: (() => void) | null = null;
const startupDone = new Promise<void>((resolve) => {
  resolveStartupDone = resolve;
});
let exitDialogOpen = false;
let tabsMenuOpen = false;
let newDocMenuOpen = false;
let newDocMenuAnchor: HTMLElement | null = null;
let newDocMenuRendered = false;
let tabsResizeObserver: ResizeObserver | null = null;
let tabsScrollFrame = 0;
/** Pestaña activa que ya se llevó a la vista: redibujar la barra no debe volver a moverla. */
let revealedTabId: string | null = null;
/** Pestañas que se recuerdan entre sesiones; quedan en espera, así que no cuestan al arrancar. */
const SESSION_TABS = 500;
let suppressTabClick = false;
let suppressTabClickTimer = 0;
const openInFlight = new Set<string>();
const PREFETCH_TTL_MS = 15_000;
const prefetchedBytes = new Map<string, Promise<Uint8Array>>();
const prefetchExpiry = new Map<string, number>();
let initialPrewarmDone = false;
let idlePrewarmScheduled = false;
let idlePrewarmGeneration = 0;
let hoverPrewarmTimer: number | null = null;
let hoverPrewarmTabId: string | null = null;
const STORAGE_THEME = 'uv_theme';
const STORAGE_ACTIVE_TAB = 'uv_active_tab';
const STORAGE_TAB_COUNT = 'uv_tab_count';
const STORAGE_TAB_GROUPS = 'uv_tab_groups';

interface TabDragState {
  /** 'tab' arrastra una pestaña; 'group' arrastra el bloque completo de un grupo. */
  kind: 'tab' | 'group';
  tabId: string;
  groupId: string | null;
  tabEl: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  pointerX: number;
  started: boolean;
  dropIndex: number;
  targetGroupId: string | null;
  rafId: number;
  indicator: HTMLElement | null;
}

let tabDrag: TabDragState | null = null;

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}

function boot(): void {
  cacheElements();
  hydrateIcons();

  systemQuery = window.matchMedia('(prefers-color-scheme: dark)');
  systemQuery.addEventListener('change', handleSystemThemeChange);

  // Arranca con el tema cacheado para que el primer pintado coincida con el
  // que ya aplicó theme-init.js antes de cargar el CSS.
  applyTheme(readCachedTheme(), false);
  wireToolbar();
  wireTabBar();
  wireNewDocumentMenu();
  wireTabsNavigation();
  wireTabDragReorder();
  // El arrastre nativo (tauri://drag-drop) es el único que entrega rutas: en
  // WebKitGTK `File.path` no existe, así que el fallback DOM solo sirve para
  // el modo navegador, donde no hay host nativo.
  if (!hasTauri()) {
    wireDomDragAndDrop();
  }
  installKeyboardShortcuts();
  installBeforeUnload();
  window.addEventListener('resize', () => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      updateTabsOverflow();
      if (tabsMenuOpen) {
        positionTabsMenu();
      }
      if (newDocMenuOpen) {
        positionNewDocumentMenu();
      }
    });
  });

  if ('ResizeObserver' in window) {
    tabsResizeObserver = new ResizeObserver(() => updateTabsOverflow());
    tabsResizeObserver.observe(tabsEl);
  }
  updateTabsOverflow();

  tabGroupUI = new TabGroupUI(modalRootEl);

  shareDevicesUI = new ShareDevicesUI(modalRootEl, {
    getStatus: () => invoke<ShareStatus>('share_get_status'),
    startPairing: () => invoke<ShareStatus>('share_start_pairing'),
    stopServer: () => invoke<ShareStatus>('share_stop_server'),
    renameDevice: (deviceId, name) => invoke<ShareStatus>('share_rename_device', { deviceId, name }),
    removeDevice: (deviceId) => invoke<ShareStatus>('share_remove_device', { deviceId }),
    sendNote: (text, deviceId) =>
      invoke<SharedNote>('share_send_note', { text, deviceId: deviceId ?? null }),
    getNotes: () => invoke<SharedNote[]>('share_get_notes'),
    openExternal: (url) => invoke<void>('open_external_url', { url }),
    notify
  });

  commandPalette = new CommandPaletteUI(modalRootEl, {
    getData: buildCommandPaletteData,
    onSelectTab: (tabId) => {
      activateTab(tabId);
      centerTabInTabs(tabId);
    },
    onToggleGroup: (groupId) => {
      toggleGroupCollapsedFromUI(groupId);
    },
    onOpenRecent: (filePath) => {
      void openFile(filePath);
    },
    onRunAction: (actionId) => {
      runPaletteAction(actionId);
    }
  });

  pluginManager = new PluginManagerUI(modalRootEl, {
    listPlugins: () => state.plugins,
    installPackageDialog,
    installFolderDialog,
    setEnabled: setPluginEnabled,
    uninstall: uninstallPlugin
  });

  renderWelcomeView();
  updatePluginBadge();
  updateWorkspaceVisibility();
  updateStatusbar();
  updateSaveButton();
  updateTitle();

  void bootstrap();
}

/**
 * Pregunta al host su plataforma para construir las URL de los plugins con el
 * esquema correcto (http://uvplugin.localhost en Windows, uvplugin:// en el
 * resto). Si el host es antiguo y no expone `get_platform`, se conserva la
 * detección por userAgent del cargador y todo sigue funcionando como antes.
 */
async function detectHostPlatform(): Promise<void> {
  if (!hasTauri()) {
    return;
  }
  try {
    const platform = await invoke<unknown>('get_platform');
    if (typeof platform === 'string') {
      setHostPlatform(platform);
    }
  } catch (error) {
    console.warn('El host no informó de su plataforma; se usa el userAgent.', error);
  }
}

async function bootstrap(): Promise<void> {
  try {
    await detectHostPlatform();
    await installOpenFilesListener();
    await installCloseRequestedListener();
    await installShareUpdatedListener();
    await loadAppState();
    await refreshPlugins({ silent: true });
    await installNativeDragAndDrop();
    await openStartupFiles();
  } catch (error) {
    console.warn('Error durante el arranque de la interfaz', error);
  } finally {
    finishStartup();
  }

  updateStatusbar();
  updateSaveButton();
  updateTitle();

  if (hasTauri() && (await invoke<boolean>('take_recovery_notice').catch(() => false))) {
    notify(
      'El motor web se cerró de forma inesperada. Se han restaurado las pestañas; los cambios sin guardar se han perdido.',
      'warning'
    );
  }

  if (!hasTauri()) {
    notify(
      'La interfaz se está ejecutando fuera de Tauri. Algunas funciones de escritorio no estarán disponibles.',
      'warning'
    );
  }
}

function finishStartup(): void {
  startupPending = false;
  // Si la restauración falló a medias, a partir de aquí se persisten los grupos actuales.
  tabGroupsRestored = true;
  resolveStartupDone?.();
  resolveStartupDone = null;
  updateWorkspaceVisibility();
  if (!state.tabs.some((tab) => !tab.closed) && welcomeEl.childElementCount === 0) {
    renderWelcomeView();
  }
  updateTabsOverflow();
  if (bootScreenEl) {
    bootScreenEl.classList.add('uv-boot-screen-hidden');
    window.setTimeout(() => bootScreenEl.remove(), 260);
  }
  if (pendingOpenPaths.length > 0) {
    const paths = pendingOpenPaths.splice(0);
    void handleOpenFiles(paths);
  }
}

function cacheElements(): void {
  appEl = requireElement('uv-app');
  titlebarEl = requireElement('uv-titlebar');
  tabsEl = requireElement('uv-tabs');
  welcomeEl = requireElement('uv-welcome');
  panesEl = requireElement('uv-tab-panes');
  statusLeftEl = requireElement('status-left');
  statusCenterEl = requireElement('status-center');
  statusRightEl = requireElement('status-right');
  statusPluginEl = requireElement('status-plugin');
  openBtn = requireElement('uv-btn-open');
  saveBtn = requireElement('uv-btn-save');
  splitBtn = requireElement('uv-btn-split');
  splitDividerEl = requireElement('uv-split-divider');
  pluginsBtn = requireElement('uv-btn-plugins');
  devicesBtn = requireElement('uv-btn-devices');
  pluginsBadgeEl = requireElement('uv-plugins-badge');
  themeToggleBtn = requireElement('uv-theme-toggle');
  themeIconEl = requireElement('uv-theme-icon');
  newTabBtn = requireElement('uv-btn-newtab');
  tabsPrevBtn = requireElement('uv-tabs-prev');
  tabsNextBtn = requireElement('uv-tabs-next');
  tabsMenuBtn = requireElement('uv-btn-tabs-menu');
  tabsMenuEl = requireElement('uv-tabs-menu');
  newDocMenuEl = requireElement('uv-newdoc-menu');
  bootScreenEl = requireElement('uv-boot-screen');
  modalRootEl = requireElement('uv-modal-root');
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`No se encontró el elemento #${id} en index.html`);
  }
  return element as T;
}

function hydrateIcons(): void {
  document.querySelectorAll<HTMLElement>('[data-icon]').forEach((element) => {
    const key = element.dataset.icon as keyof typeof icons | undefined;
    if (key && icons[key]) {
      element.innerHTML = icons[key];
    }
  });
}

/* ------------------------------------------------------------------ */
/* Interfaz estática                                                   */
/* ------------------------------------------------------------------ */

function wireToolbar(): void {
  openBtn.addEventListener('click', () => {
    void openFileDialog();
  });
  saveBtn.addEventListener('click', () => {
    void saveActive(false);
  });
  splitBtn.addEventListener('click', () => {
    toggleSplitView();
  });
  wireSplitView();
  pluginsBtn.addEventListener('click', () => {
    pluginManager?.open();
  });
  devicesBtn.addEventListener('click', () => {
    void shareDevicesUI?.openDevices(false);
  });
  newTabBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleNewDocumentMenu(newTabBtn);
  });
  themeToggleBtn.addEventListener('click', () => {
    const next: ThemeMode = state.effectiveTheme === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
    saveStateSoon();
  });
}

function wireTabBar(): void {
  tabsEl.addEventListener('pointerenter', onTabPointerEnter, true);
  tabsEl.addEventListener('pointerleave', onTabPointerLeave, true);

  tabsEl.addEventListener('click', (event) => {
    if (suppressTabClick) {
      suppressTabClick = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const target = event.target as HTMLElement;
    const groupHeader = target.closest<HTMLElement>('.uv-tab-group-header');
    if (groupHeader) {
      const groupId = groupHeader.dataset.groupId;
      if (groupId) {
        onGroupHeaderClick(groupId, event.detail);
      }
      return;
    }
    const tabElement = target.closest<HTMLElement>('.uv-tab');
    if (!tabElement) {
      return;
    }
    const tabId = tabElement.dataset.tabId;
    if (!tabId) {
      return;
    }
    if (target.closest('.uv-tab-close')) {
      event.stopPropagation();
      void closeTab(tabId);
      return;
    }
    activateTab(tabId);
  });

  tabsEl.addEventListener('auxclick', (event) => {
    if (event.button !== 1) {
      return;
    }
    const tabElement = (event.target as HTMLElement).closest<HTMLElement>('.uv-tab');
    const tabId = tabElement?.dataset.tabId;
    if (tabId) {
      event.preventDefault();
      void closeTab(tabId);
    }
  });

  tabsEl.addEventListener('contextmenu', (event) => {
    const target = event.target as HTMLElement;
    const groupHeader = target.closest<HTMLElement>('.uv-tab-group-header');
    if (groupHeader) {
      event.preventDefault();
      const groupId = groupHeader.dataset.groupId;
      if (groupId) {
        openGroupPopoverFor(groupId);
      }
      return;
    }
    const tabElement = target.closest<HTMLElement>('.uv-tab');
    const tabId = tabElement?.dataset.tabId;
    if (!tabElement || !tabId) {
      return;
    }
    event.preventDefault();
    let x = event.clientX;
    let y = event.clientY;
    if (x === 0 && y === 0) {
      // Abierto con teclado (tecla Menú): ancla el menú bajo la pestaña.
      const rect = tabElement.getBoundingClientRect();
      x = rect.left + 8;
      y = rect.bottom;
    }
    openTabContextMenuFor(tabId, x, y);
  });

  tabsEl.addEventListener('keydown', (event) => {
    const headerElement = (event.target as HTMLElement).closest<HTMLElement>(
      '.uv-tab-group-header'
    );
    const headerGroupId = headerElement?.dataset.groupId;
    if (headerElement && headerGroupId) {
      if (event.key === 'F10' && event.shiftKey) {
        event.preventDefault();
        openGroupPopoverFor(headerGroupId);
      }
      return;
    }

    const tabElement = (event.target as HTMLElement).closest<HTMLElement>('.uv-tab');
    const tabId = tabElement?.dataset.tabId;
    if (!tabElement || !tabId) {
      return;
    }
    if (event.key === 'F10' && event.shiftKey) {
      event.preventDefault();
      const rect = tabElement.getBoundingClientRect();
      openTabContextMenuFor(tabId, rect.left + 8, rect.bottom);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activateTab(tabId);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      void closeTab(tabId);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Grupos de pestañas (estilo Chrome)                                  */
/* ------------------------------------------------------------------ */

function findGroup(groupId: string | null | undefined): TabGroup | null {
  return getGroupById(state.tabGroups, groupId);
}

function findGroupHeaderEl(groupId: string): HTMLElement | null {
  return (
    Array.from(tabsEl.querySelectorAll<HTMLElement>('.uv-tab-group-header')).find(
      (element) => element.dataset.groupId === groupId
    ) ?? null
  );
}

/** Pestaña abierta más cercana fuera del grupo (primero a la derecha, luego a la izquierda). */
function nearestTabOutsideGroup(groupId: string): Tab | null {
  const openTabs = state.tabs.filter((tab) => !tab.closed);
  const first = openTabs.findIndex((tab) => tab.groupId === groupId);
  if (first < 0) {
    return null;
  }
  for (let index = first; index < openTabs.length; index += 1) {
    const tab = openTabs[index];
    if (tab && tab.groupId !== groupId) {
      return tab;
    }
  }
  for (let index = first - 1; index >= 0; index -= 1) {
    const tab = openTabs[index];
    if (tab && tab.groupId !== groupId) {
      return tab;
    }
  }
  return null;
}

/**
 * Aplica cambios de grupos: limpia grupos vacíos, cierra el popover si su
 * grupo ha desaparecido, repinta y guarda.
 */
function commitTabGroupsChange(): void {
  pruneEmptyGroups(state.tabs, state.tabGroups);
  revealedTabId = null;
  renderTabBar();
  const popoverGroupId = tabGroupUI?.getOpenPopoverGroupId() ?? null;
  if (popoverGroupId) {
    const group = findGroup(popoverGroupId);
    if (group) {
      tabGroupUI?.updateGroupPopover(group);
      tabGroupUI?.updateGroupPopoverAnchor(findGroupHeaderEl(popoverGroupId));
    } else {
      tabGroupUI?.closeGroupPopover();
    }
  }
  saveStateSoon();
}

let groupHeaderClickTimer = 0;
let groupHeaderClickGroupId: string | null = null;

/**
 * Clic en la cabecera: contrae/expande. El doble clic abre el editor; como el
 * primer clic repintaría la barra (y el navegador ya no emitiría `dblclick`),
 * el clic de ratón se retrasa un instante y se cancela si llega el segundo.
 * Con teclado (`detail === 0`) se aplica al momento.
 */
function onGroupHeaderClick(groupId: string, detail: number): void {
  const sameGroup = groupHeaderClickGroupId === groupId;
  if (groupHeaderClickTimer && !sameGroup && groupHeaderClickGroupId) {
    const pendingId = groupHeaderClickGroupId;
    window.clearTimeout(groupHeaderClickTimer);
    groupHeaderClickTimer = 0;
    groupHeaderClickGroupId = null;
    toggleGroupCollapsedFromUI(pendingId);
  } else {
    window.clearTimeout(groupHeaderClickTimer);
    groupHeaderClickTimer = 0;
    groupHeaderClickGroupId = null;
  }

  if (detail >= 2 && sameGroup) {
    openGroupPopoverFor(groupId);
    return;
  }
  if (detail === 0) {
    toggleGroupCollapsedFromUI(groupId);
    return;
  }
  groupHeaderClickGroupId = groupId;
  groupHeaderClickTimer = window.setTimeout(() => {
    groupHeaderClickTimer = 0;
    groupHeaderClickGroupId = null;
    toggleGroupCollapsedFromUI(groupId);
  }, 220);
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function toggleGroupCollapsedFromUI(groupId: string): void {
  const existingTimer = collapsingGroupTimers.get(groupId);
  if (existingTimer !== undefined) {
    window.clearTimeout(existingTimer);
    collapsingGroupTimers.delete(groupId);
  }

  const currentGroup = findGroup(groupId);
  if (!currentGroup) {
    return;
  }
  const willCollapse = !currentGroup.collapsed;
  const reduced = prefersReducedMotion();

  if (willCollapse && !reduced) {
    const memberEls = Array.from(
      tabsEl.querySelectorAll<HTMLElement>(`.uv-tab[data-group-id="${groupId}"]:not([hidden])`)
    );
    if (memberEls.length > 0) {
      for (const el of memberEls) {
        el.classList.add('uv-tab-group-animating');
      }
      // Forzar reflow para que la transición parta del ancho real.
      void tabsEl.offsetWidth;
      for (const el of memberEls) {
        el.classList.add('uv-tab-group-collapsing');
      }
      const timer = window.setTimeout(() => {
        collapsingGroupTimers.delete(groupId);
        applyGroupCollapseToggle(groupId, true);
        const header = findGroupHeaderEl(groupId);
        if (header) {
          header.classList.add('uv-tab-group-just-collapsed');
          window.setTimeout(() => header.classList.remove('uv-tab-group-just-collapsed'), 220);
        }
      }, GROUP_COLLAPSE_ANIM_MS);
      collapsingGroupTimers.set(groupId, timer);
      return;
    }
  }

  applyGroupCollapseToggle(groupId, willCollapse);

  if (!willCollapse && !reduced) {
    const memberEls = Array.from(
      tabsEl.querySelectorAll<HTMLElement>(`.uv-tab[data-group-id="${groupId}"]:not([hidden])`)
    );
    if (memberEls.length > 0) {
      for (const el of memberEls) {
        el.classList.add('uv-tab-group-entering');
      }
      void tabsEl.offsetWidth;
      for (const el of memberEls) {
        el.classList.add('uv-tab-group-animating');
        el.classList.remove('uv-tab-group-entering');
      }
      window.setTimeout(() => {
        for (const el of memberEls) {
          el.classList.remove('uv-tab-group-animating');
        }
      }, GROUP_COLLAPSE_ANIM_MS + 30);
    }
  }
}

function applyGroupCollapseToggle(groupId: string, collapsed: boolean): void {
  if (!setGroupCollapsed(state.tabGroups, groupId, collapsed)) {
    return;
  }
  commitTabGroupsChange();
}

function groupPopoverCallbacks(): GroupPopoverCallbacks {
  return {
    onRename: (groupId, title) => {
      if (renameGroup(state.tabGroups, groupId, title)) {
        commitTabGroupsChange();
      }
    },
    onColorChange: (groupId, color: TabGroupColor | null) => {
      const applied = setGroupColor(
        state.tabGroups,
        groupId,
        color !== null && isTabGroupColor(color) ? color : null
      );
      if (applied !== null) {
        commitTabGroupsChange();
      }
    },
    onToggleCollapse: (groupId) => {
      toggleGroupCollapsedFromUI(groupId);
    },
    onUngroup: (groupId) => {
      tabGroupUI?.closeGroupPopover();
      if (ungroupTabs(state.tabs, state.tabGroups, groupId)) {
        commitTabGroupsChange();
      }
    },
    onCloseGroup: (groupId) => {
      tabGroupUI?.closeGroupPopover();
      void closeGroup(groupId);
    }
  };
}

function openGroupPopoverFor(groupId: string): void {
  const group = findGroup(groupId);
  if (!group || !tabGroupUI) {
    return;
  }
  closeTabsMenu();
  closeNewDocumentMenu();
  const header = findGroupHeaderEl(groupId);
  if (!header) {
    return;
  }
  scrollElementIntoTabs(header);
  tabGroupUI.openGroupPopover(header, group, groupPopoverCallbacks());
}

function tabContextMenuCallbacks(): TabContextMenuCallbacks {
  return {
    onAddToNewGroup: (tabId) => {
      addTabToNewGroup(tabId);
    },
    onAddToGroup: (tabId, groupId) => {
      if (addTabToGroup(state.tabs, state.tabGroups, tabId, groupId)) {
        const group = findGroup(groupId);
        if (group?.collapsed && state.activeTabId === tabId) {
          setGroupCollapsed(state.tabGroups, groupId, false);
        }
        commitTabGroupsChange();
      }
    },
    onRemoveFromGroup: (tabId) => {
      if (removeTabFromGroup(state.tabs, state.tabGroups, tabId)) {
        commitTabGroupsChange();
      }
    },
    onEditGroup: (groupId) => {
      openGroupPopoverFor(groupId);
    },
    onOpenInSplit: (tabId) => {
      openTabInSplit(tabId);
    },
    onOpenFileLocation: (tabId) => {
      void openTabFileLocation(tabId);
    },
    onSendToDevice: (tabId, deviceId) => {
      void sendTabToDevice(tabId, deviceId);
    },
    onQuickShareQr: (tabId) => {
      void quickShareTabQr(tabId);
    },
    onOpenShareDevices: () => {
      void shareDevicesUI?.openDevices(true);
    },
    onCloseTab: (tabId) => {
      void closeTab(tabId);
    },
    onCloseOtherTabs: (tabId) => {
      void closeOtherTabs(tabId);
    }
  };
}

function openTabContextMenuFor(tabId: string, x: number, y: number): void {
  const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
  if (!tab || !tabGroupUI) {
    return;
  }
  closeTabsMenu();
  closeNewDocumentMenu();
  tabGroupUI.closeGroupPopover();
  const groupId = findGroup(tab.groupId) ? (tab.groupId ?? null) : null;
  tabGroupUI.openTabContextMenu(
    x,
    y,
    {
      tabId,
      tabName: tab.fileName,
      groupId,
      groups: state.tabGroups,
      hasOtherTabs: state.tabs.some((item) => !item.closed && item.id !== tabId),
      shareEnabled: isSharePluginEnabled(),
      shareDevices: shareStatus?.devices ?? []
    },
    tabContextMenuCallbacks()
  );
}

function isSharePluginEnabled(): boolean {
  return state.plugins.some(
    (plugin) => plugin.manifest.id === SHARE_PLUGIN_ID && plugin.enabled
  );
}

async function installShareUpdatedListener(): Promise<void> {
  await listen<unknown>('visor://share-updated', () => {
    if (isSharePluginEnabled()) {
      void refreshShareStatus();
    }
  });
  await listen<{ path?: string; deviceName?: string }>('visor://share-received', (payload) => {
    if (!isSharePluginEnabled()) {
      return;
    }
    const name = payload?.path ? baseName(payload.path) : 'Documento';
    const from = payload?.deviceName ? ` desde «${payload.deviceName}»` : '';
    notify(`«${name}» recibido${from}.`, 'success');
  });
  await listen<SharedNote>('visor://share-note', (note) => {
    if (!isSharePluginEnabled() || !note?.text) {
      return;
    }
    const preview = note.text.length > 64 ? `${note.text.slice(0, 64)}…` : note.text;
    const from = note.fromDevice ? ` desde «${note.fromDevice}»` : '';
    notify(`Texto recibido${from}: ${preview}`, 'info');
    void refreshShareNotes();
  });
}

async function refreshShareNotes(): Promise<void> {
  if (!hasTauri() || !isSharePluginEnabled()) {
    return;
  }
  try {
    const notes = await invoke<SharedNote[]>('share_get_notes');
    shareDevicesUI?.refreshNotes(notes);
  } catch (error) {
    console.warn('No se pudieron actualizar las notas rápidas', error);
  }
}

async function refreshShareStatus(): Promise<void> {
  if (!hasTauri() || !isSharePluginEnabled()) {
    return;
  }
  try {
    const [next, notes] = await Promise.all([
      invoke<ShareStatus>('share_get_status'),
      invoke<SharedNote[]>('share_get_notes').catch(() => [] as SharedNote[])
    ]);
    shareStatus = next;
    shareDevicesUI?.refresh(next);
    shareDevicesUI?.refreshNotes(notes);
  } catch (error) {
    console.warn('No se pudo actualizar el estado de dispositivos', error);
  }
}

function buildCommandPaletteData(): CommandPaletteData {
  const openTabs = state.tabs.filter((tab) => !tab.closed);
  const openPaths = new Set(openTabs.map((tab) => pathKey(tab.filePath)));

  const tabs = openTabs.map((tab) => {
    const group = findGroup(tab.groupId);
    return {
      id: tab.id,
      fileName: tab.fileName,
      filePath: tab.filePath,
      extension: tab.extension,
      active: tab.id === state.activeTabId,
      dirty: tab.dirty,
      groupTitle: group ? group.title.trim() || 'Grupo sin nombre' : undefined,
      groupColor: group?.color,
      groupCollapsed: group?.collapsed
    };
  });

  const groups = state.tabGroups
    .map((group) => ({
      id: group.id,
      title: group.title.trim() || 'Grupo sin nombre',
      color: group.color,
      collapsed: group.collapsed,
      tabCount: openTabs.filter((tab) => tab.groupId === group.id).length
    }))
    .filter((group) => group.tabCount > 0);

  const recent = state.recent
    .filter((filePath) => !openPaths.has(pathKey(filePath)))
    .map((filePath) => ({
      filePath,
      fileName: baseName(filePath),
      extension: extensionOf(filePath)
    }));

  const actions = [
    { id: 'open-file', label: 'Abrir documento…', shortcut: 'Ctrl+O', keywords: 'archivo abrir open' },
    { id: 'new-doc', label: 'Crear documento nuevo…', shortcut: 'Ctrl+N', keywords: 'nuevo crear markdown word excel' },
    { id: 'plugins', label: 'Gestionar plugins…', shortcut: 'Ctrl+Shift+P', keywords: 'extensiones instalar' },
    {
      id: 'toggle-theme',
      label: state.effectiveTheme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro',
      keywords: 'tema claro oscuro dark light'
    }
  ];
  if (activeTab()) {
    actions.push({
      id: 'group-active-tab',
      label: 'Agrupar o editar grupo de la pestaña activa',
      shortcut: 'Alt+G',
      keywords: 'grupo pestaña chrome'
    });
  }
  if (state.tabs.filter((tab) => !tab.closed).length >= 2) {
    actions.push({
      id: 'toggle-split',
      label: isSplitActive() ? 'Cerrar vista dividida' : 'Activar vista dividida',
      shortcut: 'Ctrl+\\',
      keywords: 'dividir split dos documentos lado paralelo comparar'
    });
  }
  if (isSplitActive()) {
    actions.push({
      id: 'swap-split',
      label: 'Intercambiar paneles en vista dividida',
      keywords: 'intercambiar swap izquierda derecha split dividir'
    });
  }
  if (isSharePluginEnabled()) {
    actions.push({
      id: 'devices',
      label: 'Dispositivos emparejados y texto rápido…',
      keywords: 'movil qr compartir portapapeles enviar'
    });
  }

  return { tabs, groups, recent, actions };
}

function runPaletteAction(actionId: string): void {
  if (actionId === 'open-file') {
    void openFileDialog();
  } else if (actionId === 'new-doc') {
    openNewDocumentMenu(newTabBtn);
  } else if (actionId === 'plugins') {
    pluginManager?.open();
  } else if (actionId === 'toggle-theme') {
    const next: ThemeMode = state.effectiveTheme === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
    saveStateSoon();
  } else if (actionId === 'group-active-tab') {
    groupActiveTabShortcut();
  } else if (actionId === 'toggle-split') {
    toggleSplitView();
  } else if (actionId === 'swap-split') {
    swapSplitPanes();
  } else if (actionId === 'devices') {
    void shareDevicesUI?.openDevices(false);
  }
}

async function syncSharePluginState(): Promise<void> {
  const enabled = isSharePluginEnabled();
  devicesBtn.hidden = !enabled;
  if (!enabled) {
    shareDevicesUI?.close();
    shareStatus = null;
    if (hasTauri()) {
      void invoke('share_stop_server').catch(() => {});
    }
    return;
  }
  await refreshShareStatus();
}

async function sendTabToDevice(tabId: string, deviceId: string): Promise<void> {
  const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
  if (!tab) {
    return;
  }
  try {
    const res = await invoke<{
      transferId: string;
      deviceId: string;
      deviceName: string;
      online: boolean;
      baseUrl: string;
    }>('share_send_file', { deviceId, filePath: tab.filePath });
    if (res.online) {
      notify(`«${tab.fileName}» enviado a «${res.deviceName}».`, 'success');
    } else {
      notify(
        `«${tab.fileName}» listo para «${res.deviceName}». Abre el enlace en tu dispositivo para descargarlo.`,
        'info'
      );
    }
    void refreshShareStatus();
  } catch (error) {
    notify(`No se pudo enviar el archivo: ${errorMessage(error)}`, 'error');
  }
}

async function quickShareTabQr(tabId: string): Promise<void> {
  const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
  if (!tab) {
    return;
  }
  try {
    const qr = await invoke<QuickQrInfo>('share_quick_qr', { filePath: tab.filePath });
    shareDevicesUI?.openQuickQr(qr);
    void refreshShareStatus();
  } catch (error) {
    notify(`No se pudo generar el QR rápido: ${errorMessage(error)}`, 'error');
  }
}

async function openTabFileLocation(tabId: string): Promise<void> {
  const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
  if (!tab) {
    return;
  }
  try {
    await invoke('open_file_location', { path: tab.filePath });
  } catch (error) {
    notify(`No se pudo abrir la ubicación: ${errorMessage(error)}`, 'error');
  }
}

/** Crea un grupo nuevo con la pestaña y abre su editor, igual que Chrome. */
function addTabToNewGroup(tabId: string): void {
  const group = createGroupWithTab(state.tabs, state.tabGroups, tabId);
  if (!group) {
    return;
  }
  commitTabGroupsChange();
  openGroupPopoverFor(group.id);
}

/** Atajo Alt+G: agrupa la pestaña activa o edita su grupo. */
function groupActiveTabShortcut(): void {
  const tab = activeTab();
  if (!tab) {
    return;
  }
  const group = findGroup(tab.groupId);
  if (group) {
    if (tabGroupUI?.getOpenPopoverGroupId() === group.id) {
      tabGroupUI.closeGroupPopover(true);
    } else {
      openGroupPopoverFor(group.id);
    }
    return;
  }
  addTabToNewGroup(tab.id);
}

/**
 * Cierra todas las pestañas de un grupo una a una, respetando el diálogo de
 * cambios sin guardar. Si el usuario cancela en una pestaña, se detiene.
 */
async function closeGroup(groupId: string): Promise<void> {
  const tabs = getGroupTabs(state.tabs, groupId).filter((tab) => !tab.closed);
  if (tabs.length === 0) {
    commitTabGroupsChange();
    return;
  }
  const active = activeTab();
  if (active?.groupId === groupId) {
    const fallback = nearestTabOutsideGroup(groupId);
    if (fallback) {
      activateTab(fallback.id);
    }
  }
  for (const tab of tabs) {
    await closeTab(tab.id);
    if (!tab.closed) {
      // Cancelado (o fallo al guardar): deja el resto del grupo abierto.
      break;
    }
  }
}

async function closeOtherTabs(tabId: string): Promise<void> {
  const others = state.tabs.filter((tab) => !tab.closed && tab.id !== tabId);
  if (state.tabs.some((tab) => tab.id === tabId && !tab.closed)) {
    activateTab(tabId);
  }
  for (const tab of others) {
    await closeTab(tab.id);
    if (!tab.closed) {
      break;
    }
  }
}

function scrollElementIntoTabs(element: HTMLElement): void {
  const tabsRect = tabsEl.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  const left = rect.left - tabsRect.left + tabsEl.scrollLeft;
  const right = left + rect.width;
  if (left < tabsEl.scrollLeft) {
    tabsEl.scrollLeft = Math.max(0, left);
  } else if (right > tabsEl.scrollLeft + tabsEl.clientWidth) {
    tabsEl.scrollLeft = Math.max(0, right - tabsEl.clientWidth);
  }
}

/* ------------------------------------------------------------------ */
/* Navegación de pestañas: rueda, flechas y menú "Todas las pestañas" */
/* ------------------------------------------------------------------ */

function wireTabsNavigation(): void {
  // En toda la barra: también sobre las flechas, el «+» o el hueco libre.
  titlebarEl.addEventListener('wheel', onTabsWheel, { passive: false });
  tabsEl.addEventListener('scroll', updateTabsOverflow, { passive: true });

  tabsPrevBtn.addEventListener('click', () => {
    tabsEl.scrollBy({ left: -220, behavior: 'smooth' });
  });
  tabsNextBtn.addEventListener('click', () => {
    tabsEl.scrollBy({ left: 220, behavior: 'smooth' });
  });

  tabsMenuBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleTabsMenu();
  });
  tabsMenuEl.addEventListener('click', onTabsMenuClick);
  tabsMenuEl.addEventListener('keydown', onTabsMenuKeyDown);

  document.addEventListener('pointerdown', onDocumentPointerDownForMenu, true);
  document.addEventListener('keydown', onDocumentKeyDownForMenu, true);
}

function onTabsWheel(event: WheelEvent): void {
  if (event.ctrlKey) {
    return;
  }
  if (tabsEl.scrollWidth <= tabsEl.clientWidth + 2) {
    return;
  }
  // Hacia arriba avanza hasta el último documento y hacia abajo vuelve al primero; el giro horizontal va tal cual.
  // Según el ratón y Windows, la rueda llega en píxeles, líneas o páginas.
  const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? tabsEl.clientWidth : 1;
  const delta =
    (Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? -event.deltaY : event.deltaX) * unit;
  if (delta === 0) {
    return;
  }
  event.preventDefault();
  if (tabsMenuOpen) {
    closeTabsMenu();
  }
  if (newDocMenuOpen) {
    closeNewDocumentMenu();
  }
  if (tabsScrollFrame) {
    cancelAnimationFrame(tabsScrollFrame);
    tabsScrollFrame = 0;
  }
  tabsEl.scrollLeft += delta;
  updateTabsOverflow();
}

function updateTabsOverflow(): void {
  const openTabs = state.tabs.filter((tab) => !tab.closed);
  const openCount = openTabs.length;
  const overflow = tabsEl.scrollWidth > tabsEl.clientWidth + 2;
  const maxScroll = Math.max(0, tabsEl.scrollWidth - tabsEl.clientWidth);

  tabsPrevBtn.hidden = !overflow;
  tabsNextBtn.hidden = !overflow;
  tabsPrevBtn.disabled = !overflow || tabsEl.scrollLeft <= 1;
  tabsNextBtn.disabled = !overflow || tabsEl.scrollLeft >= maxScroll - 1;
  tabsMenuBtn.hidden = openCount === 0;
  tabsMenuBtn.title =
    openCount === 1
      ? 'Todas las pestañas (1 documento)'
      : `Todas las pestañas (${openCount} documentos)`;
  tabsMenuBtn.setAttribute('aria-label', tabsMenuBtn.title);
  tabsMenuBtn.setAttribute('aria-expanded', String(tabsMenuOpen));

  if (openCount === 0 && tabsMenuOpen) {
    closeTabsMenu();
  }
}

function toggleTabsMenu(): void {
  if (tabsMenuOpen) {
    closeTabsMenu(true);
  } else {
    openTabsMenu();
  }
}

function openTabsMenu(): void {
  if (!state.tabs.some((tab) => !tab.closed)) {
    return;
  }
  tabGroupUI?.closeAll();
  if (newDocMenuOpen) {
    closeNewDocumentMenu();
  }
  tabsMenuOpen = true;
  tabsMenuEl.hidden = false;
  tabsMenuBtn.setAttribute('aria-expanded', 'true');
  renderTabsMenu();
  requestAnimationFrame(() => {
    if (!tabsMenuOpen) {
      return;
    }
    positionTabsMenu();
    const activeRow =
      tabsMenuEl.querySelector<HTMLElement>('.uv-tabs-menu-row.active') ??
      tabsMenuEl.querySelector<HTMLElement>('.uv-tabs-menu-row');
    activeRow?.focus();
  });
}

function closeTabsMenu(restoreFocus = false): void {
  if (!tabsMenuOpen && tabsMenuEl.hidden) {
    return;
  }
  tabsMenuOpen = false;
  tabsMenuEl.hidden = true;
  tabsMenuEl.innerHTML = '';
  tabsMenuBtn.setAttribute('aria-expanded', 'false');
  if (restoreFocus) {
    tabsMenuBtn.focus();
  }
}

function positionTabsMenu(): void {
  if (!tabsMenuOpen) {
    return;
  }
  const rect = tabsMenuBtn.getBoundingClientRect();
  const width = Math.min(380, window.innerWidth - 16);
  tabsMenuEl.style.width = `${width}px`;
  const menuHeight = Math.min(tabsMenuEl.offsetHeight || 0, window.innerHeight * 0.6);
  let left = rect.right - width;
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
  let top = rect.bottom + 6;
  if (top + menuHeight > window.innerHeight - 8) {
    top = Math.max(8, rect.top - menuHeight - 6);
  }
  tabsMenuEl.style.left = `${left}px`;
  tabsMenuEl.style.top = `${top}px`;
}

function renderTabsMenu(): void {
  const openTabs = state.tabs.filter((tab) => !tab.closed);
  const focusedTabId =
    document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>('[data-tab-id]')?.dataset.tabId
      : undefined;

  if (openTabs.length === 0) {
    tabsMenuEl.innerHTML = '<div class="uv-tabs-menu-empty">No hay documentos abiertos</div>';
    return;
  }

  const nameCounts = new Map<string, number>();
  for (const tab of openTabs) {
    const key = tab.fileName.toLocaleLowerCase('es');
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }

  const rows = openTabs
    .map((tab) => {
      const active = tab.id === state.activeTabId;
      const duplicateName = (nameCounts.get(tab.fileName.toLocaleLowerCase('es')) ?? 0) > 1;
      const folder = dirName(tab.filePath) || tab.filePath;
      const group = findGroup(tab.groupId);
      const groupName = group ? group.title.trim() || 'Sin nombre' : '';
      const groupBadge = group
        ? `<span class="uv-tabs-menu-group-badge" data-group-color="${escapeAttr(group.color)}" title="${escapeAttr(`Grupo: ${groupName}${group.collapsed ? ' (contraído)' : ''}`)}"><span class="uv-tabs-menu-group-dot"></span>${group.title.trim() ? `<span class="uv-tabs-menu-group-name">${escapeHtml(group.title.trim())}</span>` : ''}</span>`
        : '';
      return `<div class="uv-tabs-menu-row${active ? ' active' : ''}" role="menuitem" data-tab-id="${escapeAttr(tab.id)}" tabindex="${active ? '0' : '-1'}" aria-current="${active ? 'true' : 'false'}" title="${escapeAttr(tab.filePath)}">
        <span class="uv-tabs-menu-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
        <span class="uv-tabs-menu-info">
          <span class="uv-tabs-menu-name">
            <span class="uv-tabs-menu-name-text">${escapeHtml(tab.fileName)}</span>
            ${tab.dirty ? '<span class="uv-tabs-menu-dirty" title="Cambios sin guardar"></span>' : ''}
            ${groupBadge}
          </span>
          ${duplicateName ? `<span class="uv-tabs-menu-path">${escapeHtml(folder)}</span>` : ''}
        </span>
        ${active ? `<span class="uv-tabs-menu-current" title="Pestaña activa">${icons.check}</span>` : ''}
        <button type="button" class="uv-tabs-menu-close" data-close-tab="${escapeAttr(tab.id)}" title="Cerrar pestaña" aria-label="Cerrar ${escapeAttr(tab.fileName)}">${icons.close}</button>
      </div>`;
    })
    .join('');

  tabsMenuEl.innerHTML = `
    <div class="uv-tabs-menu-header">
      <span>Todas las pestañas</span>
      <span class="uv-tabs-menu-count">${openTabs.length}</span>
    </div>
    ${rows}`;

  if (focusedTabId) {
    tabsMenuEl
      .querySelector<HTMLElement>(`.uv-tabs-menu-row[data-tab-id="${focusedTabId}"]`)
      ?.focus();
  }
  if (tabsMenuOpen) {
    positionTabsMenu();
  }
}

function refreshTabsMenuIfOpen(): void {
  if (tabsMenuOpen) {
    renderTabsMenu();
  }
}

function onTabsMenuClick(event: Event): void {
  const target = event.target as HTMLElement;
  const closeButton = target.closest<HTMLElement>('[data-close-tab]');
  if (closeButton) {
    event.preventDefault();
    event.stopPropagation();
    const tabId = closeButton.dataset.closeTab;
    if (tabId) {
      void closeTab(tabId).then(() => {
        if (!tabsMenuOpen) {
          return;
        }
        if (state.tabs.some((tab) => !tab.closed)) {
          renderTabsMenu();
        } else {
          closeTabsMenu(true);
        }
      });
    }
    return;
  }

  const row = target.closest<HTMLElement>('.uv-tabs-menu-row');
  const tabId = row?.dataset.tabId;
  if (tabId) {
    closeTabsMenu();
    activateTab(tabId);
    centerTabInTabs(tabId);
  }
}

function onTabsMenuKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeTabsMenu(true);
    return;
  }

  const rows = Array.from(tabsMenuEl.querySelectorAll<HTMLElement>('.uv-tabs-menu-row'));
  const currentRow = (event.target as HTMLElement).closest<HTMLElement>('.uv-tabs-menu-row');
  if (!currentRow) {
    return;
  }

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const index = rows.indexOf(currentRow);
    const nextIndex =
      event.key === 'ArrowDown'
        ? (index + 1) % rows.length
        : (index - 1 + rows.length) % rows.length;
    rows[nextIndex]?.focus();
    return;
  }

  if (event.key === 'Enter' || event.key === ' ') {
    if ((event.target as HTMLElement).closest('[data-close-tab]')) {
      return;
    }
    event.preventDefault();
    const tabId = currentRow.dataset.tabId;
    if (tabId) {
      closeTabsMenu();
      activateTab(tabId);
      centerTabInTabs(tabId);
    }
    return;
  }

  if (event.key === 'Delete') {
    const tabId = currentRow.dataset.tabId;
    if (tabId) {
      event.preventDefault();
      void closeTab(tabId).then(() => {
        if (!tabsMenuOpen) {
          return;
        }
        if (state.tabs.some((tab) => !tab.closed)) {
          renderTabsMenu();
        } else {
          closeTabsMenu(true);
        }
      });
    }
  }
}

function onDocumentPointerDownForMenu(event: PointerEvent): void {
  const target = event.target as Node | null;
  if (!target) {
    return;
  }
  if (tabsMenuOpen && !tabsMenuEl.contains(target) && !tabsMenuBtn.contains(target)) {
    closeTabsMenu();
  }
  if (
    newDocMenuOpen &&
    !newDocMenuEl.contains(target) &&
    !(newDocMenuAnchor?.contains(target) ?? false)
  ) {
    closeNewDocumentMenu();
  }
}

function onDocumentKeyDownForMenu(event: KeyboardEvent): void {
  if (event.key !== 'Escape') {
    return;
  }
  if (tabsMenuOpen) {
    event.preventDefault();
    closeTabsMenu(true);
    return;
  }
  if (newDocMenuOpen) {
    event.preventDefault();
    closeNewDocumentMenu(true);
  }
}

/* ------------------------------------------------------------------ */
/* Menú «Nuevo documento» (Ctrl+N y botón +)                          */
/* ------------------------------------------------------------------ */

function wireNewDocumentMenu(): void {
  newDocMenuEl.addEventListener('click', onNewDocMenuClick);
  newDocMenuEl.addEventListener('keydown', onNewDocMenuKeyDown);
}

function toggleNewDocumentMenu(anchor: HTMLElement): void {
  if (newDocMenuOpen && newDocMenuAnchor === anchor) {
    closeNewDocumentMenu(true);
  } else {
    openNewDocumentMenu(anchor);
  }
}

function openNewDocumentMenu(anchor: HTMLElement): void {
  ensureNewDocumentMenu();
  tabGroupUI?.closeAll();
  if (tabsMenuOpen) {
    closeTabsMenu();
  }
  newDocMenuOpen = true;
  newDocMenuAnchor = anchor;
  newDocMenuEl.hidden = false;
  anchor.setAttribute('aria-expanded', 'true');
  positionNewDocumentMenu();
  requestAnimationFrame(() => {
    if (!newDocMenuOpen) {
      return;
    }
    positionNewDocumentMenu();
    newDocMenuEl.querySelector<HTMLElement>('.uv-newdoc-item')?.focus();
  });
}

function closeNewDocumentMenu(restoreFocus = false): void {
  if (!newDocMenuOpen && newDocMenuEl.hidden) {
    return;
  }
  const anchor = newDocMenuAnchor;
  newDocMenuOpen = false;
  newDocMenuAnchor = null;
  newDocMenuEl.hidden = true;
  anchor?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) {
    anchor?.focus();
  }
}

function ensureNewDocumentMenu(): void {
  if (newDocMenuRendered) {
    return;
  }
  newDocMenuRendered = true;

  const items = NEW_DOCUMENT_KINDS.map(
    (spec) => `
      <button type="button" class="uv-newdoc-item" role="menuitem" data-kind="${spec.kind}" title="Crear ${escapeAttr(spec.defaultName)}">
        <span class="uv-newdoc-icon ${fileKindClass(spec.iconExtension)}">${fileIconSvg(spec.iconExtension)}</span>
        <span class="uv-newdoc-info">
          <span class="uv-newdoc-name">${escapeHtml(spec.label)}</span>
          <span class="uv-newdoc-detail">${escapeHtml(spec.defaultName)}</span>
        </span>
        <span class="uv-newdoc-ext">.${spec.extension}</span>
      </button>`
  ).join('');

  newDocMenuEl.innerHTML = `
    <button type="button" class="uv-newdoc-item uv-newdoc-item-open" role="menuitem" data-action="open" title="Abrir un documento existente">
      <span class="uv-newdoc-icon uv-newdoc-icon-open">${icons.open}</span>
      <span class="uv-newdoc-info">
        <span class="uv-newdoc-name">Abrir archivo existente…</span>
        <span class="uv-newdoc-detail">Elige un documento de tu equipo</span>
      </span>
      <kbd class="uv-kbd">Ctrl+O</kbd>
    </button>
    <div class="uv-newdoc-sep" role="separator"></div>
    <div class="uv-newdoc-label">Crear nuevo documento</div>
    ${items}
    <div class="uv-newdoc-foot">${icons.check}<span>Se abrirá en una pestaña nueva, listo para escribir.</span></div>`;
}

function positionNewDocumentMenu(): void {
  if (!newDocMenuOpen) {
    return;
  }
  const anchor = newDocMenuAnchor ?? newTabBtn;
  const rect = anchor.getBoundingClientRect();
  const width = Math.min(340, window.innerWidth - 16);
  newDocMenuEl.style.width = `${width}px`;
  newDocMenuEl.style.maxHeight = '';

  const naturalHeight = newDocMenuEl.offsetHeight || 0;
  const margin = 8;
  const gap = 6;
  const topBoundary = titlebarEl.getBoundingClientRect().bottom + 4;
  const belowTop = Math.max(rect.bottom + gap, topBoundary);
  const spaceBelow = Math.max(0, window.innerHeight - margin - belowTop);
  const aboveBottom = rect.top - gap;
  const spaceAbove = Math.max(0, aboveBottom - topBoundary);

  let top: number;
  let available: number;
  if (naturalHeight <= spaceBelow || spaceBelow >= spaceAbove) {
    top = belowTop;
    available = spaceBelow;
  } else {
    available = spaceAbove;
    top = Math.max(topBoundary, aboveBottom - Math.min(naturalHeight, spaceAbove));
  }

  newDocMenuEl.style.maxHeight = `${Math.max(180, Math.min(naturalHeight, available))}px`;
  const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
  newDocMenuEl.style.left = `${left}px`;
  newDocMenuEl.style.top = `${Math.max(topBoundary, top)}px`;
}

function onNewDocMenuClick(event: Event): void {
  const target = event.target as HTMLElement;
  const item = target.closest<HTMLElement>('.uv-newdoc-item');
  if (!item) {
    return;
  }
  event.preventDefault();
  closeNewDocumentMenu();

  if (item.dataset.action === 'open') {
    void openFileDialog();
    return;
  }
  const kind = item.dataset.kind as NewDocumentKindName | undefined;
  if (kind) {
    void createNewDocument(kind);
  }
}

function onNewDocMenuKeyDown(event: KeyboardEvent): void {
  const items = Array.from(
    newDocMenuEl.querySelectorAll<HTMLElement>('.uv-newdoc-item')
  );
  if (items.length === 0) {
    return;
  }
  const current = (event.target as HTMLElement).closest<HTMLElement>('.uv-newdoc-item');
  const index = current ? items.indexOf(current) : -1;

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (index === -1) {
      items[0]?.focus();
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

  if (event.key === 'Tab') {
    closeNewDocumentMenu(true);
  }
}

function createDocumentSpec(kind: NewDocumentKindName): NewDocumentKind {
  return (
    NEW_DOCUMENT_KINDS.find((spec) => spec.kind === kind) ?? NEW_DOCUMENT_KINDS[0]!
  );
}

/** Añade la extensión esperada si el diálogo nativo no la incluyó en la ruta. */
function ensureDocumentExtension(path: string, extension: string): string {
  const suffix = `.${extension}`;
  return path.toLowerCase().endsWith(suffix) ? path : `${path}${suffix}`;
}

async function createNewDocument(kind: NewDocumentKindName): Promise<void> {
  const spec = createDocumentSpec(kind);
  try {
    const chosen = await invoke<string | null>('save_file_dialog', {
      defaultName: spec.defaultName,
      filters: [
        { name: spec.filterName, extensions: [spec.extension] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    });
    if (!chosen) {
      return;
    }
    const chosenPath = chosen.trim();
    if (!chosenPath) {
      return;
    }
    const path = ensureDocumentExtension(chosenPath, spec.extension);
    await invoke('create_new_document', { path, kind: spec.kind });
    await openFile(path);
    notify(`Documento «${baseName(path)}» creado.`, 'success');
  } catch (error) {
    notify(`No se pudo crear el documento: ${errorMessage(error)}`, 'error');
  }
}

/* ------------------------------------------------------------------ */
/* Reordenar pestañas con Pointer Events                               */
/* ------------------------------------------------------------------ */

function wireTabDragReorder(): void {
  tabsEl.addEventListener('pointerdown', onTabPointerDown);
  window.addEventListener('pointermove', onTabPointerMove, { passive: false });
  window.addEventListener('pointerup', onTabPointerUp);
  window.addEventListener('pointercancel', onTabPointerCancel);
  window.addEventListener('blur', () => {
    if (tabDrag?.started) {
      finishTabDrag(false);
    }
  });
}

function onTabPointerDown(event: PointerEvent): void {
  if (event.button !== 0 || tabDrag) {
    return;
  }
  const target = event.target as HTMLElement;
  const openTabs = state.tabs.filter((tab) => !tab.closed);

  const groupHeader = target.closest<HTMLElement>('.uv-tab-group-header');
  if (groupHeader) {
    const groupId = groupHeader.dataset.groupId;
    if (!groupId || !findGroup(groupId)) {
      return;
    }
    // Solo tiene sentido mover el grupo si hay pestañas fuera de él.
    if (!openTabs.some((tab) => tab.groupId !== groupId)) {
      return;
    }
    startTabDragCandidate(event, 'group', '', groupId, groupHeader);
    return;
  }

  if (target.closest('.uv-tab-close') || target.closest('button')) {
    return;
  }
  const tabEl = target.closest<HTMLElement>('.uv-tab');
  const tabId = tabEl?.dataset.tabId;
  if (!tabEl || !tabId) {
    return;
  }
  const tab = openTabs.find((item) => item.id === tabId);
  // Con una sola pestaña aún puede sacarse/meterse en su grupo; sin grupos no hay nada que mover.
  if (openTabs.length < 2 && !findGroup(tab?.groupId)) {
    return;
  }
  startTabDragCandidate(event, 'tab', tabId, findGroup(tab?.groupId)?.id ?? null, tabEl);
}

function startTabDragCandidate(
  event: PointerEvent,
  kind: 'tab' | 'group',
  tabId: string,
  groupId: string | null,
  element: HTMLElement
): void {
  closeTabsMenu();
  tabDrag = {
    kind,
    tabId,
    groupId,
    tabEl: element,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    pointerX: event.clientX,
    started: false,
    dropIndex: 0,
    targetGroupId: groupId,
    rafId: 0,
    indicator: null
  };
}

function onTabPointerMove(event: PointerEvent): void {
  const drag = tabDrag;
  if (!drag || event.pointerId !== drag.pointerId) {
    return;
  }
  drag.pointerX = event.clientX;

  if (!drag.started) {
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) {
      return;
    }
    beginTabDrag(drag);
  }

  event.preventDefault();
  updateTabDropIndicator();
}

/** Elementos del grupo arrastrado (cabecera + pestañas) para marcarlos visualmente. */
function draggedGroupElements(groupId: string): HTMLElement[] {
  return Array.from(
    tabsEl.querySelectorAll<HTMLElement>('.uv-tab-group-header, .uv-tab')
  ).filter((element) => element.dataset.groupId === groupId);
}

function beginTabDrag(drag: TabDragState): void {
  drag.started = true;
  tabGroupUI?.closeAll();
  if (drag.kind === 'group' && drag.groupId) {
    drag.tabEl.classList.add('uv-tab-group-dragging');
    for (const element of draggedGroupElements(drag.groupId)) {
      if (element.classList.contains('uv-tab')) {
        element.classList.add('uv-tab-dragging');
      }
    }
  } else {
    drag.tabEl.classList.add('uv-tab-dragging');
  }
  drag.tabEl.setAttribute('aria-grabbed', 'true');
  appEl.classList.add('uv-reordering');

  try {
    drag.tabEl.setPointerCapture(drag.pointerId);
  } catch {
    // La captura es una mejora; los listeners de window siguen funcionando.
  }

  const indicator = document.createElement('div');
  indicator.className = 'uv-tab-drop-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  tabsEl.appendChild(indicator);
  drag.indicator = indicator;

  updateTabDropIndicator();
  drag.rafId = requestAnimationFrame(autoScrollTabDrag);
}

interface DropSlot {
  element: HTMLElement;
  rect: DOMRect;
  /** Pestaña (si el elemento es una `.uv-tab`). */
  tabId: string | null;
  /** Grupo al que pertenece la pestaña o cuya cabecera es. */
  groupId: string | null;
  isHeader: boolean;
}

function visibleDropSlots(excluded: (slot: DropSlot) => boolean): DropSlot[] {
  const slots: DropSlot[] = [];
  for (const element of tabsEl.querySelectorAll<HTMLElement>('.uv-tab, .uv-tab-group-header')) {
    if (element.hidden || element.getClientRects().length === 0) {
      continue;
    }
    const isHeader = element.classList.contains('uv-tab-group-header');
    const slot: DropSlot = {
      element,
      rect: element.getBoundingClientRect(),
      tabId: isHeader ? null : (element.dataset.tabId ?? null),
      groupId: element.dataset.groupId && findGroup(element.dataset.groupId)
        ? element.dataset.groupId
        : null,
      isHeader
    };
    if (!excluded(slot)) {
      slots.push(slot);
    }
  }
  return slots;
}

/** Índice (entre `others`) de la primera pestaña representada por `slot`. */
function openIndexForSlot(slot: DropSlot | undefined, others: readonly Tab[]): number {
  if (!slot) {
    return others.length;
  }
  if (slot.isHeader) {
    const index = others.findIndex((tab) => tab.groupId === slot.groupId);
    return index >= 0 ? index : others.length;
  }
  const index = others.findIndex((tab) => tab.id === slot.tabId);
  return index >= 0 ? index : others.length;
}

function updateTabDropIndicator(): void {
  const drag = tabDrag;
  if (!drag?.started || !drag.indicator) {
    return;
  }

  const openTabs = state.tabs.filter((tab) => !tab.closed);
  const draggedGroupId = drag.kind === 'group' ? drag.groupId : null;
  const others = openTabs.filter((tab) =>
    drag.kind === 'group' ? tab.groupId !== draggedGroupId : tab.id !== drag.tabId
  );
  const slots = visibleDropSlots((slot) =>
    drag.kind === 'group'
      ? slot.groupId === draggedGroupId
      : slot.tabId === drag.tabId ||
        // Cabecera de un grupo cuyo único miembro es la pestaña arrastrada.
        (slot.isHeader && !others.some((tab) => tab.groupId === slot.groupId))
  );

  let insertion = slots.length;
  for (let index = 0; index < slots.length; index += 1) {
    const rect = slots[index]!.rect;
    if (drag.pointerX < rect.left + rect.width / 2) {
      insertion = index;
      break;
    }
  }

  let targetGroupId: string | null = null;
  const left = slots[insertion - 1];
  const right = slots[insertion];

  if (drag.kind === 'group') {
    // Un grupo no puede caer dentro de otro grupo expandido: se ajusta al
    // borde más cercano de ese bloque.
    const insideGroupId =
      left && right && left.groupId && left.groupId === right.groupId && !right.isHeader
        ? left.groupId
        : null;
    if (insideGroupId) {
      const blockStart = slots.findIndex((slot) => slot.groupId === insideGroupId);
      let blockEnd = blockStart;
      while (slots[blockEnd + 1]?.groupId === insideGroupId) {
        blockEnd += 1;
      }
      const startX = slots[blockStart]!.rect.left;
      const endX = slots[blockEnd]!.rect.right;
      insertion =
        Math.abs(drag.pointerX - startX) <= Math.abs(endX - drag.pointerX)
          ? blockStart
          : blockEnd + 1;
    }
  } else {
    const leftGroup = left?.groupId ? findGroup(left.groupId) : null;
    if (right && !right.isHeader && right.groupId && left?.groupId === right.groupId) {
      // Entre la cabecera/pestaña de un grupo y otra pestaña del mismo grupo.
      targetGroupId = right.groupId;
    } else if (left && !left.isHeader && leftGroup && !leftGroup.collapsed) {
      // Justo después de la última pestaña de un grupo: dentro mientras el
      // puntero siga sobre esa pestaña, fuera si ya pasó su borde derecho.
      targetGroupId = drag.pointerX < left.rect.right - 4 ? leftGroup.id : null;
    } else if (left?.isHeader && leftGroup && !leftGroup.collapsed) {
      // Tras la cabecera de un grupo expandido (sin más pestañas visibles).
      targetGroupId = leftGroup.id;
    }
  }

  drag.dropIndex = openIndexForSlot(slots[insertion], others);
  drag.targetGroupId = targetGroupId;

  let lineX: number;
  if (slots.length === 0) {
    lineX = tabsEl.getBoundingClientRect().left + 8;
  } else if (insertion >= slots.length) {
    lineX = slots[slots.length - 1]!.rect.right;
  } else {
    lineX = slots[insertion]!.rect.left;
  }

  const target = targetGroupId ? findGroup(targetGroupId) : null;
  if (target) {
    drag.indicator.dataset.groupColor = target.color;
  } else {
    delete drag.indicator.dataset.groupColor;
  }
  drag.indicator.classList.toggle('uv-tab-drop-in-group', target !== null);

  const tabsRect = tabsEl.getBoundingClientRect();
  drag.indicator.style.left = `${lineX - tabsRect.left + tabsEl.scrollLeft - 1}px`;
}

function autoScrollTabDrag(): void {
  const drag = tabDrag;
  if (!drag?.started) {
    return;
  }

  const rect = tabsEl.getBoundingClientRect();
  const edge = 36;
  let delta = 0;
  if (drag.pointerX < rect.left + edge) {
    delta = -Math.min(14, Math.max(2, Math.ceil((rect.left + edge - drag.pointerX) / 3)));
  } else if (drag.pointerX > rect.right - edge) {
    delta = Math.min(14, Math.max(2, Math.ceil((drag.pointerX - (rect.right - edge)) / 3)));
  }

  if (delta !== 0) {
    const before = tabsEl.scrollLeft;
    tabsEl.scrollLeft += delta;
    if (tabsEl.scrollLeft !== before) {
      updateTabDropIndicator();
      updateTabsOverflow();
    }
  }

  drag.rafId = requestAnimationFrame(autoScrollTabDrag);
}

function onTabPointerUp(event: PointerEvent): void {
  if (!tabDrag || event.pointerId !== tabDrag.pointerId) {
    return;
  }
  if (tabDrag.started) {
    event.preventDefault();
    finishTabDrag(true);
  } else {
    tabDrag = null;
  }
}

function onTabPointerCancel(event: PointerEvent): void {
  if (!tabDrag || event.pointerId !== tabDrag.pointerId) {
    return;
  }
  finishTabDrag(false);
}

function finishTabDrag(applyOrder: boolean): void {
  const drag = tabDrag;
  if (!drag) {
    return;
  }

  if (drag.started) {
    cancelAnimationFrame(drag.rafId);
    drag.tabEl.classList.remove('uv-tab-dragging', 'uv-tab-group-dragging');
    if (drag.kind === 'group' && drag.groupId) {
      for (const element of draggedGroupElements(drag.groupId)) {
        element.classList.remove('uv-tab-dragging');
      }
    }
    drag.tabEl.removeAttribute('aria-grabbed');
    appEl.classList.remove('uv-reordering');
    drag.indicator?.remove();
    try {
      if (drag.tabEl.hasPointerCapture(drag.pointerId)) {
        drag.tabEl.releasePointerCapture(drag.pointerId);
      }
    } catch {
      // Ignorar: el puntero ya puede haberse liberado.
    }

    suppressTabClick = true;
    window.clearTimeout(suppressTabClickTimer);
    suppressTabClickTimer = window.setTimeout(() => {
      suppressTabClick = false;
    }, 300);
  }

  tabDrag = null;

  if (!applyOrder || !drag.started) {
    return;
  }

  let changed = false;
  if (drag.kind === 'group') {
    if (drag.groupId && findGroup(drag.groupId)) {
      changed = moveGroupBlock(state.tabs, state.tabGroups, drag.groupId, drag.dropIndex);
    }
  } else if (state.tabs.some((item) => item.id === drag.tabId && !item.closed)) {
    changed = moveTabWithGroups(
      state.tabs,
      state.tabGroups,
      drag.tabId,
      drag.dropIndex,
      drag.targetGroupId
    );
  }
  if (!changed) {
    return;
  }
  commitTabGroupsChange();
}

function installBeforeUnload(): void {
  window.addEventListener('beforeunload', (event) => {
    if (state.tabs.some((tab) => tab.dirty && !tab.closed)) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

/* ------------------------------------------------------------------ */
/* Tema y almacenamiento local                                         */
/* ------------------------------------------------------------------ */

function readLocalStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // El almacenamiento local es opcional (modo privado, file://, etc.).
  }
}

function removeLocalStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignorar.
  }
}

function readCachedTheme(): ThemeMode {
  const cached = readLocalStorage(STORAGE_THEME);
  if (cached === 'light' || cached === 'dark' || cached === 'system') {
    return cached;
  }
  return 'system';
}

function cacheSessionLocally(): void {
  const openTabs = state.tabs.filter((tab) => !tab.closed);
  writeLocalStorage(STORAGE_TAB_COUNT, String(openTabs.length));
  if (tabGroupsRestored) {
    writeLocalStorage(
      STORAGE_TAB_GROUPS,
      JSON.stringify(serializeTabGroups(state.tabs, state.tabGroups))
    );
  }
  const active = activeTab();
  if (active) {
    writeLocalStorage(STORAGE_ACTIVE_TAB, active.filePath);
  } else {
    removeLocalStorage(STORAGE_ACTIVE_TAB);
  }
}

/** Grupos cacheados en localStorage (modo navegador sin Tauri). */
function readCachedTabGroups(): { tabGroups: TabGroup[]; tabGroupMap: Record<string, string> } {
  const empty = { tabGroups: [] as TabGroup[], tabGroupMap: {} as Record<string, string> };
  const raw = readLocalStorage(STORAGE_TAB_GROUPS);
  if (!raw) {
    return empty;
  }
  try {
    const parsed = JSON.parse(raw) as { tabGroups?: unknown; tabGroupMap?: unknown };
    const normalized = normalizeAppState({
      tabGroups: parsed.tabGroups,
      tabGroupMap: parsed.tabGroupMap
    });
    return { tabGroups: normalized.tabGroups, tabGroupMap: normalized.tabGroupMap };
  } catch {
    return empty;
  }
}

function handleSystemThemeChange(): void {
  if (state.theme === 'system') {
    applyTheme('system', true);
  }
}

function applyTheme(mode: ThemeMode, notifyPlugins = true): void {
  state.theme = mode;
  const effective: EffectiveTheme =
    mode === 'system' ? (systemQuery.matches ? 'dark' : 'light') : mode;
  const changed = effective !== state.effectiveTheme;
  state.effectiveTheme = effective;

  document.documentElement.dataset.theme = effective;
  document.documentElement.style.colorScheme = effective;
  writeLocalStorage(STORAGE_THEME, mode);
  const isDark = effective === 'dark';
  themeIconEl.innerHTML = isDark ? icons.sun : icons.moon;
  const themeLabel = isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
  themeToggleBtn.title = themeLabel;
  themeToggleBtn.setAttribute('aria-label', themeLabel);
  themeToggleBtn.setAttribute('aria-pressed', String(isDark));
  // La ventana nativa sigue al modo elegido: con "sistema" se manda "system"
  // (no el efectivo) para que GTK y WebView2 sigan al escritorio y
  // `prefers-color-scheme` no quede congelado. Solo se envía cuando cambia,
  // de modo que un evento de matchMedia nunca realimente el ciclo.
  const windowTheme = mode === 'system' ? 'system' : mode;
  if (hasTauri() && windowTheme !== lastWindowTheme) {
    lastWindowTheme = windowTheme;
    void invoke('set_window_theme', { theme: windowTheme }).catch(() => {
      lastWindowTheme = null;
    });
  }

  if (changed && notifyPlugins) {
    for (const tab of state.tabs) {
      if (tab.mode !== 'ready' || !tab.instance?.onThemeChange) {
        continue;
      }
      try {
        tab.instance.onThemeChange(effective);
      } catch (error) {
        console.warn('Un plugin lanzó un error en onThemeChange()', error);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Estado de la sesión                                                 */
/* ------------------------------------------------------------------ */

async function loadAppState(): Promise<void> {
  try {
    const appState = normalizeAppState(await invoke<unknown>('get_app_state'));
    state.theme = appState.theme;
    state.recent = appState.recentFiles.slice(0, 20);
    state.lastTabs = appState.lastTabs.slice(0, SESSION_TABS);
    state.savedTabGroups = appState.tabGroups;
    state.savedTabGroupMap = appState.tabGroupMap;
    applyTheme(state.theme, false);
    renderWelcomeView();
  } catch (error) {
    if (hasTauri()) {
      console.warn('No se pudo cargar el estado de la aplicación', error);
    }
    const cached = readCachedTabGroups();
    state.savedTabGroups = cached.tabGroups;
    state.savedTabGroupMap = cached.tabGroupMap;
  }
}

function saveStateSoon(): void {
  cacheSessionLocally();
  if (!hasTauri()) {
    return;
  }
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
  }
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    void persistAppState();
  }, 500);
}

/**
 * Flush inmediato de la sesión (sin esperar el debounce de `saveStateSoon`).
 * Se usa antes de cerrar la ventana para no perder pestañas/recientes.
 */
async function saveSession(): Promise<void> {
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  cacheSessionLocally();
  if (!hasTauri()) {
    return;
  }
  await persistAppState();
}

async function persistAppState(): Promise<void> {
  const recentFiles = state.recent.slice(0, 20);
  // Incluye también las pestañas 'deferred' en su orden actual exacto.
  const lastTabs = state.tabs
    .filter((tab) => !tab.closed)
    .map((tab) => tab.filePath)
    .slice(0, SESSION_TABS);
  const { tabGroups, tabGroupMap } = tabGroupsRestored
    ? serializeTabGroups(state.tabs, state.tabGroups)
    : { tabGroups: state.savedTabGroups, tabGroupMap: state.savedTabGroupMap };
  cacheSessionLocally();

  try {
    await invoke('save_app_state', {
      state: {
        theme: state.theme,
        recent_files: recentFiles,
        last_tabs: lastTabs,
        tab_groups: tabGroups,
        tab_group_map: tabGroupMap
      }
    });
  } catch (firstError) {
    try {
      await invoke('save_app_state', {
        state: { theme: state.theme, recentFiles, lastTabs, tabGroups, tabGroupMap }
      });
    } catch (secondError) {
      console.warn(
        'No se pudo guardar el estado de la aplicación',
        firstError,
        secondError
      );
    }
  }
}

function dedupePaths(paths: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const rawPath of paths) {
    const filePath = typeof rawPath === 'string' ? rawPath.trim() : '';
    if (!filePath) {
      continue;
    }
    const key = pathKey(filePath);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(filePath);
  }
  return unique;
}

/**
 * Crea todas las pestañas en modo 'deferred' (sin leer archivos ni montar
 * plugins) y activa únicamente la pestaña inicial. El resto se cargará bajo
 * demanda al activarse.
 */
async function openPathsDeferred(
  paths: string[],
  options: { preferredActivePath?: string; quiet?: boolean } = {}
): Promise<void> {
  const unique = dedupePaths(paths);
  if (unique.length === 0) {
    return;
  }

  const created: Tab[] = [];
  for (const filePath of unique) {
    if (/\.uvplugin$/i.test(filePath)) {
      await installPackageFromPath(filePath);
      continue;
    }
    if (state.tabs.some((tab) => !tab.closed && samePath(tab.filePath, filePath))) {
      continue;
    }
    created.push(createDeferredTab(filePath, options.quiet === true));
  }

  if (created.length > 0) {
    renderTabBar();
    updateWorkspaceVisibility();
    updateStatusbar();
    updateSaveButton();
    updateTitle();
    saveStateSoon();
  }

  const preferredPath = options.preferredActivePath;
  let active = preferredPath
    ? state.tabs.find((tab) => !tab.closed && samePath(tab.filePath, preferredPath))
    : undefined;
  if (!active) {
    active = created[created.length - 1];
  }
  if (!active) {
    const openTabs = state.tabs.filter((tab) => !tab.closed);
    active = openTabs[openTabs.length - 1];
  }
  if (active) {
    activateTab(active.id);
  }
}

async function openStartupFiles(): Promise<void> {
  let launchArgs: string[] = [];
  try {
    const raw = await invoke<unknown>('get_launch_args');
    launchArgs = Array.isArray(raw)
      ? raw.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [];
  } catch (error) {
    console.warn('No se pudieron leer los argumentos de arranque', error);
  }

  // Conserva las pestañas previas como deferred y añade los archivos abiertos
  // explícitamente (doble clic / «Abrir con»), que tienen prioridad y quedan
  // activos. Si no hay launch_args se restaura la pestaña activa anterior.
  const launch = dedupePaths(launchArgs);
  const lastTabs = dedupePaths(state.lastTabs);
  const startupPaths = dedupePaths([
    ...lastTabs.slice(0, Math.max(0, SESSION_TABS - launch.length)),
    ...launch
  ]);
  if (startupPaths.length === 0) {
    tabGroupsRestored = true;
    return;
  }

  const preferredActivePath =
    launch.length > 0
      ? launch[launch.length - 1]
      : readLocalStorage(STORAGE_ACTIVE_TAB) ?? undefined;

  await openPathsDeferred(startupPaths, { preferredActivePath, quiet: true });
  restoreSessionTabGroups();
}

function restoreSessionTabGroups(): void {
  state.tabGroups = restoreTabGroups(
    state.tabs,
    state.savedTabGroups,
    state.savedTabGroupMap,
    samePath
  );
  tabGroupsRestored = true;
  revealedTabId = null;
  renderTabBar();
  saveStateSoon();
}

/* ------------------------------------------------------------------ */
/* Pestañas                                                            */
/* ------------------------------------------------------------------ */

function activeTab(): Tab | null {
  if (!state.activeTabId) {
    return null;
  }
  return state.tabs.find((tab) => tab.id === state.activeTabId && !tab.closed) ?? null;
}

function createTabModel(filePath: string, meta: FileMeta, mode: TabMode = 'loading'): Tab {
  const pane = document.createElement('div');
  pane.className = `uv-tab-pane${mode === 'deferred' ? ' uv-tab-pane-deferred' : ''}`;

  const tab: Tab = {
    id: `tab-${++tabSequence}`,
    filePath,
    fileName: meta.name || baseName(filePath),
    extension: meta.extension || extensionOf(filePath),
    mode,
    plugin: null,
    instance: null,
    host: null,
    dirty: false,
    status: {},
    pane,
    container: null,
    closed: false
  };

  pane.dataset.tabId = tab.id;
  panesEl.appendChild(pane);
  state.tabs.push(tab);
  return tab;
}

function createDeferredTab(filePath: string, quiet: boolean): Tab {
  const meta = fallbackFileMeta(filePath);
  const tab = createTabModel(filePath, meta, 'deferred');
  tab.deferredQuiet = quiet;
  tab.pane.innerHTML = `
    <div class="uv-deferred-pane">
      ${fileIconSvg(tab.extension)}
      <p>Documento en espera</p>
    </div>`;
  return tab;
}

async function loadTab(tab: Tab): Promise<void> {
  if (tab.closed || tab.mode !== 'deferred') {
    return;
  }
  if (tab.loadPromise) {
    return tab.loadPromise;
  }

  tab.loadPromise = (async () => {
    if (tab.closed) {
      return;
    }

    showLoadingPane(tab, 'Abriendo documento…', tab.fileName);
    tab.pane.classList.remove('uv-tab-pane-deferred');
    renderTabBar();
    updateStatusbar();
    updateSaveButton();
    updateTitle();

    const meta = await fetchFileMeta(tab.filePath, tab.deferredQuiet === true);
    if (tab.closed) {
      return;
    }
    if (!meta) {
      await closeTab(tab.id, { force: true });
      return;
    }

    tab.fileName = meta.name || tab.fileName;
    tab.extension = meta.extension || tab.extension;
    addRecent(tab.filePath);
    renderTabBar();

    const plugin = await resolvePluginForTab(tab);
    if (tab.closed) {
      return;
    }

    if (plugin) {
      // Lanza la lectura de bytes a la vez que mountPlugin arranca la
      // importación del plugin; createPlugin encontrará los bytes listos.
      prefetchFile(tab.filePath);
      await mountPlugin(tab, plugin);
    } else {
      renderUnsupportedPane(tab);
      renderTabBar();
      updateStatusbar();
      updateSaveButton();
      updateTitle();
    }
    saveStateSoon();
  })().finally(() => {
    tab.loadPromise = undefined;
    scheduleInitialPrewarm();
  });

  return tab.loadPromise;
}

function isSplitActive(): boolean {
  if (!state.splitLeftTabId || !state.splitRightTabId) {
    return false;
  }
  if (state.splitLeftTabId === state.splitRightTabId) {
    return false;
  }
  const hasLeft = state.tabs.some((tab) => !tab.closed && tab.id === state.splitLeftTabId);
  const hasRight = state.tabs.some((tab) => !tab.closed && tab.id === state.splitRightTabId);
  return hasLeft && hasRight;
}

function clampSplitRatio(value: number): number {
  if (!Number.isFinite(value)) {
    return 0.5;
  }
  return Math.max(0.2, Math.min(0.8, value));
}

function loadSavedSplitRatio(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_SPLIT_RATIO);
    if (raw) {
      return clampSplitRatio(Number.parseFloat(raw));
    }
  } catch {
    // localStorage no disponible
  }
  return 0.5;
}

function saveSplitRatio(ratio: number): void {
  try {
    window.localStorage.setItem(STORAGE_SPLIT_RATIO, ratio.toFixed(4));
  } catch {
    // ignorar
  }
}

let splitResizeRaf = 0;
function notifyPluginsResize(): void {
  if (splitResizeRaf) {
    cancelAnimationFrame(splitResizeRaf);
  }
  splitResizeRaf = requestAnimationFrame(() => {
    splitResizeRaf = 0;
    window.dispatchEvent(new Event('resize'));
  });
}

function ensureSplitPaneHeader(tab: Tab, side: 'left' | 'right'): void {
  let header = tab.pane.querySelector<HTMLElement>(':scope > .uv-split-pane-header');
  if (!header) {
    header = document.createElement('div');
    header.className = 'uv-split-pane-header';
    tab.pane.prepend(header);
  }
  header.dataset.splitSide = side;
  header.dataset.tabId = tab.id;
  const dirtyText = tab.dirty ? ' •' : '';
  const swapTitle = 'Intercambiar paneles';
  const closeTitle = 'Cerrar vista dividida (mantiene las pestañas abiertas)';
  header.innerHTML = `
    <span class="uv-split-pane-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
    <span class="uv-split-pane-title" title="${escapeAttr(tab.filePath)}">${escapeHtml(tab.fileName)}${dirtyText}</span>
    <span class="uv-split-pane-actions">
      <button type="button" class="uv-split-pane-btn" data-split-action="swap" title="${escapeAttr(swapTitle)}" aria-label="${escapeAttr(swapTitle)}">${icons.swap}</button>
      <button type="button" class="uv-split-pane-btn" data-split-action="close" title="${escapeAttr(closeTitle)}" aria-label="${escapeAttr(closeTitle)}">${icons.close}</button>
    </span>`;
}

function syncSplitLayout(triggerResize = false): void {
  const openCount = state.tabs.filter((tab) => !tab.closed).length;
  const split = isSplitActive();
  if (!split) {
    state.splitLeftTabId = null;
    state.splitRightTabId = null;
  }

  const wasSplit = panesEl.classList.contains('uv-split-active');
  panesEl.classList.toggle('uv-split-active', split);
  splitDividerEl.hidden = !split;
  if (split) {
    panesEl.style.setProperty('--uv-split-ratio', `${(state.splitRatio * 100).toFixed(2)}%`);
  } else {
    panesEl.style.removeProperty('--uv-split-ratio');
  }

  for (const tab of state.tabs) {
    if (tab.closed) {
      continue;
    }
    const isLeft = split && tab.id === state.splitLeftTabId;
    const isRight = split && tab.id === state.splitRightTabId;
    const isActive = tab.id === state.activeTabId;
    tab.pane.classList.toggle('uv-split-left', isLeft);
    tab.pane.classList.toggle('uv-split-right', isRight);
    tab.pane.classList.toggle('uv-split-focused', split && isActive && (isLeft || isRight));
    tab.pane.classList.toggle('active', split ? isLeft || isRight : isActive);
    if (isLeft) {
      ensureSplitPaneHeader(tab, 'left');
    } else if (isRight) {
      ensureSplitPaneHeader(tab, 'right');
    }
  }

  splitBtn.disabled = !split && openCount < 2;
  splitBtn.setAttribute('aria-pressed', String(split));
  splitBtn.title = split
    ? 'Cerrar vista dividida (Ctrl+\\)'
    : openCount < 2
      ? 'Vista dividida (abre al menos dos documentos)'
      : 'Vista dividida (Ctrl+\\)';

  if (triggerResize || wasSplit !== split) {
    notifyPluginsResize();
  }
}

function wireSplitView(): void {
  state.splitRatio = loadSavedSplitRatio();

  panesEl.addEventListener(
    'pointerdown',
    (event) => {
      if (!isSplitActive()) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const actionBtn = target?.closest<HTMLButtonElement>('[data-split-action]');
      if (actionBtn) {
        return;
      }
      const paneEl = target?.closest<HTMLElement>('.uv-tab-pane');
      const tabId = paneEl?.dataset.tabId;
      if (tabId && tabId !== state.activeTabId && (tabId === state.splitLeftTabId || tabId === state.splitRightTabId)) {
        activateTab(tabId);
      }
    },
    true
  );

  panesEl.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const actionBtn = target?.closest<HTMLButtonElement>('[data-split-action]');
    if (!actionBtn) {
      return;
    }
    const action = actionBtn.dataset.splitAction;
    if (action === 'swap') {
      swapSplitPanes();
    } else if (action === 'close') {
      const header = actionBtn.closest<HTMLElement>('.uv-split-pane-header');
      const closedTabId = header?.dataset.tabId ?? null;
      const keepId =
        closedTabId === state.splitLeftTabId
          ? state.splitRightTabId
          : closedTabId === state.splitRightTabId
            ? state.splitLeftTabId
            : state.activeTabId;
      closeSplitView(keepId);
    }
  });

  splitDividerEl.addEventListener('dblclick', () => {
    state.splitRatio = 0.5;
    saveSplitRatio(state.splitRatio);
    syncSplitLayout(true);
  });

  splitDividerEl.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !isSplitActive()) {
      return;
    }
    event.preventDefault();
    splitDividerEl.setPointerCapture(event.pointerId);
    splitDividerEl.classList.add('dragging');
    panesEl.classList.add('uv-split-resizing');

    const updateFromClientX = (clientX: number): void => {
      const rect = panesEl.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      state.splitRatio = clampSplitRatio((clientX - rect.left) / rect.width);
      panesEl.style.setProperty('--uv-split-ratio', `${(state.splitRatio * 100).toFixed(2)}%`);
    };

    const onMove = (moveEvent: PointerEvent): void => {
      updateFromClientX(moveEvent.clientX);
    };

    const onUp = (upEvent: PointerEvent): void => {
      splitDividerEl.removeEventListener('pointermove', onMove);
      splitDividerEl.removeEventListener('pointerup', onUp);
      splitDividerEl.removeEventListener('pointercancel', onUp);
      if (splitDividerEl.hasPointerCapture(upEvent.pointerId)) {
        splitDividerEl.releasePointerCapture(upEvent.pointerId);
      }
      splitDividerEl.classList.remove('dragging');
      panesEl.classList.remove('uv-split-resizing');
      saveSplitRatio(state.splitRatio);
      notifyPluginsResize();
    };

    splitDividerEl.addEventListener('pointermove', onMove);
    splitDividerEl.addEventListener('pointerup', onUp);
    splitDividerEl.addEventListener('pointercancel', onUp);
  });
}

function openTabInSplit(tabId: string): void {
  const target = state.tabs.find((item) => item.id === tabId && !item.closed);
  if (!target) {
    return;
  }
  const openTabs = state.tabs.filter((item) => !item.closed);
  if (openTabs.length < 2) {
    notify('Abre al menos dos documentos para usar la vista dividida.', 'info');
    return;
  }

  if (isSplitActive()) {
    if (tabId === state.splitLeftTabId || tabId === state.splitRightTabId) {
      activateTab(tabId);
      return;
    }
    state.splitRightTabId = tabId;
    if (state.splitLeftTabId === tabId) {
      const other = openTabs.find((item) => item.id !== tabId);
      state.splitLeftTabId = other?.id ?? null;
    }
  } else {
    const current = activeTab();
    if (current && current.id !== tabId) {
      state.splitLeftTabId = current.id;
      state.splitRightTabId = tabId;
    } else {
      const other = openTabs.find((item) => item.id !== tabId);
      if (!other) {
        return;
      }
      state.splitLeftTabId = tabId;
      state.splitRightTabId = other.id;
    }
  }

  const leftTab = state.tabs.find((item) => item.id === state.splitLeftTabId && !item.closed);
  const rightTab = state.tabs.find((item) => item.id === state.splitRightTabId && !item.closed);
  if (leftTab?.mode === 'deferred') {
    void loadTab(leftTab);
  }
  if (rightTab?.mode === 'deferred') {
    void loadTab(rightTab);
  }
  activateTab(tabId);
}

function toggleSplitView(): void {
  if (isSplitActive()) {
    closeSplitView();
    return;
  }
  const openTabs = state.tabs.filter((item) => !item.closed);
  if (openTabs.length < 2) {
    notify('Abre al menos dos documentos para usar la vista dividida.', 'info');
    return;
  }
  const current = activeTab() ?? openTabs[0];
  const currentIndex = openTabs.indexOf(current);
  const companion = openTabs[currentIndex + 1] ?? openTabs[currentIndex - 1] ?? openTabs[0];
  if (!companion || companion.id === current.id) {
    return;
  }
  state.splitLeftTabId = current.id;
  state.splitRightTabId = companion.id;
  if (companion.mode === 'deferred') {
    void loadTab(companion);
  }
  syncSplitLayout(true);
  renderTabBar();
}

function swapSplitPanes(): void {
  if (!isSplitActive()) {
    return;
  }
  const prevLeft = state.splitLeftTabId;
  state.splitLeftTabId = state.splitRightTabId;
  state.splitRightTabId = prevLeft;
  syncSplitLayout(true);
  renderTabBar();
}

function closeSplitView(keepTabId?: string | null): void {
  if (!isSplitActive()) {
    return;
  }
  const targetId =
    keepTabId && state.tabs.some((item) => !item.closed && item.id === keepTabId)
      ? keepTabId
      : state.activeTabId;
  state.splitLeftTabId = null;
  state.splitRightTabId = null;
  if (targetId) {
    activateTab(targetId);
  } else {
    syncSplitLayout(true);
    renderTabBar();
  }
}

function activateTab(tabId: string): void {
  const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
  if (!tab) {
    return;
  }
  const prevActiveId = state.activeTabId;
  if (isSplitActive() && tabId !== state.splitLeftTabId && tabId !== state.splitRightTabId) {
    if (prevActiveId === state.splitLeftTabId) {
      state.splitLeftTabId = tabId;
    } else {
      state.splitRightTabId = tabId;
    }
  }
  state.activeTabId = tabId;
  writeLocalStorage(STORAGE_ACTIVE_TAB, tab.filePath);
  // Activar una pestaña de un grupo contraído lo expande automáticamente.
  const group = findGroup(tab.groupId);
  if (group?.collapsed && setGroupCollapsed(state.tabGroups, group.id, false)) {
    if (tabGroupUI?.getOpenPopoverGroupId() === group.id) {
      tabGroupUI.updateGroupPopover(group);
    }
    saveStateSoon();
  }
  syncSplitLayout();
  revealedTabId = null;
  renderTabBar();
  updateWorkspaceVisibility();
  updateStatusbar();
  updateSaveButton();
  updateTitle();

  if (tab.mode === 'deferred') {
    void loadTab(tab);
  }
}

/* ------------------------------------------------------------------ */
/* Pre-calentamiento especulativo (idle y hover)                       */
/* ------------------------------------------------------------------ */

/** Tras el primer loadTab, espera 250 ms y arranca la cola suave. */
function scheduleInitialPrewarm(): void {
  if (initialPrewarmDone) {
    return;
  }
  initialPrewarmDone = true;
  window.setTimeout(() => scheduleIdlePrewarm(), 250);
}

function scheduleIdlePrewarm(delay = 0): void {
  if (idlePrewarmScheduled) {
    return;
  }
  if (!state.tabs.some((tab) => !tab.closed && tab.mode === 'deferred')) {
    return;
  }
  idlePrewarmScheduled = true;
  const generation = idlePrewarmGeneration;
  window.setTimeout(() => {
    if (generation !== idlePrewarmGeneration) {
      return;
    }
    void runIdlePrewarm(generation);
  }, delay);
}

function cancelIdlePrewarm(): void {
  idlePrewarmGeneration += 1;
  idlePrewarmScheduled = false;
}

function whenIdle(callback: () => void): void {
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => callback(), { timeout: 1500 });
  } else {
    // WebKitGTK no implementa requestIdleCallback: se espera a que termine el
    // primer pintado y se deja un margen para no competir con él.
    window.requestAnimationFrame(() => {
      window.setTimeout(callback, 400);
    });
  }
}

async function buildPrewarmQueue(
  generation: number
): Promise<InstalledPluginInfo[]> {
  const deferredTabs = state.tabs.filter(
    (tab) => !tab.closed && tab.mode === 'deferred'
  );
  const queue: InstalledPluginInfo[] = [];
  const seenPlugins = new Set<string>();

  for (const tab of deferredTabs) {
    if (generation !== idlePrewarmGeneration) {
      return [];
    }
    const plugin = await resolvePluginForTab(tab);
    if (plugin && plugin.enabled && !seenPlugins.has(plugin.manifest.id)) {
      seenPlugins.add(plugin.manifest.id);
      queue.push(plugin);
    }
  }
  return queue;
}

async function runIdlePrewarm(generation: number): Promise<void> {
  const queue = await buildPrewarmQueue(generation);
  if (generation !== idlePrewarmGeneration) {
    return;
  }

  const step = (index: number): void => {
    if (generation !== idlePrewarmGeneration) {
      return;
    }
    if (index >= queue.length) {
      idlePrewarmScheduled = false;
      return;
    }

    whenIdle(() => {
      if (generation !== idlePrewarmGeneration) {
        return;
      }
      const plugin = queue[index];
      if (!plugin.enabled) {
        step(index + 1);
        return;
      }
      // Solo CSS + módulo ES: no se monta nada ni se leen archivos.
      void loader.preload(plugin).finally(() => {
        if (generation !== idlePrewarmGeneration) {
          return;
        }
        // ~150 ms de respiro para no competir con la lectura del documento activo.
        window.setTimeout(() => step(index + 1), 150);
      });
    });
  };

  step(0);
}

function cancelHoverPrewarm(tabId?: string): void {
  if (tabId && hoverPrewarmTabId !== tabId) {
    return;
  }
  if (hoverPrewarmTimer !== null) {
    window.clearTimeout(hoverPrewarmTimer);
    hoverPrewarmTimer = null;
  }
  hoverPrewarmTabId = null;
}

function onTabPointerEnter(event: PointerEvent): void {
  const tabElement = (event.target as Element | null)?.closest<HTMLElement>('.uv-tab');
  const tabId = tabElement?.dataset.tabId;
  if (!tabId) {
    return;
  }
  const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
  if (!tab || tab.mode !== 'deferred') {
    return;
  }

  cancelHoverPrewarm();
  hoverPrewarmTabId = tabId;
  hoverPrewarmTimer = window.setTimeout(() => {
    hoverPrewarmTimer = null;
    if (hoverPrewarmTabId !== tabId) {
      return;
    }
    hoverPrewarmTabId = null;
    if (tab.closed || tab.mode !== 'deferred') {
      return;
    }
    void prewarmTabOnHover(tab);
  }, 40);
}

function onTabPointerLeave(event: PointerEvent): void {
  const tabElement = (event.target as Element | null)?.closest<HTMLElement>('.uv-tab');
  const tabId = tabElement?.dataset.tabId;
  if (!tabId) {
    return;
  }
  if (event.relatedTarget instanceof Node && tabElement.contains(event.relatedTarget)) {
    return;
  }
  cancelHoverPrewarm(tabId);
}

async function prewarmTabOnHover(tab: Tab): Promise<void> {
  if (tab.closed || tab.mode !== 'deferred') {
    return;
  }
  const plugin = await resolvePluginForTab(tab);
  if (!plugin || tab.closed || tab.mode !== 'deferred') {
    return;
  }
  // En los 150–300 ms hasta el clic, deja módulo y bytes listos.
  void loader.preload(plugin);
  void prefetchFile(tab.filePath);
}

function resetSpeculativeCaches(): void {
  cancelIdlePrewarm();
  clearAllPrefetchedBytes();
  if (state.tabs.some((tab) => !tab.closed && tab.mode === 'deferred')) {
    scheduleIdlePrewarm(800);
  }
}

function updateWorkspaceVisibility(): void {
  const hasTabs = state.tabs.some((tab) => !tab.closed);
  const tabsPending = startupPending;
  if (tabsPending) {
    // Mientras se restauran last_tabs / launch_args, la pantalla de arranque
    // cubre el workspace: nunca se muestra la bienvenida a medio construir.
    welcomeEl.hidden = true;
    panesEl.hidden = false;
    return;
  }
  welcomeEl.hidden = hasTabs;
  panesEl.hidden = !hasTabs;
}

function renderTabBar(): void {
  const openTabs = state.tabs.filter((tab) => !tab.closed);
  const groupOf = (tab: Tab | undefined): TabGroup | null => (tab ? findGroup(tab.groupId) : null);
  const parts: string[] = [];

  openTabs.forEach((tab, index) => {
    const group = groupOf(tab);
    const prevGroup = groupOf(openTabs[index - 1]);
    const nextGroup = groupOf(openTabs[index + 1]);
    const isFirst = group !== null && prevGroup?.id !== group.id;
    const isLast = group !== null && nextGroup?.id !== group.id;

    if (group && isFirst) {
      parts.push(renderGroupHeader(group, openTabs));
    }

    const active = tab.id === state.activeTabId;
    const splitVisible =
      !active &&
      isSplitActive() &&
      (tab.id === state.splitLeftTabId || tab.id === state.splitRightTabId);
    const dirtyMark = tab.dirty
      ? '<span class="uv-tab-dirty" title="Cambios sin guardar">•</span>'
      : '';
    const modeClass =
      tab.mode === 'loading'
        ? ' uv-tab-loading'
        : tab.mode === 'deferred'
          ? ' uv-tab-deferred'
          : '';
    let groupClass = '';
    let groupAttrs = '';
    let hiddenAttr = '';
    if (group) {
      groupClass =
        ' uv-tab-grouped' +
        (isFirst ? ' uv-tab-group-first' : '') +
        (isLast ? ' uv-tab-group-last' : '') +
        (group.collapsed ? ' uv-tab-group-collapsed' : '');
      groupAttrs = ` data-group-id="${escapeAttr(group.id)}" data-group-color="${escapeAttr(group.color)}"`;
      hiddenAttr = group.collapsed ? ' hidden' : '';
    }
    const tooltip = group
      ? `${tab.filePath}\nGrupo: ${group.title.trim() || 'Sin nombre'}`
      : tab.filePath;
    parts.push(`<div class="uv-tab${active ? ' active' : ''}${splitVisible ? ' uv-tab-split-visible' : ''}${modeClass}${groupClass}" role="tab" aria-selected="${active}" aria-busy="${tab.mode === 'loading'}" tabindex="${active ? '0' : '-1'}" data-tab-id="${escapeAttr(tab.id)}"${groupAttrs}${hiddenAttr} title="${escapeAttr(tooltip)}">
        <span class="uv-tab-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
        <span class="uv-tab-title">${escapeHtml(tab.fileName)}</span>
        ${dirtyMark}
        <button type="button" class="uv-tab-close" title="Cerrar pestaña (Ctrl+W)" aria-label="Cerrar ${escapeAttr(tab.fileName)}">${icons.close}</button>
      </div>`);
  });

  const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const focusedGroupId =
    activeEl && tabsEl.contains(activeEl)
      ? activeEl.closest<HTMLElement>('.uv-tab-group-header')?.dataset.groupId ?? null
      : null;
  const focusedTabId =
    !focusedGroupId && activeEl && tabsEl.contains(activeEl)
      ? activeEl.closest<HTMLElement>('.uv-tab')?.dataset.tabId ?? null
      : null;

  const scrolled = tabsEl.scrollLeft;
  tabsEl.innerHTML = parts.join('');
  tabsEl.scrollLeft = scrolled;

  if (focusedGroupId) {
    findGroupHeaderEl(focusedGroupId)?.focus({ preventScroll: true });
  } else if (focusedTabId) {
    tabsEl
      .querySelector<HTMLElement>(`.uv-tab[data-tab-id="${focusedTabId}"]`)
      ?.focus({ preventScroll: true });
  }

  if (state.activeTabId !== revealedTabId) {
    revealedTabId = state.activeTabId;
    scrollActiveTabIntoView();
  }
  updateTabsOverflow();
  syncSplitLayout();
  refreshTabsMenuIfOpen();
}

function renderGroupHeader(group: TabGroup, openTabs: readonly Tab[]): string {
  const members = openTabs.filter((tab) => tab.groupId === group.id);
  const count = members.length;
  const title = group.title.trim();
  const hasActive = members.some((tab) => tab.id === state.activeTabId);
  const classes =
    'uv-tab-group-header' +
    (title ? '' : ' untitled') +
    (group.collapsed ? ' collapsed' : '') +
    (hasActive ? ' has-active' : '');
  const name = title || 'Grupo sin nombre';
  const countLabel = count === 1 ? '1 pestaña' : `${count} pestañas`;
  const action = group.collapsed ? 'expandir' : 'contraer';
  const activeHint = hasActive && group.collapsed ? ' (contiene la pestaña activa)' : '';
  const label = `${name} — ${countLabel}${activeHint}. Clic para ${action}; doble clic o clic derecho para editar (Alt+G)`;
  const activeDot =
    hasActive && group.collapsed
      ? '<span class="uv-tab-group-active-dot" aria-hidden="true"></span>'
      : '';
  return `<button type="button" class="${classes}" data-group-id="${escapeAttr(group.id)}" data-group-color="${escapeAttr(group.color)}" aria-expanded="${!group.collapsed}" title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}">
        <span class="uv-tab-group-pill">${activeDot}${
          title ? `<span class="uv-tab-group-title">${escapeHtml(title)}</span>` : ''
        }${group.collapsed ? `<span class="uv-tab-group-count">${count}</span>` : ''}</span>
      </button>`;
}

/** Mantiene visible la pestaña activa (o su grupo si está contraído) usando solo `tabsEl.scrollLeft`. */
function scrollActiveTabIntoView(): void {
  if (!state.activeTabId) {
    return;
  }
  const activeEl = tabsEl.querySelector<HTMLElement>(
    `.uv-tab[data-tab-id="${state.activeTabId}"]`
  );
  let targetEl: HTMLElement | null = activeEl;
  if (!targetEl || targetEl.hidden || targetEl.getClientRects().length === 0) {
    const activeGroupId = activeTab()?.groupId ?? null;
    targetEl = activeGroupId ? findGroupHeaderEl(activeGroupId) : null;
  }
  if (!targetEl || targetEl.hidden || targetEl.getClientRects().length === 0) {
    return;
  }
  const tabsRect = tabsEl.getBoundingClientRect();
  const tabRect = targetEl.getBoundingClientRect();
  const left = tabRect.left - tabsRect.left + tabsEl.scrollLeft;
  const right = left + tabRect.width;
  if (left < tabsEl.scrollLeft) {
    tabsEl.scrollLeft = Math.max(0, left);
  } else if (right > tabsEl.scrollLeft + tabsEl.clientWidth) {
    tabsEl.scrollLeft = Math.max(0, right - tabsEl.clientWidth);
  }
}

/** Centra una pestaña concreta con una animación breve basada en scrollLeft. */
function centerTabInTabs(tabId: string): void {
  const tabEl = tabsEl.querySelector<HTMLElement>(`.uv-tab[data-tab-id="${tabId}"]`);
  if (!tabEl) {
    return;
  }
  const tabsRect = tabsEl.getBoundingClientRect();
  const tabRect = tabEl.getBoundingClientRect();
  const left = tabRect.left - tabsRect.left + tabsEl.scrollLeft;
  const maxScroll = Math.max(0, tabsEl.scrollWidth - tabsEl.clientWidth);
  const target = Math.max(
    0,
    Math.min(maxScroll, left - (tabsEl.clientWidth - tabRect.width) / 2)
  );
  animateTabsScroll(target);
}

function animateTabsScroll(target: number): void {
  if (tabsScrollFrame) {
    cancelAnimationFrame(tabsScrollFrame);
    tabsScrollFrame = 0;
  }
  const start = tabsEl.scrollLeft;
  const distance = target - start;
  if (Math.abs(distance) < 1) {
    return;
  }
  const duration = Math.min(260, 120 + Math.abs(distance) * 0.3);
  const startTime = performance.now();

  const step = (now: number) => {
    const progress = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    tabsEl.scrollLeft = start + distance * eased;
    if (progress < 1) {
      tabsScrollFrame = requestAnimationFrame(step);
    } else {
      tabsScrollFrame = 0;
      updateTabsOverflow();
    }
  };
  tabsScrollFrame = requestAnimationFrame(step);
}

function cycleTab(delta: number): void {
  if (state.tabs.length < 2) {
    return;
  }
  const index = state.tabs.findIndex((tab) => tab.id === state.activeTabId);
  const nextIndex = (index + delta + state.tabs.length) % state.tabs.length;
  const next = state.tabs[nextIndex];
  if (next) {
    activateTab(next.id);
  }
}

function setTabDirty(tab: Tab, dirty: boolean): void {
  if (tab.dirty === dirty) {
    return;
  }
  tab.dirty = dirty;
  renderTabBar();
  if (state.activeTabId === tab.id) {
    updateTitle();
  }
}

function setTabStatus(tab: Tab, items: StatusItems): void {
  tab.status = {
    left: items.left,
    center: items.center,
    right: items.right
  };
  if (state.activeTabId === tab.id) {
    updateStatusbar();
  }
}

function updateTitle(): void {
  const tab = activeTab();
  const title = tab
    ? `${tab.fileName}${tab.dirty ? ' •' : ''} — Visor Universal`
    : 'Visor Universal';
  document.title = title;

  try {
    const currentWindow = window.__TAURI__?.window?.getCurrentWindow?.();
    if (currentWindow?.setTitle) {
      const result = currentWindow.setTitle(title);
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    }
  } catch {
    // El título nativo es opcional; document.title ya está actualizado.
  }
}

function updateSaveButton(): void {
  const tab = activeTab();
  const canSave =
    !!tab &&
    tab.mode === 'ready' &&
    !!tab.instance &&
    (typeof tab.instance.save === 'function' || typeof tab.instance.saveAs === 'function');
  saveBtn.disabled = !canSave;
  saveBtn.title = canSave
    ? 'Guardar documento (Ctrl+S)'
    : 'No hay un documento guardable activo';
}

function updateStatusbar(): void {
  const tab = activeTab();
  statusLeftEl.textContent = '';
  statusCenterEl.textContent = '';
  statusRightEl.textContent = '';
  statusPluginEl.classList.remove('uv-status-plugin-ready');

  if (!tab) {
    statusLeftEl.textContent = hasTauri()
      ? 'Listo'
      : 'Modo navegador · Tauri no disponible';
    statusCenterEl.textContent = 'Ningún documento abierto';
    const enabledCount = state.plugins.filter((plugin) => plugin.enabled).length;
    statusRightEl.textContent = `${enabledCount} ${plural(enabledCount, 'plugin activo', 'plugins activos')}`;
    statusPluginEl.textContent = 'Visor Universal';
    return;
  }

  switch (tab.mode) {
    case 'deferred':
      statusLeftEl.textContent = 'En espera';
      statusCenterEl.textContent = tab.fileName;
      statusRightEl.textContent = 'Se cargará al activar';
      break;
    case 'loading':
      statusLeftEl.textContent = 'Cargando…';
      statusCenterEl.textContent = tab.fileName;
      break;
    case 'unsupported':
      statusLeftEl.textContent = tab.extension
        ? `Extensión ${extensionLabel(tab.extension)} no compatible`
        : 'Documento sin extensión no compatible';
      statusCenterEl.textContent = tab.fileName;
      break;
    case 'error':
      statusLeftEl.textContent = 'Error al cargar el documento';
      statusCenterEl.textContent = tab.fileName;
      break;
    case 'ready':
      statusLeftEl.textContent = tab.status.left ?? '';
      statusCenterEl.textContent = tab.status.center ?? '';
      statusRightEl.textContent = tab.status.right ?? '';
      break;
  }

  if (tab.plugin && tab.mode === 'ready') {
    statusPluginEl.textContent = `Plugin: ${tab.plugin.manifest.name} v${tab.plugin.manifest.version}`;
    statusPluginEl.classList.add('uv-status-plugin-ready');
  } else if (tab.plugin && (tab.mode === 'loading' || tab.mode === 'error')) {
    statusPluginEl.textContent = `Plugin: ${tab.plugin.manifest.name} v${tab.plugin.manifest.version}`;
  } else {
    statusPluginEl.textContent = tab.mode === 'unsupported' ? 'Sin plugin compatible' : 'Visor Universal';
  }
}

/* ------------------------------------------------------------------ */
/* Apertura de documentos                                              */
/* ------------------------------------------------------------------ */

async function openFileDialog(): Promise<void> {
  try {
    const path = await invoke<string | null>('open_file_dialog', {
      filters: buildOpenFilters()
    });
    if (path) {
      await openFile(path);
    }
  } catch (error) {
    notify(`No se pudo abrir el selector de archivos: ${errorMessage(error)}`, 'error');
  }
}

function buildOpenFilters(): FileFilter[] {
  const extensions = enabledExtensions();
  const filters: FileFilter[] = [];
  if (extensions.length > 0) {
    filters.push({ name: 'Documentos compatibles', extensions });
  }
  filters.push({ name: 'Todos los archivos', extensions: ['*'] });
  return filters;
}

function enabledExtensions(): string[] {
  return Array.from(
    new Set(
      state.plugins
        .filter((plugin) => plugin.enabled)
        .flatMap((plugin) => plugin.manifest.extensions)
    )
  ).sort((a, b) => a.localeCompare(b, 'es'));
}

function defaultSaveFilters(plugin: InstalledPluginInfo): FileFilter[] {
  const filters: FileFilter[] = [];
  if (plugin.manifest.extensions.length > 0) {
    filters.push({ name: plugin.manifest.name, extensions: plugin.manifest.extensions });
  }
  filters.push({ name: 'Todos los archivos', extensions: ['*'] });
  return filters;
}

async function fetchFileMeta(filePath: string, silent: boolean): Promise<FileMeta | null> {
  try {
    return normalizeFileMeta(
      await invoke<unknown>('get_file_metadata', { path: filePath }),
      filePath
    );
  } catch (error) {
    const message = errorMessage(error);
    const missing = /no such file|no existe|os error 2|cannot find|not found/i.test(message);
    if (missing) {
      if (!silent) {
        notify(
          `No se pudo abrir «${baseName(filePath)}»: el archivo ya no existe o no es accesible.`,
          'error'
        );
      }
      const previousLength = state.recent.length;
      state.recent = state.recent.filter((item) => !samePath(item, filePath));
      if (state.recent.length !== previousLength) {
        renderWelcomeView();
      }
      saveStateSoon();
      return null;
    }
    console.warn(`No se pudieron leer los metadatos de «${filePath}»`, error);
    return fallbackFileMeta(filePath);
  }
}

/**
 * Clave de comparación de rutas para cachés de precarga y conjuntos de rutas
 * abiertas. Solo se pliegan mayúsculas en rutas de Windows: en Linux varios
 * ficheros pueden diferenciarse únicamente en mayúsculas.
 */
function pathKey(filePath: string): string {
  const posix = filePath.replace(/\\/g, '/').replace(/\/+$/, '');
  return /^(?:[a-z]:|\/\/)/i.test(posix) ? posix.toLowerCase() : posix;
}

/**
 * Lanza la lectura de bytes en segundo plano y deja la promesa en un caché
 * temporal. host.readFile() la consume y la borra en cuanto el plugin pide el
 * archivo, de modo que no se retienen los bytes más de lo necesario.
 */
function prefetchFile(filePath: string): Promise<Uint8Array> {
  const key = pathKey(filePath);
  const existing = prefetchedBytes.get(key);
  if (existing) {
    return existing;
  }

  const promise = invoke<unknown>('read_file_bytes', { path: filePath }).then(
    (raw) => toUint8Array(raw)
  );

  prefetchedBytes.set(key, promise);
  clearPrefetchTimer(key);
  prefetchExpiry.set(
    key,
    window.setTimeout(() => {
      prefetchExpiry.delete(key);
      if (prefetchedBytes.get(key) === promise) {
        prefetchedBytes.delete(key);
      }
    }, PREFETCH_TTL_MS)
  );
  // Si nadie llega a consumir la precarga, el rechazo no debe ser unhandled.
  promise.catch(() => {
    if (prefetchedBytes.get(key) === promise) {
      prefetchedBytes.delete(key);
      clearPrefetchTimer(key);
    }
  });
  return promise;
}

function takePrefetchedBytes(filePath: string): Promise<Uint8Array> | null {
  const key = pathKey(filePath);
  const pending = prefetchedBytes.get(key);
  if (!pending) {
    return null;
  }
  prefetchedBytes.delete(key);
  clearPrefetchTimer(key);
  return pending;
}

function clearPrefetchTimer(key: string): void {
  const timer = prefetchExpiry.get(key);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    prefetchExpiry.delete(key);
  }
}

function clearPrefetchedBytes(filePath: string): void {
  const key = pathKey(filePath);
  prefetchedBytes.delete(key);
  clearPrefetchTimer(key);
}

function clearAllPrefetchedBytes(): void {
  for (const key of Array.from(prefetchedBytes.keys())) {
    clearPrefetchTimer(key);
  }
  prefetchedBytes.clear();
}

async function openFile(
  filePath: string,
  options: { silent?: boolean; activate?: boolean; split?: boolean } = {}
): Promise<void> {
  if (/\.uvplugin$/i.test(filePath)) {
    await installPackageFromPath(filePath);
    return;
  }

  const existing = state.tabs.find((tab) => !tab.closed && samePath(tab.filePath, filePath));
  if (existing) {
    if (options.split) {
      openTabInSplit(existing.id);
    } else if (options.activate !== false) {
      activateTab(existing.id);
    }
    return;
  }

  const key = pathKey(filePath);
  if (openInFlight.has(key)) {
    return;
  }
  openInFlight.add(key);

  try {
    const meta = await fetchFileMeta(filePath, options.silent === true);
    if (!meta) {
      return;
    }

    const tab = createTabModel(filePath, meta);
    showLoadingPane(tab, 'Abriendo documento…', tab.fileName);
    renderTabBar();
    if (options.split && state.tabs.filter((item) => !item.closed).length >= 2) {
      openTabInSplit(tab.id);
    } else if (options.activate !== false) {
      activateTab(tab.id);
    } else {
      updateWorkspaceVisibility();
    }

    addRecent(filePath);

    const plugin = await resolvePluginForTab(tab);
    if (tab.closed) {
      return;
    }

    if (plugin) {
      await mountPlugin(tab, plugin);
    } else {
      renderUnsupportedPane(tab);
      renderTabBar();
      updateStatusbar();
      updateSaveButton();
      updateTitle();
    }
    saveStateSoon();
  } finally {
    openInFlight.delete(key);
  }
}

async function resolvePluginForTab(tab: Tab): Promise<InstalledPluginInfo | null> {
  try {
    const raw = await invoke<unknown>('resolve_plugin_for_path', { path: tab.filePath });
    if (raw) {
      const info = normalizePluginInfo(raw);
      if (info.enabled && info.manifest.id) {
        return info;
      }
    }
  } catch (error) {
    console.warn(`No se pudo resolver el plugin para «${tab.filePath}»`, error);
  }

  return (
    state.plugins.find(
      (plugin) => plugin.enabled && plugin.manifest.extensions.includes(tab.extension)
    ) ?? null
  );
}

function showLoadingPane(tab: Tab, title: string, subtitle: string): void {
  tab.mode = 'loading';
  tab.pane.classList.remove('uv-tab-pane-ready', 'uv-tab-pane-deferred');
  tab.pane.innerHTML = `
    <div class="uv-state-view uv-state-loading">
      <div class="uv-spinner"></div>
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(subtitle)}</p>
    </div>`;
}

async function mountPlugin(tab: Tab, plugin: InstalledPluginInfo): Promise<void> {
  if (tab.closed) {
    return;
  }

  tab.mode = 'loading';
  tab.plugin = plugin;
  tab.instance = null;
  tab.host = null;
  tab.errorMessage = undefined;
  tab.pane.classList.remove('uv-tab-pane-ready', 'uv-tab-pane-error', 'uv-tab-pane-deferred');
  tab.pane.innerHTML = '';

  const container = document.createElement('div');
  container.className = 'uv-plugin-container';
  tab.container = container;
  tab.pane.appendChild(container);

  const loading = document.createElement('div');
  loading.className = 'uv-plugin-loading';
  loading.innerHTML = `<div class="uv-spinner"></div><span>Cargando ${escapeHtml(plugin.manifest.name)}…</span>`;
  tab.pane.appendChild(loading);

  renderTabBar();
  updateStatusbar();
  updateSaveButton();
  updateTitle();

  const host = createHostContext(tab, plugin);
  tab.host = host;

  try {
    // También cubre aperturas directas (openFile/retry): la lectura de bytes
    // corre en paralelo con la importación del módulo del plugin.
    void prefetchFile(tab.filePath);
    const instance = await loader.instantiate(plugin, container, host);
    if (tab.closed) {
      await destroyInstance(instance);
      return;
    }
    tab.instance = instance;
    tab.mode = 'ready';
    tab.pane.classList.add('uv-tab-pane-ready');
    loading.remove();
    renderTabBar();
    updateStatusbar();
    updateSaveButton();
    updateTitle();
    scheduleInitialPrewarm();
  } catch (error) {
    if (tab.closed) {
      return;
    }
    loading.remove();
    tab.mode = 'error';
    tab.errorMessage = errorMessage(error);
    tab.instance = null;
    tab.container = null;
    renderErrorPane(tab);
    renderTabBar();
    updateStatusbar();
    updateSaveButton();
    updateTitle();
    notify(`No se pudo cargar «${tab.fileName}»: ${tab.errorMessage}`, 'error');
  }
}

function createHostContext(tab: Tab, plugin: InstalledPluginInfo): HostContext {
  return new HostContext({
    plugin,
    getFilePath: () => tab.filePath,
    getFileName: () => tab.fileName,
    getTheme: () => state.effectiveTheme,
    readFile: async (path) => {
      const targetPath = path ?? tab.filePath;
      const prefetched = takePrefetchedBytes(targetPath);
      if (prefetched) {
        return prefetched;
      }
      return toUint8Array(
        await invoke<unknown>('read_file_bytes', { path: targetPath })
      );
    },
    listSiblingFiles: async (extensions) => {
      const raw = await invoke<unknown>('list_sibling_files', {
        path: tab.filePath,
        extensions: extensions ?? []
      });
      return Array.isArray(raw)
        ? raw.filter((item): item is string => typeof item === 'string')
        : [];
    },
    officeFonts: (families) => invoke<Record<string, string[]>>('office_fonts', { families }),
    wordLayout: async (bytes, prefix) => new Uint8Array(await invokeBytes<ArrayBuffer>('word_layout', bytes, { prefix })),
    copyImage: async (pngBytes, options) => {
      const base64Png = bytesToBase64(toUint8Array(pngBytes));
      await invoke('copy_image_to_clipboard', {
        base64Png,
        fileName: options?.fileName ?? null,
        sourcePath: options?.sourcePath ?? null
      });
    },
    saveFile: async (bytes, targetPath) => {
      const base64Data = bytesToBase64(toUint8Array(bytes));
      await invoke('write_file_base64', { path: targetPath, base64Data });
      // Solo un «Guardar como» del mismo tipo reasigna la pestaña; las exportaciones
      // (p. ej. HTML desde un .md) no cambian el documento abierto.
      if (!samePath(targetPath, tab.filePath) && extensionOf(targetPath) === tab.extension) {
        updateTabPath(tab, targetPath);
      }
    },
    pickFile: async (filters) =>
      invoke<string | null>('open_file_dialog', {
        filters: filters ?? [{ name: 'Todos los archivos', extensions: ['*'] }]
      }),
    pickSavePath: async (defaultName, filters) =>
      invoke<string | null>('save_file_dialog', {
        defaultName,
        filters: filters ?? defaultSaveFilters(plugin)
      }),
    pickFolder: async (title) =>
      invoke<string | null>('open_folder_dialog', {
        title: title ?? null
      }),
    openFile: async (path, options) => {
      await openFile(path, { split: options?.split === true });
    },
    archive: createArchiveHostApi(() => tab.filePath),
    setDirty: (dirty) => setTabDirty(tab, dirty),
    setStatus: (items) => setTabStatus(tab, items),
    notify: (message, level) => notify(message, level ?? 'info'),
    invokeBackend: <T = unknown>(method: string, params?: unknown) =>
      invoke<T>('invoke_plugin_backend', {
        pluginId: plugin.manifest.id,
        method,
        params: params ?? null
      }),
    nativePdf: isLinuxHost() && hasTauri() ? nativePdfRenderer : undefined
  });
}

/** API nativa de archivos comprimidos en Rust (ver src-tauri/src/archive.rs). */
function createArchiveHostApi(getDefaultArchivePath: () => string): ArchiveHostApi {
  return {
    list: (archivePath) =>
      invoke<ArchiveListing>('archive_list', { path: archivePath ?? getDefaultArchivePath() }),
    extractEntryTemp: (entryPath, archivePath) =>
      invoke<string>('archive_extract_entry_temp', {
        archivePath: archivePath ?? getDefaultArchivePath(),
        entryPath
      }),
    extractEntryTo: (entryPath, destPath, archivePath) =>
      invoke<string>('archive_extract_entry_to', {
        archivePath: archivePath ?? getDefaultArchivePath(),
        entryPath,
        destPath
      }),
    extractAll: (destDir, archivePath) =>
      invoke<ArchiveExtractResult>('archive_extract_all', {
        archivePath: archivePath ?? getDefaultArchivePath(),
        destDir
      })
  };
}

/** Poppler en el proceso nativo (ver src-tauri/src/pdf_native.rs). */
const nativePdfRenderer: NativePdfRenderer = {
  open: (bytes) => invokeBytes<number>('pdf_native_open', bytes),
  render: async (id, pageIndex, rotation, width, height) => {
    const raw = await invoke<ArrayBuffer>('pdf_native_render', { id, page: pageIndex, rotation, width, height });
    return new Uint8ClampedArray(raw);
  },
  close: (id) => {
    void invoke('pdf_native_close', { id }).catch(() => undefined);
  }
};

function updateTabPath(tab: Tab, newPath: string): void {
  clearPrefetchedBytes(tab.filePath);
  // `tab.groupId` se conserva: el grupo sigue la pestaña aunque cambie la ruta
  // (Guardar como / renombrar); saveStateSoon() reescribe tab_group_map.
  tab.filePath = newPath;
  tab.fileName = baseName(newPath);
  tab.extension = extensionOf(newPath);
  addRecent(newPath);
  renderTabBar();
  updateStatusbar();
  updateTitle();
  saveStateSoon();
}

async function destroyInstance(instance: PluginInstance | null): Promise<void> {
  if (!instance) {
    return;
  }
  try {
    if (typeof instance.destroy === 'function') {
      await instance.destroy();
    }
  } catch (error) {
    console.warn('Error al destruir la instancia de un plugin', error);
  }
}

function renderUnsupportedPane(tab: Tab): void {
  tab.mode = 'unsupported';
  tab.instance = null;
  tab.container = null;
  tab.pane.classList.remove('uv-tab-pane-ready', 'uv-tab-pane-deferred');

  const extension = tab.extension;
  const disabledPlugin =
    state.plugins.find(
      (plugin) => !plugin.enabled && plugin.manifest.extensions.includes(extension)
    ) ?? null;

  // Con el visor de texto activo, los archivos de texto se abren sea cual sea su extensión.
  const textReady = state.plugins.some((plugin) => plugin.enabled && plugin.manifest.extensions.includes('txt'));
  const actions = disabledPlugin
    ? `<button type="button" class="uv-btn uv-btn-primary" data-action="enable">${icons.check}<span>Activar «${escapeHtml(disabledPlugin.manifest.name)}»</span></button>
       <button type="button" class="uv-btn" data-action="plugins">${icons.plugins}<span>Instalar plugin…</span></button>
       <button type="button" class="uv-btn uv-btn-ghost" data-action="close">Cerrar pestaña</button>`
    : `<button type="button" class="uv-btn uv-btn-primary" data-action="plugins">${icons.plugins}<span>Instalar plugin…</span></button>
       <button type="button" class="uv-btn uv-btn-ghost" data-action="close">Cerrar pestaña</button>`;

  tab.pane.innerHTML = `
    <div class="uv-state-view uv-unsupported">
      <div class="uv-state-icon ${fileKindClass(extension)}">${fileIconSvg(extension)}</div>
      <span class="uv-state-eyebrow">${escapeHtml(tab.fileName)}</span>
      <h2>Extensión no soportada</h2>
      <p>Ningún plugin activo puede abrir archivos <strong>${escapeHtml(extensionLabel(extension))}</strong>${textReady && !disabledPlugin ? ', y su contenido no es texto' : ''}.</p>
      ${
        disabledPlugin
          ? `<div class="uv-state-note">El plugin <strong>${escapeHtml(disabledPlugin.manifest.name)}</strong> está instalado pero desactivado.</div>`
          : '<div class="uv-state-note">Instala un plugin compatible o arrastra un paquete <code>.uvplugin</code> a la ventana.</div>'
      }
      <div class="uv-state-actions">${actions}</div>
      <p class="uv-state-hint">Los plugins se instalan al instante, sin reiniciar la aplicación.</p>
    </div>`;

  tab.pane.querySelectorAll<HTMLElement>('[data-action="plugins"]').forEach((element) => {
    element.addEventListener('click', () => pluginManager?.open());
  });
  tab.pane
    .querySelector<HTMLElement>('[data-action="enable"]')
    ?.addEventListener('click', () => {
      if (disabledPlugin) {
        void setPluginEnabled(disabledPlugin, true).catch(() => {});
      }
    });
  tab.pane.querySelector<HTMLElement>('[data-action="close"]')?.addEventListener('click', () => {
    void closeTab(tab.id, { force: true });
  });
}

function renderErrorPane(tab: Tab): void {
  tab.mode = 'error';
  tab.container = null;
  tab.pane.classList.remove('uv-tab-pane-ready', 'uv-tab-pane-deferred');
  tab.pane.innerHTML = `
    <div class="uv-state-view uv-error">
      <div class="uv-state-icon uv-state-icon-danger">${icons.warning}</div>
      <span class="uv-state-eyebrow">${escapeHtml(tab.fileName)}</span>
      <h2>No se pudo abrir el documento</h2>
      <p>El plugin encontró un problema al cargar este archivo.</p>
      <pre class="uv-error-detail">${escapeHtml(tab.errorMessage ?? 'Error desconocido')}</pre>
      <div class="uv-state-actions">
        <button type="button" class="uv-btn uv-btn-primary" data-action="retry">${icons.refresh}<span>Reintentar</span></button>
        <button type="button" class="uv-btn" data-action="plugins">${icons.plugins}<span>Gestionar plugins…</span></button>
        <button type="button" class="uv-btn uv-btn-ghost" data-action="close">Cerrar pestaña</button>
      </div>
    </div>`;

  tab.pane.querySelector<HTMLElement>('[data-action="retry"]')?.addEventListener('click', () => {
    void retryTab(tab);
  });
  tab.pane.querySelector<HTMLElement>('[data-action="plugins"]')?.addEventListener('click', () => {
    pluginManager?.open();
  });
  tab.pane.querySelector<HTMLElement>('[data-action="close"]')?.addEventListener('click', () => {
    void closeTab(tab.id, { force: true });
  });
}

async function retryTab(tab: Tab): Promise<void> {
  showLoadingPane(tab, 'Reintentando…', tab.fileName);
  updateStatusbar();
  const plugin = await resolvePluginForTab(tab);
  if (tab.closed) {
    return;
  }
  if (plugin) {
    await mountPlugin(tab, plugin);
    return;
  }
  renderUnsupportedPane(tab);
  renderTabBar();
  updateStatusbar();
  updateSaveButton();
  updateTitle();
}

/* ------------------------------------------------------------------ */
/* Guardado y cierre                                                   */
/* ------------------------------------------------------------------ */

async function saveActive(asCopy: boolean): Promise<void> {
  const tab = activeTab();
  if (!tab) {
    notify('No hay ningún documento abierto.', 'warning');
    return;
  }
  if (tab.mode !== 'ready' || !tab.instance) {
    notify('Este documento no tiene un plugin activo que pueda guardarlo.', 'warning');
    return;
  }

  const instance = tab.instance;
  try {
    if (asCopy) {
      if (!instance.saveAs) {
        notify('Este plugin no admite «Guardar como».', 'warning');
        return;
      }
      const saved = await instance.saveAs();
      if (saved) {
        setTabDirty(tab, false);
      } else {
        notify('El plugin no confirmó el guardado del documento.', 'warning');
      }
      return;
    }

    if (instance.save) {
      const saved = await instance.save();
      if (saved) {
        setTabDirty(tab, false);
      } else {
        notify('El plugin no confirmó el guardado del documento.', 'warning');
      }
      return;
    }

    if (instance.saveAs) {
      const saved = await instance.saveAs();
      if (saved) {
        setTabDirty(tab, false);
      } else {
        notify('El plugin no confirmó el guardado del documento.', 'warning');
      }
      return;
    }

    notify('Este plugin no permite guardar cambios.', 'warning');
  } catch (error) {
    notify(`No se pudo guardar «${tab.fileName}»: ${errorMessage(error)}`, 'error');
  }
}

async function saveTab(tab: Tab, asCopy: boolean): Promise<boolean> {
  const instance = tab.instance;
  if (!instance) {
    notify(
      'El plugin no permite guardar cambios. Elige «Descartar cambios» para cerrar la pestaña.',
      'warning'
    );
    return false;
  }

  try {
    let saved = false;
    if (asCopy) {
      if (!instance.saveAs) {
        notify('Este plugin no admite «Guardar como».', 'warning');
        return false;
      }
      saved = await instance.saveAs();
    } else if (instance.save) {
      saved = await instance.save();
    } else if (instance.saveAs) {
      saved = await instance.saveAs();
    } else {
      notify(
        'El plugin no permite guardar cambios. Elige «Descartar cambios» para cerrar la pestaña.',
        'warning'
      );
      return false;
    }

    if (saved) {
      setTabDirty(tab, false);
      return true;
    }
    notify('El plugin no confirmó el guardado. La pestaña sigue abierta.', 'warning');
    return false;
  } catch (error) {
    notify(`No se pudo guardar «${tab.fileName}»: ${errorMessage(error)}`, 'error');
    return false;
  }
}

async function saveTabForClose(tab: Tab): Promise<boolean> {
  return saveTab(tab, false);
}

async function closeTab(tabId: string, options: { force?: boolean } = {}): Promise<void> {
  const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
  if (!tab || tab.busy) {
    return;
  }

  cancelHoverPrewarm(tab.id);
  clearPrefetchedBytes(tab.filePath);
  tab.busy = true;
  try {
    if (!options.force && tab.dirty) {
      const decision = await showSaveDiscardCancel(tab.fileName);
      if (decision === 'cancel') {
        return;
      }
      if (decision === 'save') {
        const saved = await saveTabForClose(tab);
        if (!saved) {
          return;
        }
      }
    }

    tab.closed = true;
    await destroyInstance(tab.instance);
    tab.instance = null;
    tab.host = null;
    tab.pane.remove();

    const index = state.tabs.indexOf(tab);
    if (index >= 0) {
      state.tabs.splice(index, 1);
    }
    if (pruneEmptyGroups(state.tabs, state.tabGroups)) {
      const popoverGroupId = tabGroupUI?.getOpenPopoverGroupId() ?? null;
      if (popoverGroupId && !findGroup(popoverGroupId)) {
        tabGroupUI?.closeGroupPopover();
      }
    }

    const wasInSplit =
      state.splitLeftTabId === tabId || state.splitRightTabId === tabId;
    const otherSplitId =
      state.splitLeftTabId === tabId
        ? state.splitRightTabId
        : state.splitRightTabId === tabId
          ? state.splitLeftTabId
          : null;
    if (wasInSplit) {
      state.splitLeftTabId = null;
      state.splitRightTabId = null;
    }

    if (state.activeTabId === tabId) {
      state.activeTabId = null;
      const next =
        (otherSplitId ? state.tabs.find((item) => item.id === otherSplitId && !item.closed) : null) ??
        state.tabs[Math.min(index, state.tabs.length - 1)];
      if (next) {
        activateTab(next.id);
      } else {
        syncSplitLayout(wasInSplit);
        updateWorkspaceVisibility();
        renderTabBar();
        updateStatusbar();
        updateSaveButton();
        updateTitle();
      }
    } else {
      syncSplitLayout(wasInSplit);
      renderTabBar();
      updateWorkspaceVisibility();
    }
    saveStateSoon();
  } finally {
    tab.busy = false;
  }
}

/* ------------------------------------------------------------------ */
/* Catálogo de plugins                                                 */
/* ------------------------------------------------------------------ */

async function refreshPlugins(options: { silent?: boolean } = {}): Promise<void> {
  const sequence = ++refreshSequence;
  try {
    const raw = await invoke<unknown>('list_plugins');
    if (sequence !== refreshSequence) {
      return;
    }
    const list = Array.isArray(raw) ? raw : [];
    state.plugins = list
      .map(normalizePluginInfo)
      .filter((plugin) => plugin.manifest.id.length > 0)
      .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, 'es'));
  } catch (error) {
    if (sequence !== refreshSequence) {
      return;
    }
    if (!options.silent) {
      notify(`No se pudo cargar la lista de plugins: ${errorMessage(error)}`, 'error');
    }
    console.warn('No se pudo cargar la lista de plugins', error);
    state.plugins = [];
  }

  updatePluginBadge();
  await syncSharePluginState();
  renderWelcomeView();
  pluginManager?.refresh();
  await refreshUnsupportedTabs();
}

async function refreshUnsupportedTabs(): Promise<void> {
  const unsupported = state.tabs.filter((tab) => !tab.closed && tab.mode === 'unsupported');
  for (const tab of unsupported) {
    const plugin = await resolvePluginForTab(tab);
    if (tab.closed) {
      continue;
    }
    if (plugin) {
      await mountPlugin(tab, plugin);
    } else {
      renderUnsupportedPane(tab);
    }
  }
  if (unsupported.length > 0) {
    renderTabBar();
    updateStatusbar();
    updateSaveButton();
    updateTitle();
  }
}

function updatePluginBadge(): void {
  const enabledCount = state.plugins.filter((plugin) => plugin.enabled).length;
  pluginsBadgeEl.textContent = String(enabledCount);
  pluginsBadgeEl.classList.toggle('uv-badge-muted', enabledCount === 0);
  pluginsBtn.title = `Gestionar plugins (Ctrl+Shift+P) — ${enabledCount} ${plural(enabledCount, 'activo', 'activos')}`;
  pluginsBtn.setAttribute(
    'aria-label',
    `Gestionar plugins, ${enabledCount} ${plural(enabledCount, 'activo', 'activos')}`
  );
}

function renderWelcomeView(): void {
  if (newDocMenuOpen && newDocMenuAnchor && welcomeEl.contains(newDocMenuAnchor)) {
    closeNewDocumentMenu();
  }
  renderWelcome(welcomeEl, state.plugins, state.recent, {
    openDocument: () => {
      void openFileDialog();
    },
    createDocument: (anchor) => {
      toggleNewDocumentMenu(anchor);
    },
    openPlugins: () => {
      pluginManager?.open();
    },
    openRecent: (path) => {
      void openFile(path);
    },
    clearRecent: () => {
      void clearRecent();
    }
  });
}

function addRecent(filePath: string): void {
  if (!filePath) {
    return;
  }
  const previous = state.recent;
  const next = [filePath, ...previous.filter((item) => !samePath(item, filePath))].slice(0, 12);
  state.recent = next;

  const changed =
    previous.length !== next.length ||
    next.some((item, index) => !samePath(item, previous[index] ?? ''));
  if (changed) {
    renderWelcomeView();
    saveStateSoon();
  }
}

async function clearRecent(): Promise<void> {
  if (state.recent.length === 0) {
    return;
  }
  const confirmed = await showConfirm({
    title: '¿Borrar la lista de archivos recientes?',
    message: `Se quitarán ${state.recent.length} ${plural(state.recent.length, 'entrada', 'entradas')} de la lista.`,
    detail: 'Los archivos no se borrarán del disco.',
    confirmLabel: 'Borrar lista',
    cancelLabel: 'Cancelar',
    danger: true,
    icon: 'warning'
  });
  if (!confirmed) {
    return;
  }
  state.recent = [];
  renderWelcomeView();
  saveStateSoon();
}

async function installPackageDialog(): Promise<void> {
  try {
    const path = await invoke<string | null>('open_plugin_package_dialog');
    if (path) {
      await installPackageFromPath(path);
    }
  } catch (error) {
    notify(`No se pudo abrir el selector de paquetes: ${errorMessage(error)}`, 'error');
  }
}

async function installFolderDialog(): Promise<void> {
  try {
    const path = await invoke<string | null>('open_plugin_folder_dialog');
    if (path) {
      await installFolderFromPath(path);
    }
  } catch (error) {
    notify(`No se pudo abrir el selector de carpetas: ${errorMessage(error)}`, 'error');
  }
}

async function installPackageFromPath(packagePath: string): Promise<void> {
  if (installInProgress) {
    notify('Ya hay una instalación de plugin en curso.', 'warning');
    return;
  }
  installInProgress = true;
  try {
    const raw = await invoke<unknown>('install_plugin_package', {
      packagePath
    });
    const info = normalizePluginInfo(raw);
    if (info.manifest.id) {
      loader.invalidate(info.manifest.id);
      resetSpeculativeCaches();
    }
    notify(
      `Plugin «${info.manifest.name}» v${info.manifest.version} instalado correctamente.`,
      'success'
    );
    await refreshPlugins({ silent: true });
  } catch (error) {
    notify(`No se pudo instalar el plugin: ${errorMessage(error)}`, 'error');
  } finally {
    installInProgress = false;
  }
}

async function installFolderFromPath(folderPath: string): Promise<void> {
  if (installInProgress) {
    notify('Ya hay una instalación de plugin en curso.', 'warning');
    return;
  }
  installInProgress = true;
  try {
    const raw = await invoke<unknown>('install_plugin_dir', { dirPath: folderPath });
    const info = normalizePluginInfo(raw);
    if (info.manifest.id) {
      loader.invalidate(info.manifest.id);
      resetSpeculativeCaches();
    }
    notify(
      `Plugin «${info.manifest.name}» v${info.manifest.version} instalado correctamente.`,
      'success'
    );
    await refreshPlugins({ silent: true });
  } catch (error) {
    notify(`No se pudo instalar el plugin: ${errorMessage(error)}`, 'error');
  } finally {
    installInProgress = false;
  }
}

async function setPluginEnabled(
  plugin: InstalledPluginInfo,
  enabled: boolean
): Promise<void> {
  try {
    await invoke('set_plugin_enabled', { pluginId: plugin.manifest.id, enabled });
    resetSpeculativeCaches();
    notify(
      `Plugin «${plugin.manifest.name}» ${enabled ? 'activado' : 'desactivado'}.`,
      'success'
    );
    await refreshPlugins({ silent: true });
  } catch (error) {
    notify(
      `No se pudo ${enabled ? 'activar' : 'desactivar'} «${plugin.manifest.name}»: ${errorMessage(error)}`,
      'error'
    );
    throw error;
  }
}

async function uninstallPlugin(plugin: InstalledPluginInfo): Promise<void> {
  try {
    await invoke('uninstall_plugin', { pluginId: plugin.manifest.id });
    loader.invalidate(plugin.manifest.id);
    resetSpeculativeCaches();
    notify(`Plugin «${plugin.manifest.name}» desinstalado.`, 'success');
    await refreshPlugins({ silent: true });
  } catch (error) {
    notify(
      `No se pudo desinstalar «${plugin.manifest.name}»: ${errorMessage(error)}`,
      'error'
    );
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Archivos abiertos desde otra instancia (visor://open-files)         */
/* ------------------------------------------------------------------ */

async function installOpenFilesListener(): Promise<void> {
  await listen<unknown>('visor://open-files', (payload) => {
    const paths = extractOpenPaths(payload);
    if (paths.length === 0) {
      return;
    }
    // Si aún se está restaurando la sesión, espera al final del arranque para
    // no competir con last_tabs / launch_args ni mostrar estados intermedios.
    if (startupPending) {
      pendingOpenPaths.push(...paths);
      return;
    }
    void handleOpenFiles(paths);
  });
}

function extractOpenPaths(payload: unknown): string[] {
  const raw = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object'
      ? (payload as { paths?: unknown }).paths
      : undefined;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0
  );
}

async function handleOpenFiles(paths: string[]): Promise<void> {
  for (const rawPath of paths) {
    const filePath = rawPath.trim();
    if (!filePath) {
      continue;
    }
    if (/\.uvplugin$/i.test(filePath)) {
      await installPackageFromPath(filePath);
      continue;
    }
    // openFile activa la pestaña existente si ya estaba abierta o crea una
    // nueva, sin cerrar ni reemplazar el resto de pestañas.
    await openFile(filePath);
  }
}

/* ------------------------------------------------------------------ */
/* Cierre de ventana con cambios sin guardar (visor://close-requested) */
/* ------------------------------------------------------------------ */

async function installCloseRequestedListener(): Promise<void> {
  await listen('visor://close-requested', () => {
    // Acuse inmediato: sin él, el host entiende que la interfaz está colgada.
    void invoke('acknowledge_close_request').catch(() => undefined);
    void handleCloseRequested();
  });
}

async function handleCloseRequested(): Promise<void> {
  if (exitDialogOpen) {
    return;
  }
  exitDialogOpen = true;

  try {
    // Si aún se está restaurando la sesión, espera para no guardar un estado
    // incompleto (last_tabs vacío) justo antes de cerrar.
    if (startupPending) {
      await startupDone;
    }

    const dirtyTabs = state.tabs.filter((tab) => !tab.closed && tab.dirty);

    // Sin cambios pendientes: guarda la sesión y cierra sin preguntar.
    if (dirtyTabs.length === 0) {
      await saveSession();
      await requestCloseWindow();
      return;
    }

    const decision = await showExitDialog(
      dirtyTabs.map((tab) => ({ fileName: tab.fileName, filePath: tab.filePath }))
    );

    if (decision === 'cancel') {
      return;
    }

    if (decision === 'discard') {
      // Marca limpio para que beforeunload no bloquee el cierre.
      markTabsClean(dirtyTabs);
      await saveSession();
      await requestCloseWindow();
      return;
    }

    for (const tab of dirtyTabs) {
      if (tab.closed) {
        continue;
      }
      const saved = await saveTab(tab, false);
      if (!saved) {
        // No se pierden datos: se detiene el cierre y se muestra la pestaña.
        if (!tab.closed) {
          activateTab(tab.id);
        }
        notify(
          `El cierre se ha cancelado: no se pudieron guardar los cambios de «${tab.fileName}».`,
          'warning'
        );
        return;
      }
    }

    await saveSession();
    await requestCloseWindow();
  } finally {
    exitDialogOpen = false;
  }
}

/** Marca pestañas como limpias sin repintar la barra una vez por pestaña. */
function markTabsClean(tabs: Tab[]): void {
  let changed = false;
  for (const tab of tabs) {
    if (!tab.closed && tab.dirty) {
      tab.dirty = false;
      changed = true;
    }
  }
  if (changed) {
    renderTabBar();
    updateTitle();
  }
}

async function requestCloseWindow(): Promise<void> {
  try {
    await invoke('confirm_close_window');
  } catch (error) {
    notify(`No se pudo cerrar la ventana: ${errorMessage(error)}`, 'error');
  }
}

/* ------------------------------------------------------------------ */
/* Drag & drop                                                         */
/* ------------------------------------------------------------------ */

async function installNativeDragAndDrop(): Promise<void> {
  const showDrop = () => appEl.classList.add('uv-dragging');
  const hideDrop = () => appEl.classList.remove('uv-dragging');

  await listen('tauri://drag-enter', showDrop);
  await listen('tauri://drag-over', showDrop);
  await listen('tauri://drag-leave', hideDrop);
  await listen<{ paths?: unknown }>('tauri://drag-drop', (payload) => {
    hideDrop();
    const paths = Array.isArray(payload?.paths)
      ? payload.paths.filter((item): item is string => typeof item === 'string')
      : [];
    if (paths.length > 0) {
      void handleDroppedPaths(paths);
    }
  });
}

/**
 * Arrastrar y soltar por eventos DOM para el **modo navegador** (sin Tauri).
 * Con host nativo se usa `installNativeDragAndDrop()`, que es el único que
 * entrega rutas de fichero: `File.path` no existe fuera de Chromium/Electron.
 */
function wireDomDragAndDrop(): void {
  const hasFiles = (event: DragEvent): boolean =>
    Array.from(event.dataTransfer?.types ?? []).includes('Files');

  window.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) {
      return;
    }
    event.preventDefault();
    domDragDepth += 1;
    appEl.classList.add('uv-dragging');
  });

  window.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) {
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  });

  window.addEventListener('dragleave', () => {
    domDragDepth = Math.max(0, domDragDepth - 1);
    if (domDragDepth === 0) {
      appEl.classList.remove('uv-dragging');
    }
  });

  window.addEventListener('drop', (event) => {
    if (!hasFiles(event)) {
      return;
    }
    event.preventDefault();
    domDragDepth = 0;
    appEl.classList.remove('uv-dragging');

    const files = event.dataTransfer ? Array.from(event.dataTransfer.files) : [];
    const paths = files
      .map((file) => (file as File & { path?: string }).path)
      .filter((path): path is string => typeof path === 'string' && path.length > 0);

    if (paths.length > 0) {
      void handleDroppedPaths(paths);
    } else {
      notify('No se pudieron obtener las rutas de los archivos arrastrados.', 'warning');
    }
  });
}

async function handleDroppedPaths(paths: string[]): Promise<void> {
  appEl.classList.remove('uv-dragging');
  const documentPaths: string[] = [];

  for (const rawPath of paths) {
    const filePath = rawPath.trim();
    if (!filePath) {
      continue;
    }

    if (/\.uvplugin$/i.test(filePath)) {
      await installPackageFromPath(filePath);
      continue;
    }

    if (/\.zip$/i.test(filePath)) {
      const install = await showConfirm({
        title: '¿Instalar paquete de plugin?',
        message: `«${baseName(filePath)}» es un archivo ZIP. ¿Quieres instalarlo como plugin de Visor Universal?`,
        confirmLabel: 'Instalar plugin',
        cancelLabel: 'Abrir como documento',
        icon: 'info'
      });
      if (install) {
        await installPackageFromPath(filePath);
        continue;
      }
    }

    documentPaths.push(filePath);
  }

  if (documentPaths.length > 1) {
    await openPathsDeferred(documentPaths, {
      preferredActivePath: documentPaths[documentPaths.length - 1],
      quiet: false
    });
    return;
  }
  if (documentPaths.length === 1) {
    await openFile(documentPaths[0]!);
  }
}

/* ------------------------------------------------------------------ */
/* Atajos de teclado                                                   */
/* ------------------------------------------------------------------ */

function installKeyboardShortcuts(): void {
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (tabDrag?.started) {
        finishTabDrag(false);
      }
      return;
    }

    if (
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      (event.code === 'KeyG' || event.key.toLowerCase() === 'g')
    ) {
      if (isAnyEditableFocused() || document.querySelector('.uv-modal-backdrop')) {
        return;
      }
      event.preventDefault();
      closeTabsMenu();
      closeNewDocumentMenu();
      groupActiveTabShortcut();
      return;
    }

    const modifier = event.ctrlKey || event.metaKey;
    if (!modifier || event.altKey) {
      return;
    }

    if (tabsMenuOpen) {
      closeTabsMenu();
    }

    const key = event.key;
    const lower = key.toLowerCase();

    // Ctrl+Q cierra la ventana por el mismo camino que el cierre nativo, con la
    // confirmación de cambios sin guardar. Se atiende antes que los modales
    // para que funcione igual que en el resto de aplicaciones de escritorio.
    if (!event.shiftKey && lower === 'q') {
      event.preventDefault();
      if (hasTauri()) {
        void handleCloseRequested();
      }
      return;
    }

    if (newDocMenuOpen && !(!event.shiftKey && lower === 'n')) {
      closeNewDocumentMenu();
    }

    if (!event.shiftKey && lower === 'k') {
      const overlays = document.querySelectorAll<HTMLElement>('.uv-modal-backdrop');
      const onlyPalette =
        overlays.length === 1 &&
        overlays[0]?.classList.contains('uv-palette-backdrop');
      if (overlays.length === 0 || onlyPalette) {
        event.preventDefault();
        closeTabsMenu();
        closeNewDocumentMenu();
        tabGroupUI?.closeAll();
        commandPalette?.toggle();
      }
      return;
    }

    if (event.shiftKey && lower === 'p') {
      const overlays = document.querySelectorAll<HTMLElement>('.uv-modal-backdrop');
      const onlyManager =
        overlays.length === 1 &&
        overlays[0]?.classList.contains('uv-plugin-manager-backdrop');
      if (overlays.length === 0 || onlyManager) {
        event.preventDefault();
        pluginManager?.toggle();
      }
      return;
    }

    if (document.querySelector('.uv-modal-backdrop')) {
      return;
    }

    if (!event.shiftKey && (event.code === 'Backslash' || key === '\\')) {
      event.preventDefault();
      toggleSplitView();
      return;
    }

    if (!event.shiftKey && lower === 'n') {
      event.preventDefault();
      toggleNewDocumentMenu(newTabBtn);
      return;
    }

    if (!event.shiftKey && lower === 'o') {
      event.preventDefault();
      void openFileDialog();
      return;
    }

    if (lower === 's') {
      event.preventDefault();
      void saveActive(event.shiftKey);
      return;
    }

    if (!event.shiftKey && lower === 'w') {
      event.preventDefault();
      const tab = activeTab();
      if (tab) {
        void closeTab(tab.id);
      }
      return;
    }

    if (!event.shiftKey && lower === 'p') {
      event.preventDefault();
      dispatchCommand('print');
      return;
    }

    if (!event.shiftKey && lower === 'f') {
      event.preventDefault();
      dispatchCommand('find');
      return;
    }

    if (!event.shiftKey && lower === 'g') {
      event.preventDefault();
      dispatchCommand('goto');
      return;
    }

    if (!event.shiftKey && lower === 'z') {
      if (isShellEditableFocused()) {
        return;
      }
      event.preventDefault();
      dispatchCommand('undo');
      return;
    }

    if (event.shiftKey && lower === 'z') {
      if (isShellEditableFocused()) {
        return;
      }
      event.preventDefault();
      dispatchCommand('redo');
      return;
    }

    if (!event.shiftKey && lower === 'y') {
      if (isShellEditableFocused()) {
        return;
      }
      event.preventDefault();
      dispatchCommand('redo');
      return;
    }

    if (key === '+' || key === '=' || event.code === 'NumpadAdd') {
      event.preventDefault();
      dispatchCommand('zoom-in');
      return;
    }

    if (key === '-' || key === '_' || event.code === 'NumpadSubtract') {
      event.preventDefault();
      dispatchCommand('zoom-out');
      return;
    }

    if (key === '0' || event.code === 'Digit0' || event.code === 'Numpad0') {
      event.preventDefault();
      dispatchCommand('zoom-reset');
      return;
    }

    if (key === 'Tab') {
      event.preventDefault();
      cycleTab(event.shiftKey ? -1 : 1);
    }
  });
}

/** Cualquier campo editable enfocado (del shell o de un plugin). */
function isAnyEditableFocused(): boolean {
  const element = document.activeElement as HTMLElement | null;
  if (!element) {
    return false;
  }
  const tag = element.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'IFRAME' ||
    element.isContentEditable
  );
}

function isShellEditableFocused(): boolean {
  const element = document.activeElement as HTMLElement | null;
  if (!element) {
    return false;
  }
  const tag = element.tagName;
  const editable =
    tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable;
  if (!editable) {
    return false;
  }
  return element.closest('.uv-tab-pane') === null;
}

function dispatchCommand(command: PluginCommand): void {
  const tab = activeTab();
  if (!tab || tab.mode !== 'ready' || !tab.instance) {
    return;
  }
  const handler = tab.instance.onCommand;
  if (typeof handler !== 'function') {
    return;
  }
  try {
    handler.call(tab.instance, command);
  } catch (error) {
    notify(
      `El plugin no pudo ejecutar el comando «${command}»: ${errorMessage(error)}`,
      'error'
    );
  }
}
