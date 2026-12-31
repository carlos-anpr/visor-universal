import { element } from './dom';
import JSZip from 'jszip';
import { paragraphText, paragraphs, withBookmarks } from './ooxml-editor';
import { drawingRules, prepareWord } from './word-drawings';
import { continuations } from './page-split';

/** Maquetador nativo del anfitrión: recibe el .docx y devuelve sus páginas en JSON. */
export type WordLayout = (bytes: Uint8Array, prefix: string) => Promise<Uint8Array>;
type Laid = { fonts: string; css: string; pages: { w: number; h: number; html: string }[]; media: Record<string, string> };

export const sheetRules = `
.uvw-page { position: relative; overflow: hidden; background: #fff; color: #000 }
.uvw-page :is(header,footer,article) { display: block; margin: 0; padding: 0 }
.uvw-page p:not(.uvw-d *) { position: absolute; margin: 0; white-space: pre; line-height: 0 }
.uvw-page :is(b,a):not(.uvw-d *) { position: absolute; white-space: pre; line-height: 1.2; font-weight: 400; font-style: normal; font-kerning: none; font-variant-ligatures: none; text-decoration: none !important; transform-origin: 0 0; text-rendering: geometricPrecision; font-synthesis: weight style }
.uvw-page [aria-hidden] { user-select: none }
.uvw-page s:not(.uvw-d *) { position: absolute; font-size: 0; text-decoration: none; white-space: pre }
.uvw-page img:not(.uvw-d *) { position: absolute; max-width: none }
.uvw-page svg:not(.uvw-d *) { position: absolute; width: 9pt; height: 9pt; overflow: visible; pointer-events: none }
.uvw-page :is(.uvw-g,.uvw-clip) { position: absolute; display: block; transform-origin: 0 0 }
.uvw-page .uvw-clip { overflow: hidden }
`;

/** `@font-face` no surte efecto dentro de un shadow root: las caras se declaran una vez en el documento. */
const declared = new Set<string>();
function declareFonts(css: string) {
  const fresh = css.split(/(?=@font-face)/).filter(rule => rule && !declared.has(rule));
  if (!fresh.length) return;
  fresh.forEach(rule => declared.add(rule));
  const style = document.createElement('style');
  style.dataset.uvword = '';
  style.textContent = fresh.join('');
  document.head.append(style);
}

const gap = /[\s\u00ad\u200b-\u200f\u2028\u2029-]/;
const same = (a: string, b: string) => a === b || (gap.test(a) && gap.test(b)) || a.toLowerCase() === b.toLowerCase();

/** Iguala el texto dibujado al del archivo (tabulaciones, saltos, campos) para que búsqueda y selección coincidan. */
function align(parts: HTMLElement[], text: string) {
  let at = 0;
  for (const part of parts) {
    for (const word of part.querySelectorAll<HTMLElement>('b,a')) {
      if (word.closest('[aria-hidden],.uvw-d')) continue;
      const drawn = word.textContent ?? '';
      if (!drawn) continue;
      let next = at;
      while (next < text.length && !same(text[next], drawn[0]) && gap.test(text[next])) next++;
      if (next >= text.length || !same(text[next], drawn[0])) { word.setAttribute('aria-hidden', 'true'); continue; }
      if (next > at) {
        const skipped = document.createElement('s');
        skipped.textContent = text.slice(at, next);
        word.before(skipped);
      }
      at = next + drawn.length;
    }
  }
}

export async function layoutWord(layout: WordLayout, bytes: Uint8Array, doc: Document, prefix: string) {
  const zip = await JSZip.loadAsync(bytes), paint = await prepareWord(zip, withBookmarks(doc, prefix), prefix);
  const marked = await zip.generateAsync({ type: 'uint8array' });
  const laid = JSON.parse(new TextDecoder().decode(await layout(marked, prefix))) as Laid;
  if (!laid.pages.length) throw new Error('El documento no produjo páginas.');
  declareFonts(laid.fonts);
  const page = element('div', 'reading'), wrapper = document.createElement('div');
  wrapper.className = 'uvdocx-doc-wrapper';
  page.append(wrapper);
  const nodes = new Map<number, HTMLElement>(), parts = new Map<number, { nodes: HTMLElement[]; end: number }>();
  for (const { w, h, html } of laid.pages) {
    const sheet = document.createElement('section');
    sheet.className = 'uvdocx-doc uvw-page';
    sheet.style.width = w + 'pt';
    sheet.style.minHeight = sheet.style.height = h + 'pt';
    sheet.innerHTML = html;
    paint(sheet);
    for (const image of sheet.querySelectorAll<HTMLImageElement>('img[data-m]')) {
      const source = laid.media[image.dataset.m!];
      if (source?.startsWith('data:image/')) image.src = source;
      image.removeAttribute('data-m');
    }
    for (const node of sheet.querySelectorAll<HTMLElement>('p[data-i]')) {
      const index = Number(node.dataset.i), [from, to] = (node.dataset.l ?? '0 0').split(' ').map(Number);
      const known = parts.get(index);
      if (!known) { nodes.set(index, node); parts.set(index, { nodes: [node], end: to }); }
      // Las filas de encabezado que se repiten en cada página no son continuación de nada.
      else if (from >= known.end) { continuations.set(known.nodes.at(-1)!, node); known.nodes.push(node); known.end = to; }
    }
    wrapper.append(sheet);
  }
  const source = paragraphs(doc);
  for (const [index, { nodes: chain }] of parts) if (source[index]) align(chain, paragraphText(source[index]));
  return { page, css: sheetRules + drawingRules + laid.css, fonts: laid.fonts, nodes };
}
