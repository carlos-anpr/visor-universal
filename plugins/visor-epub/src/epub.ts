import type { Book, Chapter, DOMParserCtor, TocEntry } from './types.js';
import { sanitizeCss } from './css.js';
import { normalizePath, resolveHref, safeDecode } from './paths.js';
import { sanitizeDocument } from './sanitize.js';
import type { LinkTarget } from './sanitize.js';
import { BlobUrlRegistry, mimeFromPath } from './urls.js';
import { decodeText, getEntry, readZip } from './zip.js';
import type { ZipEntries } from './zip.js';
import { attrLocal, byLocal, childrenLocal, firstLocal, localName, parseXhtml, parseXml, textOf } from './xml.js';

export interface ParseEnv {
  Parser: DOMParserCtor;
  urls: BlobUrlRegistry;
  fileName: string;
}

interface ManifestItem {
  id: string;
  path: string;
  mediaType: string;
  properties: string;
}

function findOpfPath(entries: ZipEntries, Parser: DOMParserCtor): string {
  const container = getEntry(entries, 'META-INF/container.xml');
  if (container) {
    try {
      const doc = parseXml(decodeText(container), Parser);
      for (const rootfile of byLocal(doc, 'rootfile')) {
        const path = rootfile.getAttribute('full-path');
        const type = rootfile.getAttribute('media-type') ?? '';
        if (path && (!type || type === 'application/oebps-package+xml')) {
          return normalizePath(safeDecode(path));
        }
      }
    } catch {
      // Se intenta localizar el OPF directamente.
    }
  }
  for (const key of entries.keys()) {
    if (key.toLowerCase().endsWith('.opf')) {
      return key;
    }
  }
  throw new Error('El EPUB no contiene un paquete OPF (META-INF/container.xml).');
}

function stripTags(value: string): string {
  return value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

export function parseEpub(bytes: Uint8Array, env: ParseEnv): Book {
  const entries = readZip(bytes);
  const opfPath = findOpfPath(entries, env.Parser);
  const opfBytes = getEntry(entries, opfPath);
  if (!opfBytes) {
    throw new Error(`No se encuentra el paquete ${opfPath}.`);
  }
  const opf = parseXml(decodeText(opfBytes), env.Parser);

  // --- Metadatos ---
  const metadata = firstLocal(opf, 'metadata') ?? opf.documentElement;
  const title = textOf(firstLocal(metadata, 'title')) || env.fileName.replace(/\.[^.]+$/, '');
  const author = byLocal(metadata, 'creator')
    .map((element) => textOf(element))
    .filter(Boolean)
    .join(', ');
  const language = textOf(firstLocal(metadata, 'language')) || undefined;
  const publisher = textOf(firstLocal(metadata, 'publisher')) || undefined;
  const description = stripTags(firstLocal(metadata, 'description')?.textContent ?? '') || undefined;

  // --- Manifest ---
  const items = new Map<string, ManifestItem>();
  for (const item of byLocal(opf, 'item')) {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    if (!id || !href) {
      continue;
    }
    const resolved = resolveHref(opfPath, href);
    if (!resolved) {
      continue;
    }
    items.set(id, {
      id,
      path: resolved.path,
      mediaType: (item.getAttribute('media-type') ?? '').toLowerCase(),
      properties: item.getAttribute('properties') ?? ''
    });
  }

  const resolveImage = (path: string): string | null => {
    const data = getEntry(entries, path);
    if (!data) {
      return null;
    }
    const mime = mimeFromPath(path);
    if (!mime.startsWith('image/')) {
      return null;
    }
    return env.urls.urlFor(path.toLowerCase(), data, mime);
  };

  // --- Portada ---
  let coverItem = [...items.values()].find((item) => /\bcover-image\b/.test(item.properties));
  if (!coverItem) {
    const coverMeta = byLocal(metadata, 'meta').find((meta) => meta.getAttribute('name') === 'cover');
    const coverId = coverMeta?.getAttribute('content');
    coverItem = coverId ? items.get(coverId) : undefined;
  }
  if (!coverItem) {
    coverItem = [...items.values()].find(
      (item) => item.mediaType.startsWith('image/') && /cover/i.test(item.id + item.path)
    );
  }
  const coverUrl = coverItem?.mediaType.startsWith('image/') ? resolveImage(coverItem.path) ?? undefined : undefined;

  // --- CSS del libro ---
  const css = [...items.values()]
    .filter((item) => item.mediaType === 'text/css')
    .map((item) => {
      const data = getEntry(entries, item.path);
      return data ? sanitizeCss(decodeText(data)) : '';
    })
    .filter(Boolean)
    .join('\n');

  // --- Spine ---
  const spine = firstLocal(opf, 'spine');
  const spineItems: ManifestItem[] = [];
  for (const ref of spine ? childrenLocal(spine, 'itemref') : []) {
    const item = items.get(ref.getAttribute('idref') ?? '');
    if (item && (/x?html|xml/.test(item.mediaType) || item.mediaType.startsWith('image/'))) {
      spineItems.push(item);
    }
  }
  if (spineItems.length === 0) {
    throw new Error('El EPUB no tiene capítulos en el spine.');
  }

  const indexByPath = new Map<string, number>();
  spineItems.forEach((item, index) => indexByPath.set(item.path.toLowerCase(), index));
  const resolveLink = (path: string, fragment: string): LinkTarget | null => {
    const chapter = indexByPath.get(path.toLowerCase());
    return chapter === undefined ? null : { chapter, fragment };
  };

  const chapters: Chapter[] = spineItems.map((item, index) => {
    const base: Chapter = { id: `c${index}`, path: item.path, title: '', kind: 'html', html: '', text: '' };
    const data = getEntry(entries, item.path);
    if (!data) {
      return { ...base, title: `Sección ${index + 1}`, html: '<p class="uv-epub-missing">Contenido no disponible.</p>' };
    }
    if (item.mediaType.startsWith('image/')) {
      const url = resolveImage(item.path);
      return { ...base, html: url ? `<img src="${url}" alt="">` : '' };
    }
    try {
      const doc = parseXhtml(decodeText(data), env.Parser);
      const { html, text } = sanitizeDocument(doc, { basePath: item.path, resolveImage, resolveLink });
      const heading = byLocal(doc, 'h1')[0] ?? byLocal(doc, 'h2')[0] ?? byLocal(doc, 'h3')[0];
      return { ...base, html, text, title: textOf(heading) };
    } catch {
      return { ...base, html: '<p class="uv-epub-missing">No se pudo leer este capítulo.</p>' };
    }
  });

  // --- Índice (EPUB 3 nav.xhtml o EPUB 2 toc.ncx) ---
  let toc: TocEntry[] = [];
  const navItem = [...items.values()].find((item) => /\bnav\b/.test(item.properties));
  if (navItem) {
    toc = parseNavToc(entries, navItem.path, env.Parser, resolveLink);
  }
  if (toc.length === 0) {
    const ncxId = spine?.getAttribute('toc');
    const ncxItem =
      (ncxId ? items.get(ncxId) : undefined) ??
      [...items.values()].find((item) => item.mediaType === 'application/x-dtbncx+xml');
    if (ncxItem) {
      toc = parseNcxToc(entries, ncxItem.path, env.Parser, resolveLink);
    }
  }

  // Títulos de capítulo: primera entrada del índice que apunta a cada capítulo.
  const flat: TocEntry[] = [];
  const flatten = (list: TocEntry[]) => {
    for (const entry of list) {
      flat.push(entry);
      flatten(entry.children);
    }
  };
  flatten(toc);
  chapters.forEach((chapter, index) => {
    const own = flat.filter((item) => item.chapter === index && !item.group);
    const entry = own.find((item) => !item.fragment) ?? own[0] ?? flat.find((item) => item.chapter === index);
    chapter.title = entry?.title || chapter.title || (index === 0 && coverUrl ? 'Portada' : `Sección ${index + 1}`);
  });
  if (toc.length === 0) {
    toc = chapters.map((chapter, index) => ({ title: chapter.title, chapter: index, children: [] }));
  }

  return { format: 'epub', title, author, language, publisher, description, coverUrl, chapters, toc, css };
}

type LinkResolver = (path: string, fragment: string) => LinkTarget | null;

function finalizeEntry(title: string, target: LinkTarget | null, children: TocEntry[]): TocEntry | null {
  const chapter = target?.chapter ?? children[0]?.chapter;
  if (chapter === undefined || (!title && children.length === 0)) {
    return null;
  }
  const entry: TocEntry = {
    title: title || 'Sin título',
    chapter,
    fragment: target?.fragment || undefined,
    children
  };
  if (!target) {
    entry.group = true;
  }
  return entry;
}

function parseNavToc(entries: ZipEntries, navPath: string, Parser: DOMParserCtor, resolveLink: LinkResolver): TocEntry[] {
  const data = getEntry(entries, navPath);
  if (!data) {
    return [];
  }
  const doc = parseXhtml(decodeText(data), Parser);
  const navs = byLocal(doc, 'nav');
  const nav = navs.find((element) => /\btoc\b/.test(attrLocal(element, 'type') ?? '')) ?? navs[0];
  const list = nav ? byLocal(nav, 'ol')[0] : undefined;
  if (!list) {
    return [];
  }
  const parseList = (ol: Element): TocEntry[] => {
    const out: TocEntry[] = [];
    for (const li of childrenLocal(ol, 'li')) {
      const label = childrenLocal(li).find((child) => ['a', 'span'].includes(localName(child)));
      const href = label && localName(label) === 'a' ? label.getAttribute('href') : null;
      const resolved = href ? resolveHref(navPath, href) : null;
      const target = resolved ? resolveLink(resolved.path, resolved.fragment) : null;
      const nested = childrenLocal(li, 'ol')[0];
      const entry = finalizeEntry(textOf(label), target, nested ? parseList(nested) : []);
      if (entry) {
        out.push(entry);
      }
    }
    return out;
  };
  return parseList(list);
}

function parseNcxToc(entries: ZipEntries, ncxPath: string, Parser: DOMParserCtor, resolveLink: LinkResolver): TocEntry[] {
  const data = getEntry(entries, ncxPath);
  if (!data) {
    return [];
  }
  const doc = parseXml(decodeText(data), Parser);
  const navMap = firstLocal(doc, 'navMap');
  if (!navMap) {
    return [];
  }
  const parsePoints = (parent: Element): TocEntry[] => {
    const out: TocEntry[] = [];
    for (const point of childrenLocal(parent, 'navPoint')) {
      const label = textOf(firstLocal(childrenLocal(point, 'navLabel')[0] ?? point, 'text'));
      const src = childrenLocal(point, 'content')[0]?.getAttribute('src');
      const resolved = src ? resolveHref(ncxPath, src) : null;
      const target = resolved ? resolveLink(resolved.path, resolved.fragment) : null;
      const entry = finalizeEntry(label, target, parsePoints(point));
      if (entry) {
        out.push(entry);
      }
    }
    return out;
  };
  return parsePoints(navMap);
}
