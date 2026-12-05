export type Encoding = 'UTF-8' | 'UTF-16 LE' | 'UTF-16 BE' | 'Windows-1252';
export type Eol = 'LF' | 'CRLF' | 'CR';
export interface TextFormat { encoding: Encoding; bom: boolean; eol: Eol }

const cp1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ';
const westernChar = (byte: number) => byte >= 128 && byte < 160 ? cp1252[byte - 128] : String.fromCharCode(byte);
const westernBytes = new Map(Array.from({ length: 256 }, (_, i) => [westernChar(i), i]));
const eols = { LF: '\n', CRLF: '\r\n', CR: '\r' };
const decoder = { 'UTF-8': 'utf-8', 'UTF-16 LE': 'utf-16le', 'UTF-16 BE': 'utf-16be' };

function likelyUtf16(bytes: Uint8Array) {
  if (bytes.length < 4 || bytes.length % 2) return;
  const pairs = Math.min(2048, bytes.length / 2);
  let odd = 0, even = 0;
  for (let i = 0; i < pairs; i++) {
    if (bytes[i * 2] === 0) even++;
    if (bytes[i * 2 + 1] === 0) odd++;
  }
  if (odd / pairs > 0.30 && even / pairs < 0.08) return 'UTF-16 LE';
  if (even / pairs > 0.30 && odd / pairs < 0.08) return 'UTF-16 BE';
}

function lineEnding(text: string): Eol {
  const count: Record<Eol, number> = { LF: 0, CRLF: 0, CR: 0 };
  let first: Eol | undefined;
  for (const [part] of text.matchAll(/\r\n|\n|\r/g)) {
    const key = part === '\r\n' ? 'CRLF' : part === '\n' ? 'LF' : 'CR';
    first ??= key;
    count[key]++;
  }
  if (!first) return 'LF';
  return (Object.keys(count) as Eol[]).reduce((a, b) => count[b] > count[a] ? b : a, first);
}

export function readText(bytes: Uint8Array): { text: string; format: TextFormat } {
  let coding: Encoding = 'UTF-8', bom = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) bom = 3;
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) { coding = 'UTF-16 LE'; bom = 2; }
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) { coding = 'UTF-16 BE'; bom = 2; }
  else coding = likelyUtf16(bytes) ?? coding;
  let text: string;
  try {
    text = new TextDecoder(decoder[coding], { fatal: true, ignoreBOM: true }).decode(bytes.subarray(bom));
  } catch {
    if (bom) throw new Error('El archivo contiene bytes inválidos para la codificación marcada en su BOM.');
    coding = 'Windows-1252';
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += 32_768) parts.push(Array.from(bytes.subarray(i, i + 32_768), westernChar).join(''));
    text = parts.join('');
  }
  const format: TextFormat = { encoding: coding, bom: !!bom, eol: lineEnding(text) };
  return { text: text.replace(/\r\n|\r/g, '\n'), format };
}

export function writeText(text: string, format: TextFormat): Uint8Array {
  text = text.replaceAll('\n', eols[format.eol]);
  if (format.encoding === 'UTF-8') return new TextEncoder().encode((format.bom ? '\uFEFF' : '') + text);
  if (format.encoding === 'Windows-1252') {
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
      const value = westernBytes.get(text[i]);
      if (value === undefined) throw new Error('El texto contiene caracteres que Windows-1252 no puede guardar. Elige UTF-8 en Codificación.');
      bytes[i] = value;
    }
    return bytes;
  }
  const prefix = format.bom ? '\uFEFF' : '';
  const withBom = prefix + text;
  const bytes = new Uint8Array(2 * withBom.length);
  const buffer = new DataView(bytes.buffer);
  for (let i = 0; i < withBom.length; i++) buffer.setUint16(2 * i, withBom.charCodeAt(i), format.encoding === 'UTF-16 LE');
  return bytes;
}
