import { clamp, type Point, type Rect } from './pixels.js';

export type Corner = 'nw' | 'ne' | 'sw' | 'se';
export interface CropDrag { original: Rect; start: Point; handle: Corner | 'move'; }

export function startingCrop(width: number, height: number, ratio: number): Rect {
  const w = Math.min(width * 0.8, ratio ? height * 0.8 * ratio : width);
  const h = ratio ? w / ratio : height * 0.8;
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}

export function dragCrop(drag: CropDrag, point: Point, width: number, height: number, ratio: number): Rect {
  const { original, handle, start } = drag;
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  if (handle === 'move') {
    return {
      ...original,
      x: clamp(original.x + dx, 0, width - original.width),
      y: clamp(original.y + dy, 0, height - original.height),
    };
  }
  const west = handle.endsWith('w');
  const north = handle.startsWith('n');
  const fixedX = original.x + (west ? original.width : 0);
  const fixedY = original.y + (north ? original.height : 0);
  const xRoom = west ? fixedX : width - fixedX;
  const yRoom = north ? fixedY : height - fixedY;
  const desiredW = original.width + (west ? -dx : dx);
  const desiredH = original.height + (north ? -dy : dy);
  const maxW = ratio ? Math.min(xRoom, yRoom * ratio) : xRoom;
  const minW = Math.min(maxW, ratio ? Math.max(1, ratio) : 1);
  // Project diagonal drags onto the line of the fixed aspect ratio.
  const projectedW = ratio ? (desiredW + desiredH / ratio) / (1 + 1 / (ratio * ratio)) : desiredW;
  const w = clamp(projectedW, minW, maxW);
  const h = ratio ? w / ratio : clamp(desiredH, Math.min(1, yRoom), yRoom);
  return { x: fixedX - (west ? w : 0), y: fixedY - (north ? h : 0), width: w, height: h };
}
