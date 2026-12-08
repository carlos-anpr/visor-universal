import { HtmlBuilder, safeId } from './html.js';
import { sanitizeDeclarations } from './css.js';
import { resolveHref } from './paths.js';
import { attrLocal, localName } from './xml.js';

/** Etiquetas permitidas (se emiten tal cual, con atributos filtrados). */
const ALLOWED = new Set([
  'p', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'hr', 'em', 'i', 'strong', 'b', 'u', 's',
  'del', 'ins', 'sub', 'sup', 'small', 'mark', 'abbr', 'cite', 'q', 'blockquote', 'pre', 'code', 'kbd',
  'samp', 'var', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'caption', 'colgroup', 'col', 'figure', 'figcaption', 'img', 'a', 'section', 'article', 'aside',
  'header', 'footer', 'nav', 'main', 'ruby', 'rt', 'rp', 'address', 'time', 'dfn', 'bdi', 'bdo', 'wbr',
  'hgroup', 'details', 'summary'
]);

/** Equivalencias de etiquetas obsoletas. */
const RENAMED: Record<string, string> = {
  center: 'div',
  font: 'span',
  tt: 'code',
  big: 'span',
  strike: 's',
  acronym: 'abbr',
  listing: 'pre',
  xmp: 'pre'
};

/** Se descartan con todo su contenido. */
const DROPPED = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'template', 'noscript',
  'head', 'title', 'meta', 'link', 'base', 'form', 'input', 'button', 'select', 'textarea', 'option',
  'audio', 'video', 'source', 'track', 'canvas', 'portal', 'dialog', 'param', 'map', 'area', 'slot'
]);

const TABLE_STRUCTURE = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'colgroup']);

export interface LinkTarget {
  chapter: number;
  fragment: string;
}

export interface SanitizeContext {
  /** Ruta interna del documento, para resolver rutas relativas. */
  basePath: string;
  /** Devuelve la URL (Blob) de una imagen interna o `null` si no existe. */
  resolveImage(path: string): string | null;
  /** Traduce un enlace interno a capítulo + fragmento. */
  resolveLink(path: string, fragment: string): LinkTarget | null;
}

const SAFE_DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|avif|bmp);base64,[a-z0-9+/=\s]+$/i;

function filteredClass(value: string | null): string | undefined {
  if (!value) {
    return undefined;
  }
  const classes = value
    .split(/\s+/)
    .filter((name) => /^[A-Za-z_][\w-]{0,63}$/.test(name) && !name.startsWith('uv-'));
  return classes.length > 0 ? classes.join(' ') : undefined;
}

function numeric(value: string | null): string | undefined {
  return value && /^\d{1,4}%?$/.test(value.trim()) ? value.trim() : undefined;
}

function imageSource(raw: string | null, ctx: SanitizeContext): string | undefined {
  if (!raw) {
    return undefined;
  }
  const value = raw.trim();
  if (SAFE_DATA_IMAGE.test(value)) {
    return value.replace(/\s+/g, '');
  }
  const resolved = resolveHref(ctx.basePath, value);
  if (!resolved) {
    return undefined; // Nada de imágenes remotas ni esquemas extraños.
  }
  return ctx.resolveImage(resolved.path) ?? undefined;
}

/** Atributos de enlace: nunca se emite `href` (la navegación la gestiona el visor). */
export function linkAttributes(raw: string | null, ctx: SanitizeContext): Record<string, string> {
  if (!raw) {
    return {};
  }
  const value = raw.trim();
  if (/^(https?:|mailto:)/i.test(value)) {
    return { 'data-external': value, role: 'link', tabindex: '0' };
  }
  const resolved = resolveHref(ctx.basePath, value);
  if (!resolved) {
    return {}; // javascript:, data:, vbscript:, file:… se descartan.
  }
  const target = ctx.resolveLink(resolved.path, resolved.fragment);
  if (!target) {
    return {};
  }
  return {
    'data-chapter': String(target.chapter),
    'data-fragment': target.fragment,
    role: 'link',
    tabindex: '0'
  };
}

function commonAttributes(element: Element): Record<string, string | undefined> {
  const attrs: Record<string, string | undefined> = {};
  const id = attrLocal(element, 'id');
  if (id) {
    attrs.id = safeId(id);
  }
  attrs.class = filteredClass(element.getAttribute('class'));
  const title = element.getAttribute('title');
  if (title) {
    attrs.title = title.slice(0, 500);
  }
  const lang = attrLocal(element, 'lang');
  if (lang && /^[A-Za-z]{1,8}(-[A-Za-z0-9]{1,8})*$/.test(lang)) {
    attrs.lang = lang;
  }
  const dir = element.getAttribute('dir');
  if (dir && /^(ltr|rtl|auto)$/i.test(dir)) {
    attrs.dir = dir.toLowerCase();
  }
  const epubType = element.getAttributeNS?.('http://www.idpf.org/2007/ops', 'type') ?? null;
  const type = epubType || element.getAttribute('epub:type');
  if (type) {
    attrs['data-epub-type'] = type.slice(0, 100);
  }
  const style = element.getAttribute('style');
  if (style) {
    const clean = sanitizeDeclarations(style);
    if (clean) {
      attrs.style = clean;
    }
  }
  return attrs;
}

function emitSvgImages(svg: Element, ctx: SanitizeContext, out: HtmlBuilder): void {
  // Portadas EPUB habituales: <svg><image xlink:href="cover.jpg"/></svg>.
  const all = svg.querySelectorAll('*');
  for (let index = 0; index < all.length; index += 1) {
    const node = all[index]!;
    if (localName(node) !== 'image') {
      continue;
    }
    const src = imageSource(attrLocal(node, 'href'), ctx);
    if (src) {
      out.open('img', { src, alt: '', class: 'uv-epub-svg-image' });
    }
  }
}

function walk(node: Node, ctx: SanitizeContext, out: HtmlBuilder, parentTag: string, inPre: boolean): void {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 3 || child.nodeType === 4) {
      // Texto o CDATA. Dentro de la estructura de tabla el parser HTML lo reubicaría.
      if (TABLE_STRUCTURE.has(parentTag)) {
        continue;
      }
      out.text(child.nodeValue ?? '', inPre);
      continue;
    }
    if (child.nodeType !== 1) {
      continue; // Comentarios, instrucciones de proceso…
    }
    const element = child as Element;
    let tag = localName(element);
    if (DROPPED.has(tag)) {
      continue;
    }
    if (tag === 'svg') {
      emitSvgImages(element, ctx, out);
      continue;
    }
    if (tag === 'math') {
      out.open('span', { class: 'uv-epub-math' });
      out.text(element.textContent ?? '');
      out.close('span');
      continue;
    }
    tag = RENAMED[tag] ?? tag;
    if (!ALLOWED.has(tag)) {
      walk(element, ctx, out, parentTag, inPre); // Etiqueta desconocida: se conserva solo el contenido.
      continue;
    }

    const attrs = commonAttributes(element);
    if (tag === 'img') {
      const src = imageSource(attrLocal(element, 'src'), ctx);
      if (!src) {
        const alt = element.getAttribute('alt');
        if (alt) {
          out.open('span', { class: 'uv-epub-missing-image' });
          out.text(`[${alt}]`);
          out.close('span');
        }
        continue;
      }
      out.open('img', {
        ...attrs,
        src,
        alt: element.getAttribute('alt') ?? '',
        width: numeric(element.getAttribute('width')),
        height: numeric(element.getAttribute('height')),
        loading: 'lazy',
        decoding: 'async'
      });
      continue;
    }
    if (tag === 'a') {
      Object.assign(attrs, linkAttributes(attrLocal(element, 'href'), ctx));
    }
    if (tag === 'td' || tag === 'th') {
      attrs.colspan = numeric(element.getAttribute('colspan'));
      attrs.rowspan = numeric(element.getAttribute('rowspan'));
    }
    if (tag === 'col' || tag === 'colgroup') {
      attrs.span = numeric(element.getAttribute('span'));
    }
    if (tag === 'ol') {
      attrs.start = element.getAttribute('start')?.match(/^-?\d{1,6}$/)?.[0];
    }
    out.open(tag, attrs);
    walk(element, ctx, out, tag, inPre || tag === 'pre');
    out.close(tag);
  }
}

/** Sanea el `<body>` (o el documento completo) de un capítulo XHTML/HTML. */
export function sanitizeDocument(doc: Document, ctx: SanitizeContext): { html: string; text: string } {
  const out = new HtmlBuilder();
  const body =
    doc.body ??
    Array.from(doc.querySelectorAll('*')).find((element) => localName(element) === 'body') ??
    doc.documentElement;
  if (body) {
    walk(body, ctx, out, 'body', false);
  }
  return out.finish();
}
