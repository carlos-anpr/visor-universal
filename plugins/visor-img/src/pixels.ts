export const mimeTypes = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  gif: 'image/gif', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif',
} as const;
export type Extension = keyof typeof mimeTypes;
export const extensions = Object.keys(mimeTypes);
export type ExportMime = 'image/png' | 'image/jpeg' | 'image/webp';
export const fileName = (path: string) => path.split(/[\\/]/).pop() || path;
export const extensionOf = (path: string) => fileName(path).split('.').pop()!.toLowerCase();
export function pathKey(path: string) {
  const normalized = path.replace(/\\/g, '/');
  return /^(?:[a-z]:|\/\/)/i.test(normalized) ? normalized.toLowerCase() : normalized;
}

export type Point = { x: number; y: number };
export type Rect = Point & { width: number; height: number };
export type DrawingTool = 'pen' | 'arrow' | 'rectangle' | 'text';
export type Annotation = {
  tool: DrawingTool; from: Point; to: Point; stroke: Point[];
  color: string; weight: number; fill: boolean; text: string;
};

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const maxSide = 16384;
const pixelLimit = 64 * 1024 * 1024;
const historyBudget = 192 * 1024 * 1024;

export function makeCanvas(width: number, height: number) {
  if (
    !Number.isInteger(width) || !Number.isInteger(height) ||
    width < 1 || height < 1 || width > maxSide || height > maxSide || width * height > pixelLimit
  ) {
    throw new Error('Elige dimensiones de hasta 16 384 px por lado y 67 108 864 píxeles en total.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar el lienzo.');
  context.imageSmoothingQuality = 'high';
  return { canvas, context };
}

export async function encode(canvas: HTMLCanvasElement, type: ExportMime) {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.92));
  if (blob?.type !== type) throw new Error('No se pudo codificar la imagen en el formato elegido.');
  return blob;
}

export async function decode(bytes: Uint8Array, extension: string) {
  const copy = new Uint8Array(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: mimeTypes[extension as Extension] }));
  const image = new Image();
  image.decoding = 'async';
  image.draggable = false;
  image.src = url;
  try {
    await image.decode();
    return { image, url };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('La imagen está dañada o su formato no se puede abrir.');
  }
}

type Frame = { id: number; canvas: HTMLCanvasElement | null };

export class ImageDocument {
  private frames: Frame[] = [{ id: 0, canvas: null }];
  private index = 0;
  private nextId = 1;
  private savedId = 0;

  constructor(
    public path: string, public readonly originalExtension: string, public readonly bytes: Uint8Array,
    public size: number, public readonly image: HTMLImageElement, public readonly url: string,
  ) {}

  get frame() { return this.frames[this.index]; }
  get source() { return this.frame.canvas ?? this.image; }
  get width() { return this.frame.canvas?.width ?? this.image.naturalWidth; }
  get height() { return this.frame.canvas?.height ?? this.image.naturalHeight; }
  get dirty() { return this.frame.id !== this.savedId; }
  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index + 1 < this.frames.length; }

  undo() { if (this.canUndo) this.index--; }
  redo() { if (this.canRedo) this.index++; }
  markSaved() { this.savedId = this.frame.id; }

  commit(canvas: HTMLCanvasElement) {
    this.frames.splice(this.index + 1);
    this.frames.push({ id: this.nextId++, canvas });
    let total = this.frames.reduce((sum, frame) => sum + frameSize(frame), 0);
    // Keep at least one undo step, even for an unusually large image.
    while (this.frames.length > 2 && (this.frames.length > 25 || total > historyBudget)) {
      total -= frameSize(this.frames.shift()!);
    }
    this.index = this.frames.length - 1;
  }

  rasterize(type: ExportMime = 'image/png') {
    if (this.frame.canvas && type !== 'image/jpeg') return this.frame.canvas;
    const { canvas, context } = makeCanvas(this.width, this.height);
    if (type === 'image/jpeg') {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, this.width, this.height);
    }
    context.drawImage(this.source, 0, 0);
    return canvas;
  }

  destroy() { URL.revokeObjectURL(this.url); }
}

function frameSize(frame: Frame) {
  return frame.canvas ? frame.canvas.width * frame.canvas.height * 4 : 0;
}

export function paint(context: CanvasRenderingContext2D, item: Annotation) {
  const { from, to, tool, stroke, color, weight, text, fill } = item;
  context.strokeStyle = context.fillStyle = color;
  context.lineWidth = weight;
  context.lineCap = context.lineJoin = 'round';
  context.beginPath();

  if (tool === 'text') {
    const size = Math.max(12, weight * 5);
    context.font = `600 ${size}px "Segoe UI", system-ui, "Noto Sans", Cantarell, "Liberation Sans", "DejaVu Sans", sans-serif`;
    context.textBaseline = 'top';
    text.split('\n').forEach((line, index) => {
      context.fillText(line, from.x, from.y + index * size * 1.2);
    });
  } else if (tool === 'rectangle') {
    const x = Math.min(from.x, to.x);
    const y = Math.min(from.y, to.y);
    const width = Math.abs(to.x - from.x);
    const height = Math.abs(to.y - from.y);
    if (fill) context.fillRect(x, y, width, height);
    else context.strokeRect(x, y, width, height);
  } else if (tool === 'pen') {
    context.moveTo(from.x, from.y);
    if (!stroke.length) {
      context.arc(from.x, from.y, weight / 2, 0, Math.PI * 2);
      context.fill();
      return;
    }
    for (const point of stroke) context.lineTo(point.x, point.y);
    context.stroke();
  } else {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length < 1) return;
    const head = Math.min(Math.max(10, weight * 3.2), length * 0.48);
    const angle = Math.atan2(dy, dx);
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.moveTo(to.x - head * Math.cos(angle - 0.55), to.y - head * Math.sin(angle - 0.55));
    context.lineTo(to.x, to.y);
    context.lineTo(to.x - head * Math.cos(angle + 0.55), to.y - head * Math.sin(angle + 0.55));
    context.stroke();
  }
}
