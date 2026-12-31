import type JSZip from 'jszip';
import type { ChartStyle } from '../../visor-pptx/src/chart.ts';
import { renderDrawingNode, type Context, type DrawingSource, type Layer } from '../../visor-pptx/src/slide-renderer.ts';
import { color as resolveColor } from '../../visor-pptx/src/color.ts';
import { geometryOf } from '../../visor-pptx/src/geometry.ts';
import { attr, child, children, descendants, emptyRelationships, emu, ns, num, relationships, relId, relPath } from '../../visor-pptx/src/xml.ts';
import { parseXml, printXml, WORD, wordElements } from './ooxml-editor';

/**
 * El motor nativo coloca cada objeto, pero dibuja los gráficos, los diagramas y muchas formas de manera
 * aproximada. Aquí se le entregan sustitutos del mismo tamaño (una imagen vacía o una caja de un color
 * reservado) y, una vez maquetado, se pinta en su sitio el original con el motor de PowerPoint.
 */

const PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const MARK = 'uv-dibujo-';
const EMPTY = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==';

export const drawingRules = `
.uvw-page .uvw-d { position: absolute; display: block; pointer-events: none; font: 10pt/1.2 Calibri, Arial, sans-serif; color: #000; text-align: start; white-space: normal; font-kerning: normal; font-variant-ligatures: none; text-rendering: geometricPrecision; user-select: none }
.uvw-page .uvw-o { position: absolute }
.uvw-d * { box-sizing: border-box; pointer-events: none }
.uvw-d :is(.uvppt-shape,.uvppt-drawing,.uvppt-group) { position: absolute }
.uvw-d .uvppt-drawing { inset: 0 auto auto 0; overflow: visible }
.uvw-d .uvppt-group { inset: 0; transform-origin: 0 0 }
.uvw-d .uvppt-textbox { position: absolute; inset: 0; display: flex; flex-direction: column; white-space: pre-wrap; overflow-wrap: anywhere }
.uvw-d .uvppt-paragraph { min-width: 0; flex: none; margin: 0 }
.uvw-d .uvppt-bullet { display: inline-block; text-indent: 0 }
.uvw-d .uvppt-chart { position: absolute; inset: 0 }
.uvw-d .uvppt-diagram-box { position: absolute; display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 2px; text-align: center; line-height: 1.15 }
`;

/** Formas que el motor nativo ya dibuja como Word. */
const NATIVE = new Set(['rect', 'roundRect', 'ellipse', 'line', 'straightConnector1', 'bentConnector2', 'bentConnector3', 'bentConnector4', 'bentConnector5',
  'curvedConnector2', 'curvedConnector3', 'curvedConnector4', 'curvedConnector5', 'diamond', 'triangle', 'rtTriangle', 'flowChartProcess', 'flowChartDecision']);
const LINKED = new Set(['chart', 'chartEx', 'chartColorStyle', 'chartStyle', 'diagramData', 'diagramDrawing', 'diagramLayout', 'diagramColors', 'diagramQuickStyle']);
const IMAGE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
const DECK = `<x xmlns:a="${ns.a}"><defaultTextStyle><a:defPPr><a:defRPr sz="1000"/></a:defPPr></defaultTextStyle></x>`;
const THEME = `<a:themeElements xmlns:a="${ns.a}"><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements>`;

type Item = { node: Element; part: string; label: string };
type CellLook = { base?: string; pattern?: string; ink: string; diagonals: { down: boolean; width: number; color: string }[] };

const at = (node: Element, name: string) => node.getAttributeNS(WORD, name) ?? '';
const wordChild = (node: Element | undefined, name: string) => children(node, name).find(item => item.namespaceURI === WORD);

/* ---------- Tramas y diagonales de las celdas ---------- */

const hexRgb = (value: string, fallback: string) => /^[\da-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
const blend = (over: string, under: string, share: number) => [0, 2, 4].map(i =>
  Math.round(parseInt(over.slice(i, i + 2), 16) * share + parseInt(under.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('');
/** Dibujo de cada trama en una tesela de 8 × 8: horizontal, vertical o diagonal, y cuántas filas pinta de cada cuatro. */
const STRIPES: Record<string, [kinds: string, thickness: number]> = {
  horzStripe: ['h', 2], vertStripe: ['v', 2], diagStripe: ['d', 2], reverseDiagStripe: ['u', 2], horzCross: ['hv', 2], diagCross: ['du', 2],
  thinHorzStripe: ['h', 1], thinVertStripe: ['v', 1], thinDiagStripe: ['d', 1], thinReverseDiagStripe: ['u', 1], thinHorzCross: ['hv', 1], thinDiagCross: ['du', 1],
};
const PITCH = 3;

function fillWith(shade: Element, value: string) {
  for (const { localName, namespaceURI } of [...shade.attributes]) if (namespaceURI === WORD && localName.startsWith('theme')) shade.removeAttributeNS(WORD, localName);
  shade.setAttributeNS(WORD, 'w:val', 'clear');
  shade.setAttributeNS(WORD, 'w:color', 'auto');
  shade.setAttributeNS(WORD, 'w:fill', value);
}

/** Los tonos (`pct25`…) equivalen a un color liso; las rayas y las diagonales se marcan con un color reservado. */
function shadeCells(doc: Document, reserve: (dark: boolean) => string, looks: Map<string, CellLook>) {
  let changed = false;
  for (const shade of wordElements(doc, 'shd')) {
    const tone = /^pct(\d+)$/.exec(at(shade, 'val'));
    if (!tone && at(shade, 'val') !== 'solid') continue;
    // El 12, el 37, el 62 y el 87 % redondean octavos.
    const share = tone ? Math.round(Number(tone[1]) / 2.5) / 40 : 1;
    fillWith(shade, blend(hexRgb(at(shade, 'color'), '000000'), hexRgb(at(shade, 'fill'), 'ffffff'), share));
    changed = true;
  }
  for (const props of wordElements(doc, 'tcPr')) {
    if (props.parentElement?.localName !== 'tc') continue;
    const shade = wordChild(props, 'shd'), borders = wordChild(props, 'tcBorders');
    const pattern = shade && STRIPES[at(shade, 'val')] ? at(shade, 'val') : undefined;
    const diagonals = (['tl2br', 'tr2bl'] as const).flatMap(name => {
      const line = wordChild(borders, name);
      if (!line || ['', 'nil', 'none'].includes(at(line, 'val'))) return [];
      return [{ down: name === 'tl2br', width: Math.max(.25, (Number(at(line, 'sz')) || 4) / 8), color: '#' + hexRgb(at(line, 'color'), '000000') }];
    });
    if (!pattern && !diagonals.length) continue;
    const own = shade ? hexRgb(at(shade, 'fill'), '') : '';
    const target = shade ?? doc.createElementNS(WORD, 'w:shd');
    if (!shade) {
      // El esquema de Word pide `shd` justo detrás de los bordes.
      if (borders) borders.after(target); else props.append(target);
    }
    const key = reserve(!!own && parseInt(own.slice(2, 4), 16) < 110);
    looks.set('#' + key, { base: own ? '#' + own : undefined, pattern, ink: '#' + (shade ? hexRgb(at(shade, 'color'), '000000') : '000000'), diagonals });
    fillWith(target, key);
    changed = true;
  }
  return changed;
}

let serial = 0;
const svg = (name: string, values: Record<string, string | number>) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(values)) node.setAttribute(key, String(value));
  return node;
};
function paintCell(rect: SVGRectElement, look: CellLook) {
  const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(name => Number(rect.getAttribute(name)));
  const parts: SVGElement[] = [];
  if (look.base) parts.push(svg('rect', { x, y, width: w, height: h, fill: look.base, 'shape-rendering': 'crispEdges' }));
  if (look.pattern) {
    const [kinds, thickness] = STRIPES[look.pattern], id = 'uvw-t' + ++serial, line = PITCH / 4 * thickness;
    const tile = svg('pattern', { id, patternUnits: 'userSpaceOnUse', width: PITCH, height: PITCH, x, y });
    const stroke = { stroke: look.ink, 'stroke-width': line * (/[du]/.test(kinds) ? .75 : 1), fill: 'none' };
    if (kinds.includes('h')) tile.append(svg('path', { d: `M0 ${line / 2}H${PITCH}`, ...stroke }));
    if (kinds.includes('v')) tile.append(svg('path', { d: `M${line / 2} 0V${PITCH}`, ...stroke }));
    const cross = (sign: number) => [-PITCH, 0, PITCH].map(shift => sign > 0 ? `M${shift - 1} -1L${shift + PITCH + 1} ${PITCH + 1}` : `M${shift - 1} ${PITCH + 1}L${shift + PITCH + 1} -1`).join('');
    if (kinds.includes('d')) tile.append(svg('path', { d: cross(1), ...stroke }));
    if (kinds.includes('u')) tile.append(svg('path', { d: cross(-1), ...stroke }));
    parts.push(tile, svg('rect', { x, y, width: w, height: h, fill: `url(#${id})` }));
  }
  for (const { down, width, color } of look.diagonals) parts.push(svg('path', { d: down ? `M${x} ${y}L${x + w} ${y + h}` : `M${x} ${y + h}L${x + w} ${y}`, stroke: color, 'stroke-width': width }));
  rect.replaceWith(...parts);
}

/* ---------- Letra capital y notas ---------- */

/**
 * El motor calcula el cuerpo de la capital a partir del texto; Word usa el que guarda la propia letra.
 * Además la une al párrafo siguiente, y solo la reconoce si es lo primero que hay en él.
 */
function sizeDropCaps(doc: Document, prefix: string) {
  let changed = false;
  for (const frame of wordElements(doc, 'framePr')) {
    if (!['drop', 'margin'].includes(at(frame, 'dropCap'))) continue;
    const lines = Math.min(10, Math.max(1, Number(at(frame, 'lines')) || 3)), paragraph = frame.parentElement?.parentElement;
    for (const mark of children(paragraph).filter(node => node.localName.startsWith('bookmark'))) {
      if (!at(mark, 'name').startsWith(prefix)) { paragraph!.append(mark); continue; }
      children(paragraph, 'bookmarkEnd').find(end => at(end, 'id') === at(mark, 'id'))?.remove();
      mark.remove();
    }
    for (const run of children(paragraph, 'r')) {
      const props = wordChild(run, 'rPr'), size = wordChild(props, 'sz'), points = Number(size && at(size, 'val')) / 2;
      if (!points) continue;
      size!.setAttributeNS(WORD, 'w:val', String(Math.max(2, Math.round(points * .7 / ((lines - 1) * 1.2 + .7) * 2))));
      wordChild(props, 'position')?.remove();
      changed = true;
    }
  }
  return changed;
}

/** El párrafo vacío que solo guarda un salto de sección continuo no ocupa una línea en Word. */
function flattenSectionMarks(doc: Document) {
  const sections = wordElements(doc, 'sectPr').filter(node => node.parentElement?.localName !== 'sectPrChange');
  for (const [index, section] of sections.entries()) {
    // El tipo de salto lo da la sección que empieza.
    const type = wordChild(sections[index + 1], 'type');
    if (!type || at(type, 'val') !== 'continuous') continue;
    const props = section.parentElement, paragraph = props?.parentElement, before = paragraph?.previousElementSibling;
    if (props?.localName !== 'pPr' || before?.localName !== 'p' || wordElements(before, 'sectPr').length) continue;
    if (wordElements(paragraph!, 'r').length || wordChild(props, 'numPr') || wordChild(props, 'pBdr')) continue;
    const add = (parent: Element, name: string, values: Record<string, string>) => {
      const node = doc.createElementNS(WORD, 'w:' + name);
      for (const [key, value] of Object.entries(values)) node.setAttributeNS(WORD, 'w:' + key, value);
      parent.append(node);
      return node;
    };
    for (const name of ['spacing', 'rPr', 'pStyle']) wordChild(props, name)?.remove();
    section.before(add(props, 'spacing', { before: '0', after: '0', beforeAutospacing: '0', afterAutospacing: '0', line: '2', lineRule: 'exact' }));
    const run = add(props, 'rPr', {});
    add(run, 'sz', { val: '2' });
    section.before(run);
  }
}

/* ---------- Objetos dibujados ---------- */

const visibleLine = (props?: Element) => { const line = child(props, 'ln'); return !!line && !child(line, 'noFill') && children(line).some(node => node.localName.endsWith('Fill')); };
const hasEffects = (props?: Element) => ['effectLst', 'effectDag'].some(name => children(child(props, name)).length) || !!child(props, 'sp3d') || !!child(props, 'scene3d');

function pictureNeedsHelp(picture: Element) {
  const props = child(picture, 'spPr'), blip = child(child(picture, 'blipFill'), 'blip');
  const shape = child(props, 'prstGeom');
  return visibleLine(props) || hasEffects(props) || !!child(props, 'custGeom') || (!!shape && attr(shape, 'prst', 'rect') !== 'rect') ||
    children(blip).some(node => !['extLst', 'alphaModFix', 'lum'].includes(node.localName));
}
function shapeNeedsHelp(shape: Element) {
  const props = child(shape, 'spPr'), preset = child(props, 'prstGeom'), body = child(shape, 'bodyPr');
  if (child(shape, 'cNvCnPr') || !props || attr(preset, 'prst').match(/^(line|.*Connector\d)$/)) return false;
  if (attr(child(body, 'prstTxWarp'), 'prst', 'textNoShape') !== 'textNoShape') return false;
  const compound = attr(child(props, 'ln'), 'cmpd', 'sng') !== 'sng';
  return (!!preset && !NATIVE.has(attr(preset, 'prst'))) || ['gradFill', 'pattFill', 'blipFill'].some(name => child(props, name)) || hasEffects(props) || compound ||
    (!child(props, 'effectLst') && num(child(child(shape, 'style'), 'effectRef'), 'idx') > 0);
}

/** `wps:wsp` como `p:sp`: mismo contenido, con los nombres que entiende el motor de PowerPoint. */
function asShape(shape: Element) {
  const doc = shape.ownerDocument, out = doc.createElementNS(ns.p, 'p:sp'), props = child(shape, 'spPr')!.cloneNode(true) as Element;
  const place = child(props, 'xfrm');
  // El giro y el volteo ya los aplica quien coloca la caja.
  for (const name of ['rot', 'flipH', 'flipV']) place?.removeAttribute(name);
  out.append(props);
  const style = child(shape, 'style');
  if (style) out.append(style.cloneNode(true));
  return out;
}

function emptyPicture(doc: Document, link: string, w: number, h: number) {
  const data = doc.createElementNS(ns.a, 'a:graphicData'), picture = doc.createElementNS(PIC, 'pic:pic');
  data.setAttribute('uri', PIC);
  const add = (parent: Element, space: string, name: string, values: Record<string, string> = {}) => {
    const node = doc.createElementNS(space, name);
    for (const [key, value] of Object.entries(values)) node.setAttribute(key, value);
    parent.append(node);
    return node;
  };
  const names = add(picture, PIC, 'pic:nvPicPr');
  add(names, PIC, 'pic:cNvPr', { id: '0', name: '' }); add(names, PIC, 'pic:cNvPicPr');
  const fill = add(picture, PIC, 'pic:blipFill');
  add(fill, ns.a, 'a:blip').setAttributeNS(ns.r, 'r:embed', link);
  add(add(fill, ns.a, 'a:stretch'), ns.a, 'a:fillRect');
  const props = add(picture, PIC, 'pic:spPr'), place = add(props, ns.a, 'a:xfrm');
  add(place, ns.a, 'a:off', { x: '0', y: '0' }); add(place, ns.a, 'a:ext', { cx: String(w), cy: String(h) });
  add(add(props, ns.a, 'a:prstGeom', { prst: 'rect' }), ns.a, 'a:avLst');
  data.append(picture);
  return data;
}

export async function prepareWord(zip: JSZip, main: Document, prefix: string) {
  const items: Item[] = [], boxes = new Map<string, Item>(), looks = new Map<string, CellLook>();
  const docs = new Map<string, Document>([['word/document.xml', main]]), rels = new Map<string, Document>(), changed = new Set(['word/document.xml']);
  const used = new Set<string>();
  const load = async (path: string) => {
    const text = await zip.file(path)?.async('string');
    try { return text ? parseXml(text) : undefined; } catch { return undefined; }
  };
  await Promise.all(Object.keys(zip.files).filter(path => /^word\/(?:header|footer)\d*\.xml$|^word\/styles\.xml$/.test(path)).map(async path => {
    const doc = await load(path);
    if (doc) docs.set(path, doc);
  }));
  for (const doc of docs.values()) for (const [value] of printXml(doc).matchAll(/\b[\da-f]{6}\b/gi)) used.add(value.toLowerCase());
  let next = 0;
  /** Un color que no usa el documento, claro u oscuro como el que sustituye, para que el texto automático no cambie. */
  const reserve = (dark: boolean) => {
    for (;;) {
      const tail = (next++ & 0xffff).toString(16).padStart(4, '0'), value = dark ? '02' + tail : 'fe' + (0xffff - parseInt(tail, 16)).toString(16).padStart(4, '0');
      if (!used.has(value)) { used.add(value); return value; }
    }
  };

  const themePath = Object.keys(zip.files).find(path => /^word\/theme\/theme\d*\.xml$/.test(path)) ?? 'word/theme/theme1.xml';
  const [themeDoc, settings] = await Promise.all([load(themePath), load('word/settings.xml')]);
  const theme = child(themeDoc?.documentElement, 'themeElements') ?? parseXml(THEME).documentElement;
  const mapping = wordElements(settings ?? main, 'clrSchemeMapping')[0];
  // Desde Word 2013 la zona de división no cuenta: se parte la palabra siempre que quepa una sílaba.
  const zone = settings && wordElements(settings, 'hyphenationZone')[0];
  const modern = settings && wordElements(settings, 'compatSetting').some(node => at(node, 'name') === 'compatibilityMode' && Number(at(node, 'val')) >= 15);
  if (settings && modern && wordElements(settings, 'autoHyphenation').length) {
    const none = zone ?? settings.createElementNS(WORD, 'w:hyphenationZone');
    none.setAttributeNS(WORD, 'w:val', '0');
    if (!zone) wordElements(settings, 'autoHyphenation')[0].after(none);
    zip.file('word/settings.xml', printXml(settings));
  }
  const short = (value: string) => value.replace(/^dark/, 'dk').replace(/^light/, 'lt');
  const map = new Map(Object.entries({ bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }).map(([key, value]) =>
    [key, short(mapping && at(mapping, key.replace('tx', 't')) || value)]));
  const deck: DrawingSource = { main: 'word/document.xml', doc: parseXml(DECK), rels: emptyRelationships(), parts: new Map(), images: new Map() };
  const contextOf = (part: string): [Context, Layer] => {
    const links = rels.get(part) ?? emptyRelationships(), layer: Layer = { path: part, doc: docs.get(part)!, rels: links };
    return [{ deck, slide: { path: part, rels: links }, layers: [layer], theme, map, chartStyle: path => styles.get(path) }, layer];
  };
  const styles = new Map<string, ChartStyle>();

  flattenSectionMarks(main);
  for (const [part, doc] of docs) {
    if (shadeCells(doc, reserve, looks)) changed.add(part);
    if (part === 'word/styles.xml') continue;
    if (sizeDropCaps(doc, prefix)) changed.add(part);
    const frames = ['inline', 'anchor'].flatMap(name => descendants(doc, name)).filter(node => node.namespaceURI?.endsWith('/wordprocessingDrawing'));
    if (!frames.length) continue;
    const links = await load(relPath(part)) ?? emptyRelationships();
    rels.set(part, links);
    let linked = false;
    // El nombre del archivo identifica el dibujo: el motor lo conserva también en los flotantes.
    const placeholder = (index: number) => {
      const node = links.createElementNS(ns.rel, 'Relationship'), link = 'uvDibujo' + index, target = `word/media/${MARK}${index}.png`;
      for (const [key, value] of Object.entries({ Id: link, Type: ns.r + '/image', Target: '/' + target })) node.setAttribute(key, value);
      zip.file(target, EMPTY, { base64: true });
      linked = true;
      links.documentElement.append(node);
      return link;
    };
    for (const frame of frames) {
      if (!frame.isConnected) continue;
      const data = child(child(frame, 'graphic'), 'graphicData'), uri = attr(data, 'uri'), size = child(frame, 'extent'), info = child(frame, 'docPr');
      if (!data || !size) continue;
      const w = num(size, 'cx'), h = num(size, 'cy'), label = attr(info, 'descr') || attr(info, 'title') || attr(info, 'name');
      const picture = uri === PIC ? child(data, 'pic') : undefined;
      if (/\/(?:chart|chartex|diagram)$/.test(uri) || (picture && pictureNeedsHelp(picture))) {
        let node: Element, turn = '';
        if (picture) {
          node = picture.cloneNode(true) as Element;
          const place = child(child(node, 'spPr'), 'xfrm');
          turn = attr(place, 'rot');
          place?.removeAttribute('rot');
        } else {
          node = doc.createElementNS(ns.p, 'p:graphicFrame');
          const graphic = doc.createElementNS(ns.a, 'a:graphic');
          graphic.append(data.cloneNode(true));
          node.append(graphic);
        }
        const empty = emptyPicture(doc, placeholder(items.length), w, h);
        if (turn) child(child(child(empty, 'pic'), 'spPr'), 'xfrm')!.setAttribute('rot', turn);
        data.replaceWith(empty);
        items.push({ node, part, label });
        // Con el original dentro de `Choice`, el motor preferiría la imagen de respaldo.
        if (uri.endsWith('/chartex')) alternate(frame)?.replaceWith(frame.parentElement!);
        changed.add(part);
        continue;
      }
      const [ctx] = contextOf(part);
      for (const shape of descendants(data, 'wsp')) {
        if (!shapeNeedsHelp(shape)) continue;
        const props = child(shape, 'spPr')!, place = child(props, 'xfrm'), ext = child(place, 'ext');
        const sw = num(ext, 'cx', w), sh = num(ext, 'cy', h);
        if (sw < 1 || sh < 1) continue;
        const preset = child(props, 'prstGeom'), custom = child(props, 'custGeom');
        const area = geometryOf(preset, custom, 'rect', emu(sw), emu(sh)).rect;
        const item: Item = { node: asShape(shape), part, label };
        const solid = child(child(props, 'solidFill') ?? child(props, 'gradFill') ?? child(shape, 'style'), 'gsLst') ?? child(props, 'solidFill') ?? child(child(shape, 'style'), 'fillRef');
        const shade = solid && resolveColor(ctx, solid.localName === 'gsLst' ? children(solid)[0] : solid);
        const key = reserve(!!shade && shade[0] * .3 + shade[1] * .59 + shade[2] * .11 < 128);
        boxes.set('#' + key, item);
        const make = (name: string, values: Record<string, string> = {}) => {
          const node = doc.createElementNS(ns.a, 'a:' + name);
          for (const [k, v] of Object.entries(values)) node.setAttribute(k, v);
          return node;
        };
        const fill = make('solidFill'), line = make('ln'), box = make('prstGeom', { prst: 'rect' });
        fill.append(make('srgbClr', { val: key })); line.append(make('noFill')); box.append(make('avLst'));
        props.replaceChildren(...place ? [place] : [], box, fill, line, make('effectLst'));
        // El texto se reparte por el rectángulo interior de la forma, no por la caja entera.
        const body = child(shape, 'bodyPr');
        if (body) {
          const inner = [area[0], area[1], emu(sw) - area[2], emu(sh) - area[3]];
          ['lIns', 'tIns', 'rIns', 'bIns'].forEach((name, i) => { if (inner[i] > .01) body.setAttribute(name, String(Math.round(num(body, name, i % 2 ? 45720 : 91440) + inner[i] * 9525))); });
        }
        changed.add(part);
      }
    }
    if (linked) zip.file(relPath(part), printXml(links));
  }

  const all = [...items, ...boxes.values()];
  if (items.length) {
    const types = await load('[Content_Types].xml');
    if (types && !children(types.documentElement, 'Default').some(node => attr(node, 'Extension').toLowerCase() === 'png')) {
      const node = types.createElementNS(ns.ct, 'Default');
      node.setAttribute('Extension', 'png'); node.setAttribute('ContentType', 'image/png');
      types.documentElement.prepend(node);
      zip.file('[Content_Types].xml', printXml(types));
    }
  }
  if (all.length) {
    // Solo se abren las partes que cuelgan de lo que se va a pintar.
    const image = async (path: string) => {
      const type = IMAGE[path.split('.').pop()?.toLowerCase() ?? ''], raw = type && !deck.images.has(path) && await zip.file(path)?.async('base64');
      if (raw) deck.images.set(path, { url: 'data:' + type + ';base64,' + raw });
    };
    const follow = async (owner: string, only?: Set<string>): Promise<void> => {
      const links = rels.get(owner) ?? await load(relPath(owner)) ?? emptyRelationships();
      deck.parts.set(relPath(owner), links);
      await Promise.all(relationships(links, owner).filter(rel => !only || only.has(rel.id) || rel.type === 'diagramDrawing').map(async rel => {
        if (rel.type === 'image') return image(rel.target);
        if (!LINKED.has(rel.type) || deck.parts.has(rel.target)) return;
        const doc = await load(rel.target);
        if (!doc) return;
        deck.parts.set(rel.target, doc);
        await follow(rel.target);
        if (rel.type === 'chart' || rel.type === 'chartEx') {
          const own = relationships(deck.parts.get(relPath(rel.target))!, rel.target), of = (type: string) => { const target = own.find(item => item.type === type)?.target; return target ? deck.parts.get(target) : undefined; };
          styles.set(rel.target, { colors: of('chartColorStyle'), style: of('chartStyle'), defaultBackground: true });
        }
      }));
    };
    for (const part of new Set(all.map(item => item.part))) {
      const ids = new Set<string>();
      for (const item of all) if (item.part === part) for (const node of [item.node, ...descendants(item.node, '*')]) for (const { value, namespaceURI } of node.attributes) if (namespaceURI?.endsWith('/relationships')) ids.add(value);
      await follow(part, ids);
    }
    for (const rel of relationships(await load(relPath(themePath)) ?? emptyRelationships(), themePath)) if (rel.type === 'image') await image(rel.target);
  }
  for (const path of changed) zip.file(path, printXml(docs.get(path)!));

  const draw = (item: Item, x: number, y: number, w: number, h: number) => {
    const out = document.createElement('div'), [ctx, layer] = contextOf(item.part), px = 4 / 3;
    out.className = 'uvw-d';
    if (item.label) { out.setAttribute('role', 'img'); out.setAttribute('aria-label', item.label); }
    Object.assign(out.style, { left: x + 'pt', top: y + 'pt', width: w + 'pt', height: h + 'pt' });
    const dom = renderDrawingNode(ctx, layer, item.node, { x: 0, y: 0, w: w * px, h: h * px });
    if (dom) out.append(dom);
    return out;
  };

  /** Un `<p>` no admite bloques dentro al exportar: el dibujo va detrás, en una caja con su mismo origen. */
  const swap = (image: HTMLElement, drawn: HTMLElement) => {
    const paragraph = image.closest<HTMLElement>('p');
    if (!paragraph) return image.replaceWith(drawn);
    let inner: HTMLElement = drawn;
    for (let node = image.parentElement; node && node !== paragraph; node = node.parentElement) {
      const copy = node.cloneNode(false) as HTMLElement;
      copy.append(inner);
      inner = copy;
    }
    const origin = document.createElement('div');
    origin.className = 'uvw-o';
    Object.assign(origin.style, { left: paragraph.style.left, top: paragraph.style.top });
    origin.append(inner);
    paragraph.after(origin);
    image.remove();
  };
  /** Cambia en una hoja ya maquetada los sustitutos por sus originales. */
  return (sheet: HTMLElement) => {
    for (const image of sheet.querySelectorAll<HTMLImageElement>('img[data-m^="' + MARK + '"]')) {
      const item = items[parseInt(image.dataset.m!.slice(MARK.length))], { left, top, width, height } = image.style;
      if (item) swap(image, draw(item, ...[left, top, width, height].map(parseFloat) as [number, number, number, number]));
    }
    if (looks.size) for (const rect of sheet.querySelectorAll<SVGRectElement>('rect[fill]')) {
      const look = looks.get(rect.getAttribute('fill')!);
      if (look) paintCell(rect, look);
    }
    if (boxes.size) for (const path of sheet.querySelectorAll<SVGElement>('svg > [fill]')) {
      const item = boxes.get(path.getAttribute('fill')!), owner = path.parentElement;
      if (!item || !owner) continue;
      const points = (path.getAttribute('d') ?? '').match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi)?.map(Number) ?? [];
      const xs = points.filter((_, i) => i % 2 === 0), ys = points.filter((_, i) => i % 2 === 1);
      if (points.length < 6 || points.length % 2) continue;
      const x = Math.min(...xs), y = Math.min(...ys);
      // Lo que iba detrás en el mismo lienzo ha de seguir encima.
      const rest = owner.cloneNode(false) as HTMLElement;
      while (path.nextSibling) rest.append(path.nextSibling);
      path.remove();
      const mark = document.createElement('i');
      owner.after(mark, ...rest.childNodes.length ? [rest] : []);
      swap(mark, draw(item, x + parseFloat(owner.style.left || '0'), y + parseFloat(owner.style.top || '0'), Math.max(...xs) - x, Math.max(...ys) - y));
    }
  };
}

function alternate(node: Element) {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) if (parent.localName === 'AlternateContent') return parent;
}
