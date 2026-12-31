import { tintColor } from './theme.ts';
export interface XmlNode {
  name: string;
  local: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : whole;
    }
    return entities[code.toLowerCase()] ?? whole;
  });
}

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', local: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) { stack[stack.length - 1].text += decodeXml(xml.slice(i)); break; }
    if (lt > i) stack[stack.length - 1].text += decodeXml(xml.slice(i, lt));
    if (xml.startsWith('<!--', lt)) { const end = xml.indexOf('-->', lt + 4); i = end < 0 ? xml.length : end + 3; continue; }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      stack[stack.length - 1].text += end < 0 ? xml.slice(lt + 9) : xml.slice(lt + 9, end);
      i = end < 0 ? xml.length : end + 3;
      continue;
    }
    if (xml.startsWith('<?', lt)) { const end = xml.indexOf('?>', lt + 2); i = end < 0 ? xml.length : end + 2; continue; }
    if (xml.startsWith('<!', lt)) { const end = xml.indexOf('>', lt + 2); i = end < 0 ? xml.length : end + 1; continue; }
    if (xml[lt + 1] === '/') {
      const end = xml.indexOf('>', lt + 2);
      const name = xml.slice(lt + 2, end < 0 ? xml.length : end).trim();
      i = end < 0 ? xml.length : end + 1;
      for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === name) { stack.length = k; break; }
      continue;
    }
    let j = lt + 1, quote = '';
    for (; j < xml.length; j++) {
      const ch = xml[j];
      if (quote) { if (ch === quote) quote = ''; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '>') break;
    }
    let tag = xml.slice(lt + 1, j);
    i = j + 1;
    let selfClose = false;
    if (tag.endsWith('/')) { selfClose = true; tag = tag.slice(0, -1); }
    const nameMatch = /^([^\s/>]+)/.exec(tag);
    if (!nameMatch) continue;
    const name = nameMatch[1];
    const node: XmlNode = {
      name, local: name.includes(':') ? name.slice(name.indexOf(':') + 1) : name,
      attrs: {}, children: [], text: '',
    };
    const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let match: RegExpExecArray | null;
    while ((match = attrRe.exec(tag))) node.attrs[match[1]] = decodeXml(match[2] ?? match[3] ?? '');
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

export function childLocal(node: XmlNode | undefined, local: string): XmlNode | undefined {
  return node?.children.find(child => child.local === local);
}

export function childrenLocal(node: XmlNode | undefined, local: string): XmlNode[] {
  return node ? node.children.filter(child => child.local === local) : [];
}

export function findLocal(node: XmlNode, local: string): XmlNode | undefined {
  if (node.local === local) return node;
  for (const child of node.children) {
    const found = findLocal(child, local);
    if (found) return found;
  }
  return undefined;
}

export const DEFAULT_THEME = ['FFFFFF', '000000', 'EEECE1', '1F497D', '4F81BD', 'C0504D', '9BBB59', '8064A2', '4BACC6', 'F79646', '0000FF', '800080'];
export const INDEXED_COLORS = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '800000', '008000', '000080', '808000', '800080', '008080',
  'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF', '000080', 'FF00FF', 'FFFF00', '00FFFF',
  '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99', '3366FF', '33CCCC',
  '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];

export interface DxfFont {
  color?: string;
  negrita?: boolean;
  cursiva?: boolean;
  subrayado?: boolean;
  tachado?: boolean;
}

export interface DxfBorderSide {
  color: string;
  estilo: string;
  ancho: number;
}

export interface DxfBorder {
  arriba?: DxfBorderSide;
  abajo?: DxfBorderSide;
  izquierda?: DxfBorderSide;
  derecha?: DxfBorderSide;
  interiorV?: DxfBorderSide;
  interiorH?: DxfBorderSide;
}

export interface DxfStyle {
  fuente?: DxfFont;
  relleno?: string;
  borde?: DxfBorder;
}

export function resolveColor(
  value: { argb?: string; rgb?: string; theme?: number; tint?: number; indexed?: number } | undefined,
  theme: string[] = DEFAULT_THEME, indexed: string[] = INDEXED_COLORS,
): string | undefined {
  if (!value) return undefined;
  const raw = value.argb?.replace(/^#/, '').slice(-6) ?? value.rgb?.replace(/^#/, '').slice(-6) ??
    (value.theme !== undefined ? theme[value.theme] : undefined) ??
    (value.indexed !== undefined ? indexed[value.indexed] : undefined);
  if (!raw || !/^[0-9a-f]{6}$/i.test(raw)) return undefined;
  const tint = value.tint ?? 0;
  if (!tint) return '#' + raw.toLowerCase();
  return tintColor('#' + raw, tint).toLowerCase();
}

export function colorFromNode(node: XmlNode | undefined, theme: string[] = DEFAULT_THEME, indexed: string[] = INDEXED_COLORS): string | undefined {
  if (!node) return undefined;
  const themeAttr = node.attrs.theme, indexedAttr = node.attrs.indexed, tintAttr = node.attrs.tint;
  return resolveColor({
    rgb: node.attrs.rgb, theme: themeAttr !== undefined ? Number(themeAttr) : undefined,
    indexed: indexedAttr !== undefined ? Number(indexedAttr) : undefined,
    tint: tintAttr !== undefined ? Number(tintAttr) : undefined,
  }, theme, indexed);
}

export function themeFromXml(xml: string | undefined): string[] {
  if (!xml) return DEFAULT_THEME.slice();
  try {
    const node = findLocal(parseXml(xml), 'clrScheme');
    if (!node) return DEFAULT_THEME.slice();
    return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
      .map((name, i) => {
        const entry = childLocal(node, name)?.children[0];
        return (entry?.attrs.lastClr ?? entry?.attrs.val ?? DEFAULT_THEME[i]).slice(-6).toLowerCase();
      });
  } catch { return DEFAULT_THEME.slice(); }
}

const flagOn = (node: XmlNode) => !node.attrs.val || !/^(0|false|off)$/i.test(node.attrs.val);

function borderSideFromNode(node: XmlNode | undefined, theme: string[], indexed: string[]): DxfBorderSide | undefined {
  if (!node?.attrs.style || node.attrs.style === 'none') return undefined;
  const estilo = node.attrs.style;
  return {
    color: colorFromNode(childLocal(node, 'color'), theme, indexed) ?? '#000000',
    estilo,
    ancho: /double|thick/i.test(estilo) ? 3 : /medium/i.test(estilo) ? 2 : 1,
  };
}

export function dxfFromNode(node: XmlNode, theme: string[], indexed: string[]): DxfStyle {
  const style: DxfStyle = {};
  for (const section of node.children) {
    if (section.local === 'font') {
      const font: DxfFont = {};
      for (const item of section.children) {
        if (item.local === 'b' && flagOn(item)) font.negrita = true;
        else if (item.local === 'i' && flagOn(item)) font.cursiva = true;
        else if (item.local === 'u' && flagOn(item)) font.subrayado = true;
        else if (item.local === 'strike' && flagOn(item)) font.tachado = true;
        else if (item.local === 'color') font.color = colorFromNode(item, theme, indexed);
      }
      style.fuente = font;
    } else if (section.local === 'fill') {
      const pattern = findLocal(section, 'patternFill');
      const gradient = findLocal(section, 'gradientFill');
      const color = colorFromNode(pattern ? childLocal(pattern, 'bgColor') ?? childLocal(pattern, 'fgColor') : undefined, theme, indexed) ??
        colorFromNode(gradient ? findLocal(gradient, 'stop')?.children.find(child => child.local === 'color') : undefined, theme, indexed);
      if (color) style.relleno = color;
    } else if (section.local === 'border') {
      const border: DxfBorder = {
        izquierda: borderSideFromNode(childLocal(section, 'left'), theme, indexed),
        derecha: borderSideFromNode(childLocal(section, 'right'), theme, indexed),
        arriba: borderSideFromNode(childLocal(section, 'top'), theme, indexed),
        abajo: borderSideFromNode(childLocal(section, 'bottom'), theme, indexed),
        interiorV: borderSideFromNode(childLocal(section, 'vertical'), theme, indexed),
        interiorH: borderSideFromNode(childLocal(section, 'horizontal'), theme, indexed),
      };
      style.borde = border;
    }
  }
  return style;
}

export function mixHex(a: string, b: string, t: number): string {
  const ratio = Math.max(0, Math.min(1, t));
  const channel = (color: string, pos: number) => parseInt(color.slice(pos, pos + 2), 16);
  return '#' + [1, 3, 5].map(pos => {
    const value = Math.round(channel(a, pos) + (channel(b, pos) - channel(a, pos)) * ratio);
    return Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0');
  }).join('');
}
