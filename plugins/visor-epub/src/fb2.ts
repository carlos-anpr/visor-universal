import type { Book, Chapter, TocEntry } from './types.js';
import type { ParseEnv } from './epub.js';
import { HtmlBuilder, safeId } from './html.js';
import { linkAttributes } from './sanitize.js';
import type { LinkTarget, SanitizeContext } from './sanitize.js';
import { decodeText, isZip, readZip } from './zip.js';
import { attrLocal, childrenLocal, firstLocal, localName, parseXml, textOf } from './xml.js';

function base64ToBytes(value: string): Uint8Array {
  const clean = value.replace(/[^A-Za-z0-9+/=]/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** Texto de un <title> FB2: sus párrafos separados por espacio. */
function titleText(title: Element | null | undefined): string {
  if (!title) {
    return '';
  }
  const lines = childrenLocal(title, 'p').map((p) => textOf(p)).filter(Boolean);
  return lines.length > 0 ? lines.join(' ') : textOf(title);
}

function personName(author: Element): string {
  const parts = ['first-name', 'middle-name', 'last-name']
    .map((name) => textOf(childrenLocal(author, name)[0]))
    .filter(Boolean);
  return parts.join(' ') || textOf(childrenLocal(author, 'nickname')[0]);
}

/** Extrae el XML FB2 (admite también `.fb2.zip` renombrado). */
function fb2Text(bytes: Uint8Array): string {
  if (isZip(bytes)) {
    for (const [path, data] of readZip(bytes)) {
      if (path.toLowerCase().endsWith('.fb2')) {
        return decodeText(data);
      }
    }
    throw new Error('El ZIP no contiene ningún archivo .fb2.');
  }
  return decodeText(bytes);
}

export function parseFb2(bytes: Uint8Array, env: ParseEnv): Book {
  const doc = parseXml(fb2Text(bytes), env.Parser);
  const root = doc.documentElement;
  if (localName(root) !== 'fictionbook') {
    throw new Error('El archivo no es un FictionBook (FB2) válido.');
  }

  // --- Binarios (imágenes en base64) ---
  const binaries = new Map<string, { type: string; data: string }>();
  for (const binary of childrenLocal(root, 'binary')) {
    const id = binary.getAttribute('id');
    const type = binary.getAttribute('content-type') ?? 'image/jpeg';
    if (id && /^image\/(png|jpe?g|gif|webp|bmp)$/i.test(type)) {
      binaries.set(id, { type, data: binary.textContent ?? '' });
    }
  }
  const imageUrl = (href: string | null): string | null => {
    if (!href || !href.startsWith('#')) {
      return null;
    }
    const id = href.slice(1);
    const binary = binaries.get(id);
    if (!binary) {
      return null;
    }
    try {
      return env.urls.urlFor(`fb2:${id}`, base64ToBytes(binary.data), binary.type);
    } catch {
      return null;
    }
  };

  // --- Metadatos ---
  const titleInfo = firstLocal(root, 'title-info');
  const title =
    textOf(titleInfo ? childrenLocal(titleInfo, 'book-title')[0] : null) || env.fileName.replace(/\.[^.]+$/, '');
  const author = (titleInfo ? childrenLocal(titleInfo, 'author') : []).map(personName).filter(Boolean).join(', ');
  const language = textOf(titleInfo ? childrenLocal(titleInfo, 'lang')[0] : null) || undefined;
  const annotation = titleInfo ? childrenLocal(titleInfo, 'annotation')[0] : undefined;
  const description = textOf(annotation) || undefined;
  const publisher = textOf(firstLocal(root, 'publisher')) || undefined;
  const coverImage = titleInfo ? firstLocal(childrenLocal(titleInfo, 'coverpage')[0] ?? titleInfo, 'image') : null;
  const coverUrl = coverImage ? imageUrl(attrLocal(coverImage, 'href')) ?? undefined : undefined;

  // --- Unidades (capítulos) ---
  const bodies = childrenLocal(root, 'body');
  if (bodies.length === 0) {
    throw new Error('El FB2 no tiene cuerpo (<body>).');
  }
  const isNotes = (body: Element) => /^(notes|comments|footnotes)$/i.test(body.getAttribute('name') ?? '');
  const mainBodies = bodies.filter((body) => !isNotes(body));
  const noteBodies = bodies.filter(isNotes);

  interface Unit {
    title: string;
    nodes: Element[];
    /** Sección raíz (para el índice anidado). */
    section: Element | null;
    heading: boolean;
  }
  const units: Unit[] = [];
  for (const body of mainBodies.length > 0 ? mainBodies : bodies) {
    const sections = childrenLocal(body, 'section');
    const intro = childrenLocal(body).filter((child) => localName(child) !== 'section');
    if (sections.length === 0) {
      units.push({ title: titleText(childrenLocal(body, 'title')[0]) || title, nodes: intro, section: null, heading: false });
      continue;
    }
    if (intro.some((child) => (child.textContent ?? '').trim() || localName(child) === 'image')) {
      units.push({ title: titleText(childrenLocal(body, 'title')[0]) || title, nodes: intro, section: null, heading: false });
    }
    sections.forEach((section, index) => {
      units.push({
        title: titleText(childrenLocal(section, 'title')[0]) || `Sección ${index + 1}`,
        nodes: [section],
        section,
        heading: true
      });
    });
  }
  for (const body of noteBodies) {
    units.push({
      title: titleText(childrenLocal(body, 'title')[0]) || 'Notas',
      nodes: childrenLocal(body),
      section: null,
      heading: false
    });
  }

  // Identificadores → capítulo, para resolver enlaces internos (notas al pie).
  const idToChapter = new Map<string, number>();
  units.forEach((unit, chapter) => {
    for (const node of unit.nodes) {
      for (const element of [node, ...Array.from(node.querySelectorAll('*'))]) {
        const id = element.getAttribute('id');
        if (id && !idToChapter.has(id)) {
          idToChapter.set(id, chapter);
        }
      }
    }
  });

  // Ids generados para secciones anidadas sin id propio.
  const generatedIds = new Map<Element, string>();
  let generated = 0;
  const sectionId = (section: Element): string => {
    const own = section.getAttribute('id');
    if (own) {
      return own;
    }
    let id = generatedIds.get(section);
    if (!id) {
      id = `fb2s-${++generated}`;
      generatedIds.set(section, id);
    }
    return id;
  };

  const ctx: SanitizeContext = {
    basePath: '',
    resolveImage: () => null,
    resolveLink: (_path: string, fragment: string): LinkTarget | null => {
      const chapter = idToChapter.get(fragment);
      return chapter === undefined ? null : { chapter, fragment };
    }
  };

  const chapters: Chapter[] = units.map((unit, index) => {
    const out = new HtmlBuilder();
    for (const node of unit.nodes) {
      renderNode(node, out, 1);
    }
    const { html, text } = out.finish();
    return { id: `c${index}`, path: `fb2:${index}`, title: unit.title, kind: 'html', html, text };
  });

  function renderChildren(element: Element, out: HtmlBuilder, depth: number): void {
    for (let child = element.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3 || child.nodeType === 4) {
        out.text(child.nodeValue ?? '');
      } else if (child.nodeType === 1) {
        renderNode(child as Element, out, depth);
      }
    }
  }

  function wrap(tag: string, element: Element, out: HtmlBuilder, depth: number, attrs: Record<string, string | undefined> = {}): void {
    const id = element.getAttribute('id');
    out.open(tag, { id: id ? safeId(id) : undefined, ...attrs });
    renderChildren(element, out, depth);
    out.close(tag);
  }

  function renderNode(element: Element, out: HtmlBuilder, depth: number): void {
    const tag = localName(element);
    switch (tag) {
      case 'section':
        out.open('section', { id: safeId(sectionId(element)), class: 'fb2-section' });
        renderChildren(element, out, depth + 1);
        out.close('section');
        return;
      case 'title': {
        const level = `h${Math.min(6, depth + 1)}`;
        wrap(level, element, out, depth, { class: 'fb2-title' });
        return;
      }
      case 'p': {
        // Dentro de un título, los párrafos son líneas del encabezado.
        const parentTag = element.parentElement ? localName(element.parentElement) : '';
        if (parentTag === 'title') {
          wrap('span', element, out, depth, { class: 'fb2-title-line' });
          out.separator();
        } else {
          wrap('p', element, out, depth);
        }
        return;
      }
      case 'subtitle':
        wrap('p', element, out, depth, { class: 'fb2-subtitle' });
        return;
      case 'empty-line':
        out.open('p', { class: 'fb2-empty-line' });
        out.close('p');
        return;
      case 'emphasis':
        wrap('em', element, out, depth);
        return;
      case 'strong':
        wrap('strong', element, out, depth);
        return;
      case 'strikethrough':
        wrap('s', element, out, depth);
        return;
      case 'sub':
      case 'sup':
      case 'code':
        wrap(tag, element, out, depth);
        return;
      case 'epigraph':
        wrap('blockquote', element, out, depth, { class: 'fb2-epigraph' });
        return;
      case 'cite':
        wrap('blockquote', element, out, depth, { class: 'fb2-cite' });
        return;
      case 'annotation':
        wrap('div', element, out, depth, { class: 'fb2-annotation' });
        return;
      case 'text-author':
        wrap('p', element, out, depth, { class: 'fb2-text-author' });
        return;
      case 'poem':
        wrap('div', element, out, depth, { class: 'fb2-poem' });
        return;
      case 'stanza':
        wrap('div', element, out, depth, { class: 'fb2-stanza' });
        return;
      case 'v':
        wrap('p', element, out, depth, { class: 'fb2-v' });
        return;
      case 'date':
        wrap('p', element, out, depth, { class: 'fb2-date' });
        return;
      case 'table':
      case 'tr':
        out.open(tag, {});
        for (const child of childrenLocal(element)) {
          renderNode(child, out, depth);
        }
        out.close(tag);
        return;
      case 'td':
      case 'th':
        wrap(tag, element, out, depth, {
          colspan: element.getAttribute('colspan')?.match(/^\d{1,3}$/)?.[0],
          rowspan: element.getAttribute('rowspan')?.match(/^\d{1,3}$/)?.[0]
        });
        return;
      case 'image': {
        const src = imageUrl(attrLocal(element, 'href'));
        if (src) {
          const inline = element.parentElement && localName(element.parentElement) === 'p';
          if (!inline) {
            out.open('div', { class: 'fb2-image' });
          }
          out.open('img', { src, alt: element.getAttribute('alt') ?? '', loading: 'lazy' });
          if (!inline) {
            out.close('div');
          }
        }
        return;
      }
      case 'a': {
        const attrs = linkAttributes(attrLocal(element, 'href'), ctx);
        const isNote = (element.getAttribute('type') ?? '') === 'note';
        if (isNote) {
          out.open('sup', { class: 'fb2-note' });
        }
        wrap('a', element, out, depth, attrs);
        if (isNote) {
          out.close('sup');
        }
        return;
      }
      case 'style':
        wrap('span', element, out, depth, { class: 'fb2-style' });
        return;
      case 'binary':
      case 'description':
        return;
      default:
        renderChildren(element, out, depth);
    }
  }

  // --- Índice ---
  const sectionToc = (section: Element, chapter: number, top: boolean): TocEntry => ({
    title: titleText(childrenLocal(section, 'title')[0]) || 'Sección',
    chapter,
    fragment: top ? undefined : sectionId(section),
    children: childrenLocal(section, 'section')
      .filter((child) => childrenLocal(child, 'title').length > 0)
      .map((child) => sectionToc(child, chapter, false))
  });
  const toc: TocEntry[] = units.map((unit, chapter) =>
    unit.section ? { ...sectionToc(unit.section, chapter, true), title: unit.title } : { title: unit.title, chapter, children: [] }
  );

  return { format: 'fb2', title, author, language, publisher, description, coverUrl, chapters, toc, css: '' };
}

/** `true` si los bytes parecen un FictionBook. */
export function looksLikeFb2(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  return /<FictionBook\b/i.test(head);
}

