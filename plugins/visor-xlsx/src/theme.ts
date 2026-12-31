import type { Color, Worksheet } from 'exceljs';

export const defaultThemeColors = ['FFFFFF', '000000', 'EEECE1', '1F497D', '4F81BD', 'C0504D', '9BBB59', '8064A2', '4BACC6', 'F79646', '0000FF', '800080'];
export const indexedColors = ['000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF',
  '000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF','800000','008000','000080','808000','800080','008080',
  'C0C0C0','808080','9999FF','993366','FFFFCC','CCFFFF','660066','FF8080','0066CC','CCCCFF','000080','FF00FF','FFFF00','00FFFF',
  '800080','800000','008080','0000FF','00CCFF','CCFFFF','CCFFCC','FFFF99','99CCFF','FF99CC','CC99FF','FFCC99','3366FF','33CCCC',
  '99CC00','FFCC00','FF9900','FF6600','666699','969696','003366','339966','003300','333300','993300','993366','333399','333333'];

export interface ThemeInfo {
  colors: string[];
  majorFont?: string;
  minorFont?: string;
}
export interface NormalFont {
  name: string;
  size: number;
}

function parseHex(hex: string) {
  const raw = hex.replace('#', '');
  return [parseInt(raw.slice(0, 2), 16), parseInt(raw.slice(2, 4), 16), parseInt(raw.slice(4, 6), 16)] as const;
}
function toHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('').toUpperCase();
}
export function luminance(color: string) {
  return parseHex(color).reduce((sum, n, i) => {
    const value = n / 255;
    const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    return sum + linear * [0.2126, 0.7152, 0.0722][i]!;
  }, 0);
}
/**
 * Tinte de Excel: luminosidad en HLS con la aritmética entera de Windows (escala 0-240), que es
 * la que reproduce sus colores exactos; con decimales se desvían en una unidad.
 */
export function tintColor(color: string, tint: number) {
  if (!tint) return color.toUpperCase();
  const [r, g, b] = parseHex(color), M = 240, X = 255, int = Math.trunc;
  const high = Math.max(r, g, b), low = Math.min(r, g, b), delta = high - low, sum = high + low;
  let l = int((sum * M + X) / (2 * X)), s = 0, h = 0;
  if (delta) {
    s = l <= M / 2 ? int((delta * M + int(sum / 2)) / sum) : int((delta * M + int((2 * X - sum) / 2)) / (2 * X - sum));
    const part = (value: number) => int(((high - value) * (M / 6) + int(delta / 2)) / delta);
    h = r === high ? part(b) - part(g) : g === high ? M / 3 + part(r) - part(b) : 2 * M / 3 + part(g) - part(r);
    if (h < 0) h += M;
    if (h > M) h -= M;
  }
  l = int((tint < 0 ? l * (1 + tint) : l * (1 - tint) + M * tint) + 1e-9);
  if (!s) return toHex(l * X / M, l * X / M, l * X / M);
  const upper = l <= M / 2 ? int((l * (M + s) + M / 2) / M) : l + s - int((l * s + M / 2) / M), lower = 2 * l - upper;
  const channel = (n: number) => {
    if (n < 0) n += M;
    if (n > M) n -= M;
    const value = n < M / 6 ? lower + int(((upper - lower) * n + M / 12) / (M / 6)) : n < M / 2 ? upper
      : n < 2 * M / 3 ? lower + int(((upper - lower) * (2 * M / 3 - n) + M / 12) / (M / 6)) : lower;
    return int((value * X + M / 2) / M);
  };
  return toHex(channel(h + M / 3), channel(h), channel(h - M / 3));
}
export function colorHex(value: Partial<Color> | undefined, palette = defaultThemeColors): string | undefined {
  const descriptor = value as (Partial<Color> & { indexed?: number; tint?: number }) | undefined;
  if (!descriptor) return;
  let raw: string | undefined;
  if (descriptor.argb) raw = descriptor.argb.slice(-6);
  else if (descriptor.theme !== undefined) raw = palette[descriptor.theme];
  else if (descriptor.indexed !== undefined) raw = indexedColors[descriptor.indexed];
  if (!raw || !/^[0-9a-f]{6}$/i.test(raw)) return;
  const base = '#' + raw.toUpperCase();
  return tintColor(base, descriptor.tint ?? 0);
}
export function parseThemeXml(xml: string): ThemeInfo {
  const colors = [...defaultThemeColors];
  let majorFont: string | undefined, minorFont: string | undefined;
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const scheme = doc.getElementsByTagNameNS('*', 'clrScheme')[0];
    ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
      .forEach((name, i) => {
        const node = scheme?.getElementsByTagNameNS('*', name)[0]?.firstElementChild;
        const value = node?.getAttribute('lastClr') ?? node?.getAttribute('val') ?? '';
        if (/^[0-9a-f]{6}$/i.test(value)) colors[i] = value.toUpperCase();
      });
    const fonts = doc.getElementsByTagNameNS('*', 'fontScheme')[0];
    const latin = (tag: string) => fonts?.getElementsByTagNameNS('*', tag)[0]
      ?.getElementsByTagNameNS('*', 'latin')[0]?.getAttribute('typeface') || undefined;
    majorFont = latin('majorFont');
    minorFont = latin('minorFont');
  }
  return { colors, majorFont, minorFont };
}
export function workbookThemeInfo(model: unknown): ThemeInfo {
  const xml = Object.values((model ?? {}) as Record<string, unknown>).find(value => typeof value === 'string');
  if (typeof xml !== 'string') return { colors: [...defaultThemeColors] };
  return parseThemeXml(xml);
}
export function normalFont(theme: ThemeInfo, sheet: Worksheet): NormalFont {
  const name = theme.minorFont || 'Calibri';
  const rowHeight = sheet.properties?.defaultRowHeight;
  const size = rowHeight && rowHeight > 0 ? Math.round(rowHeight * 11 / 15 * 2) / 2 : 11;
  return { name, size: Math.max(6, Math.min(72, size || 11)) };
}
