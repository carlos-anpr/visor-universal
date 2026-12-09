import type {
  EffectiveTheme,
  FileFilter,
  InstalledPluginInfo,
  NativePdfRenderer,
  PluginHostContext,
  StatusItems,
  ToastLevel
} from './types.js';
import { pluginAssetUrl } from './plugin-loader.js';

export interface HostContextOptions {
  plugin: InstalledPluginInfo;
  getFilePath: () => string;
  getFileName: () => string;
  getTheme: () => EffectiveTheme;
  readFile: (path: string) => Promise<Uint8Array>;
  listSiblingFiles: (extensions?: string[]) => Promise<string[]>;
  copyImage: (
    pngBytes: Uint8Array,
    options?: { fileName?: string; sourcePath?: string }
  ) => Promise<void>;
  saveFile: (bytes: Uint8Array, targetPath: string) => Promise<void>;
  pickFile: (filters?: FileFilter[]) => Promise<string | null>;
  pickSavePath: (defaultName: string, filters?: FileFilter[]) => Promise<string | null>;
  setDirty: (dirty: boolean) => void;
  setStatus: (items: StatusItems) => void;
  notify: (message: string, level?: ToastLevel) => void;
  invokeBackend: <T = unknown>(method: string, params?: unknown) => Promise<T>;
  nativePdf?: NativePdfRenderer;
}

/**
 * Implementación completa de PluginHostContext.
 * Todos los valores vivos (filePath, fileName, theme) se leen a través de
 * getters para reflejar «Guardar como…» o cambios de tema posteriores.
 */
export class HostContext implements PluginHostContext {
  readonly apiVersion = '1.0' as const;
  readonly pluginId: string;
  readonly assetBaseUrl: string;
  readonly nativePdf?: NativePdfRenderer;

  private readonly options: HostContextOptions;

  constructor(options: HostContextOptions) {
    this.options = options;
    this.pluginId = options.plugin.manifest.id;
    this.assetBaseUrl = pluginAssetUrl(this.pluginId, '');
    this.nativePdf = options.nativePdf;
  }

  get filePath(): string {
    return this.options.getFilePath();
  }

  get fileName(): string {
    return this.options.getFileName();
  }

  get theme(): EffectiveTheme {
    return this.options.getTheme();
  }

  readFile(path?: string): Promise<Uint8Array> {
    return this.options.readFile(path ?? this.filePath);
  }

  listSiblingFiles(extensions?: string[]): Promise<string[]> {
    return this.options.listSiblingFiles(extensions);
  }

  copyImage(
    pngBytes: Uint8Array,
    options?: { fileName?: string; sourcePath?: string }
  ): Promise<void> {
    return this.options.copyImage(pngBytes, options);
  }

  async saveFile(bytes: Uint8Array, targetPath?: string): Promise<string> {
    const destination = targetPath ?? this.filePath;
    await this.options.saveFile(bytes, destination);
    return destination;
  }

  pickFile(filters?: FileFilter[]): Promise<string | null> {
    return this.options.pickFile(filters);
  }

  pickSavePath(defaultName?: string, filters?: FileFilter[]): Promise<string | null> {
    return this.options.pickSavePath(defaultName ?? this.fileName, filters);
  }

  setDirty(dirty: boolean): void {
    this.options.setDirty(dirty);
  }

  setStatus(items: StatusItems): void {
    this.options.setStatus(items);
  }

  notify(message: string, level: ToastLevel = 'info'): void {
    this.options.notify(message, level);
  }

  invokeBackend<T = unknown>(method: string, params?: unknown): Promise<T> {
    return this.options.invokeBackend<T>(method, params);
  }
}
