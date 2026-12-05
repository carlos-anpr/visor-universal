import type { Worksheet } from 'exceljs';

export const emuPerPixel = 9525;
export type ImageExtension = 'png' | 'jpeg' | 'gif';
export interface Anchor { col: number; row: number; offsetX: number; offsetY: number }
export interface ObjectFrame extends Anchor { width: number; height: number }
export interface SheetImage extends ObjectFrame {
  id: number;
  dataUrl: string;
  bytes: Uint8Array;
  extension: ImageExtension;
  title?: string;
}
export interface NativeAnchor {
  nativeCol: number; nativeRow: number; nativeColOff: number; nativeRowOff: number;
}
export type NativeDrawing = { type: 'background'; imageId: number } | {
  type: 'image'; imageId: number;
  range: { tl: NativeAnchor; br?: NativeAnchor; ext?: { width: number; height: number }; editAs?: string };
  hyperlinks?: { hyperlink: string; tooltip?: string };
};
export const defaultColumnPixels = (sheet: Worksheet) =>
  sheet.properties.defaultColWidth ? Math.max(12, sheet.properties.defaultColWidth * 7 + 5) : 112;
export const defaultRowPixels = (sheet: Worksheet) =>
  sheet.properties.defaultRowHeight ? Math.max(8, sheet.properties.defaultRowHeight * 4 / 3) : 24;
export const columnPixels = (width?: number) => width === undefined ? undefined : Math.max(12, width * 7 + 5);
export const rowPixels = (height?: number) => !height ? undefined : Math.max(8, height * 4 / 3);
export const fromNative = (anchor: NativeAnchor): Anchor => ({
  col: anchor.nativeCol + 1, row: anchor.nativeRow + 1,
  offsetX: (anchor.nativeColOff || 0) / emuPerPixel, offsetY: (anchor.nativeRowOff || 0) / emuPerPixel,
});
export const toNative = (frame: Anchor): NativeAnchor => ({
  nativeCol: frame.col - 1, nativeRow: frame.row - 1,
  nativeColOff: Math.round(frame.offsetX * emuPerPixel), nativeRowOff: Math.round(frame.offsetY * emuPerPixel),
});
export function drawingSize(sheet: Worksheet, from: Anchor, to: Anchor) {
  let width = to.offsetX - from.offsetX, height = to.offsetY - from.offsetY;
  const columns = sheet.columns;
  const baseWidth = defaultColumnPixels(sheet), baseHeight = defaultRowPixels(sheet);
  for (let col = from.col; col < to.col; col++) {
    const column = columns?.[col - 1];
    width += column?.isCustomWidth ? columnPixels(column.width) ?? baseWidth : baseWidth;
  }
  for (let row = from.row; row < to.row; row++) height += rowPixels(sheet.findRow(row)?.height) ?? baseHeight;
  return { width: Math.max(16, width), height: Math.max(16, height) };
}
export function toBase64(bytes: Uint8Array) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
