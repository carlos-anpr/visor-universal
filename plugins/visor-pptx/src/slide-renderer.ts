import type { Presentation, Slide } from './pptx-parser';
import { attr, child, children, descendants, emu, ns, num, relId, relationships, relPath, xml } from './xml';
import { bindParagraph, bindRun } from './rich-text';
import { asCss, clamp, color, faceColor, firstColor, gradientStops, mixHue, themeColor, type RGBA, type Stop } from './color';
import { arrowHeads, dashOf, geometryOf, pathData, patterns, type Geometry } from './geometry';
import { smallCapsSpacing, fontStack, gridSpacing, isSymbolFont, lacksBold, lineBox, SINGLE, textMeasure, type LineSpacing } from './text-layout';
import { layoutSmartArt } from './smartart';
import { reliefLayers, reliefMargin, reliefOf, reliefWalls } from './bevel';
import { builtinTableStyle } from './table-styles';
import { cameraOf } from './camera';
import { renderChart, type ChartStyle } from './chart';
import { renderChartEx } from './chartex';

const shapeTree = (doc?: Document) => child(child(doc?.documentElement, 'cSld'), 'spTree');

export type Layer = { path: string; doc: Document; tree?: Element; rels?: Document };
export type DrawingSource = Pick<Presentation, 'main' | 'doc' | 'rels' | 'parts'> & {
  images: Map<string, { blob?: Blob; url: string; size?: [number, number] }>;
};
export type DrawingSlide = Pick<Slide, 'path'> & { rels?: Document; master?: string };
export type Context = {
  deck: DrawingSource;
  slide: DrawingSlide;
  layers: Layer[];
  theme?: Element;
  map: Map<string,string>;
  options?: RenderOptions;
  chartStyle?: (path: string) => ChartStyle | undefined;
};
/** Sistema de coordenadas de los hijos de un grupo: escala, origen, volteo acumulado y relleno heredado. */
type Frame = { sx: number; sy: number; x: number; y: number; mirrored: boolean; fill?: Element; fillLayer?: Layer };
export interface RenderOptions {
  imageUrls?: Map<string,string>;
  onText?: (body: Element,dom: HTMLElement,shape: Element,redraw: () => HTMLElement) => void;
  onShape?: (shape: Element,dom: HTMLElement) => void;
}
const on = (value: string) => value === '1' || value === 'true' || value === 'on';
const off = (value: string) => value === '0' || value === 'false' || value === 'off';
const px = (node: Element | undefined,key: string,fallback = 0) => emu(num(node,key,fallback));
const PT = 4/3;

export function html<K extends keyof HTMLElementTagNameMap>(tag: K,name?: string) {
  const node = document.createElement(tag);
  if (name) node.className = 'uvppt-'+name;
  return node;
}
export function svg(tag: string,values: Record<string,string | number | undefined>,...content: Node[]) {
  const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [key,val] of Object.entries(values)) {
    // La CSP bloquea el atributo «style», pero no la propiedad.
    if (key === 'style') node.style.cssText = String(val ?? ''); else if (val !== undefined) node.setAttribute(key,String(val));
  }
  node.append(...content);
  return node;
}
let serial = 0;
const uid = (kind: string) => 'uvppt-'+kind+'-'+ ++serial;

/* ---------- Colores, rellenos e imágenes ---------- */

export function paint(ctx: Context,node?: Element,ph?: RGBA) {
  const entry = firstColor(node);
  return entry ? asCss(color(ctx,entry,ph)) : undefined;
}
const fills = ['noFill','solidFill','gradFill','blipFill','pattFill','grpFill'];
export const fillOf = (node?: Element) => children(node).find(item => fills.includes(item.localName));

function linksOf(ctx: Context,layer: Layer) {
  const doc = layer.rels ?? (layer.path === ctx.slide.path ? ctx.slide.rels : ctx.deck.parts.get(relPath(layer.path)));
  return doc ? relationships(doc,layer.path) : [];
}
function imageOf(ctx: Context,layer: Layer,fill?: Element) {
  const blip = child(fill,'blip');
  const links = linksOf(ctx,layer);
  for (const id of [relId(descendants(blip,'svgBlip')[0],'embed'),relId(blip,'embed')]) {
    const path = id && links.find(rel => rel.id === id && rel.type === 'image')?.target;
    const image = path && ctx.deck.images.get(path);
    if (image) return { url:ctx.options?.imageUrls?.get(path) ?? image.url,size:image.size };
  }
}

const srgb = {'color-interpolation-filters':'sRGB'};
const matrix = (values: number[]) => svg('feColorMatrix',{type:'matrix',values:values.map(v => Math.round(v*1e4)/1e4).join(' ')});
const transfer = (tables: string[],type = 'table') => svg('feComponentTransfer',{},...tables.map((tableValues,i) => svg('feFunc'+'RGBA'[i],{type,tableValues})));
const gray = [.2126,.7152,.0722,0,0];
/** Efectos de imagen (escala de grises, duotono, brillo, transparencia…) como filtro SVG. */
function imageFilter(ctx: Context,blip?: Element) {
  const steps: Element[] = [];
  let opacity = 1;
  const saturate = (n: number) => steps.push(svg('feColorMatrix',{type:'saturate',values:n}));
  const light = (bright: number,contrast: number) => {
    // Medido por DeckCraft (MIT OR Apache-2.0): la mitad del brillo se aplica antes de estirar el contraste.
    const slope = contrast >= 0 ? 1/(1-contrast*.99) : 1+contrast;
    const intercept = .5-.5*slope+bright*(1+slope)/2;
    steps.push(matrix([slope,0,0,0,intercept,0,slope,0,0,intercept,0,0,slope,0,intercept,0,0,0,1,0]));
  };
  for (const effect of children(blip)) {
    switch (effect.localName) {
      case 'grayscl': steps.push(matrix([...gray,...gray,...gray,0,0,0,1,0])); break;
      case 'biLevel': {
        const t = num(effect,'thresh',50000)/100000, table = Array.from({length:100},(_,i) => i/100 >= t ? 1 : 0).join(' ');
        steps.push(matrix([...gray,...gray,...gray,0,0,0,1,0]),transfer([table,table,table],'discrete'));
        break;
      }
      case 'duotone': {
        const [a,b] = children(effect).map(item => color(ctx,item));
        if (!a || !b) break;
        steps.push(matrix([...gray,...gray,...gray,0,0,0,1,0]),transfer([0,1,2].map(i => (a[i]/255)+' '+(b[i]/255))));
        break;
      }
      case 'lum': {
        const bright = num(effect,'bright')/100000, contrast = num(effect,'contrast')/100000;
        if (bright || contrast) light(bright,contrast);
        break;
      }
      case 'alphaModFix': opacity *= num(effect,'amt',100000)/100000; break;
      case 'clrChange': {
        const from = firstColor(child(effect,'clrFrom')), to = firstColor(child(effect,'clrTo'));
        if (!from || !to || color(ctx,to)[3] > .01) break;
        const rgb = color(ctx,from).map(Math.round);
        const table = (c: number) => Array.from({length:256},(_,i) => Math.abs(i-c) <= 1 ? 1 : 0).join(' ');
        const result = uid('key');
        steps.push(transfer([0,1,2].map(i => table(rgb[i])),'discrete'),
          svg('feColorMatrix',{type:'matrix',values:'0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -1 -1 -1 0 3',result}),
          svg('feComposite',{in:'SourceGraphic',in2:result,operator:'in'}));
        break;
      }
    }
  }
  for (const effect of descendants(blip,'imgEffect').flatMap(item => children(item))) {
    if (effect.localName === 'saturation') saturate(num(effect,'sat',100000)/100000);
    if (effect.localName === 'brightnessContrast') light(num(effect,'bright')/100000,num(effect,'contrast')/100000);
    if (effect.localName === 'colorTemperature') {
      const t = (num(effect,'colorTemp',6500)-6500)/6500;
      steps.push(matrix([1+t*.35,0,0,0,0,0,1+t*.05,0,0,0,0,0,1-t*.5,0,0,0,0,0,1,0]));
    }
  }
  const id = uid('filter');
  return { opacity,id:steps.length ? id : undefined,node:steps.length ? svg('filter',{id,x:0,y:0,width:1,height:1,...srgb},...steps) : undefined };
}

const inset = (node: Element | undefined) => ['l','t','r','b'].map(key => num(node,key)/100000);
/** Imagen recortada y estirada dentro de un rectángulo, en coordenadas SVG. */
function pictureNodes(ctx: Context,layer: Layer,fill: Element,w: number,h: number): Element[] {
  const source = imageOf(ctx,layer,fill);
  if (!source) return [];
  const [l,t,r,b] = inset(child(fill,'srcRect')), [fl,ft,fr,fb] = inset(child(child(fill,'stretch'),'fillRect'));
  const x = fl*w, y = ft*h, fw = Math.max(.01,w*(1-fl-fr)), fh = Math.max(.01,h*(1-ft-fb));
  const cw = Math.max(.0001,1-l-r), ch = Math.max(.0001,1-t-b);
  const filter = imageFilter(ctx,child(fill,'blip'));
  const image = svg('image',{href:source.url,x:x-fw*l/cw,y:y-fh*t/ch,width:fw/cw,height:fh/ch,preserveAspectRatio:'none',
    filter:filter.id && 'url(#'+filter.id+')',opacity:filter.opacity < 1 ? filter.opacity : undefined});
  return [...filter.node ? [filter.node] : [],image];
}

function stopsOf(ctx: Context,node: Element,ph?: RGBA): Stop[] {
  return children(child(node,'gsLst'),'gs').flatMap(stop => {
    const entry = firstColor(stop);
    return entry ? [{value:color(ctx,entry,ph),position:clamp(num(stop,'pos')/100000)}] : [];
  }).sort((a,b) => a.position-b.position);
}
/** Devuelve el valor de `fill` y añade las definiciones que necesite. */
export function svgFill(ctx: Context,layer: Layer,fill: Element | undefined,w: number,h: number,defs: Element,ph?: RGBA,face = 'norm'): string {
  switch (fill?.localName) {
    case 'solidFill': {
      const entry = firstColor(fill);
      return entry ? asCss(faceColor(color(ctx,entry,ph),face)) : 'none';
    }
    case 'gradFill': {
      const stops = stopsOf(ctx,fill,ph).map(stop => ({...stop,value:faceColor(stop.value,face)}));
      if (stops.length < 2) return stops[0] ? asCss(stops[0].value) : 'none';
      const id = uid('gradient'), path = child(fill,'path');
      let node: Element;
      if (path && attr(path,'path') === 'rect') {
        // Cuatro caras, una por lado, desde el rectángulo interior hasta el borde.
        const [l,t,r,b] = inset(child(path,'fillToRect')), x0 = l*w, y0 = t*h, x1 = Math.max(x0,w*(1-r)), y1 = Math.max(y0,h*(1-b));
        const list = gradientStops(stops).map(stop => ({position:stop.position,value:asCss(stop.value)}));
        const cell = svg('pattern',{id,patternUnits:'userSpaceOnUse',width:w || 1,height:h || 1},svg('rect',{width:w,height:h,fill:list[0].value}));
        const faces = [['0,0 '+w+',0 '+x1+','+y0+' '+x0+','+y0,0,y0,0,0],['0,'+h+' '+w+','+h+' '+x1+','+y1+' '+x0+','+y1,0,y1,0,h],
          ['0,0 0,'+h+' '+x0+','+y1+' '+x0+','+y0,x0,0,0,0],[w+',0 '+w+','+h+' '+x1+','+y1+' '+x1+','+y0,x1,0,w,0]] as const;
        for (const [points,ax,ay,bx,by] of faces) {
          if (ax === bx && ay === by) continue;
          const side = uid('gradient');
          defs.append(svg('linearGradient',{id:side,gradientUnits:'userSpaceOnUse',x1:ax,y1:ay,x2:bx,y2:by},...list.map(stop => svg('stop',{offset:stop.position,'stop-color':stop.value}))));
          cell.append(svg('polygon',{points,fill:'url(#'+side+')','shape-rendering':'crispEdges'}));
        }
        defs.append(cell);
        return 'url(#'+id+')';
      }
      if (path) {
        const [l,t,r,b] = inset(child(path,'fillToRect'));
        const cx = w*(l+(1-r))/2, cy = h*(t+(1-b))/2;
        const reach = Math.max(...[[0,0],[w,0],[0,h],[w,h]].map(([x,y]) => Math.hypot((x-cx)/(w || 1),(y-cy)/(h || 1))));
        // El degradado de trayectoria va del borde (parada 0 al centro) hasta las esquinas.
        node = svg('radialGradient',{id,gradientUnits:'userSpaceOnUse',cx:0,cy:0,r:reach || 1,
          gradientTransform:'translate('+cx+' '+cy+') scale('+(w || 1)+' '+(h || 1)+')'});
      } else {
        const lin = child(fill,'lin');
        let angle = num(lin,'ang')/60000*Math.PI/180;
        if (on(attr(lin,'scaled')) && w && h) angle = Math.atan2(Math.sin(angle)*w,Math.cos(angle)*h);
        const dx = Math.cos(angle), dy = Math.sin(angle), length = (Math.abs(dx)*w+Math.abs(dy)*h)/2;
        node = svg('linearGradient',{id,gradientUnits:'userSpaceOnUse',x1:w/2-dx*length,y1:h/2-dy*length,x2:w/2+dx*length,y2:h/2+dy*length});
      }
      for (const stop of gradientStops(stops)) node.append(svg('stop',{offset:stop.position,'stop-color':asCss(stop.value)}));
      defs.append(node);
      return 'url(#'+id+')';
    }
    case 'pattFill': {
      const id = uid('pattern'), rows = patterns[attr(fill,'prst')] ?? patterns.pct50, size = .75;
      const front = paint(ctx,child(fill,'fgClr'),ph) ?? '#000', back = paint(ctx,child(fill,'bgClr'),ph) ?? '#fff';
      let d = '';
      rows.forEach((row,y) => { for (let x = 0; x < 8; x++) if (row & 128>>x) d += 'M'+x+' '+y+'h1v1h-1z'; });
      defs.append(svg('pattern',{id,width:8,height:8,patternUnits:'userSpaceOnUse',patternTransform:'scale('+size+')'},
        svg('rect',{width:8,height:8,fill:back}),svg('path',{d,fill:front,'shape-rendering':'crispEdges'})));
      return 'url(#'+id+')';
    }
    case 'blipFill': {
      const id = uid('picture'), tile = child(fill,'tile'), size = imageOf(ctx,layer,fill)?.size;
      const tw = tile && size ? size[0]*num(tile,'sx',100000)/100000 : w, th = tile && size ? size[1]*num(tile,'sy',100000)/100000 : h;
      const nodes = pictureNodes(ctx,layer,fill,tw,th);
      if (!nodes.length || !w || !h) return 'none';
      defs.append(svg('pattern',{id,width:tw,height:th,patternUnits:'userSpaceOnUse',x:px(tile,'tx'),y:px(tile,'ty')},...nodes));
      return 'url(#'+id+')';
    }
  }
  return 'none';
}

type Reference = { node?: Element; ph?: RGBA; fallback?: string };
/** Entrada de la matriz de formato del tema (`fillRef`, `bgRef`). El índice 0 significa sin relleno. */
function reference(ctx: Context,node?: Element): Reference {
  const i = num(node,'idx');
  if (!node || i === 0 || i === 1000) return {};
  const list = child(child(ctx.theme,'fmtScheme'),i > 1000 ? 'bgFillStyleLst' : 'fillStyleLst');
  const entry = firstColor(node);
  return { node:children(list)[i > 1000 ? i-1001 : i-1],ph:entry && color(ctx,entry),fallback:paint(ctx,node) };
}

/* ---------- Marcadores de posición y transformaciones ---------- */

export function placeholder(shape: Element) {
  return child(child(children(shape).find(item => item.localName.startsWith('nv')),'nvPr'),'ph');
}
const family = (key: string) => ({ctrTitle:'title',subTitle:'body',obj:'body',pic:'body',tbl:'body',chart:'body',dgm:'body',media:'body',clipArt:'body'})[key] ?? key;
function inherited(ctx: Context,node: Element,layer: Layer) {
  const chain = [node];
  for (const parent of ctx.layers.slice(ctx.layers.indexOf(layer)+1)) {
    const ph = placeholder(chain[chain.length-1]);
    if (!ph) break;
    const type = attr(ph,'type','obj'), idx = attr(ph,'idx','0');
    const candidates = children(parent.tree).filter(item => placeholder(item));
    const typeOf = (item: Element) => attr(placeholder(item),'type','obj');
    const match = parent.path === ctx.slide.master ?
      candidates.find(item => typeOf(item) === type) ?? candidates.find(item => family(typeOf(item)) === family(type)) :
      candidates.find(item => attr(placeholder(item),'idx','0') === idx && typeOf(item) === type) ??
      candidates.find(item => attr(placeholder(item),'idx','0') === idx && idx !== '0') ??
      candidates.find(item => typeOf(item) === type) ?? candidates.find(item => family(typeOf(item)) === family(type) && family(type) !== 'body');
    if (match) chain.push(match);
  }
  return chain;
}
export const transformOf = (node: Element) => child(child(node,'spPr') ?? child(node,'grpSpPr'),'xfrm') ?? child(node,'xfrm');

type Placement = { frame: Frame; w: number; h: number; width: number; height: number };
const placements = new WeakMap<HTMLElement,Placement>();
const root: Frame = {sx:1,sy:1,x:0,y:0,mirrored:false};
/** Coloca una forma a partir de sus coordenadas EMU, teniendo en cuenta la escala del grupo que la contiene. */
export function place(dom: HTMLElement,x: number,y: number) {
  const at = placements.get(dom);
  const {frame,w,h,width,height} = at ?? {frame:root,w:0,h:0,width:0,height:0};
  dom.style.left = (emu(x)+w/2-frame.x)*frame.sx-width/2+'px';
  dom.style.top = (emu(y)+h/2-frame.y)*frame.sy-height/2+'px';
}
export function positionOf(node: Element,dom: HTMLElement) {
  const offset = child(transformOf(node),'off');
  if (offset) return {x:num(offset,'x'),y:num(offset,'y')};
  return {x:Math.round(parseFloat(dom.style.left)*9525),y:Math.round(parseFloat(dom.style.top)*9525)};
}
export const scaleOf = (dom: HTMLElement) => { const frame = placements.get(dom)?.frame ?? root; return {x:frame.sx || 1,y:frame.sy || 1}; };

/* ---------- Dibujo de formas ---------- */

/** Línea efectiva: los atributos explícitos completan a los del estilo del tema. */
function lineOf(ctx: Context,lines: (Element | undefined)[],styleRef?: Element) {
  const index = num(styleRef,'idx');
  const model = index > 0 ? children(child(child(ctx.theme,'fmtScheme'),'lnStyleLst'),'ln')[index-1] : undefined;
  const sources = [...lines,model].filter((item): item is Element => !!item);
  const entry = firstColor(styleRef);
  const fill = sources.map(fillOf).find(Boolean);
  const find = (name: string) => sources.map(item => child(item,name)).find(Boolean);
  const width = emu(Number(sources.map(item => attr(item,'w')).find(Boolean) ?? 9525));
  const cap = sources.map(item => attr(item,'cap')).find(Boolean);
  return {
    fill,ph:entry && color(ctx,entry),visible:!!fill && fill.localName !== 'noFill' && fill.localName !== 'grpFill',
    // PowerPoint nunca dibuja una línea más fina que un píxel.
    width:Math.max(width,.8),cap:cap === 'rnd' ? 'round' : cap === 'sq' ? 'square' : 'butt',
    join:find('bevel') ? 'bevel' : find('miter') ? 'miter' : 'round',
    dash:dashOf(sources.find(item => child(item,'prstDash') || child(item,'custDash')),width,cap === 'rnd'),
    compound:sources.map(item => attr(item,'cmpd')).find(Boolean) ?? 'sng',head:find('headEnd'),tail:find('tailEnd'),
  };
}

function shadowOf(ctx: Context,sources: (Element | undefined)[],style?: Element) {
  const ref = child(style,'effectRef'), index = num(ref,'idx');
  const explicit = sources.map(item => child(item,'effectLst')).find(Boolean);
  const list = explicit ?? (index > 0 ? child(children(child(child(ctx.theme,'fmtScheme'),'effectStyleLst'),'effectStyle')[index-1],'effectLst') : undefined);
  const entry = firstColor(ref), ph = entry && color(ctx,entry);
  const parts: string[] = [];
  const outer = child(list,'outerShdw');
  if (outer) {
    const angle = num(outer,'dir')/60000*Math.PI/180, distance = px(outer,'dist');
    parts.push('drop-shadow('+Math.cos(angle)*distance+'px '+Math.sin(angle)*distance+'px '+px(outer,'blurRad')/2+'px '+(paint(ctx,outer,ph) ?? '#0008')+')');
  }
  const glow = child(list,'glow');
  if (glow) parts.push('drop-shadow(0 0 '+px(glow,'rad')/2+'px '+(paint(ctx,glow,ph) ?? '#fff8')+')');
  const soft = child(list,'softEdge');
  return { reflection:reflectionOf(list),haze:px(child(list,'reflection'),'blurRad'),filter:parts.join(' '),rotates:!!outer && !off(attr(outer,'rotWithShape')),soft:soft ? px(soft,'rad') : 0 };
}

/** Reflejo hacia abajo, el único que ofrece PowerPoint en sus estilos. La máscara se expresa sobre el original. */
function reflectionOf(list?: Element) {
  const node = child(list,'reflection');
  if (!node || num(node,'sy',100000) >= 0) return;
  const start = num(node,'stA',100000)/1e5, end = num(node,'endA')/1e5, reach = num(node,'endPos',100000)/1000;
  const gap = px(node,'dist');
  return {gap,start,end,reach:reach/100,css:'below '+gap+'px linear-gradient(to bottom,transparent '+(100-reach)+'%,rgba(0,0,0,'+end+') '+(100-reach)+'%,rgba(0,0,0,'+start+') 100%)'};
}

type Pose = { camera: string; flipH: boolean; flipV: boolean };
/** Relieve propio de la forma o, si no lo trae, el del estilo de efectos del tema que usa. */
function reliefFor(ctx: Context,props: (Element | undefined)[],style: Element | undefined,pose: Pose) {
  const index = num(child(style,'effectRef'),'idx'), theme = index > 0 ? children(child(child(ctx.theme,'fmtScheme'),'effectStyleLst'),'effectStyle')[index-1] : undefined;
  const own = props.some(item => child(item,'scene3d') || child(item,'sp3d')), sources = own ? props : [theme];
  return reliefOf(sources.map(item => child(item,'scene3d')).find(Boolean),sources.map(item => child(item,'sp3d')).find(Boolean),pose.camera,pose.flipH,pose.flipV);
}

function drawing(ctx: Context,layer: Layer,chain: Element[],geometry: Geometry,w: number,h: number,frame: Frame,rotation: number,pose: Pose = {camera:'',flipH:false,flipV:false}) {
  const props = chain.map(node => child(node,'spPr'));
  const style = chain.map(node => child(node,'style')).find(Boolean);
  const picture = chain[0].localName === 'pic' ? child(chain[0],'blipFill') : undefined;
  let fill = props.map(fillOf).find(Boolean), owner = layer, ph: RGBA | undefined;
  if (fill?.localName === 'grpFill') { fill = frame.fill; owner = frame.fillLayer ?? layer; }
  else if (!fill) {
    const ref = reference(ctx,child(style,'fillRef'));
    fill = ref.node; ph = ref.ph;
  }
  const line = lineOf(ctx,props.map(item => child(item,'ln')),child(style,'lnRef'));
  const node = svg('svg',{class:'uvppt-drawing',width:Math.max(w,1),height:Math.max(h,1),'aria-hidden':'true'});
  const defs = svg('defs',{});
  const values = new Map<string,string>();
  const valueFor = (face: string) => {
    if (face === 'none' || !fill) return 'none';
    let value = values.get(face);
    if (value === undefined) values.set(face,value = svgFill(ctx,owner,fill,w,h,defs,ph,face));
    return value;
  };
  // El marco de una imagen queda por fuera de ella, salvo si lleva bisel 3D (regla comprobada también por DeckCraft).
  const framed = !!picture && line.compound === 'sng' && !props.some(item => child(child(item,'sp3d'),'bevelT') && child(item,'scene3d'));
  if (framed) { line.width *= 2; line.dash = line.dash?.split(/[ ,]+/).map(v => Number(v)/2).join(' '); }
  const stroke = line.visible ? svgFill(ctx,layer,line.fill,w,h,defs,line.ph) : 'none';
  let painted = !!picture;
  const relief = w > 2 && h > 2 ? reliefFor(ctx,props,style,pose) : undefined;
  const body = relief ? svg('g',{style:'isolation:isolate'}) : node;
  if (relief) node.append(body);
  if (picture) {
    const images = pictureNodes(ctx,layer,picture,w,h);
    const id = uid('clip');
    defs.append(svg('clipPath',{id},...geometry.paths.filter(item => item.fill !== 'none').map(item => svg('path',{d:pathData(item)}))));
    if (fill) body.append(svg('path',{d:geometry.paths.map(pathData).join(''),fill:valueFor('norm')}));
    body.append(svg('g',{'clip-path':'url(#'+id+')'},...images));
  }
  for (const item of geometry.paths) {
    const value = picture ? 'none' : valueFor(item.fill);
    const outlined = item.stroke && stroke !== 'none';
    if (value !== 'none') painted = true;
    if (value === 'none' && !outlined) continue;
    const ends = outlined && (line.head || line.tail) ? arrowHeads(item,line.head,line.tail,line.width) : {path:item,shapes:[]};
    if (value !== 'none') body.append(svg('path',{d:pathData(item),fill:value}));
    if (!outlined) continue;
    painted = true;
    let mask: string | undefined;
    if (['dbl','thickThin','thinThick','tri'].includes(line.compound) && line.width > 1.5) {
      // Línea doble: el hueco central deja ver lo que hay debajo.
      const id = uid('mask'), pad = line.width*2, d = pathData(ends.path), gap = line.compound === 'tri' ? .5 : line.compound === 'dbl' ? 1/3 : .2;
      const band = (colour: string,width: number) => svg('path',{d,fill:'none',stroke:colour,'stroke-width':width,'stroke-linejoin':line.join});
      defs.append(svg('mask',{id,maskUnits:'userSpaceOnUse',x:-pad,y:-pad,width:w+pad*2,height:h+pad*2},band('#fff',line.width),band('#000',line.width*gap),
        ...line.compound === 'tri' ? [band('#fff',line.width/4)] : []));
      mask = 'url(#'+id+')';
    }
    (framed ? (item: Element) => node.prepend(item) : (item: Element) => body.append(item))(svg('path',{d:pathData(ends.path),mask,fill:'none',stroke,'stroke-width':line.width,'stroke-linecap':line.cap,'stroke-linejoin':line.join,'stroke-miterlimit':8,'stroke-dasharray':line.dash}));
    for (const end of ends.shapes) node.append(svg('path',end.open ?
      {d:end.d,fill:'none',stroke,'stroke-width':line.width,'stroke-linecap':'round','stroke-linejoin':'miter'} : {d:end.d,fill:stroke}));
  }
  if (relief && body.children.length) {
    const faces = geometry.paths.filter(item => item.fill !== 'none'), outline = faces.map(pathData).join(''), id = uid('mask'), edge = stroke !== 'none' && !framed ? line.width : 0;
    const entry = !picture && fill?.localName === 'solidFill' ? firstColor(fill) : undefined, base = entry && color(ctx,entry,ph);
    // Las figuras de varias caras (cubo, cilindro) ya traen su propio volumen: sólo reciben luz.
    if (faces.some(item => item.fill !== 'norm')) relief.bevel = undefined;
    const opacity = (base?.[3] ?? 1)*(relief.material[5] ?? 1), plain = base && !edge && faces.every(item => item.fill === 'norm') ? base.slice(0,3).map(v => v+(255-v)*(relief.material[6] ?? 0)) : undefined;
    if (opacity < 1) {
      if (base && base[3] < 1) for (const item of body.children) if (item.getAttribute('fill') !== 'none') item.setAttribute('fill',asCss([base[0],base[1],base[2],1]));
      body.setAttribute('opacity',String(opacity));
    }
    const [mx,my] = reliefMargin(w,h,edge), area = {x:-mx,y:-my,width:w+2*mx,height:h+2*my};
    defs.append(svg('mask',{id,maskUnits:'userSpaceOnUse',...area},...faces.map(item => svg('path',{d:pathData(item),fill:'#fff',stroke:edge ? '#fff' : undefined,'stroke-width':edge || undefined,'stroke-linejoin':line.join}))));
    for (const layer of reliefLayers(relief,outline,w,h,plain,edge)) {
      const image = svg('image',{href:layer.url,...area,preserveAspectRatio:'none',mask:'url(#'+id+')'}) as SVGElement;
      if (layer.mode !== 'normal') image.style.mixBlendMode = layer.mode;
      body.append(image);
    }
    const tint = (owner: Element | undefined) => { const own = firstColor(owner); return own ? color(ctx,own,ph) : undefined; };
    const side = tint(relief.edge) ?? base ?? tint(children(child(fill,'gsLst'))[0]) ?? [128,128,128,1];
    const behind = svg('g',{});
    for (const wall of reliefWalls(relief,outline,w,h,side.slice(0,3))) behind.append(svg('path',{d:wall.d,fill:wall.fill,stroke:wall.fill,'stroke-width':.6,'stroke-linejoin':'round'}));
    const rim = relief.contour ? tint(relief.rim) : undefined;
    if (rim) behind.append(svg('path',{d:outline,fill:'none',stroke:asCss(rim),'stroke-width':edge+relief.contour,'stroke-linejoin':'round'}));
    if (behind.children.length) node.insertBefore(behind,body);
  }
  if (defs.children.length) node.prepend(defs);
  const effect = shadowOf(ctx,props,style);
  if (effect.filter && painted) {
    let filter = effect.filter;
    // Con rotWithShape="0" la sombra mantiene su dirección aunque gire la forma.
    if (rotation && !effect.rotates) filter = filter.replace(/drop-shadow\((-?[\d.e-]+)px (-?[\d.e-]+)px/,(_,x,y) => {
      const a = -rotation*Math.PI/180;
      return 'drop-shadow('+(x*Math.cos(a)-y*Math.sin(a))+'px '+(x*Math.sin(a)+y*Math.cos(a))+'px';
    });
    node.style.filter = filter;
  }
  if (effect.reflection && painted) {
    if (effect.haze < 2) node.style.setProperty('-webkit-box-reflect',effect.reflection.css);
    else {
      // El reflejo de CSS no admite desenfoque: se dibuja una copia invertida.
      const { gap, start, end, reach } = effect.reflection, source = uid('source'), mask = uid('mask'), fade = uid('gradient'), haze = uid('filter'), pad = effect.haze*2;
      const whole = svg('g',{id:source},...[...node.children].filter(item => item !== defs));
      defs.append(svg('linearGradient',{id:fade,gradientUnits:'userSpaceOnUse',x1:0,y1:h,x2:0,y2:h*(1-reach)},svg('stop',{offset:0,'stop-color':'#fff','stop-opacity':start}),svg('stop',{offset:1,'stop-color':'#fff','stop-opacity':end}),svg('stop',{offset:1,'stop-color':'#fff','stop-opacity':0})),
        svg('mask',{id:mask,maskUnits:'userSpaceOnUse',x:-pad,y:-pad,width:w+2*pad,height:h+2*pad},svg('rect',{x:-pad,y:-pad,width:w+2*pad,height:h+2*pad,fill:'url(#'+fade+')'})),
        svg('filter',{id:haze,x:'-20%',y:'-20%',width:'140%',height:'140%'},svg('feGaussianBlur',{stdDeviation:effect.haze/2})));
      if (!defs.parentNode) node.append(defs);
      node.append(svg('g',{transform:'translate(0 '+(2*h+gap)+') scale(1 -1)',mask:'url(#'+mask+')'},svg('use',{href:'#'+source,filter:'url(#'+haze+')'})),whole);
    }
  }
  if (effect.soft) {
    const r = effect.soft/2, edge = (to: string) => 'linear-gradient('+to+',transparent,#000 '+r*2+'px)';
    node.style.maskImage = ['to right','to left','to bottom','to top'].map(edge).join(',');
    node.style.maskComposite = 'intersect';
  }
  return { node,painted,shadow:effect.filter };
}

/* ---------- Texto ---------- */

function numberBullet(value: number,type: string) {
  let label = String(value);
  if (type.startsWith('alpha')) {
    label = '';
    for (let n = value; n > 0; n = Math.floor((n-1)/26)) label = String.fromCharCode((type.startsWith('alphaUc') ? 65 : 97)+(n-1)%26)+label;
  }
  if (type.startsWith('roman') && value > 0 && value <= 3999) {
    label = '';
    let n = value;
    for (const [limit,letter] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],
      [50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']] as const) {
      while (n >= limit) { n -= limit; label += letter; }
    }
    if (type.startsWith('romanLc')) label = label.toLowerCase();
  }
  if (type.startsWith('circleNum') && value <= 20) return String.fromCharCode(0x245f+value);
  return type.endsWith('ParenBoth') ? '('+label+')' : type.endsWith('ParenR') ? label+')' : type.endsWith('Plain') ? label : type.endsWith('Minus') ? label+'-' : label+'.';
}

type TextStyle = { family: string; size: number; full: number };
type TextOptions = { scale: number; reduction: number };
function themeFont(ctx: Context,face: string,script = 'latin') {
  if (!face.startsWith('+')) return face;
  const fonts = child(child(ctx.theme,'fontScheme'),face.startsWith('+mj') ? 'majorFont' : 'minorFont');
  return attr(child(fonts,face.endsWith('-ea') ? 'ea' : face.endsWith('-cs') ? 'cs' : script),'typeface');
}
function font(ctx: Context,dom: HTMLElement,props: (Element | undefined)[],options: TextOptions,fallbackColor: string): TextStyle {
  const get = (name: string) => props.map(item => attr(item,name)).find(Boolean);
  const face = (tag: string) => props.map(item => attr(child(item,tag),'typeface')).find(Boolean) ?? '';
  const stack = fontStack(themeFont(ctx,face('latin') || '+mn-lt'),themeFont(ctx,face('ea'),'ea'));
  // Con autoajuste, PowerPoint redondea el cuerpo resultante a puntos enteros.
  const asked = (Number(get('sz')) || 1800)/100, full = options.scale === 1 ? asked : Math.max(1,Math.round(asked*options.scale));
  const baseline = Number(get('baseline')) || 0;
  const size = baseline ? full*2/3 : full;
  const style = dom.style;
  style.fontFamily = stack;
  style.fontSize = size+'pt';
  style.fontWeight = on(get('b') ?? '') ? 'bold' : 'normal';
  style.fontStyle = on(get('i') ?? '') ? 'italic' : 'normal';
  if (baseline) { style.position = 'relative'; style.top = -baseline/100000*full+'pt'; }
  const link = children(props[0]).find(item => item.localName === 'hlinkClick');
  const underline = get('u');
  const strike = get('strike');
  const decoration = [link || underline && underline !== 'none' ? 'underline' : '',strike === 'sngStrike' || strike === 'dblStrike' ? 'line-through' : ''].filter(Boolean).join(' ');
  if (decoration) {
    style.textDecorationLine = decoration;
    if (underline === 'dbl' || strike === 'dblStrike') style.textDecorationStyle = 'double';
    else if (/^wavy/.test(underline ?? '')) style.textDecorationStyle = 'wavy';
    else if (/^dott/.test(underline ?? '')) style.textDecorationStyle = 'dotted';
    else if (/^(dash|dotDash|dotDotDash)/.test(underline ?? '')) style.textDecorationStyle = 'dashed';
    const line = props.map(item => paint(ctx,child(child(item,'uFill'),'solidFill'))).find(Boolean);
    if (line) style.textDecorationColor = line;
  }
  const spacing = Number(get('spc'));
  if (spacing) style.letterSpacing = spacing/100+'pt';
  const caps = get('cap');
  if (caps === 'all') style.textTransform = 'uppercase';
  if (caps === 'small') style.fontVariantCaps = 'small-caps';
  const fill = props.map(fillOf).find(Boolean);
  let value = fallbackColor;
  if (link && attr(descendants(link,'hlinkClr')[0],'val') !== 'tx') value = asCss(themeColor(ctx,'hlink'));
  else if (fill?.localName === 'noFill') value = 'transparent';
  else if (fill?.localName === 'gradFill') {
    const stops = stopsOf(ctx,fill);
    if (stops.length) {
      value = 'transparent';
      style.backgroundImage = 'linear-gradient('+(90+num(child(fill,'lin'),'ang')/60000)+'deg,'+gradientStops(stops).map(stop => asCss(stop.value)+' '+stop.position*100+'%').join(',')+')';
      style.backgroundClip = 'text';
    }
  } else value = paint(ctx,fill?.localName === 'pattFill' ? child(fill,'fgClr') : fill) ?? fallbackColor;
  style.color = value;
  const highlight = paint(ctx,child(props[0],'highlight'));
  if (highlight) style.backgroundColor = highlight;
  const outline = child(props[0],'ln'), outlineFill = fillOf(outline);
  if (outline && outlineFill && outlineFill.localName !== 'noFill') {
    style.setProperty('-webkit-text-stroke',px(outline,'w',9525)+'px '+(paint(ctx,outlineFill) ?? 'currentColor'));
    style.paintOrder = 'stroke fill';
  }
  else if (style.fontWeight === 'bold' && value !== 'transparent' && lacksBold(stack)) {
    // La negrita simulada de PowerPoint es bastante más fina que la del navegador.
    style.setProperty('font-synthesis-weight','none');
    style.setProperty('-webkit-text-stroke','.0155em currentColor');
  }
  const effects = props.map(item => child(item,'effectLst')).find(Boolean);
  const shadow = child(effects,'outerShdw');
  if (shadow) {
    const angle = num(shadow,'dir')/60000*Math.PI/180, distance = px(shadow,'dist');
    const offset = Math.cos(angle)*distance+'px '+Math.sin(angle)*distance+'px ', tone = paint(ctx,shadow) ?? '#0008';
    // Un texto con degradado es transparente: su sombra ha de salir del resultado pintado.
    if (value === 'transparent') style.filter = 'drop-shadow('+offset+px(shadow,'blurRad')/2+'px '+tone+')';
    else style.textShadow = offset+px(shadow,'blurRad')+'px '+tone;
  }
  return {family:stack,size:size*PT,full:full*PT};
}

/** Ajusta el ancho del texto a la rejilla de PowerPoint, para que las líneas partan en la misma palabra. */
function fitGrid(node: HTMLElement,text: TextStyle,props: (Element | undefined)[]) {
  const style = node.style, size = text.size/PT, kern = Number(props.map(item => attr(item,'kern')).find(Boolean)) || 0;
  const kerned = kern > 0 && size*100 >= kern;
  style.fontKerning = kerned ? 'normal' : 'none';
  if (node.children.length) return;
  if (style.fontVariantCaps === 'small-caps') {
    const extra = smallCapsSpacing(node.textContent ?? '',style.fontStyle+' '+style.fontWeight+' {} '+text.family,size);
    style.letterSpacing = (parseFloat(style.letterSpacing) || 0)+extra+'pt';
    return;
  }
  const content = node.textContent ?? '';
  const extra = gridSpacing(style.textTransform === 'uppercase' ? content.toUpperCase() : content,style.fontStyle+' '+style.fontWeight+' {} '+text.family,size,kerned);
  if (!extra) return;
  style.letterSpacing = (parseFloat(style.letterSpacing) || 0)+extra.letter+'pt';
  style.wordSpacing = extra.space-extra.letter+'pt';
}

type CellText = { cell: Element; styles: Element[] };
function renderText(ctx: Context,body: Element,chain: Element[],shape: Element,edit: boolean,box?: Geometry['rect'],mirrored = false,cell?: CellText) {
  const dom = html('div','textbox');
  const bodies = chain.slice(1).map(item => child(item,'txBody'));
  const bodyProps = [body,...bodies].map(item => child(item,'bodyPr'));
  const getBody = (key: string,fallback = '') => bodyProps.map(item => attr(item,key)).find(Boolean) ?? fallback;
  const anchor = cell ? attr(cell.cell,'anchor','t') : getBody('anchor','t');
  dom.style.justifyContent = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
  const sides = cell ? ['marT','marR','marB','marL'] : ['tIns','rIns','bIns','lIns'];
  const insets = sides.map((key,i) => {
    const fallback = i%2 ? 91440 : 45720;
    return cell ? px(cell.cell,key,fallback) : emu(Number(getBody(key,String(fallback))) || 0);
  });
  dom.style.padding = insets.map(v => v+'px').join(' ');
  const nowrap = !cell && getBody('wrap') === 'none', centered = !cell && on(getBody('anchorCtr'));
  if (nowrap) dom.style.whiteSpace = 'pre';
  const vertical = cell ? attr(cell.cell,'vert') : getBody('vert');
  let turn = 0;
  if (!cell) turn += Number(getBody('rot','0'))/60000 || 0;
  if (box) {
    let [l,t,r,b] = box;
    if (['vert','eaVert','vert270','mongolianVert'].includes(vertical)) {
      // Se maqueta en horizontal y se gira el cuadro entero, igual que PowerPoint.
      turn += vertical === 'vert270' ? 270 : 90;
      const cx = (l+r)/2, cy = (t+b)/2, w = b-t, h = r-l;
      [l,t,r,b] = [cx-w/2,cy-h/2,cx+w/2,cy+h/2];
      dom.style.padding = (vertical === 'vert270' ? [insets[3],insets[0],insets[1],insets[2]] : [insets[1],insets[2],insets[3],insets[0]]).map(v => v+'px').join(' ');
    }
    Object.assign(dom.style,{inset:'auto',left:l+'px',top:t+'px',width:Math.max(0,r-l)+'px',height:Math.max(0,b-t)+'px'});
  } else if (vertical === 'vert' || vertical === 'vert270') {
    dom.style.writingMode = 'vertical-rl';
    if (vertical === 'vert270') dom.style.rotate = '180deg';
  }
  if (turn || mirrored) dom.style.transform = (mirrored ? 'scaleX(-1) ' : '')+(turn ? 'rotate('+turn+'deg)' : '');
  const columns = cell ? 1 : Number(getBody('numCol','1')) || 1;
  if (columns > 1) Object.assign(dom.style,{display:'block',columnCount:String(columns),columnGap:emu(Number(getBody('spcCol','0')) || 0)+'px',columnFill:'auto'});

  const fit = bodyProps.map(item => children(item).find(x => /Autofit$|AutoFit$/.test(x.localName))).find(Boolean);
  const options: TextOptions = {scale:fit?.localName === 'normAutofit' ? num(fit,'fontScale',100000)/100000 : 1,
    reduction:fit?.localName === 'normAutofit' ? num(fit,'lnSpcReduction')/100000 : 0};

  const ph = chain.map(placeholder).find(Boolean);
  const type = attr(placeholder(chain[chain.length-1] ?? shape) ?? ph,'type');
  const master = child(ctx.deck.parts.get(ctx.slide.master ?? '')?.documentElement,'txStyles');
  const masterStyle = !ph ? undefined : child(master,/title/i.test(type) ? 'titleStyle' : ['dt','ftr','hdr','sldNum'].includes(type) ? 'otherStyle' : 'bodyStyle');
  const defaultStyle = child(ctx.deck.doc.documentElement,'defaultTextStyle');
  const ref = chain.map(item => child(child(item,'style'),'fontRef')).find(Boolean);
  const fontColor = asCss(themeColor(ctx,'tx1'));
  // Estilo intermedio: por encima de los valores generales de la presentación y por debajo de lo indicado en el cuadro.
  const local: Element[] = [];
  const runStyle = (paintNode: Element | undefined,face: string | undefined,bold?: string,italic?: string) => {
    const props = body.ownerDocument.createElementNS(body.namespaceURI,'a:rPr');
    const entry = firstColor(paintNode);
    if (entry) props.appendChild(body.ownerDocument.createElementNS(body.namespaceURI,'a:solidFill')).append(entry.cloneNode(true));
    if (face) props.appendChild(body.ownerDocument.createElementNS(body.namespaceURI,'a:latin')).setAttribute('typeface',face);
    if (bold) props.setAttribute('b',bold === 'on' ? '1' : '0');
    if (italic) props.setAttribute('i',italic === 'on' ? '1' : '0');
    local.push(props);
  };
  for (const item of cell?.styles ?? []) runStyle(item,child(item,'fontRef') ? attr(child(item,'fontRef'),'idx') === 'major' ? '+mj-lt' : '+mn-lt' : undefined,attr(item,'b'),attr(item,'i'));
  if (ref && attr(ref,'idx') !== 'none') runStyle(ref,attr(ref,'idx') === 'major' ? '+mj-lt' : '+mn-lt');

  const counters = new Map<number,number>();
  const paragraphs = children(body,'p');
  for (const [i,para] of paragraphs.entries()) {
    const p = html('p','paragraph');
    bindParagraph(p,para);
    const props = child(para,'pPr');
    const level = Math.max(0,Math.min(8,num(props,'lvl')));
    const key = 'lvl'+(level+1)+'pPr';
    const near = [props,...[body,...bodies].flatMap(item => [child(child(item,'lstStyle'),key),child(child(item,'lstStyle'),'defPPr')])];
    const far = [child(masterStyle,key),child(defaultStyle,key),child(defaultStyle,'defPPr')];
    const sources = [...near,...far];
    const get = (name: string) => sources.map(item => attr(item,name)).find(Boolean);
    const aligns: Record<string,string> = {ctr:'center',r:'right',just:'justify',justLow:'justify',dist:'justify'};
    const align = get('algn') ?? '';
    p.style.textAlign = Object.hasOwn(aligns,align) ? aligns[align] : 'left';
    if (on(get('rtl') ?? '')) { p.dir = 'rtl'; if (!align) p.style.textAlign = 'right'; }
    const defaults = [...near.map(item => child(item,'defRPr')).slice(1),...local,...far.map(item => child(item,'defRPr'))];
    const runs = children(para).filter(run => run.localName === 'br' || ['r','fld'].includes(run.localName) && child(run,'t'));
    const hasText = runs.some(run => run.localName !== 'br' && !!child(run,'t')?.textContent);

    const lineNode = sources.map(item => child(item,'lnSpc')).find(Boolean);
    const points = child(lineNode,'spcPts'), percent = child(lineNode,'spcPct');
    const spacing: LineSpacing = points ? {px:num(points,'val')/100*PT*options.scale} :
      {percent:Math.max(.1,(percent ? num(percent,'val',100000)/100000 : 1)-options.reduction)};

    const spans: { node: HTMLElement; text: TextStyle }[] = [];
    for (const run of runs) {
      const node = run.localName === 'br' ? html('br') : html('span');
      bindRun(node,run);
      const text = font(ctx,node,[child(run,'rPr'),...defaults],options,fontColor);
      if (run.localName !== 'br') {
        const content = child(run,'t')?.textContent ?? '', symbol = attr(child(child(run,'rPr'),'sym'),'typeface');
        node.textContent = content;
        // `sym` sólo se aplica a los caracteres del área privada, no a las letras que los acompañan.
        if (isSymbolFont(symbol) && /[\uf000-\uf0ff]/.test(content)) {
          node.style.fontFamily = fontStack(symbol);
          if (/[^\uf000-\uf0ff\s]/.test(content)) {
            node.style.fontFamily = text.family;
            node.replaceChildren(...content.split(/([\uf000-\uf0ff]+)/).filter(Boolean).map(part => {
              if (!/[\uf000-\uf0ff]/.test(part)) return document.createTextNode(part);
              const glyphs = html('i','symbol');
              glyphs.style.fontFamily = fontStack(symbol);
              glyphs.textContent = part;
              return glyphs;
            }));
          }
        }
      }
      if (run.localName !== 'br') fitGrid(node,text,[child(run,'rPr'),...defaults]);
      spans.push({node,text});
    }
    const base = font(ctx,p,[hasText ? child(runs.find(run => run.localName !== 'br'),'rPr') : child(para,'endParaRPr') ?? child(runs[0],'rPr'),...defaults],options,fontColor);
    for (const property of ['textDecorationLine','backgroundImage','backgroundColor','position','top','letterSpacing','wordSpacing']) p.style.setProperty(property.replace(/[A-Z]/g,c => '-'+c.toLowerCase()),'');
    const styles = spans.length ? spans.map(item => item.text) : [base];
    const smallest = styles.reduce((a,b) => b.full < a.full ? b : a), largest = styles.reduce((a,b) => b.full > a.full ? b : a);
    if (spans.length) { p.style.fontFamily = smallest.family; p.style.fontSize = smallest.full/PT+'pt'; }
    p.style.lineHeight = lineBox(smallest.family,smallest.full,spacing).height+'px';
    for (const {node,text} of spans) if (node.tagName === 'SPAN') node.style.lineHeight = lineBox(text.family,text.full,spacing).height+'px';
    const { shift,excess } = lineBox(largest.family,largest.full,spacing);
    if (shift) { p.style.position = 'relative'; p.style.top = shift+'px'; }

    const marL = emu(Number(get('marL')) || 0), indent = emu(Number(get('indent')) || 0);
    // PowerPoint lleva sangrías y arranque de la viñeta al octavo de punto siguiente; un pelo de holgura absorbe el redondeo del navegador.
    const up = (value: number) => Math.ceil(value/PT*8-1e-4)/8*PT, start = marL+indent;
    p.style.paddingInlineStart = (indent < 0 && start >= 0 ? up(start)+up(-indent) : up(marL))+'px';
    p.style.paddingInlineEnd = emu(Number(get('marR')) || 0)+'px';
    p.style.marginInlineEnd = '-.04px';
    // La primera línea no puede empezar fuera del cuadro.
    p.style.textIndent = (indent < 0 && start >= 0 ? -up(-indent) : Math.max(indent,-marL))+'px';
    const tabs = sources.map(item => child(item,'tabLst')).find(item => item?.children.length);
    // Los tabuladores se miden desde el borde del cuadro, y CSS los cuenta desde el margen del párrafo.
    const tab = tabs ? px(children(tabs,'tab')[0],'pos')-marL : 0, step = emu(Number(get('defTabSz')) || 914400);
    p.style.tabSize = (tab > 0 ? tab : step-marL%step)+'px';
    for (const [name,property,skip] of [['spcBef','marginTop',i === 0],['spcAft','marginBottom',i === paragraphs.length-1]] as const) {
      const node = sources.map(item => child(item,name)).find(Boolean);
      const exact = child(node,'spcPts'), relative = child(node,'spcPct');
      const value = exact ? num(exact,'val')/100*PT : relative ? num(relative,'val')/100000*SINGLE*largest.full : 0;
      p.style[property] = (!skip ? value : name === 'spcAft' ? -excess : 0)+'px';
    }
    if (nowrap || centered) p.style.alignSelf = align === 'ctr' || centered && !nowrap ? 'center' : align === 'r' ? 'flex-end' : centered ? 'center' : 'flex-start';

    const bullet = sources.map(item => children(item).find(x => ['buChar','buAutoNum','buNone','buBlip'].includes(x.localName))).find(Boolean);
    for (const prior of counters.keys()) if (prior > level) counters.delete(prior);
    if (bullet && bullet.localName !== 'buNone') {
      const marker = html('span','bullet');
      marker.contentEditable = 'false';
      marker.dataset.uvpptBullet = bullet.localName === 'buAutoNum' ? 'number' : 'char';
      const first = spans.find(item => item.node.tagName === 'SPAN');
      const model = first?.node.style ?? p.style, size = (first?.text ?? base).full;
      Object.assign(marker.style,{fontWeight:model.fontWeight,fontStyle:model.fontStyle,fontFamily:model.fontFamily});
      const bulletSize = sources.map(item => children(item).find(x => ['buSzPct','buSzPts','buSzTx'].includes(x.localName))).find(Boolean);
      const own = bulletSize?.localName === 'buSzPct' ? size*num(bulletSize,'val',100000)/100000 : bulletSize?.localName === 'buSzPts' ? num(bulletSize,'val')/100*PT : size;
      marker.style.fontSize = own/PT+'pt';
      const bulletFont = sources.map(item => children(item).find(x => ['buFont','buFontTx'].includes(x.localName))).find(Boolean);
      const face = bulletFont?.localName === 'buFont' ? themeFont(ctx,attr(bulletFont,'typeface')) : '';
      // PowerPoint numera con la fuente del texto aunque el archivo apunte a la de títulos del tema.
      if (face && !(bullet.localName === 'buAutoNum' && attr(bulletFont,'typeface').startsWith('+'))) marker.style.fontFamily = fontStack(face);
      if (isSymbolFont(face)) Object.assign(marker.style,{fontWeight:'normal',fontStyle:'normal'});
      const bulletColor = sources.map(item => children(item).find(x => ['buClr','buClrTx'].includes(x.localName))).find(Boolean);
      marker.style.color = (bulletColor?.localName === 'buClr' ? paint(ctx,bulletColor) : undefined) ?? model.color;
      marker.style.lineHeight = '0';
      // La sangría francesa reserva el hueco de la viñeta; si no cabe, el texto sigue a continuación.
      if (indent < 0) marker.style.minWidth = up(-indent)+'px';
      if (bullet.localName === 'buChar') { marker.textContent = [...attr(bullet,'char','•')][0] ?? '•'; counters.delete(level); }
      else if (bullet.localName === 'buBlip') {
        const source = imageOf(ctx,ctx.layers[0],bullet);
        if (source) { const image = html('img'); image.src = source.url; image.style.height = own*.8+'px'; marker.append(image); }
        else marker.textContent = '•';
      } else {
        const value = (counters.get(level) ?? num(bullet,'startAt',1)-1)+1;
        if (hasText) counters.set(level,value);
        marker.textContent = numberBullet(value,attr(bullet,'type','arabicPeriod'));
      }
      if (!hasText) marker.style.visibility = 'hidden';
      p.append(marker);
    } else if (hasText) counters.delete(level);
    p.append(...spans.map(item => item.node));
    if (!hasText || p.lastElementChild?.localName === 'br') {
      const empty = html('br');
      empty.dataset.uvpptEmpty = '';
      // PowerPoint no añade una línea vacía tras el salto final si el párrafo ya tiene texto y la muestra si está vacío.
      p.append(empty);
    }
    dom.append(p);
  }
  if (edit) ctx.options?.onText?.(body,dom,shape,() => renderText(ctx,body,chain,shape,false,box,mirrored,cell));
  return dom;
}

/* ---------- Tablas ---------- */

function tableGrid(ctx: Context,layer: Layer,shape: Element,table: Element,edit: boolean) {
  const grid = html('div','table');
  grid.setAttribute('role','table');
  const cols = children(child(table,'tblGrid'),'gridCol'), rows = children(table,'tr');
  const tableProps = child(table,'tblPr');
  const stylePath = relationships(ctx.deck.rels,ctx.deck.main).find(rel => rel.type === 'tableStyles')?.target;
  const styles = ctx.deck.parts.get(stylePath ?? '')?.documentElement;
  const styleId = child(tableProps,'tableStyleId')?.textContent?.trim() ?? '';
  const style = builtinTableStyle(styleId) ?? children(styles,'tblStyle').find(item => attr(item,'styleId') === styleId);
  const flag = (name: string) => on(attr(tableProps,name));
  const width = (value: number) => Math.max(.001,value)+'px';
  grid.style.gridTemplateColumns = cols.map(col => width(px(col,'w'))).join(' ');
  // Las filas crecen si el texto no cabe en la altura guardada.
  grid.style.gridTemplateRows = rows.map(row => 'minmax('+width(px(row,'h'))+',auto)').join(' ');
  const background = reference(ctx,child(child(style,'tblBg'),'fillRef'));
  const tableFill = fillOf(tableProps) ?? fillOf(child(child(style,'tblBg'),'fill')) ?? background.node;
  // El fondo pertenece a la tabla entera: un degradado no se repite en cada celda.
  if (tableFill && tableFill.localName !== 'noFill') grid.style.background = cssFill(ctx,layer,tableFill,background.ph) ?? '';
  const nr = rows.length, nc = cols.length;
  for (const [y,row] of rows.entries()) {
    const domRow = html('div','table-row');
    domRow.setAttribute('role','row');
    for (const [x,cell] of children(row,'tc').entries()) {
      if (on(attr(cell,'hMerge')) || on(attr(cell,'vMerge'))) continue;
      const colspan = Math.max(1,num(cell,'gridSpan',1)), rowspan = Math.max(1,num(cell,'rowSpan',1));
      const box = html('div','cell');
      box.setAttribute('role','cell');
      box.style.gridArea = (y+1)+' / '+(x+1)+' / span '+rowspan+' / span '+colspan;
      const props = child(cell,'tcPr');
      const first = flag('firstRow') && y === 0, last = flag('lastRow') && y+rowspan >= nr;
      const left = flag('firstCol') && x === 0, right = flag('lastCol') && x+colspan >= nc;
      const bandY = y-(flag('firstRow') ? 1 : 0), bandX = x-(flag('firstCol') ? 1 : 0);
      // De menor a mayor prioridad, con la región que cubre cada parte del estilo.
      const all = [0,0,nc,nr];
      const regions: [string,boolean,number[]][] = [
        ['wholeTbl',true,all],
        [bandX%2 ? 'band2V' : 'band1V',flag('bandCol') && !left && !right,[x,0,x+1,nr]],
        [bandY%2 ? 'band2H' : 'band1H',flag('bandRow') && !first && !last,[0,y,nc,y+1]],
        ['lastCol',right,[nc-1,0,nc,nr]],['firstCol',left,[0,0,1,nr]],
        ['lastRow',last,[0,nr-1,nc,nr]],['firstRow',first,[0,0,nc,1]],
        ['seCell',last && right,[nc-1,nr-1,nc,nr]],['swCell',last && left,[0,nr-1,1,nr]],
        ['neCell',first && right,[nc-1,0,nc,1]],['nwCell',first && left,[0,0,1,1]],
      ];
      const applied = regions.flatMap(([key,use,area]) => { const part = use && child(style,key); return part ? [{part,area}] : []; }).reverse();
      let fill = fillOf(props), ph: RGBA | undefined;
      for (const {part} of applied) {
        if (fill) break;
        const cellStyle = child(part,'tcStyle'), ref = reference(ctx,child(cellStyle,'fillRef'));
        fill = fillOf(child(cellStyle,'fill')) ?? ref.node; ph = ref.ph;
      }
      if (fill && fill.localName !== 'noFill') {
        // Medio píxel de solape: si no, entre celdas del mismo color asoma una costura.
        const paper = html('div','cell-fill');
        const value = cssFill(ctx,layer,fill,ph) ?? '', lap = /,0?\.\d+\)|,0\)/.test(value) ? '0 ' : '-.5px ';
        paper.style.background = value;
        paper.style.inset = '0 '+(x+colspan < nc ? lap : '0 ')+(y+rowspan < nr ? lap : '0 ')+'0';
        box.append(paper);
      }
      const edges = [['top','lnT',y,1],['right','lnR',x+colspan,2],['bottom','lnB',y+rowspan,3],['left','lnL',x,0]] as const;
      for (const [side,tag,position,limit] of edges) {
        const explicit = child(props,tag);
        let line = explicit && (fillOf(explicit) || attr(explicit,'w')) ? explicit : undefined, linePh: RGBA | undefined;
        if (!line) for (const {part,area} of applied) {
          const borders = child(child(part,'tcStyle'),'tcBdr');
          const outer = position === area[limit];
          const found = child(borders,outer ? side : side === 'top' || side === 'bottom' ? 'insideH' : 'insideV');
          if (!found) continue;
          const ref = child(found,'lnRef'), entry = firstColor(ref);
          line = child(found,'ln') ?? children(child(child(ctx.theme,'fmtScheme'),'lnStyleLst'),'ln')[num(ref,'idx')-1];
          linePh = entry && color(ctx,entry);
          break;
        }
        const stroke = fillOf(line);
        if (!line || !stroke || stroke.localName === 'noFill') continue;
        const size = Math.max(.8,px(line,'w',12700)), edge = html('div','cell-edge');
        const dashed = attr(child(line,'prstDash'),'val','solid');
        const across = side === 'top' || side === 'bottom';
        Object.assign(edge.style,{[side]:-size/2+'px',[across ? 'left' : 'top']:(across ? x : y) ? '-.3px' : '0',[across ? 'right' : 'bottom']:(across ? x+colspan < nc : y+rowspan < nr) ? '-.3px' : '0',
          ['border-'+side]:'',[across ? 'height' : 'width']:'0'});
        edge.style.setProperty('border-'+side,size+'px '+(dashed === 'solid' ? attr(line,'cmpd') === 'dbl' && size > 2 ? 'double' : 'solid' : /dot/i.test(dashed) && !/dash/i.test(dashed) ? 'dotted' : 'dashed')+' '+(paint(ctx,stroke,linePh) ?? '#000'));
        box.append(edge);
      }
      const body = child(cell,'txBody');
      if (body) box.append(renderText(ctx,body,[],shape,edit,undefined,false,{cell:props ?? cell,
        styles:applied.flatMap(({part}) => { const text = child(part,'tcTxStyle'); return text ? [text] : []; })}));
      domRow.append(box);
    }
    grid.append(domRow);
  }
  return grid;
}

/** Relleno en CSS para celdas y fondos, que no son dibujos SVG. */
function cssFill(ctx: Context,layer: Layer,fill?: Element,ph?: RGBA) {
  switch (fill?.localName) {
    case 'noFill': return 'transparent';
    case 'solidFill': return paint(ctx,fill,ph);
    case 'gradFill': {
      const stops = stopsOf(ctx,fill,ph);
      if (stops.length < 2) return stops[0] && asCss(stops[0].value);
      const list = gradientStops(stops).map(stop => asCss(stop.value)+' '+Math.round(stop.position*1e4)/100+'%').join(',');
      return child(fill,'path') ? 'radial-gradient('+list+')' : 'linear-gradient('+(90+num(child(fill,'lin'),'ang')/60000)+'deg,'+list+')';
    }
    case 'blipFill': {
      const source = imageOf(ctx,layer,fill);
      return source && 'center / 100% 100% no-repeat url("'+source.url+'")';
    }
  }
}

/* ---------- Árbol de formas ---------- */

/** Fuera de los navegadores de Office siempre es válida la alternativa clásica, que además trae la imagen de los objetos OLE. */
function resolve(node: Element): { node: Element; alternate: boolean }[] {
  if (node.localName !== 'AlternateContent') return [{node,alternate:false}];
  const known = ['sp','cxnSp','pic','graphicFrame','grpSp'];
  const usable = (item?: Element) => children(item).filter(inner => known.includes(inner.localName));
  const fallback = usable(child(node,'Fallback'));
  return (fallback.length ? fallback : usable(child(node,'Choice'))).map(item => ({node:item,alternate:true}));
}

function renderNode(ctx: Context,layer: Layer,node: Element,edit: boolean,frame: Frame,box?: { x: number; y: number; w: number; h: number }): HTMLElement | undefined {
  const tag = node.localName;
  if (!['sp','cxnSp','pic','graphicFrame','grpSp'].includes(tag)) return undefined;
  const info = child(children(node).find(item => item.localName.startsWith('nv')),'cNvPr');
  if (on(attr(info,'hidden'))) return undefined;
  const chain = inherited(ctx,node,layer);
  const transforms = chain.map(transformOf).filter((item): item is Element => !!item);
  const transform = transforms[0];
  const offset = transforms.map(item => child(item,'off')).find(Boolean), extent = transforms.map(item => child(item,'ext')).find(Boolean);
  const w = box ? Math.max(0,box.w) : Math.max(0,px(extent,'cx')), h = box ? Math.max(0,box.h) : Math.max(0,px(extent,'cy'));
  const rotation = num(transforms.find(item => attr(item,'rot')),'rot')/60000;
  const flipH = on(attr(transform,'flipH')), flipV = on(attr(transform,'flipV'));
  // Una forma girada hacia la vertical intercambia los ejes de la escala del grupo.
  const quarter = ((rotation%180)+180)%180, swapped = quarter >= 45 && quarter < 135;
  const width = w*(swapped ? frame.sy : frame.sx), height = h*(swapped ? frame.sx : frame.sy);
  const mirrored = frame.mirrored !== (flipH !== flipV);
  const dom = html('div','shape');
  placements.set(dom,{frame,w,h,width,height});
  if (box) { dom.style.left = box.x+'px'; dom.style.top = box.y+'px'; }
  else place(dom,num(offset,'x'),num(offset,'y'));
  Object.assign(dom.style,{width:width+'px',height:height+'px'});
  const camera = cameraOf(chain.map(node => child(node,'spPr')).find(item => child(item,'scene3d')),width,height);
  if (camera || rotation || flipH || flipV) dom.style.transform = 'rotate('+rotation+'deg) scale('+(flipH ? -1 : 1)+','+(flipV ? -1 : 1)+') '+camera;
  if (tag === 'grpSp') {
    const props = child(node,'grpSpPr'), fill = fillOf(props);
    const chOff = child(transform,'chOff'), chExt = child(transform,'chExt');
    const cw = px(chExt,'cx') || w || 1, ch = px(chExt,'cy') || h || 1;
    const inner: Frame = {sx:(width || cw)/cw,sy:(height || ch)/ch,x:px(chOff,'x'),y:px(chOff,'y'),mirrored,
      fill:fill?.localName === 'grpFill' ? frame.fill : fill,fillLayer:fill?.localName === 'grpFill' ? frame.fillLayer : layer};
    const group = html('div','group');
    group.append(...renderNodes(ctx,layer,children(node),edit,inner));
    const effect = shadowOf(ctx,[props]);
    if (effect.filter) group.style.filter = effect.filter;
    dom.append(group);
    return dom;
  }
  if (tag === 'graphicFrame') {
    const data = descendants(node,'graphicData')[0];
    const table = child(data,'tbl'), uri = attr(data,'uri');
    if (table) dom.append(tableGrid(ctx,layer,node,table,edit));
    else if (uri.endsWith('/diagram')) dom.append(...diagram(ctx,layer,data!,width,height));
    else if (uri.endsWith('/chart') || uri.endsWith('/chartex')) {
      const target = linksOf(ctx,layer).find(rel => rel.id === relId(child(data,'chart')))?.target;
      const chart = target && ctx.deck.parts.get(target);
      if (chart) dom.append((uri.endsWith('/chartex') ? renderChartEx : renderChart)(ctx,chart,width,height,ctx.chartStyle?.(target)));
    } else {
      // Los objetos OLE guardan una imagen de vista previa.
      const picture = descendants(data,'pic')[0];
      if (picture) {
        const geometry = geometryOf(undefined,undefined,'rect',width,height);
        dom.append(drawing(ctx,layer,[picture],geometry,width,height,frame,rotation,{camera,flipH,flipV}).node);
      }
    }
  } else {
    const props = chain.map(item => child(item,'spPr'));
    const custom = props.map(item => children(item).find(x => x.localName === 'prstGeom' || x.localName === 'custGeom')).find(Boolean);
    const geometry = geometryOf(custom?.localName === 'prstGeom' ? custom : undefined,custom?.localName === 'custGeom' ? custom : undefined,
      tag === 'cxnSp' ? 'line' : 'rect',width,height);
    const drawn = drawing(ctx,layer,chain,geometry,width,height,frame,rotation,{camera,flipH,flipV});
    if (drawn.node.children.length) dom.append(drawn.node);
    if (tag === 'pic') { dom.setAttribute('role','img'); dom.setAttribute('aria-label',attr(info,'descr') || attr(info,'name')); }
    const body = child(node,'txBody');
    if (body) {
      const text = renderText(ctx,body,chain,node,edit,geometry.rect,mirrored);
      if (!drawn.painted && drawn.shadow) text.style.filter = drawn.shadow;
      dom.append(text);
    }
  }
  if (edit) ctx.options?.onShape?.(node,dom);
  return dom;
}

const renderNodes = (ctx: Context,layer: Layer,nodes: Element[],edit: boolean,frame: Frame) => nodes.flatMap(resolve).flatMap(({node,alternate}) => {
  const dom = renderNode(ctx,layer,node,edit && !alternate,frame);
  return dom ? [dom] : [];
});

export function renderDrawingNode(ctx: Context,layer: Layer,node: Element,box?: { x: number; y: number; w: number; h: number }): HTMLElement | undefined {
  return renderNode(ctx,layer,node,false,root,box);
}

/** SmartArt: PowerPoint guarda junto al diagrama el dibujo ya compuesto. */
function diagram(ctx: Context,layer: Layer,data: Element,width: number,height: number): HTMLElement[] {
  const links = linksOf(ctx,layer);
  const model = links.find(rel => rel.id === relId(child(data,'relIds'),'dm'))?.target;
  const id = attr(descendants(ctx.deck.parts.get(model ?? ''),'dataModelExt')[0],'relId');
  const saved = links.find(rel => rel.id === id)?.target ?? (id ? undefined : links.find(rel => rel.type === 'diagramDrawing')?.target);
  const doc = saved && ctx.deck.parts.get(saved) || composeDiagram(ctx,links,data,model,width,height), path = saved ?? model ?? '';
  if (!doc) return outlineDiagram(ctx,ctx.deck.parts.get(model ?? ''),width,height);
  const tree = child(doc.documentElement,'spTree');
  const inner: Layer = {path,doc,tree};
  const box = child(child(tree,'grpSpPr'),'xfrm'), extent = child(box,'chExt');
  const frame: Frame = {...root,sx:extent && num(extent,'cx') ? width/px(extent,'cx') : 1,sy:extent && num(extent,'cy') ? height/px(extent,'cy') : 1};
  return children(tree,'sp').flatMap(shape => {
    // Sin color propio, un texto del mismo color que su caja no se vería: PowerPoint usa el color de texto del tema.
    const solidOf = paint(ctx,child(child(shape,'spPr'),'solidFill')), ref = child(child(shape,'style'),'fontRef');
    if (solidOf && ref && paint(ctx,ref) === solidOf) ref.replaceChildren(...children(shape.ownerDocument.importNode(xml('<a xmlns:a="'+ns.a+'"><a:schemeClr val="tx1"/></a>').documentElement,true)));
    const dom = renderNode({...ctx,layers:[inner]},inner,shape,false,frame);
    const area = child(shape,'txXfrm'), own = transformOf(shape), text = dom?.querySelector<HTMLElement>(':scope > .uvppt-textbox');
    if (area && own && text) {
      const from = child(own,'off'), at = child(area,'off'), size = child(area,'ext');
      Object.assign(text.style,{left:(px(at,'x')-px(from,'x'))*frame.sx+'px',top:(px(at,'y')-px(from,'y'))*frame.sy+'px',
        width:px(size,'cx')*frame.sx+'px',height:px(size,'cy')*frame.sy+'px'});
      const turn = num(area,'rot')/60000;
      if (turn) text.style.transform = 'rotate('+turn+'deg)';
    }
    return dom ? [dom] : [];
  });
}

/** Sin dibujo guardado (PowerPoint 2007 y otros programas), lo compone el motor de SmartArt a partir de la definición del diseño. */
const composed = new WeakMap<Document,{ size: string; doc?: Document }>();
function composeDiagram(ctx: Context,links: ReturnType<typeof linksOf>,data: Element,model: string | undefined,width: number,height: number) {
  const part = (key: string) => { const target = links.find(rel => rel.id === relId(child(data,'relIds'),key))?.target; return target ? ctx.deck.parts.get(target) : undefined; };
  const source = model ? ctx.deck.parts.get(model) : undefined, layout = part('lo'), size = width+'x'+height;
  if (!source || !layout) return;
  const known = composed.get(source);
  if (known?.size === size) return known.doc;
  let doc: Document | undefined;
  try {
    const drawing = layoutSmartArt({data:source,layout,colors:part('cs'),style:part('qs'),width:width*9525,height:height*9525,measure:textMeasure(fontStack(themeFont(ctx,'+mn-lt')))});
    if (drawing) doc = mixColors(ctx,xml(drawing));
  } catch (error) { console.warn('No se pudo componer el SmartArt',error); }
  if (doc && !children(child(doc.documentElement,'spTree'),'sp').length) doc = undefined;
  composed.set(source,{size,doc});
  return doc;
}
/** Resuelve los colores intermedios de las series de colores de SmartArt. */
function mixColors(ctx: Context,doc: Document) {
  for (const node of descendants(doc,'mix')) {
    const [a,b] = children(node).map(item => color(ctx,item)), rgb = mixHue(a,b,Number(attr(node,'t'))), hex = rgb.slice(0,3).map(v => Math.round(v).toString(16).padStart(2,'0')).join('');
    const solid = doc.createElementNS(ns.a,'a:srgbClr');
    solid.setAttribute('val',hex);
    if (rgb[3] < 1) { const alpha = doc.createElementNS(ns.a,'a:alpha'); alpha.setAttribute('val',String(Math.round(rgb[3]*1e5))); solid.append(alpha); }
    node.replaceWith(solid);
  }
  return doc;
}

/** SmartArt sin dibujo ni definición utilizable: se muestran sus textos en cajas según la jerarquía, sin imitar la distribución original. */
function outlineDiagram(ctx: Context,model: Document | undefined,width: number,height: number): HTMLElement[] {
  const nodes = new Map(descendants(model,'pt').filter(node => ['','node','asst','doc'].includes(attr(node,'type'))).map(node => [attr(node,'modelId'),node]));
  const links = descendants(model,'cxn').filter(node => ['','parOf'].includes(attr(node,'type'))).sort((a,b) => num(a,'srcOrd')-num(b,'srcOrd'));
  const kids = (id: string) => links.filter(link => attr(link,'srcId') === id && nodes.has(attr(link,'destId'))).map(link => attr(link,'destId'));
  const start = [...nodes].find(([,node]) => attr(node,'type') === 'doc')?.[0];
  if (start === undefined) return [];
  const depth = (id: string,seen = 0): number => seen > 6 ? 0 : 1+Math.max(0,...kids(id).map(item => depth(item,seen+1)));
  const levels = Math.max(1,depth(start)-1), gap = Math.min(width,height)*.03, row = (height-gap*(levels-1))/levels;
  const put = (id: string,x: number,w: number,level: number): HTMLElement[] => {
    const box = html('div','diagram-box'), label = descendants(child(nodes.get(id),'t'),'t').map(t => t.textContent).join('');
    const below = kids(id), each = (w-gap*(below.length-1))/Math.max(1,below.length);
    Object.assign(box.style,{left:x+'px',top:level*(row+gap)+'px',width:Math.max(1,w)+'px',height:row+'px',background:asCss(themeColor(ctx,'accent'+(level%6+1))),color:asCss(themeColor(ctx,'lt1')),
      fontFamily:fontStack(themeFont(ctx,'+mn-lt')),fontSize:Math.max(5,Math.min(24,row*.3,1.7*w/Math.max(4,...label.split(/\s+/).map(word => word.length))))+'px'});
    box.textContent = label;
    return [box,...level < levels-1 ? below.flatMap((item,i) => put(item,x+i*(each+gap),each,level+1)) : []];
  };
  const top = kids(start), each = (width-gap*(top.length-1))/Math.max(1,top.length);
  return top.flatMap((id,i) => put(id,i*(each+gap),each,0));
}

export function renderSlide(deck: Presentation,slide: Slide,options?: RenderOptions) {
  const layer: Layer = {path:slide.path,doc:slide.doc,tree:shapeTree(slide.doc)};
  const layers = [layer,...[slide.layout,slide.master].flatMap(path => {
    const doc = path && deck.parts.get(path);
    return path && doc ? [{path,doc,tree:shapeTree(doc)}] : [];
  })];
  const theme = child(deck.parts.get(slide.theme ?? '')?.documentElement,'themeElements');
  const map = new Map(Object.entries({bg1:'lt1',tx1:'dk1',bg2:'lt2',tx2:'dk2'}));
  const master = layers.find(item => item.path === slide.master), layout = layers.find(item => item.path === slide.layout);
  const apply = (node?: Element) => { for (const item of Array.from(node?.attributes ?? [])) map.set(item.localName,item.value); };
  apply(child(master?.doc.documentElement,'clrMap'));
  // `masterClrMapping` en la diapositiva conserva la combinación de colores de su diseño.
  for (const item of [layout,layer]) apply(child(child(item?.doc.documentElement,'clrMapOvr'),'overrideClrMapping'));
  const ctx: Context = {deck,slide,layers,theme,map,options};
  const number = String(num(deck.doc.documentElement,'firstSlideNum',1)+deck.slides.indexOf(slide));
  for (const field of descendants(shapeTree(slide.doc),'fld')) {
    const text = child(field,'t');
    if (attr(field,'type') === 'slidenum' && text && text.textContent !== number && deck.slides.includes(slide)) text.textContent = number;
  }
  const page = html('div','canvas');
  Object.assign(page.style,{width:deck.width+'px',height:deck.height+'px'});
  for (const item of layers) {
    const bg = child(child(item.doc.documentElement,'cSld'),'bg');
    if (!bg) continue;
    const ref = reference(ctx,child(bg,'bgRef'));
    const fill = fillOf(child(bg,'bgPr')) ?? ref.node;
    const value = cssFill(ctx,item,fill,ref.ph) ?? ref.fallback;
    if (value) page.style.background = value;
    if (fill && ['blipFill','pattFill'].includes(fill.localName)) {
      const node = svg('svg',{class:'uvppt-drawing',width:deck.width,height:deck.height,'aria-hidden':'true'}), defs = svg('defs',{});
      page.style.background = '#fff';
      if (fill.localName === 'blipFill' && !child(fill,'tile')) node.append(...pictureNodes(ctx,item,fill,deck.width,deck.height));
      else node.append(defs,svg('rect',{width:deck.width,height:deck.height,fill:svgFill(ctx,item,fill,deck.width,deck.height,defs,ref.ph)}));
      page.append(node);
    }
    if (value || fill) break;
  }
  const shows = (item?: Layer) => !off(attr(item?.doc.documentElement,'showMasterSp'));
  for (const item of [...layers].reverse()) {
    // La diapositiva puede ocultar los objetos de su diseño, y el diseño los de su patrón.
    if (item !== layer && !shows(layer) || item === master && !shows(layout)) continue;
    const nodes = children(item.tree).filter(node => item === layer || !placeholder(node));
    page.append(...renderNodes(ctx,item,nodes,item === layer,root));
  }
  return page;
}
