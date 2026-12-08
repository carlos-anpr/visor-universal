import type { Book, BookFormat, DOMParserCtor } from './types.js';
import { parseEpub } from './epub.js';
import { parseFb2, looksLikeFb2 } from './fb2.js';
import { parseCbz } from './cbz.js';
import type { ComicBook } from './cbz.js';
import { BlobUrlRegistry } from './urls.js';
import { isZip, readZip } from './zip.js';

export { BlobUrlRegistry } from './urls.js';
export { sanitizeCss } from './css.js';
export { searchChapters, findInText, foldText } from './search.js';
export { naturalCompare, resolveHref } from './paths.js';
export type { Book, Chapter, TocEntry } from './types.js';
export type { ComicBook } from './cbz.js';

export function detectFormat(bytes: Uint8Array, fileName: string): BookFormat {
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (isZip(bytes)) {
    if (ext === 'cbz') {
      return 'cbz';
    }
    if (ext === 'fb2') {
      return 'fb2';
    }
    if (ext === 'epub') {
      return 'epub';
    }
    const entries = readZip(bytes);
    if (entries.has('META-INF/container.xml') || [...entries.keys()].some((key) => key.endsWith('.opf'))) {
      return 'epub';
    }
    if ([...entries.keys()].some((key) => key.toLowerCase().endsWith('.fb2'))) {
      return 'fb2';
    }
    return 'cbz';
  }
  if (looksLikeFb2(bytes) || ext === 'fb2') {
    return 'fb2';
  }
  throw new Error('Formato no reconocido: se esperaba EPUB, FB2 o CBZ.');
}

export interface LoadOptions {
  fileName: string;
  Parser?: DOMParserCtor;
  urls?: BlobUrlRegistry;
}

export function loadBook(bytes: Uint8Array, options: LoadOptions): Book | ComicBook {
  const Parser = options.Parser ?? (globalThis.DOMParser as DOMParserCtor | undefined);
  if (!Parser) {
    throw new Error('DOMParser no disponible.');
  }
  const env = { Parser, urls: options.urls ?? new BlobUrlRegistry(), fileName: options.fileName };
  const format = detectFormat(bytes, options.fileName);
  if (format === 'epub') {
    return parseEpub(bytes, env);
  }
  if (format === 'fb2') {
    return parseFb2(bytes, env);
  }
  return parseCbz(bytes, env);
}

export function isComic(book: Book): book is ComicBook {
  return book.format === 'cbz' && typeof (book as ComicBook).pageUrl === 'function';
}
