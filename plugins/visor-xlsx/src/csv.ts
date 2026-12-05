export type Delimiter = ';' | ',' | '\t';
export interface CsvFormat { delimiter: Delimiter; encoding: 'utf-8' | 'windows-1252'; bom: boolean; newline: string }
const cp1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ';
const westernChar = (byte: number) => byte >= 128 && byte < 160 ? cp1252[byte - 128] : String.fromCharCode(byte);
const westernBytes = new Map(Array.from({ length: 256 }, (_, i) => [westernChar(i), i]));

export function parseDelimited(text: string, delimiter: Delimiter, maxRows = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, started = false;
  const pushField = () => { row.push(field); field = ''; started = false; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && !started) { quoted = true; started = true; }
    else if (ch === delimiter) pushField();
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      pushRow();
      if (rows.length === maxRows) return rows;
    } else { field += ch; started = true; }
  }
  if (started || row.length) pushRow();
  return rows;
}

export function readCsv(bytes: Uint8Array, extension: string): { rows: string[][]; format: CsvFormat } {
  const bom = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191;
  let encoding: CsvFormat['encoding'] = 'utf-8', text: string;
  try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch {
    encoding = 'windows-1252';
    text = Array.from(bytes, westernChar).join('');
  }
  const candidates: Delimiter[] = extension === 'tsv' ? ['\t', ';', ','] : [',', ';', '\t'];
  const score = (delimiter: Delimiter) => {
    const sample = parseDelimited(text, delimiter, 30).filter(row => row.some(Boolean));
    const frequencies = new Map<number, number>();
    for (const row of sample) frequencies.set(row.length, (frequencies.get(row.length) ?? 0) + 1);
    return Math.max(0, ...[...frequencies].filter(([width]) => width > 1)
      .map(([width, count]) => (count / sample.length) ** 2 * Math.log2(width)));
  };
  const delimiter = candidates.map(value => ({ value, score: score(value) }))
    .sort((a, b) => b.score - a.score)[0].value;
  return { rows: parseDelimited(text, delimiter), format: {
    delimiter, encoding, bom, newline: /\r\n|\n|\r/.exec(text)?.[0] ?? '\r\n',
  } };
}

export function serializeDelimited(rows: Iterable<Iterable<string>>, delimiter: Delimiter, newline = '\r\n'): string {
  return Array.from(rows, row => Array.from(row, value =>
    value === '' || value.includes(delimiter) || /["\r\n]/.test(value)
      ? '"' + value.replaceAll('"', '""') + '"' : value,
  ).join(delimiter)).join(newline);
}

export function encodeCsv(text: string, format: CsvFormat): Uint8Array {
  if (format.encoding === 'windows-1252') {
    const bytes = [...text].map(ch => westernBytes.get(ch));
    if (bytes.every(byte => byte !== undefined)) return Uint8Array.from(bytes as number[]);
    return new TextEncoder().encode('\uFEFF' + text);
  }
  return new TextEncoder().encode((format.bom ? '\uFEFF' : '') + text);
}
