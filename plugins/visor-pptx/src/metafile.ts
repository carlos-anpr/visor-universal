/** Convierte metarchivos de Windows (EMF y WMF) en SVG, el formato habitual de logotipos y objetos pegados en Office. */
type Matrix = [number,number,number,number,number,number];
type Pen = { color: string; width: number; dash?: number[]; cap: string; join: string; cosmetic: boolean };
type Font = { size: number; family: string; weight: number; italic: boolean; underline: boolean; strike: boolean; angle: number };
type Item = { pen?: Pen | null; brush?: string | null; font?: Font };
type State = {
  org: number[]; ext: number[]; viewOrg: number[]; viewExt: number[]; mode: number; world: Matrix;
  pen: Pen | null; brush: string | null; font: Font; ink: string; paper: string; opaque: boolean; align: number; rule: string; pos: number[]; clip: string;
};

const identity: Matrix = [1,0,0,1,0,0];
const multiply = (a: Matrix,b: Matrix): Matrix => [
  a[0]*b[0]+a[1]*b[2],a[0]*b[1]+a[1]*b[3],a[2]*b[0]+a[3]*b[2],a[2]*b[1]+a[3]*b[3],
  a[4]*b[0]+a[5]*b[2]+b[4],a[4]*b[1]+a[5]*b[3]+b[5],
];
const escape = (text: string) => text.replace(/[\u0000-\u0008\u000b-\u001f]/g,'').replace(/[&<>"]/g,c => '&#'+c.charCodeAt(0)+';');
const n2 = (n: number) => Math.round(n*100)/100;
const blackPen: Pen = {color:'#000000',width:0,cap:'round',join:'round',cosmetic:true};
const stock: Item[] = [
  {brush:'#ffffff'},{brush:'#c0c0c0'},{brush:'#808080'},{brush:'#404040'},{brush:'#000000'},{brush:null},
  {pen:{...blackPen,color:'#ffffff'}},{pen:blackPen},{pen:null},
];
let serial = 0;

class Surface {
  state: State = {
    org:[0,0],ext:[1,1],viewOrg:[0,0],viewExt:[1,1],mode:1,world:identity,pen:blackPen,brush:'#ffffff',
    font:{size:12,family:'Arial',weight:400,italic:false,underline:false,strike:false,angle:0},
    ink:'#000000',paper:'#ffffff',opaque:true,align:0,rule:'evenodd',pos:[0,0],clip:'',
  };
  private stack: State[] = [];
  private out: string[] = [];
  private defs: string[] = [];
  objects = new Map<number,Item>();
  path: string[] | undefined;
  private finished: string[] = [];
  constructor(private perMm = 3.78) {}

  save() { this.stack.push({...this.state}); }
  restore(relative: number) {
    const index = relative < 0 ? this.stack.length+relative : relative-1;
    const state = this.stack[index];
    if (state) { this.state = state; this.stack.length = index; }
  }
  private page(): Matrix {
    const s = this.state;
    const unit: Record<number,number> = {2:.1,3:.01,4:.254,5:.0254,6:25.4/1440};
    if (unit[s.mode]) {
      const k = unit[s.mode]*this.perMm;
      return [k,0,0,-k,s.viewOrg[0]-s.org[0]*k,s.viewOrg[1]+s.org[1]*k];
    }
    const sx = s.mode === 1 ? 1 : s.viewExt[0]/(s.ext[0] || 1), sy = s.mode === 1 ? 1 : s.viewExt[1]/(s.ext[1] || 1);
    return [sx,0,0,sy,s.viewOrg[0]-s.org[0]*sx,s.viewOrg[1]-s.org[1]*sy];
  }
  matrix() { return multiply(this.state.world,this.page()); }
  private scale() { const m = this.matrix(); return Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2])) || 1; }
  at(x: number,y: number) { const m = this.matrix(); return n2(m[0]*x+m[2]*y+m[4])+' '+n2(m[1]*x+m[3]*y+m[5]); }
  select(id: number) {
    const item = id >= 0x80000000 ? stock[id-0x80000000] : this.objects.get(id);
    if (!item) return;
    if (item.pen !== undefined) this.state.pen = item.pen;
    if (item.brush !== undefined) this.state.brush = item.brush;
    if (item.font) this.state.font = item.font;
  }
  private emit(markup: string) { this.out.push(this.state.clip ? '<g clip-path="url(#'+this.state.clip+')">'+markup+'</g>' : markup); }
  private stroke() {
    const pen = this.state.pen;
    if (!pen) return ' stroke="none"';
    const width = pen.cosmetic ? Math.max(1,pen.width) : Math.max(.5,pen.width*this.scale());
    return ' stroke="'+pen.color+'" stroke-width="'+n2(width)+'" stroke-linecap="'+pen.cap+'" stroke-linejoin="'+pen.join+'"'+
      (pen.dash ? ' stroke-dasharray="'+pen.dash.map(v => n2(v*width)).join(' ')+'"' : '');
  }
  draw(d: string,fill: boolean,stroke: boolean) {
    if (!d) return;
    if (this.path) { this.path.push(d); return; }
    this.emit('<path d="'+d+'" fill="'+(fill ? this.state.brush ?? 'none' : 'none')+'" fill-rule="'+this.state.rule+'"'+
      (stroke ? this.stroke() : ' stroke="none"')+'/>');
  }
  begin() { this.path = []; }
  end() { this.finished = this.path ?? []; this.path = undefined; }
  paint(fill: boolean,stroke: boolean) { const d = this.finished.join(''); this.finished = []; this.draw(d,fill,stroke); }
  move(x: number,y: number) { this.state.pos = [x,y]; if (this.path) this.path.push('M'+this.at(x,y)); }
  /** Continúa desde la posición actual; fuera de una ruta abierta hay que emitir el punto inicial. */
  lineTo(points: number[][],curve: boolean) {
    if (!points.length) return;
    const d = (this.path?.length ? '' : 'M'+this.at(this.state.pos[0],this.state.pos[1]))+(curve ? 'C' : 'L')+points.map(p => this.at(p[0],p[1])).join(' ');
    this.state.pos = points[points.length-1];
    this.draw(d,false,true);
  }
  poly(points: number[][],close: boolean,curve = false) {
    if (points.length < 2) return '';
    return 'M'+this.at(points[0][0],points[0][1])+(curve ? 'C' : 'L')+points.slice(1).map(p => this.at(p[0],p[1])).join(' ')+(close ? 'Z' : '');
  }
  rect(l: number,t: number,r: number,b: number) { return this.poly([[l,t],[r,t],[r,b],[l,b]],true); }
  ellipse(l: number,t: number,r: number,b: number) { return this.arc(l,t,r,b,0,2*Math.PI)+'Z'; }
  arc(l: number,t: number,r: number,b: number,from: number,sweep: number,center = false) {
    const cx = (l+r)/2, cy = (t+b)/2, rx = (r-l)/2, ry = (b-t)/2;
    const count = Math.max(8,Math.ceil(Math.abs(sweep)*16));
    const points = Array.from({length:count+1},(_,i) => {
      const a = from+sweep*i/count;
      return [cx+rx*Math.cos(a),cy+ry*Math.sin(a)];
    });
    if (center) points.unshift([cx,cy]);
    return this.poly(points,center);
  }
  arcBetween(box: number[],start: number[],end: number[],center: boolean,chord: boolean) {
    const [l,t,r,b] = box, cx = (l+r)/2, cy = (t+b)/2, rx = (r-l)/2 || 1, ry = (b-t)/2 || 1;
    const a = Math.atan2((start[1]-cy)/ry,(start[0]-cx)/rx);
    let sweep = Math.atan2((end[1]-cy)/ry,(end[0]-cx)/rx)-a;
    if (sweep >= 0) sweep -= 2*Math.PI;
    return this.arc(l,t,r,b,a,sweep,center)+(chord ? 'Z' : '');
  }
  clip(d: string,replace = false) {
    if (!d) { if (replace) this.state.clip = ''; return; }
    const id = 'c'+ ++serial;
    this.defs.push('<clipPath id="'+id+'"'+(this.state.clip && !replace ? ' clip-path="url(#'+this.state.clip+')"' : '')+'><path clip-rule="'+this.state.rule+'" d="'+d+'"/></clipPath>');
    this.state.clip = id;
  }
  clipPath(replace: boolean) { const d = this.finished.join(''); this.finished = []; this.clip(d,replace); }
  image(url: string,x: number,y: number,w: number,h: number,opacity = 1) {
    if (!url) return;
    const m = this.matrix();
    this.emit('<image transform="matrix('+[...m.slice(0,4).map(v => Math.round(v*1e6)/1e6),n2(m[4]),n2(m[5])].join(' ')+') translate('+x+' '+y+') scale('+Math.sign(w || 1)+' '+Math.sign(h || 1)+')" width="'+
      Math.abs(w)+'" height="'+Math.abs(h)+'" preserveAspectRatio="none"'+(opacity < 1 ? ' opacity="'+opacity+'"' : '')+' href="'+url+'"/>');
  }
  text(value: string,x: number,y: number,advances: number[],box?: number[]) {
    const s = this.state, m = this.matrix(), scale = this.scale();
    if (box && s.opaque) this.emit('<path d="'+this.rect(box[0],box[1],box[2],box[3])+'" fill="'+s.paper+'"/>');
    if (!value.trim()) return;
    if (s.align & 1) [x,y] = s.pos;
    const size = s.font.size*scale;
    const horizontal = s.align & 6, vertical = s.align & 24;
    const total = advances.reduce((a,b) => a+b,0);
    let start = horizontal === 6 ? -total/2 : horizontal === 2 ? -total : 0;
    const xs = advances.length ? Array.from(value,(_,i) => { const at = start; start += advances[i] ?? 0; return n2(at*Math.abs(m[0] || scale)); }).join(' ') : '0';
    const baseline = vertical === 24 ? 0 : vertical === 8 ? -.21*size : .9*size;
    const [px,py] = this.at(x,y).split(' ');
    const decoration = [s.font.underline && 'underline',s.font.strike && 'line-through'].filter(Boolean).join(' ');
    this.emit('<text transform="translate('+px+' '+py+') rotate('+-s.font.angle+')" x="'+xs+'" y="'+n2(baseline)+'" font-family="'+escape(s.font.family)+', Arial, sans-serif" font-size="'+n2(size)+
      '" font-weight="'+s.font.weight+'"'+(s.font.italic ? ' font-style="italic"' : '')+(decoration ? ' text-decoration="'+decoration+'"' : '')+
      (!advances.length && horizontal ? ' text-anchor="'+(horizontal === 6 ? 'middle' : 'end')+'"' : '')+' fill="'+s.ink+'" xml:space="preserve">'+escape(value)+'</text>');
  }
  gradient(a: number[],b: number[],from: string,to: string,vertical: boolean) {
    const id = 'g'+ ++serial;
    this.defs.push('<linearGradient id="'+id+'" x2="'+(vertical ? 0 : 1)+'" y2="'+(vertical ? 1 : 0)+'"><stop stop-color="'+from+'"/><stop offset="1" stop-color="'+to+'"/></linearGradient>');
    this.emit('<path d="'+this.rect(a[0],a[1],b[0],b[1])+'" fill="url(#'+id+')"/>');
  }
  svg(x: number,y: number,w: number,h: number) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="'+n2(w)+'" height="'+n2(h)+'" viewBox="'+[x,y,w,h].map(n2).join(' ')+'" preserveAspectRatio="none"><defs>'+
      this.defs.join('')+'</defs>'+this.out.join('')+'</svg>';
  }
}

const rgb = (value: number) => '#'+[value & 255,value>>8 & 255,value>>16 & 255].map(v => v.toString(16).padStart(2,'0')).join('');
const penStyles: Record<number,number[]> = {1:[3,1],2:[1,1],3:[3,1,1,1],4:[3,1,1,1,1,1]};
function makePen(style: number,width: number,color: number): Pen | null {
  if ((style & 15) === 5) return null;
  return {color:rgb(color),width,dash:penStyles[style & 15],cosmetic:!(style & 0x10000) && width <= 1,
    cap:['round','square','butt'][style>>8 & 15] ?? 'round',join:['round','bevel','miter'][style>>12 & 15] ?? 'round'};
}

/** Mapa de bits independiente del dispositivo a data URL. */
function bitmap(view: DataView,header: number,bits: number,bitsLength: number,alpha: boolean): string {
  try {
    const size = view.getUint32(header,true), depth = view.getUint16(header+14,true), compression = view.getUint32(header+16,true);
    const width = view.getInt32(header+4,true), rawHeight = view.getInt32(header+8,true), height = Math.abs(rawHeight);
    const base64 = (bytes: Uint8Array) => {
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i,i+32768));
      return btoa(text);
    };
    const data = new Uint8Array(view.buffer,view.byteOffset+bits,Math.min(bitsLength,view.byteLength-bits));
    if (compression === 4 || compression === 5) return 'data:image/'+(compression === 4 ? 'jpeg' : 'png')+';base64,'+base64(data);
    if (depth === 32 && alpha && width*height < 4e7) {
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return '';
      const pixels = context.createImageData(width,height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const from = ((rawHeight > 0 ? height-1-y : y)*width+x)*4, to = (y*width+x)*4, a = data[from+3];
        // AlphaBlend usa color premultiplicado.
        for (const c of [0,1,2]) pixels.data[to+c] = a ? Math.min(255,data[from+2-c]*255/a) : 0;
        pixels.data[to+3] = a;
      }
      context.putImageData(pixels,0,0);
      return canvas.toDataURL('image/png');
    }
    const colors = depth <= 8 ? (view.getUint32(header+32,true) || 1<<depth)*4 : compression === 3 && size === 40 ? 12 : 0;
    const file = new Uint8Array(14+size+colors+data.length), target = new DataView(file.buffer);
    file.set([66,77]);
    target.setUint32(2,file.length,true);
    target.setUint32(10,14+size+colors,true);
    file.set(new Uint8Array(view.buffer,view.byteOffset+header,size+colors),14);
    file.set(data,14+size+colors);
    return 'data:image/bmp;base64,'+base64(file);
  } catch { return ''; }
}

function emf(view: DataView): string | undefined {
  const i32 = (o: number) => view.getInt32(o,true), u32 = (o: number) => view.getUint32(o,true), i16 = (o: number) => view.getInt16(o,true), f32 = (o: number) => view.getFloat32(o,true);
  const frame = [24,28,32,36].map(i32), device = [72,76].map(i32), mm = [80,84].map(i32);
  if (frame[2]-frame[0] <= 1 || frame[3]-frame[1] <= 1) return undefined;
  const px = device[0]/(mm[0] || 1)/100, py = device[1]/(mm[1] || 1)/100;
  const g = new Surface(px*100);
  const text16 = (o: number,count: number) => { let s = ''; for (let i = 0; i < count && o+i*2+1 < view.byteLength; i++) s += String.fromCharCode(view.getUint16(o+i*2,true)); return s; };
  let offset = u32(4);
  while (offset+8 <= view.byteLength) {
    const type = u32(offset), size = u32(offset+4), o = offset+8, s = g.state;
    if (size < 8 || offset+size > view.byteLength || type === 14) break;
    const pair = (at: number) => [i32(at),i32(at+4)];
    const points = (at: number,count: number,short: boolean) => Array.from({length:count},(_,i) => short ? [i16(at+i*4),i16(at+i*4+2)] : [i32(at+i*8),i32(at+i*8+4)]);
    const many = (short: boolean,close: boolean) => {
      const polygons = u32(o+16), start = o+24+polygons*4;
      let index = 0, d = '';
      for (let i = 0; i < polygons; i++) {
        const count = u32(o+24+i*4);
        d += g.poly(points(start+index*(short ? 4 : 8),count,short),close);
        index += count;
      }
      g.draw(d,close,true);
    };
    const list = (short: boolean) => points(o+20,u32(o+16),short);
    const dib = (bmi: number,bits: number,length: number,alpha = false) => bmi ? bitmap(view,offset+bmi,offset+bits,length,alpha) : '';
    switch (type) {
      case 2: case 85: g.draw(g.poly(list(type > 80),false,true),false,true); break;
      case 3: case 86: g.draw(g.poly(list(type > 80),true),true,true); break;
      case 4: case 87: g.draw(g.poly(list(type > 80),false),false,true); break;
      case 5: case 88: g.lineTo(list(type > 80),true); break;
      case 6: case 89: g.lineTo(list(type > 80),false); break;
      case 7: case 90: many(type > 80,false); break;
      case 8: case 91: many(type > 80,true); break;
      case 9: s.ext = pair(o); break;
      case 10: s.org = pair(o); break;
      case 11: s.viewExt = pair(o); break;
      case 12: s.viewOrg = pair(o); break;
      case 17: s.mode = u32(o); break;
      case 18: s.opaque = u32(o) === 2; break;
      case 19: s.rule = u32(o) === 2 ? 'nonzero' : 'evenodd'; break;
      case 22: s.align = u32(o); break;
      case 24: s.ink = rgb(u32(o)); break;
      case 25: s.paper = rgb(u32(o)); break;
      case 27: { const [x,y] = pair(o); g.move(x,y); break; }
      case 30: g.clip(g.rect(i32(o),i32(o+4),i32(o+8),i32(o+12))); break;
      case 33: g.save(); break;
      case 34: g.restore(i32(o)); break;
      case 35: s.world = [0,4,8,12,16,20].map(i => f32(o+i)) as Matrix; break;
      case 36: {
        const m = [0,4,8,12,16,20].map(i => f32(o+i)) as Matrix, mode = u32(o+24);
        s.world = mode === 1 ? identity : mode === 2 ? multiply(m,s.world) : mode === 3 ? multiply(s.world,m) : m;
        break;
      }
      case 37: g.select(u32(o)); break;
      case 38: g.objects.set(u32(o),{pen:makePen(u32(o+4),i32(o+8),u32(o+16))}); break;
      case 39: g.objects.set(u32(o),{brush:u32(o+4) === 1 ? null : rgb(u32(o+8))}); break;
      case 40: g.objects.delete(u32(o)); break;
      case 42: g.draw(g.ellipse(i32(o),i32(o+4),i32(o+8),i32(o+12)),true,true); break;
      case 43: case 44: g.draw(g.rect(i32(o),i32(o+4),i32(o+8),i32(o+12)),true,true); break;
      case 45: case 46: case 47: case 55:
        g.draw(g.arcBetween([0,4,8,12].map(i => i32(o+i)),pair(o+16),pair(o+24),type === 47,type === 46),type === 46 || type === 47,true); break;
      case 54: g.lineTo([pair(o)],false); break;
      case 59: g.begin(); break;
      case 60: g.end(); break;
      case 61: g.path?.push('Z'); break;
      case 62: g.paint(true,false); break;
      case 63: g.paint(true,true); break;
      case 64: g.paint(false,true); break;
      case 67: g.clipPath(u32(o) === 5); break;
      case 75: {
        const length = u32(o), mode = u32(o+4);
        if (!length) { if (mode === 5) g.clip('',true); break; }
        // Las regiones vienen en coordenadas de dispositivo.
        const count = u32(o+16);
        const kept = {world:s.world,mode:s.mode,viewOrg:s.viewOrg,org:s.org};
        Object.assign(s,{world:identity,mode:1,viewOrg:[0,0],org:[0,0]});
        let d = '';
        for (let i = 0; i < Math.min(count,4000); i++) d += g.rect(i32(o+40+i*16),i32(o+44+i*16),i32(o+48+i*16),i32(o+52+i*16));
        Object.assign(s,kept);
        if (mode === 5 || mode === 1) g.clip(d,mode === 5);
        break;
      }
      case 76: case 77: case 114: case 116: {
        const [x,y,w,h] = [16,20,24,28].map(i => i32(o+i)), rop = u32(o+32);
        const url = dib(u32(o+76),u32(o+84),u32(o+88),type === 114 && !!(rop>>>24));
        if (url) g.image(url,x,y,w,h,type === 114 ? (rop>>16 & 255)/255 : 1);
        else if (rop === 0xf00021 || rop === 0x42 || rop === 0xff0062) {
          const brush = s.brush;
          if (rop !== 0xf00021) s.brush = rop === 0x42 ? '#000000' : '#ffffff';
          g.draw(g.rect(x,y,x+w,y+h),true,false);
          s.brush = brush;
        }
        break;
      }
      case 80: g.image(dib(u32(o+40),u32(o+48),u32(o+52)),i32(o+16),i32(o+20),i32(o+32),i32(o+36)); break;
      case 81: g.image(dib(u32(o+40),u32(o+48),u32(o+52)),i32(o+16),i32(o+20),i32(o+64),i32(o+68)); break;
      case 82: {
        const f = o+4, height = i32(f);
        g.objects.set(u32(o),{font:{size:height < 0 ? -height : height*.83 || 12,angle:i32(f+8)/10,weight:i32(f+16) || 400,italic:!!view.getUint8(f+20),
          underline:!!view.getUint8(f+21),strike:!!view.getUint8(f+22),family:text16(f+28,32).split('\0')[0] || 'Arial'}});
        break;
      }
      case 83: case 84: {
        const count = u32(o+36), at = offset+u32(o+40), options = u32(o+44), dx = u32(o+64);
        if (options & 0x10 || count > 20000) break;
        const value = type === 84 ? text16(at,count) : Array.from({length:count},(_,i) => String.fromCharCode(view.getUint8(at+i))).join('');
        const step = options & 0x2000 ? 8 : 4;
        const advances = dx && offset+dx+count*step <= offset+size ? Array.from({length:count},(_,i) => i32(offset+dx+i*step)) : [];
        g.text(value,i32(o+28),i32(o+32),advances,options & 2 ? [48,52,56,60].map(i => i32(o+i)) : undefined);
        break;
      }
      case 95: g.objects.set(u32(o),{pen:makePen(u32(o+20),u32(o+24),u32(o+32))}); break;
      case 118: {
        const vertices = u32(o+16), count = u32(o+20), mode = u32(o+24);
        if (mode > 1) break;
        const vertex = (i: number) => { const at = o+28+i*16; return {p:pair(at),c:rgb((view.getUint16(at+8,true)>>8)|(view.getUint16(at+10,true)>>8)<<8|(view.getUint16(at+12,true)>>8)<<16)}; };
        for (let i = 0; i < count; i++) {
          const at = o+28+vertices*16+i*8, a = vertex(u32(at)), b = vertex(u32(at+4));
          g.gradient(a.p,b.p,a.c,b.c,mode === 1);
        }
        break;
      }
    }
    offset += size;
  }
  return g.svg(frame[0]*px,frame[1]*py,(frame[2]-frame[0])*px,(frame[3]-frame[1])*py);
}

function wmf(view: DataView): string | undefined {
  const i16 = (o: number) => view.getInt16(o,true), u16 = (o: number) => view.getUint16(o,true), u32 = (o: number) => view.getUint32(o,true);
  const placeable = u32(0) === 0x9ac6cdd7;
  const g = new Surface();
  g.state.mode = 8;
  let bounds = placeable ? [6,8,10,12].map(i16) : undefined;
  let offset = (placeable ? 22 : 0)+18;
  let next = 0;
  const add = (item: Item) => { while (g.objects.has(next)) next++; g.objects.set(next,item); next = 0; };
  while (offset+6 <= view.byteLength) {
    const size = u32(offset)*2, type = u16(offset+4), o = offset+6, s = g.state;
    if (size < 6 || type === 0) break;
    const points = (at: number,count: number) => Array.from({length:count},(_,i) => [i16(at+i*4),i16(at+i*4+2)]);
    const reversed = (count: number,at = o) => Array.from({length:count},(_,i) => i16(at+(count-1-i)*2));
    switch (type) {
      case 0x20b: s.org = reversed(2); break;
      case 0x20c: s.ext = reversed(2); s.viewExt = s.ext.map(Math.abs); bounds = [0,0,...s.viewExt]; break;
      case 0x102: s.opaque = u16(o) === 2; break;
      case 0x106: s.rule = u16(o) === 2 ? 'nonzero' : 'evenodd'; break;
      case 0x12e: s.align = u16(o); break;
      case 0x209: s.ink = rgb(u32(o)); break;
      case 0x201: s.paper = rgb(u32(o)); break;
      case 0x1e: g.save(); break;
      case 0x127: g.restore(i16(o)); break;
      case 0x12d: g.select(u16(o)); break;
      case 0x1f0: g.objects.delete(u16(o)); break;
      case 0x2fa: add({pen:makePen(u16(o),i16(o+2),u32(o+6))}); break;
      case 0x2fc: add({brush:u16(o) === 1 ? null : rgb(u32(o+2))}); break;
      case 0x2fb: {
        const height = i16(o);
        let family = '';
        for (let i = o+18; i < offset+size && view.getUint8(i); i++) family += String.fromCharCode(view.getUint8(i));
        add({font:{size:Math.abs(height)*(height < 0 ? 1 : .83) || 12,angle:i16(o+4)/10,weight:i16(o+8) || 400,italic:!!view.getUint8(o+10),
          underline:!!view.getUint8(o+11),strike:!!view.getUint8(o+12),family:family || 'Arial'}});
        break;
      }
      case 0xf7: case 0x142: case 0x1f9: case 0x6ff: add({}); break;
      case 0x214: { const [x,y] = reversed(2); g.move(x,y); break; }
      case 0x213: g.lineTo([reversed(2)],false); break;
      case 0x324: g.draw(g.poly(points(o+2,i16(o)),true),true,true); break;
      case 0x325: g.draw(g.poly(points(o+2,i16(o)),false),false,true); break;
      case 0x538: {
        const count = u16(o);
        let at = o+2+count*2, d = '';
        for (let i = 0; i < count; i++) { const total = u16(o+2+i*2); d += g.poly(points(at,total),true); at += total*4; }
        g.draw(d,true,true);
        break;
      }
      case 0x41b: { const [l,t,r,b] = reversed(4); g.draw(g.rect(l,t,r,b),true,true); break; }
      case 0x61c: { const [l,t,r,b] = reversed(6); g.draw(g.rect(l,t,r,b),true,true); break; }
      case 0x418: { const [l,t,r,b] = reversed(4); g.draw(g.ellipse(l,t,r,b),true,true); break; }
      case 0x817: case 0x81a: case 0x830: {
        const [l,t,r,b,xs,ys,xe,ye] = reversed(8);
        g.draw(g.arcBetween([l,t,r,b],[xs,ys],[xe,ye],type === 0x81a,type === 0x830),type !== 0x817,true);
        break;
      }
      case 0x416: { const [l,t,r,b] = reversed(4); g.clip(g.rect(l,t,r,b)); break; }
      case 0x521: {
        const count = u16(o), at = o+2+count+(count%2);
        g.text(Array.from({length:count},(_,i) => String.fromCharCode(view.getUint8(o+2+i))).join(''),i16(at+2),i16(at),[]);
        break;
      }
      case 0xa32: {
        const count = u16(o+4), options = u16(o+6), at = o+8+(options & 6 ? 8 : 0), dx = at+count+(count%2);
        const advances = dx+count*2 <= offset+size ? Array.from({length:count},(_,i) => i16(dx+i*2)) : [];
        g.text(Array.from({length:count},(_,i) => String.fromCharCode(view.getUint8(at+i))).join(''),i16(o+2),i16(o),advances,options & 2 ? [8,10,12,14].map(i => i16(o+i)) : undefined);
        break;
      }
      case 0xf43: case 0xb41: {
        const start = o+(type === 0xf43 ? 22 : 20), [h,w,y,x] = [0,2,4,6].map(i => i16(start-8+i));
        const depth = u16(start+14), colors = depth <= 8 ? (u32(start+32) || 1<<depth)*4 : 0, bits = start+u32(start)+colors;
        g.image(bitmap(view,start,bits,offset+size-bits,false),x,y,w,h);
        break;
      }
    }
    offset += size;
  }
  if (!bounds) return undefined;
  const [l,t,r,b] = bounds;
  return g.svg(Math.min(l,r),Math.min(t,b),Math.abs(r-l) || 1,Math.abs(b-t) || 1);
}

export function metafileToSvg(bytes: Uint8Array): string | undefined {
  try {
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if (view.byteLength > 100 && view.getUint32(0,true) === 1 && view.getUint32(40,true) === 0x464d4520) return emf(view);
    return view.byteLength > 40 ? wmf(view) : undefined;
  } catch { return undefined; }
}
