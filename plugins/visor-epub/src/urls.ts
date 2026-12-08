/** Registro de Blob URLs del libro: se revocan todas en `revokeAll()` (destroy). */
export class BlobUrlRegistry {
  private readonly byKey = new Map<string, string>();
  private readonly all = new Set<string>();

  get size(): number {
    return this.all.size;
  }

  urlFor(key: string, bytes: Uint8Array, mime: string): string {
    const existing = this.byKey.get(key);
    if (existing) {
      return existing;
    }
    const blob = new Blob([bytes as BlobPart], { type: mime });
    const url = URL.createObjectURL(blob);
    this.byKey.set(key, url);
    this.all.add(url);
    return url;
  }

  /** Revoca una URL concreta (p. ej. páginas de cómic lejos de la vista); se recrea bajo demanda. */
  release(key: string): void {
    const url = this.byKey.get(key);
    if (!url) {
      return;
    }
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignorar.
    }
    this.byKey.delete(key);
    this.all.delete(url);
  }

  revokeAll(): void {
    for (const url of this.all) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignorar.
      }
    }
    this.all.clear();
    this.byKey.clear();
  }
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  css: 'text/css',
  xhtml: 'application/xhtml+xml',
  html: 'text/html',
  htm: 'text/html'
};

export function mimeFromPath(path: string, fallback = 'application/octet-stream'): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? fallback;
}

export function isImagePath(path: string): boolean {
  return /\.(jpe?g|png|gif|webp|avif|bmp)$/i.test(path);
}
