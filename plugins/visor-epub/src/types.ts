import type { PluginHostContext as ShellHostContext } from '../../../ui/src/types.js';

export type PluginHostContext = ShellHostContext;

export type BookFormat = 'epub' | 'fb2' | 'cbz';

export interface Chapter {
  /** Identificador estable dentro del libro (p. ej. `c3`). */
  id: string;
  /** Ruta interna del recurso (EPUB/CBZ) o identificador de sección (FB2). */
  path: string;
  title: string;
  /** `html`: contenido de texto saneado; `image`: página de cómic. */
  kind: 'html' | 'image';
  /** HTML saneado listo para insertar (vacío en páginas de imagen). */
  html: string;
  /** Texto plano: concatenación exacta de los nodos de texto de `html`. */
  text: string;
  /** URL (Blob) de la imagen de la página (solo `kind === 'image'`). */
  imageUrl?: string;
}

export interface TocEntry {
  title: string;
  chapter: number;
  fragment?: string;
  children: TocEntry[];
  /** Entrada sin enlace propio (solo agrupa); apunta al capítulo de su primer hijo. */
  group?: true;
}

export interface Book {
  format: BookFormat;
  title: string;
  author: string;
  language?: string;
  publisher?: string;
  description?: string;
  coverUrl?: string;
  chapters: Chapter[];
  toc: TocEntry[];
  /** CSS del libro ya saneado y acotado a `.uv-epub-content`. */
  css: string;
}

/** Constructor de DOMParser (nativo en el navegador; linkedom en los tests). */
export type DOMParserCtor = new () => DOMParser;
