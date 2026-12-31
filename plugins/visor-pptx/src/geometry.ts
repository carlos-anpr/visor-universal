import presets from './preset-geometry.json';
import { attr, child, children } from './xml';

/** Geometría DrawingML: las formas predefinidas oficiales de Office y las formas libres comparten evaluador. */
type RawPath = { w?: number; h?: number; f?: string; s?: number; c: string };
type Definition = { a?: string[][]; g?: string[][]; r?: string[]; p?: RawPath[] };
type Segment = { cmd: 'M' | 'L' | 'C' | 'Z'; pts: number[] };
export type ShapePath = { segments: Segment[]; fill: string; stroke: boolean };
export type Geometry = { paths: ShapePath[]; rect: [number,number,number,number] };

const library = presets as unknown as Record<string,Definition>;
const EMU = 9525;
const RAD = Math.PI/10800000;

function evaluator(w: number, h: number) {
  const ss = Math.min(w,h), ls = Math.max(w,h);
  const vars = new Map<string,number>(Object.entries({
    l:0,t:0,r:w,b:h,w,h,hc:w/2,vc:h/2,ss,ls,cd2:10800000,cd4:5400000,cd8:2700000,'3cd4':16200000,'3cd8':8100000,'5cd8':13500000,'7cd8':18900000,
  }));
  for (const n of [2,3,4,5,6,8,10,12,16,32]) {
    vars.set('wd'+n,w/n); vars.set('hd'+n,h/n); vars.set('ssd'+n,ss/n);
  }
  const value = (token = '0') => vars.get(token) ?? (Number(token) || 0);
  const run = (formula: string) => {
    const [op,...tokens] = formula.trim().split(/\s+/);
    const [x = 0,y = 0,z = 0] = tokens.map(value);
    switch (op) {
      case 'val': return x;
      case '*/': return z ? x*y/z : 0;
      case '+-': return x+y-z;
      case '+/': return z ? (x+y)/z : 0;
      case '?:': return x > 0 ? y : z;
      case 'abs': return Math.abs(x);
      case 'at2': return Math.atan2(y,x)/RAD;
      case 'cat2': return x*Math.cos(Math.atan2(z,y));
      case 'sat2': return x*Math.sin(Math.atan2(z,y));
      case 'cos': return x*Math.cos(y*RAD);
      case 'sin': return x*Math.sin(y*RAD);
      case 'tan': return x*Math.tan(y*RAD);
      case 'max': return Math.max(x,y);
      case 'min': return Math.min(x,y);
      case 'mod': return Math.hypot(x,y,z);
      case 'pin': return y < x ? x : y > z ? z : y;
      case 'sqrt': return Math.sqrt(Math.max(0,x));
      default: return 0;
    }
  };
  return { value, define:(name: string,formula: string) => { vars.set(name,run(formula)); } };
}

/** Arco elíptico DrawingML convertido a curvas de Bézier. */
function arc(x: number,y: number,rx: number,ry: number,start: number,sweep: number): Segment[] {
  const param = (angle: number) => {
    const turn = Math.round(angle/(2*Math.PI))*2*Math.PI, rest = angle-turn;
    return Math.atan2(rx*Math.sin(rest),ry*Math.cos(rest))+turn;
  };
  if (!rx && !ry) return [];
  const a = param(start);
  let total = param(start+sweep)-a;
  if (Math.abs(sweep) >= 2*Math.PI-1e-6) total = Math.sign(sweep)*2*Math.PI;
  const cx = x-rx*Math.cos(a), cy = y-ry*Math.sin(a);
  const count = Math.max(1,Math.ceil(Math.abs(total)/(Math.PI/2)-1e-6));
  const step = total/count, k = 4/3*Math.tan(step/4);
  return Array.from({length:count},(_,i) => {
    const p = a+i*step, q = p+step;
    return {cmd:'C' as const,pts:[
      cx+rx*(Math.cos(p)-k*Math.sin(p)),cy+ry*(Math.sin(p)+k*Math.cos(p)),
      cx+rx*(Math.cos(q)+k*Math.sin(q)),cy+ry*(Math.sin(q)-k*Math.cos(q)),
      cx+rx*Math.cos(q),cy+ry*Math.sin(q),
    ]};
  });
}

function build(definition: Definition,overrides: string[][],width: number,height: number): Geometry {
  const w = width*EMU, h = height*EMU;
  const { value,define } = evaluator(w,h);
  for (const [name,formula] of [...definition.a ?? [],...overrides,...definition.g ?? []]) define(name,formula);
  const paths = (definition.p ?? []).map(raw => {
    const sx = raw.w ? width/raw.w : 1/EMU, sy = raw.h ? height/raw.h : 1/EMU;
    const segments: Segment[] = [];
    let x = 0, y = 0, x0 = 0, y0 = 0;
    for (const item of raw.c.split('|')) {
      const [cmd,...tokens] = item.split(' ');
      const n = tokens.map(value);
      if (cmd === 'Z') { segments.push({cmd:'Z',pts:[]}); x = x0; y = y0; continue; }
      if (cmd === 'A') {
        // Los ángulos se refieren al espacio propio de la ruta; la escala se aplica después.
        const pieces = arc(x,y,n[0],n[1],n[2]*RAD,n[3]*RAD);
        const end = pieces.at(-1)?.pts;
        if (end) { x = end[4]; y = end[5]; }
        segments.push(...pieces.map(item => ({...item,pts:item.pts.map((v,i) => v*(i%2 ? sy : sx))})));
        continue;
      }
      if (cmd === 'Q') {
        const [a,b,c,d] = n;
        n.splice(0,4,x+(a-x)*2/3,y+(b-y)*2/3,c+(a-c)*2/3,d+(b-d)*2/3,c,d);
      }
      if (n.length < 2) continue;
      segments.push({cmd:cmd === 'Q' ? 'C' : cmd as 'M'|'L'|'C',pts:n.map((v,i) => v*(i%2 ? sy : sx))});
      x = n[n.length-2]; y = n[n.length-1];
      if (cmd === 'M') { x0 = x; y0 = y; }
    }
    return {segments,fill:raw.f ?? 'norm',stroke:raw.s !== 0};
  });
  const rect = (definition.r ?? ['l','t','r','b']).map(token => value(token)/EMU) as Geometry['rect'];
  return {paths,rect};
}

const guides = (list?: Element) => children(list,'gd').map(gd => [attr(gd,'name'),attr(gd,'fmla')]);

function customDefinition(node: Element): Definition {
  const point = (pt: Element) => attr(pt,'x')+' '+attr(pt,'y');
  const names: Record<string,string> = {moveTo:'M',lnTo:'L',quadBezTo:'Q',cubicBezTo:'C'};
  const rect = child(node,'rect');
  return {
    a:guides(child(node,'avLst')),g:guides(child(node,'gdLst')),
    r:rect ? ['l','t','r','b'].map(key => attr(rect,key,key)) : undefined,
    p:children(child(node,'pathLst'),'path').map(path => ({
      w:Number(attr(path,'w')) || undefined,h:Number(attr(path,'h')) || undefined,
      f:attr(path,'fill','norm'),s:['0','false'].includes(attr(path,'stroke')) ? 0 : 1,
      c:children(path).flatMap(item => {
        if (item.localName === 'close') return ['Z'];
        if (item.localName === 'arcTo') return ['A '+['wR','hR','stAng','swAng'].map(key => attr(item,key,'0')).join(' ')];
        const name = names[item.localName], points = children(item,'pt');
        const expected = name === 'Q' ? 2 : name === 'C' ? 3 : 1;
        return name && points.length === expected ? [name+' '+points.map(point).join(' ')] : [];
      }).join('|'),
    })),
  };
}

export function geometryOf(preset: Element | undefined,custom: Element | undefined,fallback: string,width: number,height: number): Geometry {
  if (custom) return build(customDefinition(custom),[],width,height);
  const key = attr(preset,'prst',fallback);
  const definition = Object.hasOwn(library,key) ? library[key] : library.rect;
  return build(definition,guides(child(preset,'avLst')),width,height);
}

const round = (n: number) => Math.round(n*1000)/1000;
export const pathData = (path: ShapePath) => path.segments.map(({cmd,pts}) => cmd+pts.map(round).join(' ')).join('');

/** Puntas de línea con las proporciones medidas en PowerPoint. Recorta el trazo para que no asome tras la punta. */
export function arrowHeads(path: ShapePath,head: Element | undefined,tail: Element | undefined,width: number) {
  const shapes: { d: string; open: boolean }[] = [];
  const segments = path.segments.map(item => ({...item,pts:[...item.pts]}));
  if (segments.some(item => item.cmd === 'Z') || segments.length < 2) return {path,shapes};
  const size: Record<string,number> = {sm:2,med:3,lg:5};
  const base = Math.max(width,8/3);
  const apply = (node: Element | undefined,atEnd: boolean) => {
    const type = attr(node,'type','none');
    if (type === 'none' || !node) return;
    const length = base*(size[attr(node,'len','med')] ?? 3), across = base*(size[attr(node,'w','med')] ?? 3);
    const points: number[][] = [];
    for (const item of segments) for (let i = 0; i < item.pts.length; i += 2) points.push([item.pts[i],item.pts[i+1]]);
    if (!atEnd) points.reverse();
    const tip = points[points.length-1];
    // Un codo minúsculo al final no decide la dirección de la punta.
    const reach = (min: number) => [...points].reverse().find(p => Math.hypot(p[0]-tip[0],p[1]-tip[1]) > min);
    const from = reach(length/3) ?? reach(.01);
    if (!from) return;
    const distance = Math.hypot(tip[0]-from[0],tip[1]-from[1]);
    const ux = (tip[0]-from[0])/distance, uy = (tip[1]-from[1])/distance;
    const at = (back: number,side: number) => round(tip[0]-ux*back-uy*side)+' '+round(tip[1]-uy*back+ux*side);
    let trim = 0;
    if (type === 'arrow') {
      const half = across*1.75/3;
      const miter = width/2/Math.sin(Math.atan2(half,length));
      shapes.push({open:true,d:'M'+at(length+miter,half)+'L'+at(miter,0)+'L'+at(length+miter,-half)});
      trim = miter;
    } else if (type === 'diamond') {
      shapes.push({open:false,d:'M'+at(length/2,0)+'L'+at(0,across/2)+'L'+at(-length/2,0)+'L'+at(0,-across/2)+'Z'});
    } else if (type === 'oval') {
      const angle = Math.atan2(uy,ux)*180/Math.PI;
      shapes.push({open:false,d:'M'+at(length/2,0)+'A'+[length/2,across/2,angle,1,0].join(' ')+' '+at(-length/2,0)+
        'A'+[length/2,across/2,angle,1,0].join(' ')+' '+at(length/2,0)+'Z'});
    } else {
      const notch = type === 'stealth' ? length*.7 : length;
      shapes.push({open:false,d:'M'+at(0,0)+'L'+at(length,across/2)+(type === 'stealth' ? 'L'+at(notch,0) : '')+'L'+at(length,-across/2)+'Z'});
      trim = notch-.1;
    }
    trim = Math.min(trim,distance*.98);
    const last = atEnd ? segments[segments.length-1] : segments[0];
    const i = atEnd ? last.pts.length-2 : 0;
    last.pts[i] -= ux*trim; last.pts[i+1] -= uy*trim;
  };
  apply(head,false);
  apply(tail,true);
  return {path:{...path,segments},shapes};
}

/** Patrones en unidades del grosor de línea. */
const dashes: Record<string,number[]> = {
  dot:[1,3],dash:[4,3],lgDash:[8,3],dashDot:[4,3,1,3],lgDashDot:[8,3,1,3],lgDashDotDot:[8,3,1,3,1,3],
  sysDash:[3,1],sysDot:[1,1],sysDashDot:[3,1,1,1],sysDashDotDot:[3,1,1,1,1,1],
};
export function dashOf(line: Element | undefined,width: number,round: boolean) {
  const custom = children(child(line,'custDash'),'ds').flatMap(ds => [Number(attr(ds,'d'))/100000 || 0,Number(attr(ds,'sp'))/100000 || 0]);
  const pattern = custom.length ? custom : dashes[attr(child(line,'prstDash'),'val')];
  // Los extremos redondos alargan el trazo un grosor completo.
  return pattern?.map((n,i) => Math.max(round && i%2 === 0 ? .01 : 0,round ? n+(i%2 ? 1 : -1) : n)*Math.max(width,.75)).join(' ');
}

/** Tramas de 8x8 (una fila por byte) usadas por los rellenos de patrón de Office. */
const pattern = (hex: string) => hex.match(/../g)!.map(row => parseInt(row,16));
export const patterns: Record<string,number[]> = Object.fromEntries(Object.entries({
  pct5:'8000000008000000',pct10:'8000080080000800',pct20:'8800220088002200',pct25:'8822882288228822',pct30:'aa44aa11aa44aa11',
  pct40:'aa55aa51aa55aa15',pct50:'aa55aa55aa55aa55',pct60:'ee55bb55ee55bb55',pct70:'77dd77dd77dd77dd',pct75:'77ffddff77ffddff',
  pct80:'eff7feff7fbfdfff',pct90:'ffffff7ffffffff7',horz:'ff00000000000000',vert:'8080808080808080',ltHorz:'ff000000ff000000',ltVert:'8888888888888888',
  dkHorz:'ffff0000ffff0000',dkVert:'cccccccccccccccc',narHorz:'ff00ff00ff00ff00',narVert:'aaaaaaaaaaaaaaaa',dashHorz:'f00000000f000000',dashVert:'8080808008080808',
  cross:'ff80808080808080',dnDiag:'8040201008040201',upDiag:'0102040810204080',ltDnDiag:'8844221188442211',ltUpDiag:'1122448811224488',
  dkDnDiag:'cc663399cc663399',dkUpDiag:'3366cc993366cc99',wdDnDiag:'c1e070381c0e0783',wdUpDiag:'c183070e1c3870e0',dashDnDiag:'0000884422110000',dashUpDiag:'0000112244880000',
  diagCross:'8142241818244281',smCheck:'9966669999666699',lgCheck:'f0f0f0f00f0f0f0f',smGrid:'ff888888ff888888',lgGrid:'ff80808080808080',dotGrid:'aa00800080008000',
  smConfetti:'8010022001084004',lgConfetti:'8d0cc0d81b0330b1',horzBrick:'ff808080ff080808',diagBrick:'0102040818244281',solidDmnd:'10387cfe7c381000',
  openDmnd:'8244281028448201',dotDmnd:'8000220008002200',plaid:'aa55aa55f0f0f0f0',sphere:'779890f877898f8f',weave:'8854224588145122',divot:'0010080010008001',
  shingle:'0304844830010204',wave:'0018a5c00018a5c0',trellis:'ff66ff99ff66ff99',zigZag:'8142241881422418',
}).map(([name,hex]) => [name,pattern(hex)]));
