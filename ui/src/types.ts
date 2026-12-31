/** Contratos compartidos entre el shell y los plugins (ARCHITECTURE.md §5). */

export type ThemeMode = 'light' | 'dark' | 'system';
export type EffectiveTheme = 'light' | 'dark';
export type ToastLevel = 'info' | 'success' | 'warning' | 'error';

export type PluginCommand =
  | 'find'
  | 'goto'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'print'
  | 'undo'
  | 'redo';

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface PluginBackend {
  protocol?: string;
  windowsX64?: string;
  windows_x64?: string;
  [key: string]: unknown;
}

export interface PluginManifest {
  apiVersion: string;
  id: string;
  kind?: 'viewer' | 'extension';
  name: string;
  version: string;
  description: string;
  author: string;
  extensions: string[];
  mimeTypes: string[];
  entry: string;
  styles: string[];
  capabilities: string[];
  backend?: PluginBackend | null;
}

export interface InstalledPluginInfo {
  manifest: PluginManifest;
  enabled: boolean;
  installDir: string;
  bundled: boolean;
}

export type TabGroupColor =
  | 'grey'
  | 'blue'
  | 'red'
  | 'yellow'
  | 'green'
  | 'pink'
  | 'purple'
  | 'cyan'
  | 'orange';

export interface TabGroup {
  id: string;
  title: string;
  color: TabGroupColor;
  collapsed: boolean;
}

export interface AppState {
  theme: ThemeMode;
  recentFiles: string[];
  lastTabs: string[];
  tabGroups: TabGroup[];
  tabGroupMap: Record<string, string>;
}

export interface FileMeta {
  path: string;
  name: string;
  extension: string;
  size: number;
  modifiedMs: number;
}

export interface StatusItems {
  left?: string;
  center?: string;
  right?: string;
}

/**
 * Rasterizado de PDF con Poppler (el motor de Okular). Solo en Linux, donde el lienzo
 * de WebKitGTK no basta para pintar PDF fielmente; en el resto no existe.
 */
export interface NativePdfRenderer {
  /** Abre el PDF y devuelve un identificador. */
  open(bytes: Uint8Array): Promise<number>;
  /** Pinta la página `pageIndex` (base 0) a `width`×`height` px con un giro extra en
   *  grados (el /Rotate propio de la página ya va incluido). Devuelve RGBA opaco. */
  render(id: number, pageIndex: number, rotation: number, width: number, height: number): Promise<Uint8ClampedArray>;
  close(id: number): void;
}

export interface ArchiveEntry {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  compressedSize: number;
  modifiedMs: number;
  encrypted: boolean;
}

export interface ArchiveListing {
  format: 'zip' | 'tar' | 'tar.gz' | 'gz';
  totalEntries: number;
  totalFiles: number;
  totalDirs: number;
  totalSize: number;
  totalCompressedSize: number;
  entries: ArchiveEntry[];
}

export interface ArchiveExtractResult {
  extractedFiles: number;
  totalBytes: number;
  destDir: string;
}

export interface ArchiveHostApi {
  list(archivePath?: string): Promise<ArchiveListing>;
  extractEntryTemp(entryPath: string, archivePath?: string): Promise<string>;
  extractEntryTo(entryPath: string, destPath: string, archivePath?: string): Promise<string>;
  extractAll(destDir: string, archivePath?: string): Promise<ArchiveExtractResult>;
}

export interface PluginHostContext {
  readonly apiVersion: '1.0';
  readonly pluginId: string;
  readonly assetBaseUrl: string;
  readonly filePath: string;
  readonly fileName: string;
  readonly theme: EffectiveTheme;

  /** Lee los bytes del documento actual (o de otro path elegido por diálogo). */
  readFile(path?: string): Promise<Uint8Array>;
  /** Lista los archivos de la misma carpeta que el documento, filtrables por extensión. */
  listSiblingFiles?(extensions?: string[]): Promise<string[]>;
  /** Rutas de las fuentes que Office guarda en su caché (Aptos y otras no instaladas en Windows), por familia. */
  officeFonts?(families: string[]): Promise<Record<string, string[]>>;
  /** Páginas de un .docx maquetadas por el motor nativo, en JSON (UTF-8). */
  wordLayout?(bytes: Uint8Array, prefix: string): Promise<Uint8Array>;
  /** Copia una imagen PNG al portapapeles del sistema a través del host nativo. */
  copyImage?(
    pngBytes: Uint8Array,
    options?: { fileName?: string; sourcePath?: string }
  ): Promise<void>;
  /** Guarda bytes en el documento actual o en targetPath (escritura atómica en Rust). */
  saveFile(bytes: Uint8Array, targetPath?: string): Promise<string>;
  /** Abre el diálogo nativo para seleccionar otro archivo. */
  pickFile(filters?: FileFilter[]): Promise<string | null>;
  /** Abre el diálogo «Guardar como…». */
  pickSavePath(defaultName?: string, filters?: FileFilter[]): Promise<string | null>;
  /** Abre el diálogo nativo para seleccionar una carpeta. */
  pickFolder?(title?: string): Promise<string | null>;
  /** Abre un archivo en el shell (en una pestaña nueva o en vista dividida). */
  openFile?(path: string, options?: { split?: boolean }): Promise<void>;
  /** API nativa Rust para inspeccionar y extraer archivos comprimidos. */
  readonly archive?: ArchiveHostApi;

  /** Notifica al shell si el documento tiene cambios sin guardar. */
  setDirty(dirty: boolean): void;
  /** Actualiza la barra de estado del shell. */
  setStatus(items: StatusItems): void;
  /** Muestra una notificación toast en el shell. */
  notify(message: string, level?: ToastLevel): void;
  /** Invoca el backend Rust opcional del plugin. */
  invokeBackend<T = unknown>(method: string, params?: unknown): Promise<T>;
  /** Solo en Linux: rasterizado de PDF con Poppler. */
  readonly nativePdf?: NativePdfRenderer;
}

export interface PluginInstance {
  /** Guarda cambios en el archivo actual. Devuelve true si guardó. */
  save?(): Promise<boolean>;
  /** Guarda cambios en un nuevo archivo elegido por el usuario. */
  saveAs?(): Promise<boolean>;
  /** Recibe comandos de los atajos globales del shell. */
  onCommand?(command: PluginCommand): void;
  /** Notificación cuando cambia el tema claro/oscuro. */
  onThemeChange?(theme: EffectiveTheme): void;
  /** Limpieza obligatoria al cerrar la pestaña o desmontar. */
  destroy(): void | Promise<void>;
}

export type PluginFactory = (
  container: HTMLElement,
  host: PluginHostContext
) => Promise<PluginInstance> | PluginInstance;

declare global {
  interface Window {
    __TAURI__?: {
      core?: {
        invoke?: <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>;
      };
      event?: {
        listen?: <T = unknown>(
          event: string,
          handler: (event: { payload: T }) => void
        ) => Promise<() => void>;
      };
      window?: {
        getCurrentWindow?: () => {
          setTitle?: (title: string) => Promise<void>;
        };
      };
    };
  }
}
