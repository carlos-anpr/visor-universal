import JSZip from 'jszip';
import { attr, child, children, descendants, emptyRelationships, emu, ns, num, relId, relationships, relPath, xml } from './xml';
import { metafileToSvg } from './metafile';

export interface Slide {
  path: string;
  source?: string;
  id: string;
  rid?: string;
  doc: Document;
  rels: Document;
  layout?: string;
  master?: string;
  theme?: string;
  notesPath?: string;
  notesOriginal: string;
  notes: string;
  modified: boolean;
}

export interface Presentation {
  zip: JSZip;
  main: string;
  doc: Document;
  rels: Document;
  width: number;
  height: number;
  parts: Map<string, Document>;
  images: Map<string, { blob: Blob; url: string; size?: [number, number] }>;
  addedImages: Map<string, Uint8Array>;
  next: number;
  slides: Slide[];
}

export const imageTypes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp', jfif: 'image/jpeg', jpe: 'image/jpeg',
};
const metafile = (path: string) => /\.(emf|wmf)$/i.test(path);
export function imageType(path: string) {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';
  return Object.hasOwn(imageTypes, extension) ? imageTypes[extension] : '';
}
export const hidden = (slide: Slide) => ['0', 'false'].includes(attr(slide.doc.documentElement, 'show'));
export const shapeTree = (doc?: Document) => child(child(doc?.documentElement, 'cSld'), 'spTree');
export const textOf = (node: Element) => children(node, 'p').map(p =>
  children(p).map(run => run.localName === 'br' ? '\n' : child(run, 't')?.textContent ?? '').join('')
).join('\n');

export function notesBody(doc?: Document): Element | undefined {
  return child(children(shapeTree(doc), 'sp').find(shape =>
    attr(descendants(shape, 'ph')[0], 'type') === 'body'
  ), 'txBody');
}

/** Tamaño natural en píxeles CSS, necesario para los rellenos en mosaico. */
function naturalSize(bytes: Uint8Array): [number, number] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && view.getUint32(0) === 0x89504e47) return [view.getUint32(16), view.getUint32(20)];
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xff;) {
    const marker = bytes[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [view.getUint16(i + 7), view.getUint16(i + 5)];
    i += 2 + view.getUint16(i + 2);
  }
}

export function addImageResource(deck: Presentation, path: string, bytes: Uint8Array) {
  const vector = metafile(path) ? metafileToSvg(bytes) : undefined;
  if (metafile(path) && !vector) return;
  const blob = vector ? new Blob([vector], { type: 'image/svg+xml' }) : new Blob([Uint8Array.from(bytes)], { type: imageType(path) });
  deck.images.set(path, { blob, url: URL.createObjectURL(blob), size: vector ? undefined : naturalSize(bytes) });
}

export function disposeImages(deck: Presentation) {
  for (const { url } of deck.images.values()) URL.revokeObjectURL(url);
  deck.images.clear();
}

export async function parsePresentation(bytes: Uint8Array): Promise<Presentation> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(bytes); }
  catch { throw new Error('No se pudo abrir el paquete de PowerPoint. Comprueba que el archivo sea válido.'); }
  const parts = new Map<string, Document>();
  async function part(path: string) {
    if (parts.has(path)) return parts.get(path);
    const file = zip.file(path);
    if (!file) return undefined;
    const doc = xml(await file.async('string'));
    parts.set(path, doc);
    return doc;
  }
  async function relsOf(path: string) { return await part(relPath(path)) ?? emptyRelationships(); }
  const main = relationships(await relsOf(''), '').find(rel => rel.type === 'officeDocument')?.target ?? 'ppt/presentation.xml';
  const doc = await part(main);
  if (!doc) throw new Error('No se encontró la presentación en el archivo.');
  const size = child(doc.documentElement, 'sldSz');
  const deck: Presentation = {
    zip, main, doc, parts, rels: await relsOf(main),
    width: emu(Math.max(1, num(size, 'cx', 9144000))), height: emu(Math.max(1, num(size, 'cy', 6858000))),
    images: new Map(), addedImages: new Map(), next: 1, slides: [],
  };
  const mainLinks = relationships(deck.rels, main);
  const tableStyles = mainLinks.find(rel => rel.type === 'tableStyles')?.target;
  if (tableStyles) await part(tableStyles);
  const readContext = async (path?: string) => {
    if (!path) return [];
    await part(path);
    return relationships(await relsOf(path), path);
  };
  const media = new Set<string>();
  const collectMedia = (links: ReturnType<typeof relationships>) => {
    for (const rel of links) if (rel.type === 'image' && (imageType(rel.target) || metafile(rel.target))) media.add(rel.target);
  };
  // Gráficos y SmartArt viven en partes propias, con sus imágenes relacionadas.
  const readEmbedded = async (links: ReturnType<typeof relationships>) => {
    for (const rel of links) if (['chart', 'chartEx', 'diagramData', 'diagramDrawing', 'diagramLayout', 'diagramColors', 'diagramQuickStyle'].includes(rel.type)) {
      try { collectMedia(await readContext(rel.target)); } catch { /* Un objeto dañado no impide abrir el resto. */ }
    }
  };
  for (const node of children(child(doc.documentElement, 'sldIdLst'), 'sldId')) {
    const rid = relId(node);
    const path = mainLinks.find(rel => rel.id === rid && rel.type === 'slide')?.target;
    const slideDoc = path && await part(path);
    if (!path || !slideDoc) throw new Error('Falta una diapositiva en el archivo de PowerPoint.');
    const rels = await relsOf(path);
    const links = relationships(rels, path);
    const layout = links.find(rel => rel.type === 'slideLayout')?.target;
    const layoutLinks = await readContext(layout);
    const master = layoutLinks.find(rel => rel.type === 'slideMaster')?.target;
    const masterLinks = await readContext(master);
    const theme = masterLinks.find(rel => rel.type === 'theme')?.target ??
      mainLinks.find(rel => rel.type === 'theme')?.target ?? 'ppt/theme/theme1.xml';
    await part(theme);
    collectMedia(await readContext(theme));
    const notesPath = links.find(rel => rel.type === 'notesSlide')?.target;
    const body = notesPath && notesBody(await part(notesPath));
    const notes = body ? textOf(body) : '';
    for (const list of [links, layoutLinks, masterLinks]) await readEmbedded(list);
    collectMedia(links);
    collectMedia(layoutLinks);
    collectMedia(masterLinks);
    deck.slides.push({ path, source: path, id: attr(node, 'id'), rid, doc: xml(new XMLSerializer().serializeToString(slideDoc)),
      rels: xml(new XMLSerializer().serializeToString(rels)), layout, master, theme, notesPath,
      notes, notesOriginal: notes, modified: false });
  }
  if (!deck.slides.length) throw new Error('La presentación no contiene diapositivas.');
  try {
    await Promise.all([...media].map(async path => {
      const file = zip.file(path);
      if (file) addImageResource(deck, path, await file.async('uint8array'));
    }));
  } catch (error) {
    disposeImages(deck);
    throw error;
  }
  return deck;
}

export const slideRoot = (tag: string) => '<p:' + tag + ' xmlns:p="' + ns.p + '" xmlns:a="' + ns.a + '" xmlns:r="' + ns.r + '">';
export const treeStart = '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
export const treeEnd = '</p:spTree></p:cSld>';
