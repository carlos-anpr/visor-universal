import type { Book, Chapter, TocEntry } from './types.js';
import type { ParseEnv } from './epub.js';
import { naturalCompare } from './paths.js';
import { isImagePath, mimeFromPath } from './urls.js';
import { decodeText, getEntry, readZip } from './zip.js';
import { firstLocal, parseXml, textOf } from './xml.js';

export interface ComicBook extends Book {
  /** URL (Blob) de la página `index`; se crea bajo demanda. */
  pageUrl(index: number): string | undefined;
  /** Libera la URL de la página (se recreará si vuelve a hacer falta). */
  releasePage(index: number): void;
}

export function parseCbz(bytes: Uint8Array, env: ParseEnv): ComicBook {
  const entries = readZip(bytes);
  const pages = [...entries.keys()]
    .filter((path) => isImagePath(path) && !/(^|\/)(__MACOSX|\.)/.test(path))
    .sort(naturalCompare);
  if (pages.length === 0) {
    throw new Error('El archivo CBZ no contiene imágenes.');
  }

  let title = env.fileName.replace(/\.[^.]+$/, '');
  let author = '';
  const info = getEntry(entries, 'ComicInfo.xml');
  if (info) {
    try {
      const doc = parseXml(decodeText(info), env.Parser);
      const series = textOf(firstLocal(doc, 'Series'));
      const number = textOf(firstLocal(doc, 'Number'));
      const comicTitle = textOf(firstLocal(doc, 'Title'));
      title = comicTitle || (series ? `${series}${number ? ` #${number}` : ''}` : title);
      author = [textOf(firstLocal(doc, 'Writer')), textOf(firstLocal(doc, 'Penciller'))]
        .filter(Boolean)
        .join(', ');
    } catch {
      // ComicInfo opcional.
    }
  }

  const pageUrl = (index: number): string | undefined => {
    const path = pages[index];
    const data = path ? entries.get(path) : undefined;
    return path && data ? env.urls.urlFor(path, data, mimeFromPath(path)) : undefined;
  };

  const chapters: Chapter[] = pages.map((path, index) => ({
    id: `p${index}`,
    path,
    title: `Página ${index + 1}`,
    kind: 'image',
    html: '',
    text: ''
  }));

  // Índice: por carpeta si el cómic está dividido en capítulos, si no página a página.
  const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
  const folders = [...new Set(pages.map(folderOf))];
  let toc: TocEntry[];
  const pageEntry = (index: number): TocEntry => ({ title: `Página ${index + 1}`, chapter: index, children: [] });
  if (folders.length > 1) {
    toc = folders.map((folder) => {
      const indices = pages.map((path, index) => (folderOf(path) === folder ? index : -1)).filter((index) => index >= 0);
      return {
        title: folder.split('/').pop() || 'Páginas',
        chapter: indices[0] ?? 0,
        children: indices.map(pageEntry)
      };
    });
  } else {
    toc = pages.map((_, index) => pageEntry(index));
  }

  return {
    format: 'cbz',
    title,
    author,
    get coverUrl() {
      return pageUrl(0);
    },
    chapters,
    toc,
    css: '',
    pageUrl,
    releasePage(index: number) {
      const path = pages[index];
      if (path && index > 0) {
        // La página 0 es también la portada de la barra lateral: se conserva.
        env.urls.release(path);
      }
    }
  };
}
