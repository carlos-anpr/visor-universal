import { parse, serialize, type DefaultTreeAdapterTypes as Ast } from 'parse5';


const forbidden = new Set(['base', 'link', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'portal', 'fencedframe']);
const requests = new Set(['src', 'poster', 'background', 'lowsrc', 'dynsrc']);
const destinations = new Set(['ping', 'srcset', 'imagesrcset', 'action', 'formaction', 'srcdoc', 'manifest', 'download', 'target', 'attributionsrc']);
const imageData = /^data:(?:image\/(?:png|jpeg|gif|webp|avif|bmp|svg\+xml)|audio\/[\w.+-]+|video\/[\w.+-]+|font\/[\w.+-]+)(?:;|,)/i;
const fragment = (value: string) => value.startsWith('#');
const contentPolicy = (scripts: boolean) => "default-src 'none'; script-src " + (scripts ? "'unsafe-inline'" : "'none'") +
  "; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none';" +
  " worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

function clean(parent: Ast.ParentNode, scripts: boolean) {
  parent.childNodes = parent.childNodes.filter(node => {
    if (!('tagName' in node)) return true;
    const tag = node.tagName.toLowerCase();
    if (forbidden.has(tag) || (!scripts && tag === 'script') ||
      (tag === 'meta' && node.attrs.some(attribute => attribute.name === 'http-equiv' || attribute.name === 'name' && attribute.value.toLowerCase() === 'referrer'))) return false;
    if (['animate', 'animatemotion', 'set', 'animatecolor', 'animatetransform'].includes(tag) &&
      node.attrs.some(attribute => attribute.name.toLowerCase() === 'attributename' && /(?:href|src|action|target)/i.test(attribute.value))) return false;
    node.attrs = node.attrs.filter(attribute => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (destinations.has(name) || name.startsWith('on') && !scripts) return false;
      if (tag === 'script' && (requests.has(name) || name === 'href')) return false;
      if (name === 'href') return fragment(value) || !['a', 'area', 'use'].includes(tag) && imageData.test(value);
      if (requests.has(name)) return imageData.test(value);
      return true;
    });
    if ('content' in node) clean(node.content as Ast.DocumentFragment, scripts);
    clean(node, scripts);
    return true;
  });
}
function child(parent: Ast.ParentNode, tag: string) {
  return parent.childNodes.find((node): node is Ast.Element => 'tagName' in node && node.tagName === tag);
}
type SvgLength = { value: number; unit: string };
function parseSvgLength(raw: string | undefined): SvgLength | undefined {
  const match = raw?.trim().match(/^([0-9]*\.?[0-9]+)\s*(px|pt|pc|mm|cm|in|q|em|rem)?$/i);
  if (!match) return undefined;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return { value, unit: (match[2] ?? 'px').toLowerCase() };
}
function parseViewBox(raw: string | undefined) {
  const parts = raw?.trim().split(/[\s,]+/).map(Number);
  if (parts?.length !== 4 || !parts.every(Number.isFinite) || parts[2] <= 0 || parts[3] <= 0) return undefined;
  return { width: parts[2], height: parts[3] };
}
function svgScaledStyle(svgNode: Ast.Element | undefined, scale: number) {
  if (!svgNode) return '';
  const attr = (name: string) => svgNode.attrs.find(item => item.name.toLowerCase() === name)?.value;
  const wLen = parseSvgLength(attr('width'));
  const hLen = parseSvgLength(attr('height'));
  const vb = parseViewBox(attr('viewbox'));
  let baseW: SvgLength;
  let baseH: SvgLength;
  if (wLen && hLen) {
    baseW = wLen;
    baseH = hLen;
  } else if (wLen && vb) {
    baseW = wLen;
    baseH = { value: wLen.value * (vb.height / vb.width), unit: wLen.unit };
  } else if (hLen && vb) {
    baseH = hLen;
    baseW = { value: hLen.value * (vb.width / vb.height), unit: hLen.unit };
  } else if (vb) {
    baseW = { value: vb.width, unit: 'px' };
    baseH = { value: vb.height, unit: 'px' };
  } else {
    baseW = wLen ?? { value: 300, unit: 'px' };
    baseH = hLen ?? { value: 150, unit: 'px' };
  }
  if (!vb && baseW.unit === 'px' && baseH.unit === 'px') {
    svgNode.attrs.push({ name: 'viewBox', value: '0 0 ' + baseW.value + ' ' + baseH.value });
  }
  const format = (len: SvgLength) => Number((len.value * scale).toFixed(4)) + len.unit;
  return 'width:' + format(baseW) + '!important;height:' + format(baseH) + '!important';
}
export function secureDocument(source: string, scripts: boolean, svg = false, svgScale = 1, dark = false) {
  const page = parse(source, { scriptingEnabled: scripts });
  clean(page, scripts);
  const html = child(page, 'html')!, head = child(html, 'head')!, body = child(html, 'body')!;
  const clampedScale = Math.max(.1, Math.min(8, svgScale));
  const svgDimensions = svg ? svgScaledStyle(child(body, 'svg'), clampedScale) : '';
  const trusted = parse('<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    contentPolicy(scripts) + '"><meta name="referrer" content="no-referrer">' + (svg ?
      '<style>html,body{margin:0;min-height:100%;background:transparent}body{display:flex;min-height:100vh;overflow:auto}' +
      'body>svg{display:block;margin:auto;max-width:none;max-height:none;flex:none;' + svgDimensions + '}</style>'
      : dark ? '<style>html{background:#ffffff;color:#171923}</style>' : ''));
  head.childNodes.unshift(...child(child(trusted, 'html')!, 'head')!.childNodes);
  return serialize(page);
}

export function svgSize(text: string) {
  const page = parse(text, { scriptingEnabled: false });
  const body = child(child(page, 'html')!, 'body')!;
  const svg = child(body, 'svg');
  if (!svg) return 'Sin elemento SVG';
  const attr = (name: string) => svg.attrs.find(item => item.name.toLowerCase() === name)?.value;
  const w = attr('width'), h = attr('height');
  const box = attr('viewbox')?.trim().split(/[\s,]+/);
  if (w && h) return w + ' × ' + h;
  if (box?.length === 4) return (w ?? box[2]) + ' × ' + (h ?? box[3]) + ' · viewBox';
  return (w ?? '300') + ' × ' + (h ?? '150') + ' · tamaño intrínseco';
}
