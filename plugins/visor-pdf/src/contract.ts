export type Theme = 'light' | 'dark';
export type Command = 'find' | 'goto' | 'zoom-in' | 'zoom-out' | 'zoom-reset' | 'print' | 'undo' | 'redo';
type Filter = { name: string; extensions: string[] };
/** Rasterizado con Poppler que ofrece el host solo en Linux (ver ui/src/types.ts). */
export interface NativePdfRenderer {
  open(bytes: Uint8Array): Promise<number>;
  render(id: number, pageIndex: number, rotation: number, width: number, height: number): Promise<Uint8ClampedArray>;
  close(id: number): void;
}
export interface PluginHostContext {
  readonly apiVersion: '1.0';
  readonly pluginId: string;
  readonly assetBaseUrl: string;
  readonly filePath: string;
  readonly fileName: string;
  readonly theme: Theme;
  readFile(path?: string): Promise<Uint8Array>;
  saveFile(bytes: Uint8Array, targetPath?: string): Promise<string>;
  pickFile(filters?: Filter[]): Promise<string | null>;
  pickSavePath(defaultName?: string, filters?: Filter[]): Promise<string | null>;
  setDirty(dirty: boolean): void;
  setStatus(items: { left?: string; center?: string; right?: string }): void;
  notify(message: string, level?: 'info' | 'success' | 'warning' | 'error'): void;
  invokeBackend<T = unknown>(method: string, params?: unknown): Promise<T>;
  readonly nativePdf?: NativePdfRenderer;
}
export interface PluginInstance {
  save(): Promise<boolean>;
  saveAs(): Promise<boolean>;
  onCommand(command: Command): void;
  onThemeChange(theme: Theme): void;
  destroy(): Promise<void>;
}
