import { appendRun, paragraph, type Block, type Paragraph, type RunFormat, type Table, type RowFormat, type Borders, type Edge, type Border, type CellFormat } from './legacy-model';

const ignored = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'objdata', 'nonshppict',
  'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf',
  'filetbl', 'listtable', 'listoverridetable', 'listtext', 'pntext', 'pn', 'latentstyles',
  'xmlnstbl', 'datastore', 'themedata', 'colorschememapping', 'fldinst', 'generator',
  'annotation', 'footnote', 'shp', 'shppict',
]);
const symbols: Record<string, string> = {
  emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”',
  emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', '~': '\u00a0', '-': '\u00ad', '_': '‑',
};
const encodings: Record<number, string> = {
  437: 'ibm437', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr',
  950: 'big5', 10000: 'macintosh', 65001: 'utf-8',
};
const decoders = new Map<number, TextDecoder>();
export function codePage(number: number) {
  let decoder = decoders.get(number);
  if (!decoder) {
    try { decoder = new TextDecoder(encodings[number] ?? 'windows-' + number); }
    catch { decoder = new TextDecoder('windows-1252'); }
    decoders.set(number, decoder);
  }
  return decoder;
}

export function asByteString(bytes: Uint8Array) {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return chunks.join('');
}

interface State {
  skip: boolean;
  cp: number;
  uc: number;
  format: RunFormat;
  align?: Paragraph['align'];
  heading?: number;
  list?: Paragraph['list'];
  level?: number;
  inTable: boolean;
}

export function parseRtf(source: string): Block[] {
  const blocks: Block[] = [];
  const stack: State[] = [];
  let s: State = { skip: false, cp: 1252, uc: 1, format: {}, inTable: false };
  let fallback = 0;
  let p = paragraph();
  let table: Table | undefined;
  let row: Block[][] = [];
  let cell: Block[] = [];
  let inRow = false;
  let queued: number[] = [];
  const colorTable = /\{\\colortbl\b([^}]*)\}/i.exec(source)?.[1];
  const colors = colorTable?.split(';').map(entry => {
    const rgb = ['red','green','blue'].map(channel => new RegExp('\\\\' + channel + '(\\d+)','i').exec(entry)?.[1]);
    return rgb.some(value => value !== undefined) ? rgb.map(value => Math.min(255,Number(value)||0).toString(16).padStart(2,'0')).join('') : undefined;
  });
  let format: RowFormat = {};
  let currentCell: CellFormat = {};
  let boundary = 0;
  let border: Border | undefined;

  function emit(text: string) {
    if (s.skip || !text) return;
    if (s.align) p.align = s.align;
    if (s.heading) p.heading = s.heading;
    if (s.list) { p.list = s.list; p.level = s.level; }
    appendRun(p.runs, text, s.format);
  }
  function byte(value: number) {
    if (s.skip) return;
    if (fallback) { fallback--; return; }
    queued.push(value);
  }
  function flush() {
    if (!queued.length) return;
    emit(codePage(s.cp).decode(Uint8Array.from(queued)));
    queued = [];
  }
  function finishParagraph(target: Block[]) {
    flush();
    if (s.align) p.align = s.align;
    if (s.heading) p.heading = s.heading;
    if (s.list) { p.list = s.list; p.level = s.level; }
    target.push(p);
    p = paragraph();
  }
  function finishCell() {
    if (p.runs.length || !cell.length) finishParagraph(cell);
    row.push(cell);
    cell = [];
  }
  function finishRow() {
    if (p.runs.length || cell.length) finishCell();
    if (row.length) {
      table ??= { kind: 'table', rows: [], formats: [] };
      table.rows.push(row);
      table.formats!.push(format);
      format = {};
      currentCell = {};
      boundary = 0;
      border = undefined;
      row = [];
    }
    inRow = false;
    s.inTable = false;
  }
  function finishTable() {
    if (table) blocks.push(table);
    table = undefined;
  }

  for (let i = 0; i < source.length;) {
    const char = source[i++];
    if (char === '{') {
      flush();
      stack.push(s);
      s = { ...s, format: { ...s.format } };
      continue;
    }
    if (char === '}') {
      flush();
      const parent = stack.pop();
      if (!parent) throw new Error('El RTF contiene grupos sin pareja.');
      s = parent;
      fallback = 0;
      continue;
    }
    if (char === '\r' || char === '\n') continue;
    if (char !== '\\') {
      const value = char.charCodeAt(0);
      if (value <= 255) byte(value);
      else if (fallback) fallback--;
      else { flush(); emit(char); }
      continue;
    }

    const next = source[i++];
    if (!next) break;
    if (next === "'") {
      const hex = source.slice(i, i + 2);
      if (!/^[\da-f]{2}$/i.test(hex)) throw new Error('El RTF contiene una secuencia hexadecimal inválida.');
      byte(Number.parseInt(hex, 16));
      i += 2;
      continue;
    }
    if (next === '\\' || next === '{' || next === '}') {
      byte(next.charCodeAt(0));
      continue;
    }
    if (!/[a-z]/i.test(next)) {
      flush();
      if (next === '*') s.skip = true;
      else if (fallback) fallback--;
      else emit(symbols[next] ?? '');
      continue;
    }

    const start = i - 1;
    while (i < source.length && /[a-z]/i.test(source[i])) i++;
    const name = source.slice(start, i).toLowerCase();
    const numberAt = i;
    if (source[i] === '-' && /\d/.test(source[i + 1] ?? '')) i++;
    while (i < source.length && /\d/.test(source[i])) i++;
    const value = i > numberAt ? Number(source.slice(numberAt, i)) : undefined;
    if (source[i] === ' ') i++;
    flush();
    if (name === 'bin' && value !== undefined) {
      if (value < 0 || !Number.isSafeInteger(value) || i + value > source.length) throw new Error('El RTF contiene datos binarios incompletos.');
      i += value;
      if (fallback) fallback--;
      continue;
    }
    if (ignored.has(name)) s.skip = true;
    if (s.skip) continue;
    if (fallback) {
      if (name !== 'u') { fallback--; continue; }
      fallback = 0;
    }
    const side = /^(cl|tr)brdr(t|l|b|r|h|v)$/.exec(name);
    if (side) {
      const field = ({ t:'top', l:'left', b:'bottom', r:'right', h:'insideH', v:'insideV' } as Record<string,Edge>)[side[2]];
      const target: Borders = side[1] === 'cl' ? (currentCell.borders ??= {}) : (format.borders ??= {});
      border = target[field] = { style:'none' };
      continue;
    }
    if (border && name.startsWith('brdr')) {
      const style = ({ brdrs:'single',brdrth:'thick',brdrdb:'double',brdrdot:'dotted',
        brdrdash:'dashed',brdrnil:'none',brdrnone:'none',brdrhair:'single' } as Record<string,string>)[name];
      if (style) border.style=style;
      if (name==='brdrw'&&value!==undefined) border.size=Math.max(2,Math.min(96,Math.round(value/2.5)));
      if (name==='brdrcf'&&value!==undefined) border.color=colors?.[value];
      continue;
    }
    if (!name.startsWith('brdr')) border=undefined;
    switch (name) {
      case 'ansi': s.cp = 1252; break;
      case 'mac': s.cp = 10000; break;
      case 'pc': s.cp = 437; break;
      case 'ansicpg': if (value && value > 0) s.cp = value; break;
      case 'uc': if (value !== undefined) fallback = 0, s.uc = Math.max(0, Math.min(255, value)); break;
      case 'u':
        if (value !== undefined) { emit(String.fromCharCode(value & 0xffff)); fallback = s.uc; }
        break;
      case 'plain': s.format = {}; break;
      case 'b': s.format.bold = value !== 0; break;
      case 'i': s.format.italic = value !== 0; break;
      case 'ul': s.format.underline = value !== 0; break;
      case 'ulnone': s.format.underline = false; break;
      case 'strike': case 'striked': s.format.strike = value !== 0; break;
      case 'fs': if (value && value > 0) s.format.size = value; break;
      case 'cf': s.format.color = value === undefined ? undefined : colors?.[value]; break;
      case 'clcbpat': if (value !== undefined) currentCell.shading = colors?.[value]; break;
      case 'trleft': if (value !== undefined) format.indent = boundary = value; break;
      case 'cellx':
        if (value !== undefined && value > boundary) {
          (format.widths ??= []).push(value - boundary);
          (format.cells ??= []).push(currentCell);
          currentCell = {};
          boundary = value;
        }
        break;
      case 'ql': s.align = p.align = 'left'; break;
      case 'qc': s.align = p.align = 'center'; break;
      case 'qr': s.align = p.align = 'right'; break;
      case 'qj': s.align = p.align = 'both'; break;
      case 'outlinelevel':
        s.heading = p.heading = value !== undefined && value >= 0 && value <= 8 ? value + 1 : undefined;
        break;
      case 'ls': s.list = p.list = value ? 'bullet' : undefined; break;
      case 'ilvl': s.level = p.level = value; break;
      case 'pard':
        s.align = s.heading = s.list = s.level = undefined;
        s.inTable = false;
        break;
      case 'line': emit('\n'); break;
      case 'tab': emit('\t'); break;
      case 'page':
        if (!inRow && !s.inTable) finishTable();
        emit('\x0c');
        break;
      case 'par':
        if (inRow || s.inTable) finishParagraph(cell);
        else { finishTable(); finishParagraph(blocks); }
        break;
      case 'trowd':
        if (!inRow && p.runs.length) { finishTable(); finishParagraph(blocks); }
        else if (inRow && row.length) finishRow();
        inRow = true;
        break;
      case 'intbl': s.inTable = value !== 0; break;
      case 'cell': case 'nestcell': finishCell(); break;
      case 'row': case 'nestrow': finishRow(); break;
      default: emit(symbols[name] ?? '');
    }
  }
  flush();
  if (stack.length) throw new Error('El RTF contiene un grupo sin cerrar.');
  if (inRow || row.length || cell.length) finishRow();
  finishTable();
  if (p.runs.length || !blocks.length) finishParagraph(blocks);
  return blocks;
}

