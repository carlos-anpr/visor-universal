export interface Host {
  readonly apiVersion: '1.0';
  readonly pluginId: string;
  readonly assetBaseUrl: string;
  readonly filePath: string;
  readonly fileName: string;
  readonly theme: 'light' | 'dark';
  readFile(path?: string): Promise<Uint8Array>;
  saveFile(bytes: Uint8Array, targetPath?: string): Promise<string>;
  pickSavePath(defaultName?: string, filters?: { name: string; extensions: string[] }[]): Promise<string | null>;
  setDirty(dirty: boolean): void;
  setStatus(items: { left?: string; center?: string; right?: string }): void;
  notify(message: string, level?: 'info' | 'success' | 'warning' | 'error'): void;
}
export interface Position { row: number; col: number }
export interface Rect { top: number; left: number; bottom: number; right: number }
export const MAX_ROW = 1_048_576;
export const MAX_COL = 16_384;
export function letters(col: number): string {
  let name = '';
  for (; col > 0; col = Math.floor((col - 1) / 26)) {
    name = String.fromCharCode(65 + (col - 1) % 26) + name;
  }
  return name;
}
export function column(name: string): number {
  return [...name.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
}
export function address(pos: Position): string { return letters(pos.col) + pos.row; }
export function fromAddress(value: string): Position | undefined {
  const match = /^\$?([a-z]{1,3})\$?([1-9]\d*)$/i.exec(value);
  if (!match) return;
  const row = Number(match[2]), col = column(match[1]);
  if (row <= MAX_ROW && col <= MAX_COL) return { row, col };
}
export function rectangle(a: Position, b: Position): Rect {
  return {
    top: Math.min(a.row, b.row), left: Math.min(a.col, b.col),
    bottom: Math.max(a.row, b.row), right: Math.max(a.col, b.col),
  };
}
export function contains(rect: Rect, row: number, col: number): boolean {
  return row >= rect.top && row <= rect.bottom && col >= rect.left && col <= rect.right;
}
