import * as CFB from 'cfb';
import { appendRun, bulletGlyph, paragraph, safeLink, type Block, type ListLevel, type Picture, type RowFormat, type Table, type WordLayout } from './legacy-model';
import { charProps, fontsFrom, paragraphProps, sprms, styleSheet, type Character, type ParagraphProps } from './doc-properties';
import { pictures } from './doc-pictures';

const ansi = new TextDecoder('windows-1252');
function utf16Units(bytes: Uint8Array) {
  const view = dataView(bytes);
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length;) {
    const end = Math.min(offset + 16384, bytes.length);
    const units: number[] = [];
    for (; offset < end; offset += 2) units.push(view.getUint16(offset, true));
    chunks.push(String.fromCharCode(...units));
  }
  return chunks.join('');
}
const broken = () => new Error('El archivo .doc está dañado o tiene una estructura Word binaria no válida.');
const password = () => new Error('Este archivo .doc está protegido con contraseña y no se puede abrir');
const dataView = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
interface Piece { start: number; end: number; fc: number; stride: 1 | 2; text: string }
interface DiskRange<T> { start: number; end: number; props: T }

function readPieces(word: Uint8Array, clx: Uint8Array, mainLength: number): Piece[] {
  const view = dataView(clx);
  let offset = 0;
  // A Clx may begin with any number of Prc records before the Pcdt containing PlcPcd.
  while (clx[offset] === 1) {
    if (offset + 3 > clx.length) throw broken();
    offset += 3 + view.getUint16(offset + 1, true);
  }
  if (clx[offset] !== 2 || offset + 5 > clx.length) throw broken();
  const length = view.getUint32(offset + 1, true);
  const base = offset + 5;
  if (length < 4 || (length - 4) % 12 || base + length > clx.length) throw broken();
  const count = (length - 4) / 12;
  const descriptor = base + (count + 1) * 4;
  const pieces: Piece[] = [];
  if (view.getUint32(base, true) !== 0 || view.getUint32(base + count * 4, true) < mainLength) throw broken();
  for (let i = 0; i < count; i++) {
    const start = view.getUint32(base + i * 4, true);
    const next = view.getUint32(base + (i + 1) * 4, true);
    if (next < start) throw broken();
    if (start >= mainLength) break;
    const end = Math.min(next, mainLength);
    const raw = view.getUint32(descriptor + i * 8 + 2, true);
    const compressed = (raw & 0x40000000) !== 0;
    const fc = compressed ? (raw & 0x3fffffff) >>> 1 : raw;
    const stride = compressed ? 1 : 2;
    const bytes = (end - start) * stride;
    if (fc + bytes > word.length) throw broken();
    if (bytes) {
      const encoded = word.subarray(fc, fc + bytes);
      pieces.push({ start, end, fc, stride, text: compressed ? ansi.decode(encoded) : utf16Units(encoded) });
    }
  }
  return pieces;
}

function fkp<T>(word: Uint8Array, bte: Uint8Array, paragraphs: boolean,
  decode: (bytes: Uint8Array) => T): DiskRange<T>[] {
  if (bte.length < 4 || (bte.length - 4) % 8) return [];
  const table = dataView(bte);
  const pages = (bte.length - 4) / 8;
  const list: DiskRange<T>[] = [];
  for (let page = 0; page < pages; page++) {
    const pn = table.getUint32((pages + 1) * 4 + page * 4, true) & 0x3fffff;
    const at = pn * 512;
    if (at + 512 > word.length) continue;
    const bytes = word.subarray(at, at + 512);
    const view = dataView(bytes);
    const count = bytes[511];
    const base = (count + 1) * 4;
    const stride = paragraphs ? 13 : 1;
    if (base + count * stride > 511) continue;
    for (let i = 0; i < count; i++) {
      const start = view.getUint32(i * 4, true);
      const end = view.getUint32((i + 1) * 4, true);
      const offset = bytes[base + i * stride] * 2;
      if (!offset || offset < base + count * stride || offset >= 511 || start >= end) continue;
      const size = bytes[offset];
      const data = offset + (paragraphs && !size ? 2 : 1);
      const length = paragraphs ? (size ? 2 * size - 1 : 2 * bytes[offset + 1]) : size;
      if (data + length <= 511 && length) list.push({ start, end, props: decode(bytes.subarray(data, data + length)) });
    }
  }
  return list.sort((a, b) => a.start - b.start);
}

function at<T>(ranges: DiskRange<T>[], position: number) {
  let lo = 0, hi = ranges.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ranges[mid].start <= position) lo = mid + 1;
    else hi = mid;
  }
  const candidate = ranges[lo - 1];
  return candidate && position < candidate.end ? candidate : undefined;
}

function clip(pieces: Piece[], start: number, end: number) {
  return pieces.filter(piece => piece.end > start && piece.start < end).map(piece => {
    const from = Math.max(start,piece.start);
    const to = Math.min(end,piece.end);
    return { ...piece, start: from, end: to, fc: piece.fc + (from-piece.start)*piece.stride,
      text: piece.text.slice(from-piece.start,to-piece.start) };
  });
}
export function listKinds(lists:Uint8Array, overrides:Uint8Array){
  const kinds=new Map<number,ListLevel[]>();
  const result=new Map<number,ListLevel[]>();
  const formats:Record<number,string>={0:'decimal',1:'upperRoman',2:'lowerRoman',3:'upperLetter',4:'lowerLetter',22:'decimalZero',23:'bullet',255:'none'};
  if(lists.length<2||overrides.length<4) return result;
  const defs=dataView(lists), ids=dataView(overrides);
  const count=defs.getUint16(0,true);
  let p=2+28*count;
  if(p>lists.length)return result;
  for(let i=0;i<count && p+30<=lists.length;i++){
    const at=2+28*i, id=defs.getUint32(at,true), levels=(lists[at+26]&1)?1:9;
    const values:ListLevel[]=[];
    for(let level=0;level<levels&&p+30<=lists.length;level++){
      const propsEnd=p+28+lists[p+25];
      const chars=propsEnd+lists[p+24];
      if(chars+2>lists.length){p=lists.length;break;}
      const end=chars+2+defs.getUint16(chars,true)*2;
      if(end>lists.length){p=lists.length;break;}
      const format=formats[lists[p+4]]??'decimal';
      const text=utf16Units(lists.subarray(chars+2,end));
      const label=format==='bullet' ? bulletGlyph(text) :
        text.replace(/[\u0000-\u0008]/gu,code=>'%'+(code.charCodeAt(0)+1))||'%'+(level+1)+'.';
      const indent=paragraphProps(lists.subarray(p+28,propsEnd),new Uint8Array()).indent;
      values.push({format,label,start: Math.max(0,defs.getInt32(p,true)),left:indent?.left,first:indent?.first});
      p=end;
    }
    kinds.set(id,values);
  }
  for(let i=0;i<ids.getUint32(0,true) && 4+16*(i+1)<=overrides.length;i++){
    const levels=kinds.get(ids.getUint32(4+16*i,true));
    if(levels)result.set(i+1,levels);
  }
  return result;
}

function structure(pieces: Piece[], chars: DiskRange<Uint8Array>[], paras: DiskRange<ParagraphProps>[],
  styles: ReturnType<typeof styleSheet>, fonts: string[], inline: (offset:number)=>Picture|undefined,
  anchors:Map<number,Picture>, lists:Map<number,ListLevel[]>, storyStart = 0) {
  const blocks: Block[] = [];
  const fields: { instruction: string; visible: boolean; href?: string }[] = [];
  const boundaries: { cp:number; props:ParagraphProps }[]=[];
  for(const piece of pieces) for(const match of piece.text.matchAll(/[\r\x07\x0c]/g)){
    const index=match.index!;
    boundaries.push({ cp:piece.start+index, props:at(paras,piece.fc+index*piece.stride)?.props ?? {} });
  }
  type TableState={table:Table; cells:Block[][]; cell:Block[]};
  const tables:TableState[]=[];
  let p = paragraph();
  let boundary = 0;
  let previousMark = '';
  let buffered = '';
  let currentFormat: Character | undefined;
  let previousRange: DiskRange<Uint8Array>|undefined;
  let priorProps: ParagraphProps|undefined;
  let hyperlink: string | undefined;
  let props:ParagraphProps={};

  function flush() {
    if (buffered) appendRun(p.runs, buffered, { ...currentFormat, href: hyperlink });
    buffered = '';
  }
  function finishParagraph(target: Block[]) {
    flush();
    const { heading,align,level,indent,spacing,borders,shading,listId,tabs,pageBreakBefore }=props;
    const definition=props.list && lists.get(listId??0)?.[level??0];
    const list=definition ? definition.format==='bullet'?'bullet':'number' : props.list;
    const defaults=styles.get(0).paragraph.spacing;
    target.push({...p,heading,align,level,indent,borders,shading,list,tabs,pageBreakBefore,
      spacing:{before:0,after:0,...defaults,...spacing},
      numbering:definition && listId ? {id:listId,definition} : undefined});
    p = paragraph();
  }
  function finishCell(state:TableState) {
    finishParagraph(state.cell);
    state.cells.push(state.cell);
    state.cell = [];
  }
  function finishRow(state:TableState, format:RowFormat = {}) {
    if (!state.cells.length) return;
    state.table.rows.push(state.cells);
    state.table.formats!.push(format);
    state.cells = [];
  }
  function depthTo(depth:number) {
    while(tables.length>depth){
      const ended=tables.pop()!;
      if(ended.cell.length) { ended.cells.push(ended.cell); ended.cell=[]; }
      finishRow(ended);
      if(ended.table.rows.length)(tables.at(-1)?.cell??blocks).push(ended.table);
    }
    while(tables.length<depth) tables.push({table:{kind:'table',rows:[],formats:[]},cells:[],cell:[]});
    return tables.at(-1);
  }

  for (const piece of pieces) {
    let charRange: DiskRange<Uint8Array> | undefined;
    for (let i = 0; i < piece.text.length; i++) {
      const char = piece.text[i];
      const cp = piece.start+i;
      const fc = piece.fc + i * piece.stride;
      while(boundaries[boundary] && boundaries[boundary].cp<cp) boundary++;
      props=boundaries[boundary]?.props ?? at(paras,fc)?.props ?? {};
      if (char === '\x13') { fields.push({ instruction: '', visible: false }); continue; }
      if (char === '\x14' && fields.length) {
        const field = fields.at(-1)!;
        const match = /\bHYPERLINK\s+(?:"([^"]+)"|([^\s\\]+))/i.exec(field.instruction);
        field.href = safeLink(match?.[1] ?? match?.[2]);
        field.visible = true;
        continue;
      }
      if (char === '\x15') { fields.pop(); continue; }
      const hidden = fields.findLast(field => !field.visible);
      if (hidden) {
        if (hidden.instruction.length < 8192) hidden.instruction += char;
        continue;
      }
      if (!charRange || fc >= charRange.end) charRange = at(chars, fc);
      const href = fields.findLast(field => field.href)?.href;
      if (priorProps !== props || previousRange !== charRange || hyperlink !== href) {
        flush();
        priorProps=props;
        previousRange=charRange;
        currentFormat=charRange ? charProps(charRange.props,fonts,props.char??styles.get(0).char,styles) :
          props.char??styles.get(0).char;
        hyperlink = href;
      }
      if(char==='\x01'||char==='\x08'){
        flush();
        const pic=currentFormat?.special && currentFormat.pictureAt!==undefined ? inline(currentFormat.pictureAt) : undefined;
        const image=pic??(char==='\x08'?anchors.get(cp-storyStart):undefined);
        if(image)p.runs.push({text:'',image});
      } else if (char === '\x07' || char === '\r' || char==='\x0c') {
        flush();
        const isMark=char==='\x07'||props.innerCell||props.innerEnd;
        const depth=Math.min(16, props.depth || (isMark||props.inTable?1:0));
        const table=depthTo(depth);
        if(table&&isMark){
          if (props.rowEnd || props.innerEnd || (!props.inTable && previousMark === '\x07' && !p.runs.length)) {
            if(p.runs.length||table.cell.length||!table.cells.length)finishCell(table);
            finishRow(table,props.format);
          } else finishCell(table);
        } else {
          if(char==='\x0c')appendRun(p.runs,char,currentFormat);
          finishParagraph(table?.cell??blocks);
        }
      } else if (char === '\t' || char === '\x0b' || char >= ' ') buffered += char;
      else if (char === '\x1e') buffered += '‑';
      else if (char === '\x1f') buffered += '\u00ad';
      previousMark = char;
    }
  }
  flush();
  if(p.runs.length||(!blocks.length&&!tables.length))finishParagraph(tables.at(-1)?.cell??blocks);
  depthTo(0);
  return blocks;
}

export function parseBinaryWord(bytes: Uint8Array): { blocks: Block[]; layout: WordLayout } {
  let archive: CFB.CFB$Container;
  try { archive = CFB.read(bytes, { type: 'array' }); } catch { throw broken(); }
  const stream = (name: string) => {
    const entry = CFB.find(archive, '/' + name);
    return entry?.type === 2 ? Uint8Array.from(entry.content) : undefined;
  };
  if (stream('EncryptedPackage')) throw password();
  const word = stream('WordDocument');
  if (!word) throw new Error('El archivo OLE2 no contiene un documento Word.');
  if (word.length < 32) throw broken();
  const fib = dataView(word);
  if (fib.getUint16(0, true) !== 0xa5ec) throw broken();
  const flags = fib.getUint16(10, true);
  if (flags & 0x8100) throw password();
  if (fib.getUint16(2, true) < 0x00c1) throw new Error('Solo se admite el formato binario Word 97–2003.');
  const table = stream(flags & 0x0200 ? '1Table' : '0Table');
  if (!table || word.length < 34) throw broken();

  // MS-DOC Fib: counted FibRgW, FibRgLw and FibRgFcLcb blocks. Pair 33 indexes Clx.
  const cslwOffset = 34 + 2 * fib.getUint16(32, true);
  if (cslwOffset + 2 > word.length) throw broken();
  const cslw = fib.getUint16(cslwOffset, true);
  const lw = cslwOffset + 2;
  const pairCountOffset = lw + cslw * 4;
  if (cslw < 4 || pairCountOffset + 2 > word.length) throw broken();
  const ccpText = fib.getInt32(lw + 12, true);
  const count = fib.getUint16(pairCountOffset, true);
  const pairs = pairCountOffset + 2;
  if (ccpText < 0 || count < 34 || pairs + count * 8 > word.length) throw broken();


  function section(index: number, required = false, tail = false) {
    if (index >= count) return new Uint8Array();
    const start = fib.getUint32(pairs + index * 8, true);
    const size = fib.getUint32(pairs + index * 8 + 4, true);
    if (!size || start + size > table!.length) {
      if (required) throw broken();
      return new Uint8Array();
    }
    return table!.subarray(start, tail ? undefined : start + size);
  }
  const ccpFtn = cslw >= 5 ? Math.max(0, fib.getInt32(lw+16,true)) : 0;
  const ccpHdd = cslw >= 6 ? Math.max(0, fib.getInt32(lw+20,true)) : 0;
  const headerStart = ccpText + ccpFtn;
  const data = stream('Data') ?? new Uint8Array();
  const fonts = fontsFrom(section(15));
  const styles = styleSheet(section(1),fonts,data);
  const chars = fkp(word,section(12),false,value=>value);
  const paras = fkp(word,section(13),true,value=>{
    if(value.length<2)return {};
    const style=styles.get(dataView(value).getUint16(0,true));
    return paragraphProps(value.subarray(2),data,{...style.paragraph,char:style.char},0,styles);
  });
  const pics=pictures(data,word,section(50));
  const listData=listKinds(section(73,false,true),section(74));
  const pieces = ccpText || ccpHdd ? readPieces(word, section(33, true), ccpHdd ? headerStart+ccpHdd : ccpText) : [];
  const blocks=structure(clip(pieces,0,ccpText),chars,paras,styles,fonts,pics.inline,pics.anchored(section(40)),listData);
  const layout:WordLayout={defaults:{paragraph:styles.get(0).paragraph.spacing,char:styles.get(0).char}};
  if(ccpHdd){
    const headers=section(11);
    const hv=dataView(headers);
    const anchors=pics.anchored(section(41));
    const find=(indices:number[])=>{
      for(const i of indices){
        if((i+2)*4>headers.length)continue;
        const from=hv.getUint32(i*4,true),to=hv.getUint32((i+1)*4,true);
        if(from>=to||to>ccpHdd)continue;
        const story=structure(clip(pieces,headerStart+from,headerStart+to),chars,paras,styles,fonts,pics.inline,anchors,listData,headerStart);
        if(story.some(block=>block.kind==='table'||block.runs.some(run=>run.image||run.text.trim())))return story;
      }
    };
    layout.header=find([7,6,10]);
    layout.footer=find([9,8,11]);
  }
  const sections=section(6);
  if(sections.length>=20&&(sections.length-4)%16===0){
    const offset=dataView(sections).getUint32(((sections.length-4)/16+1)*4+2,true);
    if(offset+2<=word.length){
      const size=fib.getUint16(offset,true);
      if(offset+2+size<=word.length){
        const page:NonNullable<WordLayout['page']>={};
        const names:Record<number,keyof typeof page>={
          0xb01f:'width',0xb020:'height',0xb021:'left',0xb022:'right',0x9023:'top',0x9024:'bottom',0xb017:'header',0xb018:'footer',
        };
        sprms(word.subarray(offset+2,offset+2+size),(id,a)=>{
          if(names[id])page[names[id]]=id===0x9023||id===0x9024?dataView(a).getInt16(0,true):dataView(a).getUint16(0,true);
        });
        layout.page=page;
      }
    }
  }
  return {blocks,layout};
}



