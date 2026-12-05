import type { Border, Borders, CellFormat, Edge, Paragraph, RowFormat, RunFormat, TabStop } from './legacy-model';

export const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
export const palette = ['','000000','0000FF','00FFFF','00FF00','FF00FF','FF0000','FFFF00','FFFFFF',
  '000080','008080','008000','800080','800000','808000','808080','C0C0C0'];
const highlights = ['', 'black','blue','cyan','green','magenta','red','yellow','white','darkBlue','darkCyan',
  'darkGreen','darkMagenta','darkRed','darkYellow','darkGray','lightGray'];
const edges = ['top','left','bottom','right','insideH','insideV','tl2br','tr2bl'] as const;
const alignments = ['left','center','right','both'] as const;
const borderStyles: Record<number,string> = { 1:'single',2:'thick',3:'double',5:'single',6:'dotted',7:'dashed',
  8:'dotDash',9:'dotDotDash',10:'triple',11:'thinThickSmallGap',12:'thickThinSmallGap',13:'thinThickThinSmallGap',
  14:'thinThickMediumGap',15:'thickThinMediumGap',16:'thinThickThinMediumGap',17:'thinThickLargeGap',
  18:'thickThinLargeGap',19:'thinThickThinLargeGap',20:'wave',21:'doubleWave',22:'dashSmallGap',23:'dashDotStroked',
  24:'threeDEmboss',25:'threeDEngrave',26:'outset',27:'inset' };

export function sprms(bytes: Uint8Array, consume: (id: number, operand: Uint8Array) => void) {
  const data = view(bytes);
  const widths = [1,1,2,4,2,2,0,3];
  for (let pos = 0; pos + 2 <= bytes.length;) {
    const id = data.getUint16(pos, true);
    pos += 2;
    let size = widths[id >>> 13];
    if (!size) {
      if (pos >= bytes.length) break;
      if (id === 0xd608 || id === 0xd606) {
        if (pos + 2 > bytes.length) break;
        size = data.getUint16(pos, true) - 1;
        pos += 2;
      } else {
        size = bytes[pos++];
        if (id === 0xc615 && size === 255) {
          const removed = bytes[pos] ?? 0;
          size = 2 + 4 * removed + 3 * (bytes[pos + 1 + 4 * removed] ?? 0);
        }
      }
    }
    if (size < 0 || pos + size > bytes.length) break;
    consume(id, bytes.subarray(pos, pos + size));
    pos += size;
  }
}

export function fontsFrom(bytes: Uint8Array) {
  const result: string[] = [];
  if (bytes.length < 4) return result;
  const data = view(bytes);
  const extended = data.getUint16(0,true) === 0xffff;
  const start = extended ? 2 : 0;
  if (start + 4 > bytes.length) return result;
  const count = data.getUint16(start,true);
  const extra = data.getUint16(start + 2,true);
  for (let pos = start + 4; result.length < count && pos < bytes.length;) {
    const end = pos + bytes[pos] + 1;
    if (end > bytes.length) break;
    let name = '';
    for (let i = pos + 40; i + 1 < end; i += 2) {
      const code = data.getUint16(i,true);
      if (!code) break;
      name += String.fromCharCode(code);
    }
    result.push(name);
    pos = end + extra;
  }
  return result;
}

const rgb = (bytes: Uint8Array, start = 0) => bytes.length >= start + 4 && bytes[start+3] === 0 ?
  [...bytes.subarray(start,start+3)].map(c=>c.toString(16).padStart(2,'0')).join('').toUpperCase() : undefined;
function border(bytes: Uint8Array, modern: boolean): Border | undefined {
  if (bytes.length < (modern ? 8 : 4)) return;
  if (bytes.every(value => value === 255)) return;
  const type = bytes[modern ? 5 : 1];
  if (!type || type === 255) return { style: 'none' };
  return { style: borderStyles[type] ?? 'single', size: Math.max(2, Math.min(96, bytes[modern ? 4 : 0])),
    color: modern ? rgb(bytes) : palette[bytes[2]] || undefined };
}
function shading(bytes: Uint8Array, modern: boolean) {
  if (modern) return rgb(bytes, 4) ?? (bytes.length >= 10 && view(bytes).getUint16(8,true) === 1 ? rgb(bytes) : undefined);
  return bytes.length >= 2 ? palette[(view(bytes).getUint16(0,true) >>> 5) & 31] || undefined : undefined;
}

export interface Character extends RunFormat { special?: boolean; pictureAt?: number }
interface Styles { get(id: number): { paragraph: ParagraphProps; char: Character } }
export function charProps(bytes: Uint8Array, fonts: string[], base: Character = {}, styles?: Styles): Character {
  const out = { ...base };
  const toggles = new Map<number, 'bold'|'italic'|'strike'|'caps'|'smallCaps'>([
    [0x0835,'bold'],[0x0836,'italic'],[0x0837,'strike'],[0x083a,'smallCaps'],[0x083b,'caps'],
  ]);
  sprms(bytes,(id,a)=>{
    const data = view(a);
    const toggle = toggles.get(id);
    if (toggle && a[0] !== 128) out[toggle] = a[0] === 129 ? !out[toggle] : a[0] !== 0;
    switch (id) {
      case 0x4a30: Object.assign(out,styles?.get(data.getUint16(0,true)).char); break;
      case 0x2a3e: out.underline = a[0] !== 0; break;
      case 0x2a42: out.color = palette[a[0]] || undefined; break;
      case 0x6870: out.color = rgb(a); break;
      case 0x4a43: out.size = data.getUint16(0,true); break;
      case 0xca71: out.shade = shading(a,true); break;
      case 0x4866: out.shade = shading(a,false); break;
      case 0x2a0c: out.highlight = highlights[a[0]] || 'none'; break;
      case 0x4a4f: out.font = fonts[data.getUint16(0,true)] || out.font; break;
      case 0x4a51: out.fontAnsi = fonts[data.getUint16(0,true)] || out.fontAnsi; break;
      case 0x0855: out.special = a[0] !== 0; break;
      case 0x6a03: out.pictureAt = data.getUint32(0,true); break;
    }
  });
  return out;
}

export type ParagraphProps = Omit<Paragraph,'kind'|'runs'> & {
  inTable?: boolean; rowEnd?: boolean; depth?: number; innerCell?: boolean; innerEnd?: boolean;
  format?: RowFormat; char?: Character; listId?: number; styleId?: number;
};

export function paragraphProps(bytes: Uint8Array, dataStream: Uint8Array, base: ParagraphProps = {}, level = 0, styles?: Styles): ParagraphProps {
  const out: ParagraphProps = { ...base, indent: { ...base.indent }, spacing: { ...base.spacing }, borders: { ...base.borders } };
  const format: RowFormat = base.format ? structuredClone(base.format) : {};
  const cell = (i: number): CellFormat => (format.cells ??= [])[i] ??= {};
  sprms(bytes,(id,a)=>{
    const data = view(a);
    const first = a[0];
    switch (id) {
      case 0x2407: out.pageBreakBefore = first !== 0; break;
      case 0x245b: out.spacing!.beforeAuto = first !== 0; break;
      case 0x245c: out.spacing!.afterAuto = first !== 0; break;
      case 0x2403: case 0x2461: out.align = alignments[first]; break;
      case 0x845e: case 0x840f: out.indent!.left = data.getInt16(0,true); break;
      case 0x845d: case 0x840e: out.indent!.right = data.getInt16(0,true); break;
      case 0x8460: case 0x8411: out.indent!.first = data.getInt16(0,true); break;
      case 0xa413: out.spacing!.before = data.getUint16(0,true); break;
      case 0xa414: out.spacing!.after = data.getUint16(0,true); break;
      case 0x6412: {
        const height = data.getInt16(0,true);
        const multiple = data.getInt16(2,true);
        if (height) { out.spacing!.line = Math.abs(height); out.spacing!.rule = multiple ? 'auto' : height < 0 ? 'exact' : 'atLeast'; }
        break;
      }
      case 0xc60d: case 0xc615: out.tabs = changeTabs(a,out.tabs,id===0xc615); break;
      case 0x260a: out.level = first; break;
      case 0x460b: out.listId = data.getInt16(0,true); out.list = out.listId > 0 ? 'bullet' : undefined; break;
      case 0x2416: out.inTable = first !== 0; break;
      case 0x2417: out.rowEnd = first !== 0; break;
      case 0x6649: out.depth = data.getUint32(0,true); break;
      case 0x244b: out.innerCell = first !== 0; break;
      case 0x244c: out.innerEnd = first !== 0; break;
      case 0x2640: out.heading = first < 9 ? first + 1 : undefined; break;
      case 0x6424: case 0xc64e: out.borders!.top = border(a,id === 0xc64e); break;
      case 0x6425: case 0xc64f: out.borders!.left = border(a,id === 0xc64f); break;
      case 0x6426: case 0xc650: out.borders!.bottom = border(a,id === 0xc650); break;
      case 0x6427: case 0xc651: out.borders!.right = border(a,id === 0xc651); break;
      case 0x442d: case 0xc64d: out.shading = shading(a,id === 0xc64d); break;
      case 0x6646: case 0x646b: {
        const offset = data.getUint32(0,true);
        if (level > 4 || offset + 2 > dataStream.length) break;
        const size = view(dataStream).getUint16(offset,true);
        if (offset + 2 + size > dataStream.length) break;
        const nested = paragraphProps(dataStream.subarray(offset+2,offset+2+size),dataStream,{ ...out,format },level+1,styles);
        Object.assign(out,nested);
        Object.assign(format,nested.format);
        break;
      }
      case 0x563a: {
        const inherited=styles?.get(data.getUint16(0,true)).paragraph.format;
        if(inherited)Object.assign(format,{...structuredClone(inherited),...format});
        break;
      }
      case 0x9407: format.height = data.getInt16(0,true); break;
      case 0xd608: {
        if (!first || first > 63 || a.length < 3 + first*2) break;
        const centers = Array.from({length:first+1},(_,i)=>data.getInt16(1+i*2,true));
        format.indent = centers[0];
        format.widths = centers.slice(1).map((right,i)=>Math.max(1,right-centers[i]));
        const start = 1+2*centers.length;
        let leader = -1;
        for (let i=0;i<first && start+i*20+20<=a.length;i++) {
          const at = start+i*20;
          const flags = data.getUint16(at,true);
          const target = cell(i);
          if (flags & 1) leader=i;
          else if ((flags & 2) && leader>=0) { cell(leader).span=i-leader+1; target.skip=true; }
          else leader=-1;
          if (flags & 0x20) target.merge = flags & 0x40 ? 'restart' : 'continue';
          for (let k=0;k<4;k++) {
            const value=border(a.subarray(at+4+k*4,at+8+k*4),false);
            if (value) (target.borders ??= {})[edges[k]]=value;
          }
        }
        break;
      }
      case 0xd613: case 0xd605: {
        const width=id===0xd613?8:4;
        for(let i=0;i<6 && (i+1)*width<=a.length;i++) (format.borders??={})[edges[i]]=border(a.subarray(i*width,(i+1)*width),width===8);
        break;
      }
      case 0xd620: case 0xd62f: {
        const value=border(a.subarray(3),id===0xd62f);
        if (value) for(let i=a[0];i<Math.min(63,a[1]);i++) for(let k=0;k<6;k++)
          if(a[2]&(1<<k)) (cell(i).borders??={})[k<4?edges[k]:edges[k+2]]=value;
        break;
      }
      case 0xd60c: case 0xd612: case 0xd616: case 0xd609: case 0xd670: case 0xd671: case 0xd672: {
        const width=id===0xd609?2:10;
        const from=id===0xd616||id===0xd671?22:id===0xd60c||id===0xd672?44:0;
        for(let i=0;i<a.length/width && from+i<63;i++) cell(from+i).shading=shading(a.subarray(i*width,(i+1)*width),width===10);
        break;
      }
      case 0xd62b:
        if(a.length>=2&&a[0]<63)cell(a[0]).merge=a[1]===3?'restart':a[1]===1?'continue':undefined;
        break;
      case 0xd62c:
        if(a.length>=3)for(let i=a[0];i<Math.min(63,a[1]);i++)cell(i).vertical=['top','center','bottom'][a[2]];
        break;
      case 0xd62d: case 0xd62e:
        if(a.length>=12)for(let i=a[0];i<Math.min(63,a[1]);i+=id===0xd62e?2:1)cell(i).shading=shading(a.subarray(2),true);
        break;
      case 0xd61a: case 0xd61b: case 0xd61c: case 0xd61d:
        for(let i=0;i+4<=a.length;i+=4) {
          const side=edges[id-0xd61a];
          const target=cell(i/4);
          const color=rgb(a,i);
          if(color && target.borders?.[side] && target.borders[side]?.style!=='none') target.borders[side]!.color=color;
        }
        break;
      case 0xd660: format.shading=shading(a,true); break;
      case 0xd687: format.shading=shading(a,true); break;
      case 0xd632:
        if(a.length>=6&&a[3]===3)for(let k=a[0];k<Math.min(63,a[1]);k++)for(let i=0;i<4;i++)if(a[2]&(1<<i))
          (cell(k).margins??={})[edges[i] as 'top'|'left'|'bottom'|'right']=data.getUint16(4,true);
        break;
      case 0xd634: case 0xd63e:
        if(a.length>=6) for(let i=0;i<4;i++) if(a[2]&(1<<i))
          (format.margins??={})[edges[i] as 'top'|'left'|'bottom'|'right']=data.getUint16(4,true);
        break;
    }
  });
  if (Object.keys(format).length) out.format = format;
  return out;
}

function changeTabs(a:Uint8Array,original:TabStop[] = [],close:boolean) {
  const removed=a[0]??0, cursor=1+removed*(close?4:2);
  if(cursor>=a.length)return original;
  const count=a[cursor],start=cursor+1,end=start+count*2;
  if(end+count>a.length)return original;
  const d=view(a), tabs=new Map(original.map(t=>[t.at,t]));
  for(let i=0;i<removed;i++){
    const at=d.getInt16(1+i*2,true);
    const tolerance=close?d.getUint16(1+removed*2+i*2,true):0;
    if(close) for(const key of tabs.keys()) { if(Math.abs(key-at)<=tolerance)tabs.delete(key); }
    tabs.set(at,{at,type:'clear'});
  }
  const aligns=['left','center','right','decimal','bar','num'];
  const leaders=['none','dot','hyphen','underscore','heavy','middleDot'];
  for(let i=0;i<count;i++){
    const at=d.getInt16(start+i*2,true), flags=a[end+i];
    tabs.set(at,{at,type:aligns[flags&7]??'left',leader:leaders[(flags>>>3)&7]});
  }
  return [...tabs.values()].sort((a,b)=>a.at-b.at);
}

export function styleSheet(bytes: Uint8Array, fonts: string[], data: Uint8Array): Styles {
  const records = new Map<number,{ base:number; heading?:number; p?:Uint8Array; c?:Uint8Array; table?:Uint8Array }>();
  const cache = new Map<number,{ paragraph:ParagraphProps; char:Character }>();
  const empty = { paragraph:{}, char:{} };
  if(bytes.length<8) return {get:()=>empty};
  const v=view(bytes);
  const count=v.getUint16(2,true);
  const fixed=v.getUint16(4,true);
  const defaultFonts: Character = {
    font: bytes.length >= 16 ? fonts[v.getUint16(14,true)] : undefined,
    fontAnsi: bytes.length >= 20 ? fonts[v.getUint16(18,true)] : undefined,
  };
  let at=2+v.getUint16(0,true);
  for(let i=0;i<count && at+2<=bytes.length;i++){
    const length=v.getUint16(at,true);
    const start=at+2;
    at=start+length;
    if(at>bytes.length) break;
    if(length<fixed+4 || fixed<10) continue;
    const sti=v.getUint16(start,true)&0x0fff;
    const kind=v.getUint16(start+2,true)&15;
    const base=v.getUint16(start+2,true)>>>4;
    const countUpx=v.getUint16(start+4,true)&15;
    let cursor=start+fixed;
    const nameLength=v.getUint16(cursor,true);
    cursor+=2+2*(nameLength+1);
    const upx: Uint8Array[]=[];
    for(let k=0;k<countUpx && cursor+2<=at;k++){
      const len=v.getUint16(cursor,true);
      cursor+=2;
      if(cursor+len>at) break;
      upx.push(bytes.subarray(cursor,cursor+len));
      cursor+=len+(len%2);
    }
    records.set(i,{base,heading:sti>=1&&sti<=9?sti:undefined,
      p:kind===1?upx[0]:kind===3?upx[1]:undefined, table:kind===3?upx[0]:undefined,
      c:kind===1?upx[1]:kind===3?upx[2]:kind===2?upx[0]:undefined});
  }
  const visiting=new Set<number>();
  const get=(id:number): { paragraph:ParagraphProps; char:Character }=>{
    const found=cache.get(id);
    if(found) return found;
    const record=records.get(id);
    if(!record || visiting.has(id) || visiting.size>128) return {paragraph:{},char:defaultFonts};
    visiting.add(id);
    const parent=get(record.base);
    const p={...parent.paragraph, ...record.heading && {heading:record.heading}};
    const table=record.table?paragraphProps(record.table,data,p):p;
    const result={paragraph:record.p?paragraphProps(record.p.subarray(2),data,table):table,
      char:record.c?charProps(record.c,fonts,parent.char):parent.char};
    visiting.delete(id);
    cache.set(id,result);
    return result;
  };
  return {get};
}




