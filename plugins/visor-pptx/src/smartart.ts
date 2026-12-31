/**
 * Motor de SmartArt: interpreta la definición de diseño que acompaña al diagrama (`layoutDef`) y compone el mismo
 * dibujo que PowerPoint guarda junto a él. Sólo se usa cuando el archivo no trae ese dibujo.
 * Medidas en milímetros; fuentes y márgenes, en puntos.
 */
import { geometryOf } from './geometry';
import { attr, child, children, descendants, ns, num, serialize } from './xml';

type Point = { id: string; type: string; el?: Element; parent?: Point; kids: Point[]; pres?: Element };
type Rule = { el: Element; owner: Node };
type Node = {
  name: string; def: Element; point: Point; parent?: Node; kids: Node[]; vars: Map<string,string>;
  alg: string; params: Map<string,string>; shape?: Element; texts: Point[]; constraints: Element[]; rules: Element[]; label: string;
  by: Record<string,Node>; square: number; v: Record<string,number>; over: Record<string,number>; cap: number; scale: number;
  x: number; y: number; w: number; h: number; turn: number; pres?: Element; path?: string; hidden?: boolean; index: number; count: number;
};
export type Measure = ((text: string,size: number,bold: boolean) => number) & { line: number };
export type SmartArt = { data: Document; layout: Document; colors?: Document; style?: Document; width: number; height: number; measure: Measure };

const MM = 36000, PT = 12700, MM_PT = PT/MM;
const own = (node: Element | undefined,name: string,fallback = '') => attr(node,name,fallback);
const list = (value: string) => value.split(/[\s,]+/).filter(Boolean);

/* ---------- Modelo de datos ---------- */

function readModel(data: Document) {
  const points = new Map<string,Point>();
  for (const el of descendants(data,'pt')) points.set(attr(el,'modelId'),{id:attr(el,'modelId'),type:attr(el,'type','node'),el,kids:[]});
  const links = descendants(data,'cxn'), order = (key: string) => (a: Element,b: Element) => num(a,key)-num(b,key);
  for (const link of links.filter(item => attr(item,'type','parOf') === 'parOf').sort(order('srcOrd'))) {
    const from = points.get(attr(link,'srcId')), to = points.get(attr(link,'destId'));
    if (!from || !to || to.parent) continue;
    const bridge = (key: string,type: string) => {
      const found = points.get(attr(link,key)) ?? {id:attr(link,'modelId')+type,type,kids:[]};
      found.parent = from;
      return found;
    };
    to.parent = from;
    from.kids.push(bridge('parTransId','parTrans'),to,bridge('sibTransId','sibTrans'));
  }
  const drawn = new Map<string,Element[]>();
  for (const link of links.filter(item => attr(item,'type') === 'presParOf').sort(order('srcOrd'))) {
    const to = points.get(attr(link,'destId'))?.el;
    if (to) drawn.set(attr(link,'srcId'),[...drawn.get(attr(link,'srcId')) ?? [],to]);
  }
  return {doc:[...points.values()].find(item => item.type === 'doc'),points,drawn};
}

const kinds: Record<string,(type: string) => boolean> = {
  all:() => true,node:type => type === 'node' || type === 'asst',norm:type => type === 'node',nonAsst:type => type === 'node',
  nonNorm:type => type !== 'node',asst:type => type === 'asst',doc:type => type === 'doc',parTrans:type => type === 'parTrans',sibTrans:type => type === 'sibTrans',
};
const below = (point: Point): Point[] => point.kids.flatMap(item => [item,...below(item)]);
function along(point: Point,axis: string): Point[] {
  const around = point.parent?.kids ?? [], at = around.indexOf(point);
  const above: Point[] = [];
  for (let up = point.parent; up; up = up.parent) above.push(up);
  switch (axis) {
    case 'self': return [point];
    case 'ch': return point.kids;
    case 'des': return below(point);
    case 'desOrSelf': return [point,...below(point)];
    case 'par': return point.parent ? [point.parent] : [];
    case 'ancst': return above;
    case 'ancstOrSelf': return [point,...above];
    case 'followSib': return around.slice(at+1);
    case 'precedSib': return at < 0 ? [] : around.slice(0,at);
    case 'follow': return around.slice(at+1).flatMap(item => [item,...below(item)]);
    case 'preced': return at < 0 ? [] : around.slice(0,at);
    case 'root': return [above[above.length-1] ?? point];
    default: return [];
  }
}
/** Recorre una cadena de ejes («ch desOrSelf») con sus filtros de tipo, inicio, número y paso. */
function select(point: Point,el: Element,hideLast = false): Point[] {
  const axes = list(attr(el,'axis')), at = (key: string,i: number,fallback: string) => { const all = list(attr(el,key)); return all[i] ?? all[all.length-1] ?? fallback; };
  let found = axes.length ? [point] : [];
  axes.forEach((axis,i) => {
    const type = kinds[at('ptType',i,'all')] ?? kinds.all, start = Number(at('st',i,'1')) || 1, count = Number(at('cnt',i,'0')) || 0, step = Number(at('step',i,'1')) || 1;
    found = found.flatMap(from => {
      let next = along(from,axis).filter(item => type(item.type));
      if (hideLast) next = next.filter(item => item.type !== 'sibTrans' || item !== item.parent?.kids[item.parent.kids.length-1]);
      const picked: Point[] = [];
      for (let n = start < 0 ? next.length+start : start-1; n >= 0 && n < next.length; n += step) picked.push(next[n]);
      next = picked;
      return count ? next.slice(0,count) : next;
    });
  });
  return found;
}
const depthOf = (point: Point): number => point.kids.filter(item => kinds.node(item.type)).reduce((max,item) => Math.max(max,1+depthOf(item)),0);

/* ---------- Árbol de presentación ---------- */

function build(input: SmartArt) {
  const { doc, drawn } = readModel(input.data);
  const rootDef = child(input.layout.documentElement,'layoutNode');
  if (!doc || !rootDef) return;
  const loops = new Map(descendants(rootDef,'forEach').map(item => [attr(item,'name'),item]));
  const all: Node[] = [];
  const variable = (node: Node | undefined,name: string): string => {
    for (let at = node; at; at = at.parent) { const value = at.vars.get(name); if (value !== undefined) return value; }
    return ({dir:'norm',hierBranch:'std',orgChart:'0',bulletEnabled:'0',chMax:'-1',chPref:'-1'} as Record<string,string>)[name] ?? '';
  };
  const holds = (node: Node,point: Point,el: Element) => {
    const func = attr(el,'func'), op = attr(el,'op'), wanted = attr(el,'val');
    let value: string | number = 0;
    if (func === 'var') value = variable(node,attr(el,'arg'));
    else {
      const found = select(point,el);
      const peers = point.parent?.kids.filter(item => kinds.node(item.type) === kinds.node(point.type) && (kinds.node(point.type) || item.type === point.type)) ?? [point];
      const at = peers.indexOf(point)+1;
      if (func === 'cnt') value = found.length;
      else if (func === 'pos') value = at;
      else if (func === 'revPos') value = peers.length-at+1;
      else if (func === 'posEven') value = at%2 === 0 ? 1 : 0;
      else if (func === 'posOdd') value = at%2;
      else if (func === 'depth') value = along(point,'ancst').length;
      else if (func === 'maxDepth') value = depthOf(point);
    }
    const a = Number(value), b = Number(wanted), text = !Number.isFinite(b) || !Number.isFinite(a);
    if (op === 'equ') return text ? String(value) === wanted : a === b;
    if (op === 'neq') return text ? String(value) !== wanted : a !== b;
    return op === 'gt' ? a > b : op === 'lt' ? a < b : op === 'gte' ? a >= b : op === 'lte' ? a <= b : false;
  };
  const create = (def: Element,point: Point,parent: Node | undefined,pres: Element | undefined): Node => {
    const props = child(pres,'prSet');
    const node: Node = {name:attr(def,'name'),def,point,parent,kids:[],vars:new Map(),alg:'',params:new Map(),texts:[],constraints:[],rules:[],
      label:attr(props,'presStyleLbl') || attr(def,'styleLbl'),by:{},square:0,v:{},over:{},cap:Infinity,scale:1,x:0,y:0,w:0,h:0,turn:0,pres,
      index:num(props,'presStyleIdx',-1),count:num(props,'presStyleCnt')};
    all.push(node);
    for (const item of children(child(def,'varLst'))) node.vars.set(item.localName,attr(item,'val',item.localName === 'dir' ? 'norm' : ''));
    for (const item of children(child(props,'presLayoutVars'))) node.vars.set(item.localName,attr(item,'val',item.localName === 'dir' ? 'norm' : node.vars.get(item.localName) ?? ''));
    if (all.length > 4000) throw new Error('SmartArt demasiado grande');
    const waiting = [...drawn.get(attr(pres,'modelId')) ?? []];
    let mapped = false;
    const walk = (el: Element,at: Point,depth: number) => {
      if (depth > 60) return;
      for (const item of children(el)) switch (item.localName) {
        case 'alg': node.alg = attr(item,'type'); node.params = new Map(children(item,'param').map(p => [attr(p,'type'),attr(p,'val')])); break;
        case 'shape': node.shape = item; break;
        case 'presOf': node.texts = select(at,item); mapped = true; break;
        case 'constrLst': node.constraints.push(...children(item,'constr')); break;
        case 'ruleLst': node.rules.push(...children(item,'rule')); break;
        case 'choose': {
          const hit = children(item,'if').find(option => holds(node,at,option)) ?? child(item,'else');
          if (hit) walk(hit,at,depth+1);
          break;
        }
        case 'forEach': {
          const body = attr(item,'ref') ? loops.get(attr(item,'ref')) : item;
          const source = attr(item,'axis') ? item : body;
          if (body && source) for (const next of select(at,source,attr(source,'hideLastTrans',"1") !== '0' && attr(source,'hideLastTrans') !== 'false')) walk(body,next,depth+1);
          break;
        }
        case 'layoutNode': {
          const name = attr(item,'name');
          const match = waiting.findIndex(other => { const set = child(other,'prSet'); return attr(set,'presName') === name && attr(set,'presAssocID') === at.id; });
          node.kids.push(create(item,at,node,match < 0 ? undefined : waiting.splice(match,1)[0]));
        }
      }
    };
    walk(def,point,0);
    // Los diseños de 2007 pueden no decir de quién es el texto: es del propio punto.
    if (!mapped && node.alg === 'tx') node.texts = [point];
    return node;
  };
  const start = [...input.data.getElementsByTagName('*')].find(el => el.localName === 'pt' && attr(el,'type') === 'pres' && attr(child(el,'prSet'),'presAssocID') === doc.id && attr(child(el,'prSet'),'presName') === attr(rootDef,'name'));
  const root = create(rootDef,doc,undefined,start);
  // Sin posición guardada se numera por orden de aparición dentro de cada estilo.
  const seen = new Map<string,Node[]>();
  for (const node of all) if (node.label) seen.set(node.label,[...seen.get(node.label) ?? [],node]);
  for (const group of seen.values()) group.forEach((node,i) => { if (node.index < 0) { node.index = i; node.count = group.length; } });
  return {root,all};
}

/* ---------- Restricciones ---------- */

const under = (node: Node): Node[] => node.kids.flatMap(item => [item,...under(item)]);
function targets(node: Node,scope: string,name: string,type: string) {
  const pool = scope === 'ch' ? node.kids : scope === 'des' ? under(node) : [node];
  return pool.filter(item => (!name || item.name === name) && (scope === '' || scope === 'self' || !type || type === 'all' || kinds[type]?.(item.point.type)));
}
const fonts = new Set(['primFontSz','secFontSz']);
/** Tamaño efectivo: con relación de aspecto, el nodo compuesto se encoge dentro del hueco que le toca. */
function size(node: Node): [number,number] {
  let w = node.over.w ?? node.v.w ?? (node.v.l !== undefined && node.v.r !== undefined ? node.v.r-node.v.l : undefined) ?? (node.parent ? size(node.parent)[0]/node.scale : 0);
  let h = node.over.h ?? node.v.h ?? (node.v.t !== undefined && node.v.b !== undefined ? node.v.b-node.v.t : undefined) ?? (node.parent ? size(node.parent)[1]/node.scale : 0);
  if (node.over.w === undefined) w += node.v.wOff ?? 0;
  if (node.over.h === undefined) h += (node.v.hOff ?? 0)+(node.v.h === undefined && node.v.b !== undefined ? node.v.bOff ?? 0 : 0);
  // Un alto sin límite significa «lo que ocupe su contenido».
  if (h === Infinity) h = node.kids.reduce((sum,item) => { const at = size(item)[1]; return /^from[TB]$/.test(node.params.get('linDir') ?? '') ? sum+at : Math.max(sum,at); },0)/node.scale;
  const ratio = Number(node.params.get('ar'));
  if (node.alg === 'composite' && ratio > 0 && w > 0 && h > 0) if (w/h > ratio) w = h*ratio; else h = w/ratio;
  return [w*node.scale,h*node.scale];
}
function value(node: Node,type: string,self: boolean): number | undefined {
  const v = node.v, [w,h] = ['w','h','l','t','r','b','ctrX','ctrY'].includes(type) ? size(node) : [0,0];
  switch (type) {
    case 'w': return w;
    case 'h': return h;
    case 'l': return self ? 0 : v.l ?? (v.ctrX !== undefined ? v.ctrX-w/2 : v.r !== undefined ? v.r-w : 0);
    case 't': return self ? 0 : v.t ?? (v.ctrY !== undefined ? v.ctrY-h/2 : v.b !== undefined ? v.b-h : 0);
    case 'r': return self ? w : v.r ?? value(node,'l',false)!+w;
    case 'b': return self ? h : v.b ?? value(node,'t',false)!+h;
    case 'ctrX': return self ? w/2 : v.ctrX ?? value(node,'l',false)!+w/2;
    case 'ctrY': return self ? h/2 : v.ctrY ?? value(node,'t',false)!+h/2;
    case 'primFontSz': return Math.min(v.primFontSz ?? 65,node.cap);
    case 'secFontSz': return v.secFontSz ?? value(node,'primFontSz',false)!*.78;
    default: return v[type];
  }
}
function solve(all: Node[]) {
  // Diseños de 2007 que nunca igualan el cuerpo de forma explícita: cada nivel comparte el menor.
  const loose = !all.some(node => node.constraints.some(rule => attr(rule,'type') === 'primFontSz' && attr(rule,'op') === 'equ'));
  for (const node of all) { node.v = {}; node.by = {}; node.square = 0; node.scale = 1; }
  for (let pass = 0; pass < 4; pass++) for (const node of all) {
    const capped: (() => void)[] = [];
    for (const rule of node.constraints) {
      const type = attr(rule,'type'), op = attr(rule,'op','none'), reference = attr(rule,'refType'), fact = num(rule,'fact',1);
      const group = targets(node,attr(rule,'for'),attr(rule,'forName'),attr(rule,'ptType'));
      if (!group.length) continue;
      const related = !!reference && reference !== 'none', given = attr(rule,'val');
      if (!related && !given) {
        if (fonts.has(type)) { if (op !== 'equ') continue; }
        else if (op === 'equ') continue;
        else if (/^user/.test(type) || ['w','h'].includes(type) && (op !== 'none' || group.some(item => item.alg === 'tx' || item.kids.length))) continue;
      }
      const scope = attr(rule,'refFor'), from = related ? targets(node,scope,attr(rule,'refForName'),attr(rule,'refPtType'))[0] : undefined;
      if (related && !from) continue;
      const apply = () => {
        const base = from ? value(from,reference,scope === '' || scope === 'self') : given === 'INF' ? Infinity : fonts.has(type) ? num(rule,'val',65) : num(rule,'val');
        if (base === undefined) return;
        const amount = base*fact;
        for (const item of group) {
          // Un valor suelto del propio nodo es sólo un punto de partida: manda lo que diga su antecesor.
          if (!related && item === node && item.by[type] && item.by[type] !== node) continue;
          const now = item.v[type];
          if (op === 'lte') item.v[type] = Math.min(now ?? value(item,type,false) ?? Infinity,amount);
          else if (op === 'gte') item.v[type] = Math.max(now ?? value(item,type,false) ?? -Infinity,amount);
          else { item.v[type] = amount; item.by[type] = node; }
          // «h igual a w» ata las dos medidas: si después se limita una, la otra la sigue.
          if (op === 'equ' && from === item && type === 'h' && reference === 'w') item.square = fact;
          else if (item.square && type === 'h' && op === 'lte' && item.v.w !== undefined) item.v.w = Math.min(item.v.w,item.v.h/item.square);
        }
        if (type === 'primFontSz' && (op === 'equ' || op === 'lte' && loose && group.length > 1)) {
          const low = Math.min(...group.map(item => value(item,'primFontSz',false)!));
          for (const item of group) item.v.primFontSz = low;
        }
      };
      apply();
      if (op !== 'none') capped.push(apply);
    }
    for (const again of capped) again();
    const props = child(node.pres,'prSet');
    if (pass === 3) {
      const sx = num(props,'custScaleX',100000)/1e5, sy = num(props,'custScaleY',100000)/1e5;
      if (sx !== 1) node.v.w = size(node)[0]*sx;
      if (sy !== 1) node.v.h = size(node)[1]*sy;
    }
  }
}

/* ---------- Texto ---------- */

/** Un hueco sin rellenar mide lo que su texto provisional («[Texto]»), aunque no se muestre. */
const textOf = (point: Point) => {
  const lines = children(child(point.el,'t'),'p').map(p => descendants(p,'t').map(t => t.textContent ?? '').join('')), props = child(point.el,'prSet');
  return lines.some(Boolean) || !on(attr(props,'phldr')) ? lines : [attr(props,'phldrT') || '[Texto]'];
};
const on = (value: string) => value === '1' || value === 'true';
type Line = { point: Point; level: number; minor: boolean; el: Element; text: string };
function linesOf(node: Node): Line[] {
  if (!node.texts.length) return [];
  const depth = (point: Point) => along(point,'ancst').length, top = Math.min(...node.texts.map(depth));
  return node.texts.flatMap(point => children(child(point.el,'t'),'p').map((el,i) => ({point,level:depth(point)-top,minor:depth(point) > depth(node.point),el,text:textOf(point)[i] ?? ''})));
}
const bulletFrom = (node: Node) => { const wanted = Number(node.params.get('stBulletLvl')); return Number.isFinite(wanted) && node.params.has('stBulletLvl') ? wanted : 2; };
const spacingOf = (node: Node,key: string,fallback: number) => Number(node.params.get(key) ?? fallback)/100;
function margins(node: Node): [number,number,number,number] {
  const font = value(node,'primFontSz',false)!;
  return (['tMarg','rMarg','bMarg','lMarg'] as const).map(key => node.v[key] ?? font*.56*(key === 'lMarg' || key === 'rMarg' ? .5 : .5)) as [number,number,number,number];
}
/** Hueco para el texto dentro de la figura, en milímetros. */
function textBox(node: Node): [number,number,number,number] {
  const type = attr(node.shape,'type');
  if (!type || type === 'none' || type === 'conn' || type === 'rect') return [0,0,node.w,node.h];
  const [l,t,r,b] = geometryOf(presetOf(node),undefined,'rect',node.w,node.h).rect;
  return [l,t,r,b];
}
/** Cuerpo de los niveles inferiores: el que diga el diseño o el 78 % del principal. */
const minorOf = (node: Node,font: number) => {
  const given = node.v.secFontSz, main = node.v.primFontSz;
  return Math.max(1,given === undefined ? Math.round(font*.78) : main === undefined ? Math.min(font,Math.round(given)) : Math.min(font,Math.round(given*font/main)));
};
/** Alto del texto a un cuerpo dado; infinito si alguna palabra no cabe a lo ancho. */
function tall(node: Node,lines: Line[],font: number,width: number,measure: Measure) {
  const second = minorOf(node,font);
  let height = 0;
  lines.forEach((line,i) => {
    const bullet = line.level+1 >= bulletFrom(node), body = line.minor ? second : font, indent = bullet ? line.level*0+body*.62*Math.max(1,line.level+2-bulletFrom(node)) : 0;
    const room = width-indent, gap = measure(' ',body,false);
    let rows = 1, used = 0;
    for (const word of line.text.split(/\s+/)) {
      const wide = measure(word,body,false);
      if (wide > room) { height = Infinity; return; }
      if (used && used+gap+wide > room) { rows++; used = wide; } else used += (used ? gap : 0)+wide;
    }
    height += rows*body*.9*measure.line;
    if (i < lines.length-1) height += body*(line.level ? spacingOf(node,'lnSpAfChP',15) : spacingOf(node,'lnSpAfParP',35));
  });
  return height;
}
function room(node: Node): [number,number] {
  const [l,t,r,b] = textBox(node), [mt,mr,mb,ml] = margins(node), side = Math.abs(node.turn%180) === 90;
  const w = (r-l)/MM_PT, h = (b-t)/MM_PT;
  return side ? [h-ml-mr,w-mt-mb] : [w-ml-mr,h-mt-mb];
}
/** Ajusta cuerpo o alto según las reglas del nodo y las que le imponen sus antecesores. Devuelve si algo ha cambiado. */
function fit(node: Node,measure: Measure) {
  const lines = linesOf(node), before = value(node,'primFontSz',false)!;
  let font = Math.floor(before), changed = false;
  if (!lines.length) return false;
  const elastic = node.over.h === undefined && linked(node,'h');
  /** Alto que ocupa y alto disponible a un cuerpo dado; los márgenes y, si procede, el alto van ligados al cuerpo. */
  const need = (at: number,follow: boolean) => {
    const keep = node.cap, saved = {...node.v}, tallness = node.h, ratio = at/before;
    node.cap = Math.min(node.cap,at);
    for (const key of ['tMarg','rMarg','bMarg','lMarg']) if (node.v[key] !== undefined && linked(node,key)) node.v[key] *= ratio;
    if (follow) node.h *= ratio;
    const [w,h] = room(node), high = tall(node,lines,at,w,measure);
    node.v = saved; node.cap = keep; node.h = tallness;
    return high-h;
  };
  const letters = (low: number) => {
    if (need(font,elastic) <= .01) return;
    let at = font;
    while (at > low && need(at,elastic) > .01) at--;
    // Si alto y texto encogen a la par nunca cabría: el alto se queda como estaba y cede sólo el texto.
    if (elastic && need(at,true) > .01) {
      const fixed = node.h*(font-1)/font;
      for (let up: Node | undefined = node; up; up = up.parent) for (const rule of up.constraints) {
        // Los vecinos cuyo alto salía de este mismo cuerpo se quedan también como estaban.
        if (attr(rule,'type') !== 'h' || !/FontSz/.test(attr(rule,'refType')) || !targets(up,attr(rule,'refFor'),attr(rule,'refForName'),attr(rule,'refPtType')).includes(node)) continue;
        for (const item of targets(up,attr(rule,'for'),attr(rule,'forName'),attr(rule,'ptType'))) if (item !== node && item.over.h === undefined) item.over.h = size(item)[1]*(font-1)/font;
      }
      node.over.h = fixed; node.h = fixed; changed = true; at = font;
      while (at > low && need(at,false) > .01) at--;
    }
    font = at;
  };
  for (let up = node.parent; up; up = up.parent) for (const rule of up.rules)
    if (attr(rule,'type') === 'primFontSz' && targets(up,attr(rule,'for'),attr(rule,'forName'),attr(rule,'ptType')).includes(node)) letters(num(rule,'val',5));
  for (const rule of node.rules) {
    const type = attr(rule,'type'), limit = attr(rule,'val'), factor = Number(attr(rule,'fact')), over = need(font,false);
    if (over <= .01) break;
    if (attr(rule,'for') && attr(rule,'for') !== 'self') continue;
    if (type === 'primFontSz' || type === 'secFontSz') letters(Number(limit) || 5);
    else if (type === 'h' && Number.isFinite(over)) {
      const next = Math.min(node.h+over*MM_PT,limit === 'INF' ? Infinity : factor > 0 ? (node.v.h ?? node.h)*factor : Number(limit) || Infinity);
      if (Math.abs(next-(node.over.h ?? node.h)) > .01) { node.over.h = next; node.h = next; changed = true; }
    }
  }
  if (font < before-.01) { node.cap = font; changed = true; }
  return changed;
}
/** ¿Depende esta medida del cuerpo de letra, por una restricción propia o de un antecesor? */
function linked(node: Node,key: string) {
  for (let up: Node | undefined = node; up; up = up.parent) for (const item of up.constraints)
    if (attr(item,'type') === key && attr(item,'op','none') === 'none' && /FontSz/.test(attr(item,'refType')) && targets(up,attr(item,'for'),attr(item,'forName'),attr(item,'ptType')).includes(node)) return true;
  return false;
}

/* ---------- Colocación ---------- */

const isLink = (node: Node) => node.alg === 'conn';
function shrink(node: Node,f: number) {
  if (f === 1) return;
  for (const key of Object.keys(node.v)) if (!fonts.has(key) && !/Marg$/.test(key)) node.v[key] *= f;
  for (const key of Object.keys(node.over)) node.over[key] *= f;
  if (node.v.w === undefined && node.over.w === undefined || node.v.h === undefined && node.over.h === undefined) node.scale *= f;
  for (const item of node.kids) shrink(item,f);
}
/** Tras encoger al padre, los hijos sin tamaño propio ya lo heredan: se anula su factor. */
function settle(node: Node,x: number,y: number) {
  node.scale = 1;
  [node.w,node.h] = [node.w || size(node)[0],node.h || size(node)[1]];
  node.x = x; node.y = y;
}
const align = (mode: string | undefined,free: number) => mode === 'l' || mode === 't' ? 0 : mode === 'r' || mode === 'b' ? free : free/2;

function arrange(node: Node): boolean {
  const { w:W, h:H } = node;
  const place = (item: Node,x: number,y: number,w: number,h: number) => { item.x = x; item.y = y; item.w = w; item.h = h; };
  let changed = false;
  const solid = node.kids.filter(item => !isLink(item));
  if (!node.parent && node.alg === 'lin' && nestedTable(node)) return table(node,W,H);
  if (node.alg === 'lin') changed = linear(node,place) || changed;
  else if (node.alg === 'snake') snake(node,place);
  else if (node.alg === 'cycle') cycle(node,place);
  else if (node.alg === 'pyra') pyramid(node,place);
  else if (node.alg === 'hierChild' || node.alg === 'hierRoot') {
    const tree = branch(node), f = Math.min(1,W/tree.w,H/tree.h);
    if (f < 1) shrink(node,f);
    const real = f < 1 ? branch(node) : tree;
    const free = [W-real.w,H-real.h];
    spread(node,real,free[0]/2,free[1]/2,place);
    node.w = W; node.h = H;
    return changed;
  } else {
    for (const item of solid) {
      const [w,h] = size(item);
      let x = value(item,'l',false)!, y = value(item,'t',false)!;
      if (item.alg === 'composite' && item.params.has('ar')) {
        x += ((item.v.w ?? W)-w)/2; y += ((item.v.h ?? H)-h)/2;
      }
      place(item,x+(item.v.ctrXOff ?? 0)+(item.v.lOff ?? 0),y+(item.v.ctrYOff ?? 0)+(item.v.tOff ?? 0),w,h);
    }
    // El conjunto se centra en su hueco salvo que el diseño pida otra cosa.
    const seen = solid.filter(item => item.w > 0 && item.h > 0);
    if (seen.length && node.alg === 'composite') {
      const l = Math.min(...seen.map(item => item.x)), r = Math.max(...seen.map(item => item.x+item.w)), t = Math.min(...seen.map(item => item.y)), b = Math.max(...seen.map(item => item.y+item.h));
      const dx = node.params.get('horzAlign') === 'none' ? 0 : align(node.params.get('horzAlign'),W-(r-l))-l, dy = node.params.get('vertAlign') === 'none' ? 0 : align(node.params.get('vertAlign'),H-(b-t))-t;
      for (const item of solid) { item.x += dx; item.y += dy; }
    }
  }
  for (const item of node.kids) if (!isLink(item)) changed = arrange(item) || changed;
  return changed;
}

/** Jerarquía en tabla: filas dentro de columnas dentro de filas, donde cada caja abarca a todas sus descendientes. */
const nestedTable = (node: Node) => node.kids.length > 0 && node.kids.every(item => item.alg === 'sp' || item.alg === 'lin' && item.kids[0]?.alg === 'tx' && item.kids.slice(1).every(kid => kid.alg === 'sp' || kid.alg === 'lin' && kid.kids.some(deep => deep.alg === 'lin' && deep.kids[0]?.alg === 'tx')))
  && node.kids.some(item => item.kids.some(kid => kid.alg === 'lin'));
function table(node: Node,W: number,H: number) {
  const across = (item: Node) => !/^from[TB]$/.test(item.params.get('linDir') ?? '');
  const natural = (item: Node): [number,number] => {
    if (item.alg !== 'lin') return size(item);
    const all = item.kids.map(natural), sum = (i: 0 | 1) => all.reduce((a,b) => a+b[i],0), most = (i: 0 | 1) => item.kids.reduce((max,kid,k) => kid.alg === 'sp' ? max : Math.max(max,all[k][i]),0);
    return across(item) ? [sum(0),most(1)] : [most(0),sum(1)];
  };
  const [w,h] = natural(node), fx = Math.min(1,W/w), fy = Math.min(1,H/h);
  // Si el diseño fija el ancho de cada columna, los hermanos se reparten a partes iguales el de su antecesora.
  const even = node.kids[0].kids.some(row => row.kids.some(item => item.alg === 'lin' && item.v.w !== undefined));
  const put = (item: Node,x: number,y: number,wide: number) => {
    const [nw,nh] = natural(item);
    [item.x,item.y,item.w,item.h] = [x,y,item.alg === 'tx' ? wide : nw*fx,nh*fy];
    let at = 0;
    const kids = across(item) && item.params.get('linDir') === 'fromR' ? [...item.kids].reverse() : item.kids;
    if (even && item !== node && item.alg === 'lin') {
      item.w = wide;
      const gap = (kid: Node) => across(item) && kid.alg === 'sp' ? natural(kid)[0]*fx : 0, share = (wide-kids.reduce((sum,kid) => sum+gap(kid),0))/Math.max(1,kids.filter(kid => kid.alg !== 'sp').length);
      for (const kid of kids) {
        const own = kid.alg === 'sp' ? gap(kid) : share;
        if (across(item)) { put(kid,at,0,own); at += own; } else { put(kid,0,at,wide); at += natural(kid)[1]*fy; }
      }
    } else if (item.alg === 'lin') for (const kid of kids) { const [kw,kh] = natural(kid); if (across(item)) { put(kid,at,0,kw*fx); at += kw*fx; } else { put(kid,0,at,item.w); at += kh*fy; } }
  };
  put(node,node.x,node.y,W);
  [node.w,node.h] = [W,H];
  return false;
}
type Place = (node: Node,x: number,y: number,w: number,h: number) => void;
function linear(node: Node,place: Place) {
  const { w:W, h:H } = node, way = node.params.get('linDir') ?? 'fromL', across = way === 'fromL' || way === 'fromR';
  const items = node.kids, sizes = () => items.map(item => size(item));
  const long = (all: [number,number][]) => all.reduce((sum,item) => sum+(across ? item[0] : item[1]),0);
  const wide = (all: [number,number][]) => all.reduce((max,item,i) => isLink(items[i]) ? max : Math.max(max,across ? item[1] : item[0]),0);
  let all = sizes(), total = long(all), changed = false;
  const span = across ? W : H, depth = across ? H : W, key = across ? 'w' : 'h';
  if (total > span*1.0001) {
    const flexible = node.rules.filter(rule => attr(rule,'type') === key && attr(rule,'for') === 'ch');
    const loose = new Set(flexible.flatMap(rule => targets(node,'ch',attr(rule,'forName'),attr(rule,'ptType'))));
    const letters = node.rules.filter(rule => attr(rule,'type') === 'primFontSz');
    if (loose.size) {
      // La regla deja ceder sólo a algunos hijos; los demás dependen de ellos o mantienen su medida.
      const soft = items.reduce((sum,item,i) => sum+(loose.has(item) || tied(node,item,loose,key) ? all[i][across ? 0 : 1] : 0),0), f = Math.max(0,(span-(total-soft))/soft);
      items.forEach((item,i) => { if (loose.has(item) || tied(node,item,loose,key)) { item.over[key] = all[i][across ? 0 : 1]*f; if (f < .9999) changed = true; } });
      all = sizes(); total = long(all);
    } else if (letters.length) {
      const fontsOf = letters.flatMap(rule => targets(node,attr(rule,'for'),attr(rule,'forName'),attr(rule,'ptType')));
      const low = Math.min(...letters.map(rule => num(rule,'val',5))), now = Math.min(...fontsOf.map(item => value(item,'primFontSz',false)!));
      if (now > low) { const next = Math.max(low,Math.min(now-1,Math.floor(now*Math.max(.5,span/total)))); for (const item of fontsOf) item.cap = Math.min(item.cap,next); changed = true; }
    }
  }
  const both = node.params.get('fallback') === '2D', f = Math.min(1,span/total,both && wide(all) > depth ? depth/wide(all) : 1);
  if (f < .9999 && !changed) {
    if (both) { for (const item of items) shrink(item,f); all = all.map(([w,h]) => [w*f,h*f]); total = long(all); }
    // Lo normal es ceder sólo en el sentido de la fila y recalcular lo que dependa de ello.
    else { for (const [i,item] of items.entries()) item.over[key] = all[i][across ? 0 : 1]*f; changed = true; }
  }
  const back = way === 'fromR' || way === 'fromB', most = wide(all);
  const off = align(node.params.get(across ? 'horzAlign' : 'vertAlign'),span-total), side = align(node.params.get(across ? 'vertAlign' : 'horzAlign'),depth-most);
  let at = off;
  items.forEach((item,i) => {
    const [w,h] = all[i], step = across ? w : h, at2 = back ? span-at-step : at;
    const cross = side+align(node.params.get(across ? 'nodeVertAlign' : 'nodeHorzAlign'),most-(across ? h : w));
    if (across) place(item,at2,cross,w,h); else place(item,cross,at2,w,h);
    at += step;
  });
  return changed;
}
/** ¿Depende el tamaño de este hijo del de otro que puede ceder? */
const tied = (node: Node,item: Node,loose: Set<Node>,key: string) => node.constraints.some(rule => attr(rule,'type') === key && attr(rule,'refType') === key && attr(rule,'refFor') === 'ch' &&
  targets(node,attr(rule,'for'),attr(rule,'forName'),attr(rule,'ptType')).includes(item) && targets(node,'ch',attr(rule,'refForName'),attr(rule,'refPtType')).some(from => loose.has(from)));

function snake(node: Node,place: Place) {
  const { w:W, h:H } = node, items = node.kids.filter(item => !isLink(item) && item.alg !== 'sp'), gaps = node.kids.filter(item => item.alg === 'sp' || isLink(item));
  if (!items.length) return;
  const [w,h] = items.reduce(([a,b],item) => { const s = size(item); return [Math.max(a,s[0]),Math.max(b,s[1])]; },[0,0]);
  const row = (node.params.get('flowDir') ?? 'row') === 'row';
  const gap = gaps.length ? size(gaps[0])[row ? 0 : 1] : node.v.sibSp ?? 0, gapX = row ? gap : node.v.sp ?? gap, gapY = row ? node.v.sp ?? gap : gap;
  const n = items.length, mode = node.params.get('bkpt') ?? 'endCnv', fixed = Number(node.params.get('bkPtFixedVal')) || 1;
  let best = {f:0,cols:1,rows:n};
  for (let line = 1; line <= n; line++) {
    if (mode === 'fixed' && line !== Math.min(n,fixed)) continue;
    const other = Math.ceil(n/line), cols = row ? line : other, rows = row ? other : line;
    if (mode === 'bal' && line < other) continue;
    const f = Math.min(W/(cols*w+(cols-1)*gapX),H/(rows*h+(rows-1)*gapY));
    if (f > best.f*(row === cols > best.cols ? .9999 : 1.0001)) best = {f,cols,rows};
  }
  const f = Math.min(1,best.f), { cols, rows } = best;
  for (const item of node.kids) shrink(item,f);
  const cw = w*f, ch = h*f, gx = gapX*f, gy = gapY*f, wide = cols*cw+(cols-1)*gx, high = rows*ch+(rows-1)*gy;
  const start = node.params.get('grDir') ?? 'tL', left = align(node.params.get('horzAlign'),W-wide), top = align(node.params.get('vertAlign'),H-high);
  items.forEach((item,i) => {
    const line = row ? cols : rows, band = Math.floor(i/line);
    let at = i%line;
    const count = Math.min(line,n-band*line), short = line-count;
    let shift = node.params.get('off') === 'ctr' && short ? short*(row ? cw+gx : ch+gy)/2 : 0;
    if (node.params.get('contDir') === 'revDir' && band%2) { at = line-1-at; shift = 0; }
    let x = row ? at*(cw+gx)+shift : band*(cw+gx), y = row ? band*(ch+gy) : at*(ch+gy)+shift;
    if (/R$/.test(start)) x = wide-cw-x;
    if (/^b/.test(start)) y = high-ch-y;
    const s = size(item);
    const real: [number,number] = [Math.min(cw,s[0]),Math.min(ch,s[1])];
    place(item,left+x+(cw-real[0])/2,top+y+(ch-real[1])/2,real[0],real[1]);
  });
  for (const item of gaps) place(item,0,0,gx,gy);
}

function cycle(node: Node,place: Place) {
  const { w:W, h:H } = node, items = node.kids.filter(item => !isLink(item));
  const centre = node.params.get('ctrShpMap') === 'fNode' ? items.shift() : undefined;
  const start = Number(node.params.get('stAng') ?? 0), span = Number(node.params.get('spanAng') ?? 360), n = items.length;
  const closed = Math.abs(span) >= 360, step = span/Math.max(1,closed ? n : n-1), radians = Math.PI/180;
  const sizes = items.map(item => size(item)), most = sizes.reduce((max,s) => Math.max(max,s[0],s[1]),0);
  const gap = node.v.sibSp ?? 0, core = centre ? size(centre) : [0,0], turning = node.params.get('rotPath') === 'alongPath';
  /** Distancia del centro al borde en una dirección. */
  const reach = (item: Node | undefined,[w,h]: number[],angle: number) => item && rounded(item) || turning ? Math.min(w,h)/2 :
    Math.min(Math.abs(w/2/(Math.sin(angle) || 1e-9)),Math.abs(h/2/(Math.cos(angle) || 1e-9)));
  // El radio sale de la pareja de vecinos más apurada: entre sus bordes debe quedar la separación pedida.
  let radius = 0;
  for (let i = 0; n > 1 && i < (closed ? n : n-1); i++) {
    const j = (i+1)%n, middle = (start+step*(i+.5)+90)*radians;
    radius = Math.max(radius,(reach(items[i],sizes[i],middle)+reach(items[j],sizes[j],middle)+gap)/(2*Math.sin(Math.min(Math.PI/2,Math.abs(step)*radians/2))));
  }
  const free = node.rules.some(rule => attr(rule,'type') === 'diam');
  // El diámetro pedido es un mínimo: si los nodos no caben, el anillo crece.
  if (node.v.diam && !free) {
    const asked = Math.abs(node.v.diam)/2, grown = radius/asked;
    if (grown > 1) for (const item of node.kids) if (isLink(item)) for (const key of ['diam','wArH','hArH','stemThick']) if (item.v[key]) item.v[key] *= grown;
    radius = Math.max(radius,asked);
  }
  if (centre) radius = Math.max(radius,core[0]/2+(node.v.sp ?? 0)+most/2);
  const spots = items.map((_,i) => { const a = (start+step*i)*radians; return [Math.sin(a)*radius,-Math.cos(a)*radius]; });
  let box = [Infinity,Infinity,-Infinity,-Infinity];
  const include = (x: number,y: number,s: number[]) => { box = [Math.min(box[0],x-s[0]/2),Math.min(box[1],y-s[1]/2),Math.max(box[2],x+s[0]/2),Math.max(box[3],y+s[1]/2)]; };
  spots.forEach(([x,y],i) => include(x,y,sizes[i]));
  if (centre) include(0,0,core);
  const f = Math.min(1,W/(box[2]-box[0]),H/(box[3]-box[1]));
  const ox = W/2-(box[0]+box[2])/2*f, oy = H/2-(box[1]+box[3])/2*f;
  for (const item of node.kids) shrink(item,f);
  node.v.ring = radius*f; node.v.ringX = ox; node.v.ringY = oy;
  items.forEach((item,i) => {
    const w = sizes[i][0]*f, h = sizes[i][1]*f;
    place(item,ox+spots[i][0]*f-w/2,oy+spots[i][1]*f-h/2,w,h);
    if (node.params.get('rotPath') === 'alongPath') item.turn = start+step*i;
  });
  if (centre) place(centre,ox-core[0]*f/2,oy-core[1]*f/2,core[0]*f,core[1]*f);
}

function pyramid(node: Node,place: Place) {
  const { w:W, h:H } = node, items = node.kids.filter(item => !isLink(item)), flip = node.params.get('linDir') === 'fromT', n = items.length;
  const has = items.some(item => item.kids.some(kid => kid.name === node.params.get('pyraAcctBkgdNode')));
  const ratio = has ? node.v.pyraAcctRatio ?? .32 : 0, wide = W*(1-ratio), before = node.params.get('pyraAcctPos') === 'bef';
  items.forEach((item,i) => {
    const h = H/n, row = flip ? n-1-i : i, y = i*h, lw = wide*(row+1)/n, x = (before ? W-wide : 0)+(wide-lw)/2;
    place(item,x,y,lw,h);
    for (const kid of item.kids) {
      Object.assign(kid.v,{l:0,t:0,w:lw,h}); delete kid.v.ctrX; delete kid.v.ctrY;
      if (kid.name === node.params.get('pyraLvlNode')) { kid.path = 'trapezoid:'+wide/n/2/Math.min(lw,h); if (flip) kid.turn = 180; }
    }
  });
}

/* ---------- Jerarquías ---------- */

type Tree = { w: number; h: number; x: number; y: number; node: Node; kids: Tree[]; centre: number };
/** Mide una rama a tamaño natural; las posiciones son relativas a su propia caja. */
function branch(node: Node): Tree {
  const items = node.kids.filter(item => !isLink(item) && item.alg !== 'sp');
  if (node.alg === 'hierChild') {
    const way = node.params.get('linDir') ?? 'fromL', across = way === 'fromL' || way === 'fromR', gap = node.v.sibSp ?? 0;
    const second = node.params.get('secLinDir'), kids = items.map(branch).filter(item => item.w || item.h);
    if (!kids.length) return {w:0,h:0,x:0,y:0,node,kids:[],centre:0};
    if (way === 'fromR' || way === 'fromB') kids.reverse();
    const lay = (row: Tree[],flat: boolean,space: number,edge: string) => {
      const depth = Math.max(...row.map(item => flat ? item.h : item.w));
      let at = 0;
      for (const item of row) {
        const slack = depth-(flat ? item.h : item.w), side = edge === 'b' || edge === 'r' ? slack : 0;
        if (flat) { item.x = at; item.y = side; at += item.w+space; } else { item.y = at; item.x = side; at += item.h+space; }
      }
      return flat ? [at-space,depth] : [depth,at-space];
    };
    let w: number, h: number;
    if (second) {
      // Por parejas a ambos lados del eje de la raíz.
      const rows = node.v.secSibSp ?? gap, left = kids.filter((_,i) => i%2 === 0), right = kids.filter((_,i) => i%2), axis = Math.max(...left.map(item => item.w))+gap/2;
      let y = 0;
      for (let i = 0; i < kids.length; i += 2) {
        const [a,b] = [kids[i],kids[i+1]];
        a.x = axis-gap/2-a.w; a.y = y;
        if (b) { b.x = axis+gap/2; b.y = y; }
        y += Math.max(a.h,b?.h ?? 0)+rows;
      }
      return {w:axis+(right.length ? gap/2+Math.max(...right.map(item => item.w)) : 0),h:y-rows,x:0,y:0,node,kids,centre:axis};
    } else [w,h] = lay(kids,across,gap,node.params.get('chAlign') ?? '');
    const first = kids[0], last = kids[kids.length-1];
    return {w,h,x:0,y:0,node,kids,centre:across ? (first.x+first.centre+last.x+last.centre)/2 : (first.y+first.centre+last.y+last.centre)/2};
  }
  if (node.alg === 'hierRoot') {
    const [top,...rest] = items.map(item => item.alg === 'hierChild' || item.alg === 'hierRoot' ? branch(item) : leaf(item));
    if (!top) return {w:0,h:0,x:0,y:0,node,kids:[],centre:0};
    const mode = node.params.get('hierAlign') ?? 'tCtrCh', gap = node.v.sp ?? 0, side = /^[lr]/.test(mode), groups = rest.filter(item => item.w && item.h);
    const tree: Tree = {w:top.w,h:top.h,x:0,y:0,node,kids:[top,...groups],centre:side ? top.h/2 : top.w/2};
    if (!groups.length) return tree;
    const centred = /CtrCh$/.test(mode), offset = node.v.alignOff ?? 0;
    let reach = side ? top.w : top.h;
    const spots: [Tree,number,number][] = [];
    // Los ayudantes van justo bajo la raíz; los subordinados, después.
    for (const group of [...groups].reverse().sort((a,b) => Number(helper(b))-Number(helper(a)))) {
      const from = reach+gap;
      if (centred) spots.push([group,from,(side ? top.h : top.w)/2-group.centre]);
      else {
        // `alignOff` indica cuánto entra la rama respecto al borde de la raíz.
        const start = /L$|T$/.test(mode), wide = side ? top.h : top.w, width = side ? group.h : group.w, shift = offset ? offset*wide : wide;
        spots.push([group,from,start ? shift : wide-shift-width]);
      }
      reach = from+(side ? group.w : group.h);
    }
    const low = Math.min(0,...spots.map(item => item[2])), high = Math.max(side ? top.h : top.w,...spots.map(([item,,at]) => at+(side ? item.h : item.w)));
    for (const [item,along2,at] of spots) { if (side) { item.x = /^l/.test(mode) ? along2 : reach-along2-item.w; item.y = at-low; } else { item.y = /^b/.test(mode) ? reach-along2-item.h : along2; item.x = at-low; } }
    if (side) { top.y = -low; top.x = /^l/.test(mode) ? 0 : reach-top.w; tree.w = reach; tree.h = high-low; tree.centre = top.y+top.h/2; }
    else { top.x = -low; top.y = /^b/.test(mode) ? reach-top.h : 0; tree.h = reach; tree.w = high-low; tree.centre = top.x+top.w/2; }
    return tree;
  }
  return leaf(node);
}
const helper = (tree: Tree) => tree.kids.some(item => item.node.point.type === 'asst');
function leaf(node: Node): Tree {
  const [w,h] = size(node);
  return {w,h,x:0,y:0,node,kids:[],centre:w/2};
}
function spread(node: Node,tree: Tree,x: number,y: number,place: Place) {
  place(node,x,y,tree.w,tree.h);
  const inside = node.alg === 'hierChild' || node.alg === 'hierRoot';
  if (!inside) { arrange(node); return; }
  for (const item of tree.kids) spread(item.node,item,item.x,item.y,place);
}

/* ---------- Conectores ---------- */

type Box = [number,number,number,number];
function absolute(node: Node): Box {
  let x = 0, y = 0;
  for (let at: Node | undefined = node; at; at = at.parent) { x += at.x; y += at.y; }
  return [x,y,node.w,node.h];
}
const rounded = (node: Node) => attr(node.shape,'type') === 'ellipse';
/** Punto del borde de una figura en dirección a otro punto. */
function border(node: Node,to: [number,number]): [number,number] {
  const [x,y,w,h] = absolute(node), cx = x+w/2, cy = y+h/2, dx = to[0]-cx, dy = to[1]-cy, far = Math.hypot(dx,dy) || 1;
  if (rounded(node)) { const r = 1/Math.sqrt((dx/far)**2/(w/2)**2+(dy/far)**2/(h/2)**2); return [cx+dx/far*r,cy+dy/far*r]; }
  const k = Math.min(dx ? w/2/Math.abs(dx) : Infinity,dy ? h/2/Math.abs(dy) : Infinity);
  return [cx+dx*k,cy+dy*k];
}
/** Figura visible de un nodo: en los compuestos, la de su texto. */
const visible = (node: Node | undefined): Node | undefined => node && (attr(node.shape,'type') || !node.kids.length ? node : under(node).find(item => attr(item.shape,'type') && item.texts.length) ?? node);
function site(node: Node,name: string,to: [number,number]): [number,number] {
  const [x,y,w,h] = absolute(node), cx = x+w/2, cy = y+h/2;
  const spots: Record<string,[number,number]> = {bCtr:[cx,y+h],tCtr:[cx,y],midL:[x,cy],midR:[x+w,cy],ctr:[cx,cy],tL:[x,y],tR:[x+w,y],bL:[x,y+h],bR:[x+w,y+h]};
  const names = list(name).filter(item => spots[item]);
  if (names.length) return names.map(item => spots[item]).reduce((a,b) => Math.hypot(b[0]-to[0],b[1]-to[1]) < Math.hypot(a[0]-to[0],a[1]-to[1]) ? b : a);
  return border(node,to);
}
/** Conector que sigue la circunferencia de un ciclo. */
function arc(node: Node,from: Node,to: Node) {
  const owner = node.parent, ring = owner?.alg === 'cycle' ? owner : undefined;
  if (!owner || !ring && !node.v.diam) return false;
  const [ox,oy] = absolute(owner), radius = node.v.diam && node.v.stemThick || !ring ? Math.abs(node.v.diam)/2 : ring.v.ring;
  const cx = ox+(ring ? ring.v.ringX : value(node,'l',false)!), cy = oy+(ring ? ring.v.ringY : value(node,'t',false)!);
  if (!radius) return false;
  const back = ring ? Number(ring.params.get('spanAng') ?? 360) < 0 : node.v.diam < 0, way = back ? -1 : 1;
  const angle = (item: Node) => { const [x,y,w,h] = absolute(item); return Math.atan2(y+h/2-cy,x+w/2-cx); };
  const inside = (item: Node,at: number) => {
    const [x,y,w,h] = absolute(item), px = cx+Math.cos(at)*radius-x-w/2, py = cy+Math.sin(at)*radius-y-h/2;
    return rounded(item) ? Math.hypot(px/(w/2||1),py/(h/2||1)) < 1 : Math.abs(px) < w/2 && Math.abs(py) < h/2;
  };
  const full = Math.PI*2, one = Math.PI/720;
  let begin = angle(from), finish = angle(to), sweep = ((finish-begin)*way%full+full)%full || full;
  let skip = 0; while (skip < sweep && inside(from,begin+way*skip)) skip += one;
  let stop = 0; while (stop < sweep-skip && inside(to,finish-way*stop)) stop += one;
  const length = sweep-skip-stop;
  if (length <= 0) return false;
  const pad = (key: string) => { const rule = node.constraints.find(item => attr(item,'type') === key); return rule && attr(rule,'refType') === 'connDist' ? length*num(rule,'fact',1) : 0; };
  begin += way*(skip+pad('begPad')); finish -= way*(stop+pad('endPad')); sweep = length-pad('begPad')-pad('endPad');
  const holder = absolute(owner), units = (value: number) => Math.round(((value*180/Math.PI)%360+360)%360*60000);
  const put = (half: number) => { [node.x,node.y,node.w,node.h] = [cx-half-holder[0],cy-half-holder[1],2*half,2*half]; };
  if (node.params.get('dim') === '1D') {
    put(radius);
    node.path = 'arc:'+[Math.round((radius+Math.cos(begin)*radius)*MM),Math.round((radius+Math.sin(begin)*radius)*MM),Math.round(radius*MM),units(begin),Math.round(way*sweep*180/Math.PI*60000)].join(',');
    return true;
  }
  const thick = size(node)[1], stem = node.v.stemThick;
  if (stem) {
    // Flecha con grosor, punta y ancho propios.
    const wide = Math.abs(node.v.hArH ?? stem*1.6)*.675, tip = Math.abs(node.v.wArH ?? stem)/radius, half = radius+wide;
    put(half);
    node.path = [back ? 'leftCircularArrow' : 'circularArrow',Math.abs(stem)/(2*half)*1e5,(back ? -1 : 1)*tip*180/Math.PI*60000,units(finish-way*tip),units(begin),wide/(2*half)*1e5].join(':');
    return true;
  }
  const half = radius+.65*thick, head = .5*thick/radius;
  put(half);
  // Cuerpo del 60 %, punta del 140 % y largo de punta de media flecha, como las flechas rectas.
  node.path = [back ? 'leftCircularArrow' : 'circularArrow',.6*thick/(2*half)*1e5,(back ? -1 : 1)*head*180/Math.PI*60000,units(finish-way*head),units(begin),.7*thick/(2*half)*1e5].join(':');
  return true;
}
function connect(node: Node,root: Node): number | undefined {
  const kin = node.parent?.kids ?? [], at = kin.indexOf(node), solid = (item: Node) => !isLink(item) && item.alg !== 'sp';
  const named = (key: string) => { const name = node.params.get(key); if (!name) return; for (let up = node.parent; up; up = up.parent) { const found = under(up).filter(item => item.name === name); if (found.length) return found.find(item => item.point === node.point) ?? found[0]; } };
  let from = named('srcNode'), to = named('dstNode');
  const next = kin.slice(at+1).find(solid), wanted = node.params.get('dstNode');
  if (wanted && next) to = [next,...under(next)].find(item => item.name === wanted) ?? to;
  if (node.point.type === 'parTrans') {
    // Une al padre con el hijo que sigue a esta transición.
    const heir = node.point.parent?.kids[(node.point.parent.kids.indexOf(node.point) ?? 0)+1], owner = node.point.parent;
    const drawn = (point?: Point) => under(root).find(item => item.point === point && attr(item.shape,'type') && !isLink(item) && item.texts.includes(point!)) ?? under(root).find(item => item.point === point && attr(item.shape,'type') && !isLink(item));
    from ??= drawn(owner); to ??= kin.slice(at+1).find(solid) && visible(kin.slice(at+1).find(solid)) || drawn(heir);
    if (node.params.get('srcNode') && from && owner) from = under(root).find(item => item.name === node.params.get('srcNode') && item.point === owner) ?? from;
  }
  if (!from || !to) {
    const wrap = node.parent?.alg === 'cycle', nodes = kin.filter(solid), core = node.parent?.params.get('ctrShpMap') === 'fNode' ? nodes[0] : undefined;
    const prior = [...kin.slice(0,at)].reverse().find(solid), later = kin.slice(at+1).find(solid) ?? (wrap ? nodes[core ? 1 : 0] : undefined);
    from ??= core && node.point.type === 'parTrans' ? core : prior; to ??= later;
  }
  from = visible(from); to = visible(to);
  if (from && from === to && arc(node,from,to)) return;
  if (!from || !to || from === to) { node.hidden = true; return; }
  const middle = (item: Node): [number,number] => { const [x,y,w,h] = absolute(item); return [x+w/2,y+h/2]; };
  if (/urve/.test(node.params.get('connRout') ?? '') && arc(node,from,to)) return;
  let a = site(from,node.params.get('begPts') ?? 'auto',middle(to)), b = site(to,node.params.get('endPts') ?? 'auto',middle(from));
  const holder = node.parent ? absolute(node.parent) : [0,0,0,0];
  const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
  const flat = node.params.get('dim') === '1D';
  const pad = (key: string) => { const rule = node.constraints.find(item => attr(item,'type') === key); return rule ? attr(rule,'refType') === 'connDist' ? length*num(rule,'fact',1) : node.v[key] ?? 0 : flat ? 0 : length*(key === 'begPad' ? .22 : .25); };
  const start = pad('begPad'), end = pad('endPad'), k = length || 1;
  if (node.params.get('dim') === '1D') {
    a = [a[0]+(b[0]-a[0])*start/k,a[1]+(b[1]-a[1])*start/k]; b = [b[0]-(b[0]-a[0])*end/k,b[1]-(b[1]-a[1])*end/k];
    const x = Math.min(a[0],b[0]), y = Math.min(a[1],b[1]), w = Math.abs(a[0]-b[0]), h = Math.abs(a[1]-b[1]), route = node.params.get('connRout');
    const p = (q: [number,number]) => [Math.round((q[0]-x)*MM),Math.round((q[1]-y)*MM)] as const;
    let path = [p(a),p(b)];
    if (route === 'bend' && w > .01 && h > .01) {
      const vertical = /[tb]Ctr/.test((node.params.get('begPts') ?? '')+' ') || h >= w && !/mid/.test(node.params.get('begPts') ?? ''), end2 = node.params.get('bendPt') === 'end', bend = node.v.bendDist;
      if (/mid/.test(node.params.get('endPts') ?? '') && vertical) path = [p(a),p([a[0],b[1]]),p(b)];
      else if (vertical) { const mid = end2 && bend ? b[1]-Math.sign(b[1]-a[1])*Math.min(bend,h) : (a[1]+b[1])/2; path = [p(a),p([a[0],mid]),p([b[0],mid]),p(b)]; }
      else { const mid = end2 && bend ? b[0]-Math.sign(b[0]-a[0])*Math.min(bend,w) : (a[0]+b[0])/2; path = [p(a),p([mid,a[1]]),p([mid,b[1]]),p(b)]; }
    }
    if (path.length === 2 && route !== 'curve' && route !== 'longCurve') {
      const long = Math.hypot(w,h), thick = .947, spin = Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
      [node.x,node.y,node.w,node.h] = [(a[0]+b[0]-long)/2-holder[0],(a[1]+b[1]-thick)/2-holder[1],long,thick];
      node.turn = spin;
      node.path = 'line:0,'+Math.round(thick*MM/2)+' '+Math.round(long*MM)+','+Math.round(thick*MM/2);
      return;
    }
    node.path = 'line:'+path.map(item => item.join(',')).join(' ');
    [node.x,node.y,node.w,node.h] = [x-holder[0],y-holder[1],w,h];
    return;
  }
  // Con «connDist igual» todas las flechas del grupo miden lo que la más corta.
  const thick = size(node)[1], long = Math.min(node.over.reach ?? Infinity,Math.max(0,length-start-end)), angle = Math.atan2(b[1]-a[1],b[0]-a[0]);
  const mid = start+(length-start-end)/2, cx = a[0]+Math.cos(angle)*mid, cy = a[1]+Math.sin(angle)*mid;
  [node.x,node.y,node.w,node.h] = [cx-long/2-holder[0],cy-thick/2-holder[1],long,thick];
  node.turn = angle*180/Math.PI;
  const tips = (node.params.get('begSty') === 'arr' ? 1 : 0)+(node.params.get('endSty') === 'noArr' ? 0 : 2);
  node.path = ['rect','leftArrow:60000:50000','rightArrow:60000:50000','leftRightArrow:60000:50000'][tips];
  return long;
}

/* ---------- Resultado ---------- */

function presetOf(node: Node): Element | undefined {
  const type = attr(node.shape,'type');
  const doc = node.def.ownerDocument, preset = doc.createElementNS(ns.a,'a:prstGeom'), values = doc.createElementNS(ns.a,'a:avLst');
  preset.append(values);
  const add = (index: number,amount: number,only: boolean) => { const gd = doc.createElementNS(ns.a,'a:gd'); gd.setAttribute('name',only ? 'adj' : 'adj'+index); gd.setAttribute('fmla','val '+Math.round(amount)); values.append(gd); };
  if (node.path && !/^(line|arc)/.test(node.path)) {
    const [name,...adjust] = node.path.split(':');
    preset.setAttribute('prst',name);
    adjust.forEach((item,i) => add(i+1,name === 'trapezoid' ? Number(item)*1e5 : Number(item),adjust.length === 1));
    return preset;
  }
  if (!type || type === 'none') return;
  preset.setAttribute('prst',type);
  const fixed = children(child(node.shape,'adjLst'),'adj'), angles = /^(blockArc|circularArrow|leftCircularArrow|pie|arc|chord|swooshArrow)$/.test(type) && type !== 'swooshArrow';
  const single = fixed.length === 1 && num(fixed[0],'idx') === 1 && !/^(round2|snip|wedge|bentArrow)/.test(type);
  for (const item of fixed) {
    const index = num(item,'idx'), amount = num(item,'val');
    const degrees = angles && (type === 'blockArc' ? index < 3 : /ircularArrow/.test(type) ? index > 1 && index < 5 : true);
    add(index,degrees ? amount*60000 : amount*1e5,single);
  }
  return preset;
}

const shows = (node: Node) => node.alg === 'tx' && node.parent?.alg === 'pyra';
const escapeText = (text: string) => text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
/** Compone el dibujo (`dsp:drawing`) equivalente al que guarda PowerPoint. */
export function layoutSmartArt(input: SmartArt): string | undefined {
  const tree = build(input);
  if (!tree) return;
  const { root, all } = tree, W = input.width/MM, H = input.height/MM;
  for (let round = 0; round < 40; round++) {
    solve(all);
    root.v.w = W; root.v.h = H;
    for (const node of all) node.turn = node.w = node.h = 0;
    // El tamaño de la raíz se fija antes de resolver lo que depende de él.
    root.over.w = W; root.over.h = H;
    if (round === 0) solve(all);
    [root.w,root.h] = size(root); root.x = (W-root.w)/2; root.y = (H-root.h)/2;
    let changed = arrange(root);
    if (!changed) for (const node of all) if (node.alg === 'tx' && !isLink(node.parent ?? node)) changed = fit(node,input.measure) || changed;
    if (!changed) break;
  }
  for (const node of all) if (node.constraints.some(rule => attr(rule,'type') === 'connDist' && attr(rule,'op') === 'equ')) {
    const group = node.kids.filter(isLink), least = Math.min(...group.map(item => connect(item,root) ?? Infinity));
    if (Number.isFinite(least)) for (const item of group) item.over.reach = least;
  }
  for (const node of all) if (isLink(node)) { connect(node,root); for (const item of node.kids) { item.x = 0; item.y = 0; item.w = node.w; item.h = node.h; item.turn = node.turn; item.path = node.path; } }
  return draw(all,input);
}

function draw(all: Node[],input: SmartArt) {
  const looks = new Map(descendants(input.style,'styleLbl').map(item => [attr(item,'name'),item]));
  const tones = new Map(descendants(input.colors,'styleLbl').map(item => [attr(item,'name'),item]));
  const tone = (node: Node,name: string) => {
    const from = child(tones.get(node.label) ?? tones.get('node1'),name), choices = children(from), n = choices.length;
    if (!n) return '';
    if (n === 1 || node.count < 2) return serialize(choices[Math.max(0,node.index)%(attr(from,'meth','span') === 'repeat' ? n : 1)]);
    const way = attr(from,'meth','span');
    if (way === 'repeat') return serialize(choices[node.index%n]);
    // El color avanza de forma continua por la lista; en `cycle` vuelve al principio.
    const place = way === 'cycle' ? (() => { const t = node.index/node.count*2*(n-1); return t <= n-1 ? t : 2*(n-1)-t; })() : node.index/Math.max(1,node.count-1)*(n-1);
    const i = Math.min(n-2,Math.floor(place));
    return '<uv:mix xmlns:uv="urn:visor-universal" t="'+(place-i)+'">'+serialize(choices[i])+serialize(choices[i+1])+'</uv:mix>';
  };
  const parts: string[] = [];
  for (const node of all) {
    const type = attr(node.shape,'type'), link = isLink(node), rows = linesOf(link ? node.kids.find(item => item.alg === 'tx') ?? node : node);
    // Las figuras de geometría oculta sólo sirven para colocar; el texto de un conector viaja en su flecha.
    if (node.hidden || node.parent && isLink(node.parent) || on(attr(node.shape,'hideGeom')) && !shows(node) || node.alg === 'sp' && !type || (!type || type === 'none') && (!rows.length || node.alg !== 'tx') || !(node.w > 0 || node.h > 0)) continue;
    const turn = node.turn+num(node.shape,'rot'), bare = !type || type === 'none' || on(attr(node.shape,'hideGeom'));
    let [ax,ay,w,h] = absolute(node);
    // La medida calculada es la que se ve; girada un cuarto de vuelta, la figura se guarda con los lados cambiados.
    if (!link && Math.abs(Math.abs(turn%180)-90) < 45.01 && turn%180) [ax,ay,w,h] = [ax+(w-h)/2,ay+(h-w)/2,h,w];
    const at = (x: number,y: number,w: number,h: number) => '<a:off x="'+Math.round(x*MM)+'" y="'+Math.round(y*MM)+'"/><a:ext cx="'+Math.round(w*MM)+'" cy="'+Math.round(h*MM)+'"/>';
    let shape = '';
    if (node.path?.startsWith('arc:')) {
      const [x,y,radius,start,sweep] = node.path.slice(4).split(',');
      shape = '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path fill="none" w="'+Math.round(node.w*MM)+'" h="'+Math.round(node.h*MM)+'"><a:moveTo><a:pt x="'+x+'" y="'+y+'"/></a:moveTo><a:arcTo wR="'+radius+'" hR="'+radius+'" stAng="'+start+'" swAng="'+sweep+'"/></a:path></a:pathLst></a:custGeom>';
    } else if (node.path?.startsWith('line:')) {
      const spots = node.path.slice(5).split(' ').map(item => item.split(','));
      shape = '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path fill="none" w="'+Math.round(node.w*MM)+'" h="'+Math.round(node.h*MM)+'">'+
        spots.map(([x,y],i) => i ? '<a:lnTo><a:pt x="'+x+'" y="'+y+'"/></a:lnTo>' : '<a:moveTo><a:pt x="'+x+'" y="'+y+'"/></a:moveTo>').join('')+'</a:path></a:pathLst></a:custGeom>';
    } else { const preset = bare ? undefined : presetOf(node); shape = preset ? serialize(preset) : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'; }
    const custom = children(child(node.pres,'spPr')).filter(item => !['xfrm','prstGeom','custGeom'].includes(item.localName)).map(serialize).join('');
    const look = child(looks.get(node.label) ?? looks.get('node1'),'style');
    const ref = (name: string,colour: string,fallback: number) => '<a:'+name+' idx="'+attr(child(look,name),'idx',String(fallback))+'">'+(colour || '<a:scrgbClr r="0" g="0" b="0"/>')+'</a:'+name+'>';
    const style = bare ? '' : '<dsp:style>'+ref('lnRef',tone(node,'linClrLst'),2)+ref('fillRef',tone(node,'fillClrLst'),1)+ref('effectRef',tone(node,'effectClrLst'),0)+
      '<a:fontRef idx="minor">'+(tone(node,'txFillClrLst') || '<a:schemeClr val="'+attr(firstOf(child(look,'fontRef')),'val','lt1')+'"/>')+'</a:fontRef></dsp:style>';
    let body = '';
    if (rows.length) {
      const font = Math.max(1,Math.floor(value(node,'primFontSz',false)!)), second = minorOf(node,font), [mt,mr,mb,ml] = margins(node), several = rows.some(row => row.level > 0);
      const anchor = {t:'t',mid:'ctr',b:'b'}[node.params.get(several && node.params.has('txAnchorVertCh') ? 'txAnchorVertCh' : 'txAnchorVert') ?? (several ? 't' : 'mid')] ?? 'ctr';
      const start = bulletFrom(node);
      const paras = rows.map(row => {
        const bullet = row.level+1 >= start && several || start === 1, pt = row.minor ? second : font, step = Math.round(pt*.56)*PT, deep = bullet ? Math.max(1,row.level+2-start) : 0;
        const lay = node.params.get(several || bullet ? 'shpTxLTRAlignCh' : 'parTxLTRAlign') ?? (several || bullet ? 'l' : 'ctr');
        const algn = {l:'l',r:'r',ctr:'ctr'}[lay] ?? 'ctr';
        const inner = children(row.el).filter(item => item.localName !== 'pPr').map(item => {
          const copy = item.cloneNode(true) as Element, props = item.localName === 'endParaRPr' ? copy : child(copy,'rPr') ?? copy.insertBefore(copy.ownerDocument.createElementNS(ns.a,'a:rPr'),copy.firstChild);
          if (!attr(props,'sz')) props.setAttribute('sz',String(pt*100));
          props.setAttribute('kern','1200');
          return serialize(copy);
        }).join('');
        const given = child(row.el,'pPr');
        return '<a:p><a:pPr marL="'+deep*step+'" lvl="'+(deep ? deep : 0)+'" indent="'+(bullet ? -step : 0)+'" algn="'+escapeText(attr(given,'algn') || algn)+'"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:spcAft><a:spcPct val="'+
          (row.level ? 1000*Number(node.params.get('lnSpAfChP') ?? 15) : 1000*Number(node.params.get('lnSpAfParP') ?? 35))+'"/></a:spcAft>'+(bullet ? '<a:buChar char="•"/>' : '<a:buNone/>')+'</a:pPr>'+inner+'</a:p>';
      }).join('');
      const [l,t,r,b] = textBox(node), spin = node.params.get('autoTxRot') === 'upr' ? -turn : node.params.get('autoTxRot') === 'grav' && Math.abs(((turn%360)+540)%360-180) > 90 ? 180 : 0;
      const inset = (points: number) => Math.round(points*PT);
      body = '<dsp:txBody><a:bodyPr spcFirstLastPara="0" vert="horz" wrap="square" lIns="'+inset(ml)+'" tIns="'+inset(mt)+'" rIns="'+inset(mr)+'" bIns="'+inset(mb)+'" numCol="1" anchor="'+anchor+'"><a:noAutofit/></a:bodyPr><a:lstStyle/>'+paras+'</dsp:txBody>'+
        '<dsp:txXfrm'+(spin ? ' rot="'+Math.round(spin*60000)+'"' : '')+'>'+at(ax+l,ay+t,r-l,b-t)+'</dsp:txXfrm>';
    }
    parts.push('<dsp:sp modelId="'+escapeText(attr(node.pres,'modelId') || node.name)+'"><dsp:nvSpPr><dsp:cNvPr id="0" name="'+escapeText(node.name)+'"/><dsp:cNvSpPr/></dsp:nvSpPr><dsp:spPr><a:xfrm'+(turn ? ' rot="'+Math.round(turn*60000)+'"' : '')+'>'+
      at(ax,ay,w,h)+'</a:xfrm>'+shape+(bare && !custom ? '<a:noFill/><a:ln><a:noFill/></a:ln>' : custom)+'</dsp:spPr>'+style+body+'</dsp:sp>');
  }
  return '<dsp:drawing xmlns:dsp="'+dsp+'" xmlns:a="'+ns.a+'" xmlns:r="'+ns.r+'"><dsp:spTree><dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>'+parts.join('')+'</dsp:spTree></dsp:drawing>';
}
const dsp = 'http://schemas.microsoft.com/office/drawing/2008/diagram';
const firstOf = (node?: Element) => children(node)[0];
