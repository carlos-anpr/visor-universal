export type Theme = 'light' | 'dark';
export interface Host {
  readonly apiVersion: '1.0';
  readonly pluginId: string;
  readonly assetBaseUrl: string;
  readonly filePath: string;
  readonly fileName: string;
  readonly theme: Theme;
  readFile(path?: string): Promise<Uint8Array>;
  saveFile(bytes: Uint8Array, targetPath?: string): Promise<string>;
  pickSavePath(defaultName?: string, filters?: { name: string; extensions: string[] }[]): Promise<string | null>;
  setDirty(dirty: boolean): void;
  setStatus(items: { left?: string; center?: string; right?: string }): void;
  notify(text: string, level?: 'info' | 'success' | 'warning' | 'error'): void;
}
export const basename = (path: string) => path.split(/[\\/]/).at(-1) ?? path;
