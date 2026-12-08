import { unzipSync } from 'fflate';
import { normalizePath } from './paths.js';

export type ZipEntries = Map<string, Uint8Array>;

export function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5);
}

/** Descomprime un ZIP en memoria. Las claves se normalizan (sin `./`, sin `/` inicial). */
export function readZip(bytes: Uint8Array): ZipEntries {
  const raw = unzipSync(bytes);
  const entries: ZipEntries = new Map();
  for (const [name, data] of Object.entries(raw)) {
    if (name.endsWith('/')) {
      continue;
    }
    entries.set(normalizePath(name), data);
  }
  return entries;
}

/** Busca una entrada sin distinguir mayúsculas (algunos EPUB mezclan capitalización). */
export function getEntry(entries: ZipEntries, path: string): Uint8Array | undefined {
  const normalized = normalizePath(path);
  const direct = entries.get(normalized);
  if (direct) {
    return direct;
  }
  const lower = normalized.toLowerCase();
  for (const [key, value] of entries) {
    if (key.toLowerCase() === lower) {
      return value;
    }
  }
  return undefined;
}

/** Decodifica texto respetando BOM y la declaración `encoding` de XML. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const match = /<\?xml[^>]*encoding\s*=\s*["']([A-Za-z0-9_.:-]+)["']/i.exec(head);
  const encoding = match?.[1]?.toLowerCase();
  if (encoding && encoding !== 'utf-8' && encoding !== 'utf8') {
    try {
      return new TextDecoder(encoding).decode(bytes);
    } catch {
      // Codificación desconocida: se intenta UTF-8.
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}
