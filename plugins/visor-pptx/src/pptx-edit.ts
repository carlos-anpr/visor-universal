import { attr, child, children, descendants, element, emptyRelationships, link, ns, num, relationships, serialize, xml } from './xml';
import { type Presentation, type Slide, addImageResource, shapeTree, slideRoot, treeStart, treeEnd } from './pptx-parser';

export function writeText(body: Element, value: string) {
  const existing = children(body, 'p');
  const lines = value.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const paragraph = existing[index] ?? element(body, 'a:p');
    const writable = children(paragraph, 'r').flatMap(run => children(run, 't'));
    if (writable.length && !children(paragraph, 'br').length && !children(paragraph, 'fld').length) {
      // Keep run properties and give existing runs their previous span where possible.
      let offset = 0;
      for (const [runIndex, text] of writable.entries()) {
        const end = runIndex === writable.length - 1 ? line.length : offset + (text.textContent?.length ?? 0);
        text.textContent = line.slice(offset, end);
        offset = end;
      }
    } else {
      const prior = child(child(paragraph, 'r'), 'rPr') ?? child(paragraph, 'endParaRPr');
      for (const item of children(paragraph)) if (['r', 'br', 'fld'].includes(item.localName)) item.remove();
      const run = element(paragraph, 'a:r');
      const end = child(paragraph, 'endParaRPr');
      if (end) paragraph.insertBefore(run, end);
      if (prior) {
        const props = element(run, 'a:rPr');
        for (const property of Array.from(prior.attributes)) props.setAttributeNS(property.namespaceURI, property.name, property.value);
        for (const item of children(prior)) props.append(item.cloneNode(true));
      }
      element(run, 'a:t').textContent = line;
    }
  }
  for (const paragraph of existing.slice(lines.length)) paragraph.remove();
}

export function allocate(deck: Presentation, folder: string, prefix: string, extension: string) {
  let path: string;
  do { path = folder + '/' + prefix + deck.next++ + '.' + extension; }
  while (deck.zip.file(path) || deck.slides.some(slide => slide.path === path) || deck.addedImages.has(path));
  return path;
}

export function insertSlide(deck: Presentation, source: Slide, duplicate: boolean): Slide {
  const path = allocate(deck, source.path.slice(0, source.path.lastIndexOf('/')), 'slideVisor', 'xml');
  const id = String(Math.max(255, ...deck.slides.map(slide => Number(slide.id) || 0),
    ...descendants(deck.doc, 'sldId').map(node => Number(attr(node, 'id')) || 0)) + 1);
  const slide: Slide = duplicate ? {
    ...source, path, id, rid: undefined, doc: xml(serialize(source.doc)), rels: xml(serialize(source.rels)), modified: true,
  } : {
    path, id, doc: xml(slideRoot('sld') + treeStart + treeEnd + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>'),
    rels: emptyRelationships(), layout: source.layout, master: source.master, theme: source.theme,
    notes: '', notesOriginal: '', modified: true,
  };
  if (!duplicate && slide.layout) link(slide.rels, 'slideLayout', slide.layout);
  if (duplicate) {
    const notes = relationships(slide.rels, slide.path).filter(rel => rel.type === 'notesSlide');
    for (const node of children(slide.rels.documentElement)) if (notes.some(rel => rel.id === attr(node, 'Id'))) node.remove();
  }
  deck.slides.splice(deck.slides.indexOf(source) + 1, 0, slide);
  return slide;
}

function shapeInfo(slide: Slide, type: 'sp' | 'pic') {
  const tree = shapeTree(slide.doc);
  if (!tree) throw new Error('Falta el árbol de formas de la diapositiva.');
  const id = Math.max(1, ...descendants(tree, 'cNvPr').map(node => num(node, 'id'))) + 1;
  const shape = element(tree, 'p:' + type);
  const extension = child(tree, 'extLst');
  if (extension) tree.insertBefore(shape, extension);
  return { shape, id };
}

function geometry(shape: Element, deck: Presentation, width: number, height: number) {
  const props = element(shape, 'p:spPr');
  const xfrm = element(props, 'a:xfrm');
  const coord = (value: number) => Math.round(value * 9525);
  element(xfrm, 'a:off', { x: coord(deck.width * .12), y: coord(deck.height * .15) });
  element(xfrm, 'a:ext', { cx: coord(width), cy: coord(height) });
  element(element(props, 'a:prstGeom', { prst: 'rect' }), 'a:avLst');
}

export function addTextBox(deck: Presentation, slide: Slide) {
  const { shape, id } = shapeInfo(slide, 'sp');
  const info = element(shape, 'p:nvSpPr');
  element(info, 'p:cNvPr', { id, name: 'Cuadro de texto ' + id });
  element(info, 'p:cNvSpPr', { txBox: 1 });
  element(info, 'p:nvPr');
  geometry(shape, deck, deck.width * .5, deck.height * .17);
  const body = element(shape, 'p:txBody');
  element(body, 'a:bodyPr');
  element(body, 'a:lstStyle');
  writeText(body, 'Escriba aquí');
  slide.modified = true;
  return shape;
}

export function addPicture(deck: Presentation, slide: Slide, extension: string, bytes: Uint8Array, ratio: number) {
  const path = allocate(deck, deck.main.slice(0, deck.main.lastIndexOf('/')) + '/media', 'imagenVisor', extension);
  deck.addedImages.set(path, bytes);
  addImageResource(deck, path, bytes);
  const { shape, id } = shapeInfo(slide, 'pic');
  const info = element(shape, 'p:nvPicPr');
  element(info, 'p:cNvPr', { id, name: 'Imagen ' + id });
  element(info, 'p:cNvPicPr');
  element(info, 'p:nvPr');
  const fill = element(shape, 'p:blipFill');
  element(fill, 'a:blip').setAttributeNS(slide.doc.documentElement.lookupNamespaceURI('r') ?? ns.r,
    'r:embed', link(slide.rels, 'image', path));
  element(element(fill, 'a:stretch'), 'a:fillRect');
  const width = Math.min(deck.width * .55, deck.height * .6 * ratio);
  geometry(shape, deck, width, width / ratio);
  slide.modified = true;
  return shape;
}
