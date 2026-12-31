import { asCss, color, mix, themeColor, type RGBA } from './color';
import { dashOf } from './geometry';
import { fontStack } from './text-layout';
import { fillOf, html, paint, svg, svgFill, type Context } from './slide-renderer';
import { equationOf, errorsOf, fitOf, r2Text } from './chart-stats';
import { attr, child, children, descendants, emu, ns, num } from './xml';
import { RELATIVE_GAP, SIDE, barFaces, depthOf, pathOf, rowDepth, slopeShade, spaceOf, surfaceFaces, type Point, type Solid } from './chart3d';

/** Sombra de un cilindro a lo ancho: tramo, tono y opacidad. */
const ROUND: [number,string,number][] = [[0,'#000',.4],[.25,'#000',.05],[.45,'#fff',.1],[.62,'#000',0],[.85,'#000',.3],[1,'#000',.5]];
/** Sombra del canto de una tarta de izquierda a derecha. */
const RIM: [number,number][] = [[0,.18],[.25,.2],[.45,.4],[.7,.66],[1,.6]];

/** Gráficos de Office dibujados a partir de los datos que guarda la propia presentación. */
type Series = { node: Element; index: number; name: string; cats: string[]; xs: number[]; values: (number | undefined)[]; format: string; kind: string; group: Element; color: RGBA };
type Font = { size: number; family: string; weight: string; style: string; color: string; gap?: number; caps?: boolean; shadow?: string; turn?: number };
type Box = { x: number; y: number; w: number; h: number };
const PT = 4/3;
const val = (node: Element | undefined,name: string,fallback = '') => attr(child(node,name),'val',fallback);
const flag = (node: Element | undefined,name: string,fallback = false) => {
  const item = child(node,name);
  return item ? !['0','false'].includes(attr(item,'val','1')) : fallback;
};

export function formatNumber(value: number,format: string) {
  // En español, los códigos cortos de fecha de Office llevan el día con dos cifras.
  if (/^d\\?-mmm(\\?-yy)?$/i.test(format)) format = 'd'+format;
  if (!format || format === 'General') return String(Math.round(value*1e9)/1e9).replace('.',',');
  const parts = format.split(';');
  const section = value < 0 && parts[1] ? parts[1] : value === 0 && parts[2] ? parts[2] : parts[0];
  const clean = section.replace(/\[[^\]]*\]|_.|\*./g,'');
  const core = /[#0?][#0?,.]*/.exec(clean.replace(/"[^"]*"|\\./g,m => '\u0001'.repeat(m.length)));
  if (/[ymdhs]/i.test(clean.replace(/"[^"]*"/g,'')) && !core) {
    const date = new Date(Math.round((value-25569)*864e5)), two = (n: number) => String(n).padStart(2,'0');
    return clean.replace(/yyyy|yy|mmmm|mmm|mm|m|dd|d/gi,token => ({yyyy:String(date.getUTCFullYear()),yy:two(date.getUTCFullYear()%100),
      mmmm:date.toLocaleString('es',{month:'long',timeZone:'UTC'}),mmm:date.toLocaleString('es',{month:'short',timeZone:'UTC'}),mm:two(date.getUTCMonth()+1),m:String(date.getUTCMonth()+1),
      dd:two(date.getUTCDate()),d:String(date.getUTCDate())})[token.toLowerCase()] ?? token).replace(/["\\]/g,'');
  }
  if (!core) return clean.replace(/["\\]/g,'').replace('General',String(value)) || String(value);
  const pattern = core[0], percent = clean.includes('%');
  let n = Math.abs(value)*(percent ? 100 : 1);
  for (const comma of /,*$/.exec(pattern)![0]) if (comma) n /= 1000;
  const decimals = pattern.split('.')[1]?.replace(/[^#0?]/g,'') ?? '';
  let text = n.toLocaleString('es',{minimumFractionDigits:(decimals.match(/0/g) ?? []).length,maximumFractionDigits:decimals.length,useGrouping:/[#0],[#0]/.test(pattern)});
  if (value < 0 && !parts[1]) text = '-'+text;
  return (clean.slice(0,core.index)+text+clean.slice(core.index+pattern.length)).replace(/["\\]/g,'');
}

function points(node?: Element) {
  const cache = descendants(node,'numCache')[0] ?? descendants(node,'strCache')[0] ?? descendants(node,'numLit')[0] ?? descendants(node,'strLit')[0];
  const multi = descendants(node,'multiLvlStrCache')[0];
  const source = multi ? child(multi,'lvl') : cache;
  const count = Number(val(multi ?? cache,'ptCount')) || 0;
  const list: (string | undefined)[] = Array.from({length:Math.min(count,20000)});
  for (const pt of children(source,'pt')) list[num(pt,'idx')] = child(pt,'v')?.textContent ?? '';
  return {list,format:child(cache,'formatCode')?.textContent ?? 'General',numeric:cache?.localName.startsWith('num') ?? false};
}

/** Escala automática con el mismo criterio que Office: pasos de 1, 2 o 5 y un 5 % de margen. */
export type Scale = { min: number; max: number; ticks: number[]; reversed: boolean; /** Posición de 0 a 1. */ share: (v: number) => number };
export function scaleOf(axis: Element | undefined,low: number,high: number,length: number,percent: boolean,pad = .05,loose = false): Scale {
  const scaling = child(axis,'scaling');
  const fixedMin = child(scaling,'min'), fixedMax = child(scaling,'max');
  const base = num(child(scaling,'logBase'),'val');
  if (base > 1 && !percent) {
    const power = (v: number,up: boolean) => { const e = Math.log(v)/Math.log(base); return base**(up ? Math.ceil(e-1e-9) : Math.floor(e+1e-9)); };
    const min = fixedMin ? num(fixedMin,'val') : low > 0 ? Math.min(1,power(low,false)) : 1, max = Math.max(min*base,fixedMax ? num(fixedMax,'val') : high > 0 ? power(high,true) : base), ticks: number[] = [];
    const jump = Math.max(base,Number(val(axis,'majorUnit')) || base);
    for (let v = min; v <= max*1.0001 && ticks.length < 200; v *= jump) ticks.push(Number(v.toPrecision(12)));
    return {min,max,ticks,reversed:val(scaling,'orientation') === 'maxMin',share:v => Math.log(Math.max(v,1e-300)/min)/Math.log(max/min)};
  }
  if (percent) { low = low < 0 ? -1 : 0; high = 1; }
  let min = fixedMin ? num(fixedMin,'val') : low >= 0 && (high-low)/(high || 1) > 1/6 ? 0 : low < 0 || percent ? low : low-(high-low)/2;
  let max = fixedMax ? num(fixedMax,'val') : high <= 0 ? 0 : high;
  if (max <= min) max = min+1;
  let step = Number(val(axis,'majorUnit'));
  const padded = fixedMax || percent ? max : max+(max-min)*pad;
  if (!step) {
    const raw = (padded-min)/Math.max(2,Math.min(10,length))*(loose ? .999 : 1);
    const power = 10**Math.floor(Math.log10(raw));
    step = [1,2,5,10].map(n => n*power).find(n => n >= raw*.9999) ?? power*10;
  }
  if (!fixedMax) max = percent ? 1 : Math.ceil(padded/step-1e-9)*step;
  if (!fixedMin) min = loose ? Math.floor((low-(max > 0 ? high-Math.min(0,low) : 0)*pad)/step+1e-9)*step : Math.floor((min < 0 && !percent ? min+(min-max)*.05 : min)/step+1e-9)*step;
  const ticks: number[] = [];
  for (let v = min; v <= max+step*1e-6 && ticks.length < 200; v += step) ticks.push(Math.round(v/step*1e6)/1e6*step);
  return {min,max,ticks,reversed:val(scaling,'orientation') === 'maxMin',share:v => (v-min)/(max-min)};
}

const UNITS: Record<string,[number,string]> = {hundreds:[1e2,'Cientos'],thousands:[1e3,'Miles'],tenThousands:[1e4,'x 10000'],hundredThousands:[1e5,'x 100000'],millions:[1e6,'Millones'],
  tenMillions:[1e7,'x 10000000'],hundredMillions:[1e8,'x 100000000'],billions:[1e9,'Miles de millones'],trillions:[1e12,'Billones']};

export interface ChartStyle {
  colors?: Document;
  style?: Document;
  defaultBackground?: boolean;
}

export function renderChart(ctx: Context,doc: Document,width: number,height: number,chartStyle?: ChartStyle): HTMLElement {
  const wrap = html('div','chart');
  const override = child(doc.documentElement,'clrMapOvr');
  if (override) ctx = {...ctx,map:new Map([...ctx.map,...Array.from(override.attributes).map(item => [item.localName,item.value] as const)])};
  const space = doc.documentElement, chart = child(space,'chart'), plot = child(chart,'plotArea');
  const canvas = svg('svg',{class:'uvppt-drawing',width:Math.max(1,width),height:Math.max(1,height),role:'img'});
  wrap.append(canvas);
  if (!plot) return wrap;

  const measure = document.createElement('canvas').getContext('2d');
  const solid = (props: Element | undefined,fallback: string) => {
    const fill = fillOf(props);
    if (!fill) return fallback;
    if (fill.localName === 'noFill') return 'none';
    return paint(ctx,fill.localName === 'gradFill' ? child(child(fill,'gsLst'),'gs') : fill.localName === 'pattFill' ? child(fill,'fgClr') : fill) ?? fallback;
  };
  const modern = !!chartStyle?.colors || !!chartStyle?.style;
  const styleRoot = chartStyle?.style?.documentElement;
  const stylePart = (name: string) => child(styleRoot,name);
  const styleFill = (name: string,fallback: string) => {
    const part = stylePart(name);
    if (!part) return fallback;
    const sp = child(part,'spPr');
    if (fillOf(sp)) return solid(sp,fallback);
    const ref = child(part,'fillRef'), painted = paint(ctx,ref);
    if (painted) return painted;
    return num(ref,'idx') === 0 ? 'none' : fallback;
  };
  const styleStroke = (name: string,fallback: string) => {
    const part = stylePart(name);
    if (!part) return fallback;
    const ln = child(child(part,'spPr'),'ln');
    if (fillOf(ln)) return solid(ln,fallback);
    const ref = child(part,'lnRef'), painted = paint(ctx,ref);
    if (painted) return painted;
    return num(ref,'idx') === 0 ? 'none' : fallback;
  };
  const defaultTextColor = paint(ctx,child(stylePart('chartArea'),'fontRef')) ?? asCss(themeColor(ctx,'tx1'));
  /** Sombra exterior como filtro; Office reparte el desenfoque a los dos lados del borde. */
  const shadowOf = (props: Element | undefined) => {
    const node = child(child(props,'effectLst'),'outerShdw'), tint = node && paint(ctx,node);
    if (!tint) return undefined;
    const angle = num(node,'dir')/60000*Math.PI/180, far = emu(num(node,'dist'));
    return 'drop-shadow('+(Math.cos(angle)*far).toFixed(2)+'px '+(Math.sin(angle)*far).toFixed(2)+'px '+(emu(num(node,'blurRad'))/2).toFixed(2)+'px '+tint+')';
  };
  /** Giro pedido para un texto; el valor -60000000 significa automático. */
  const turnOf = (...nodes: (Element | undefined)[]) => {
    for (const node of nodes) {
      const body = child(child(node,'rich') ?? node,'bodyPr'), turn = attr(body,'rot');
      if (attr(body,'vert') === 'vert270') return -90;
      if (attr(body,'vert') === 'vert') return 90;
      if (turn && Math.abs(Number(turn)) <= 5400000) return Number(turn)/60000;
    }
    return undefined;
  };
  const fontOf = (...nodes: (Element | undefined)[]): Font => {
    const props = [...nodes,child(space,'txPr')].flatMap(node => {
      const rich = child(node,'rich') ?? node;
      const p = child(rich,'p');
      return [child(child(p,'r'),'rPr'),child(child(p,'pPr'),'defRPr')];
    });
    const get = (name: string) => props.map(item => attr(item,name)).find(Boolean);
    const face = props.map(item => attr(child(item,'latin'),'typeface')).find(Boolean) ?? '+mn-lt';
    const theme = face.startsWith('+') ? attr(child(child(child(ctx.theme,'fontScheme'),face.startsWith('+mj') ? 'majorFont' : 'minorFont'),'latin'),'typeface') : face;
    return {size:(Number(get('sz')) || 1000)/100*PT,family:fontStack(theme),weight:['1','true'].includes(get('b') ?? '') ? 'bold' : 'normal',
      style:['1','true'].includes(get('i') ?? '') ? 'italic' : 'normal',color:props.map(item => paint(ctx,child(item,'solidFill'))).find(Boolean) ?? defaultTextColor,
      gap:(Number(get('spc')) || 0)/100*PT,caps:get('cap') === 'all',shadow:shadowOf(props.find(item => child(item,'effectLst'))),turn:turnOf(...nodes)};
  };
  const widthOf = (text: string,font: Font) => {
    if (font.caps) text = text.toUpperCase();
    if (!measure) return text.length*font.size*.5;
    measure.font = font.style+' '+font.weight+' '+font.size+'px '+font.family;
    return measure.measureText(text).width+text.length*(font.gap ?? 0);
  };
  const write = (text: string,x: number,y: number,font: Font,anchor = 'middle',rotate = 0) => {
    const node = svg('text',{x,y:y+font.size*.35,'text-anchor':anchor,fill:font.color,transform:rotate ? 'rotate('+rotate+' '+x+' '+y+')' : undefined});
    Object.assign(node.style,{fontFamily:font.family,fontSize:font.size+'px',fontWeight:font.weight,fontStyle:font.style,letterSpacing:font.gap ? font.gap+'px' : '',filter:font.shadow ?? ''});
    node.textContent = font.caps ? text.toUpperCase() : text;
    canvas.append(node);
  };
  // Sin formato propio, Office traza ejes y cuadrícula con el color del texto.
  const styled = [...children(space,'style'),...descendants(child(space,'Fallback'),'style'),...descendants(space,'AlternateContent').flatMap(item => descendants(child(item,'Fallback'),'style'))][0];
  const look = Math.max(1,Math.min(48,num(styled,'val',2))), palette = (look-1)%8, tier = Math.floor((look-1)/8);
  const tone = (name: string,change: string,amount: number) => {
    const node = doc.createElementNS(ns.a,'a:schemeClr');
    node.setAttribute('val',name);
    if (amount < 1) node.appendChild(doc.createElementNS(ns.a,'a:'+change)).setAttribute('val',String(Math.round(amount*100000)));
    return color(ctx,node);
  };
  const colorRoot = chartStyle?.colors?.documentElement;
  const paletteNodes = children(colorRoot).filter(item =>
    ['srgbClr','sysClr','schemeClr','scrgbClr','prstClr','hslClr'].includes(item.localName));
  const variations = children(colorRoot,'variation');
  const colorMethod = attr(colorRoot,'meth','cycle');
  const applyVariation = (baseNode: Element,variation?: Element): RGBA => {
    if (!variation || !variation.children.length) return color(ctx,baseNode);
    const clone = baseNode.cloneNode(true) as Element;
    for (const mod of children(variation)) clone.appendChild(mod.cloneNode(true));
    return color(ctx,clone);
  };
  /** Paleta del estilo de gráfico (1-48) o del colorStyle asociado (Excel 2013+). */
  const swatchOf = (i: number,count: number): RGBA => {
    if (paletteNodes.length) {
      if (colorMethod.includes('Linear')) {
        const reversed = colorMethod.includes('Reversed');
        const pos = count < 2 ? 0 : (reversed ? count-1-i : i)/(count-1);
        if (paletteNodes.length === 1 && variations.length) {
          return applyVariation(paletteNodes[0],variations[Math.min(variations.length-1,Math.round(pos*(variations.length-1)))]);
        }
        if (paletteNodes.length > 1) {
          const scaled = pos*(paletteNodes.length-1), lo = Math.floor(scaled), hi = Math.min(paletteNodes.length-1,lo+1);
          return mix(color(ctx,paletteNodes[lo]),color(ctx,paletteNodes[hi]),scaled-lo);
        }
        return color(ctx,paletteNodes[0]);
      }
      const baseNode = paletteNodes[i%paletteNodes.length], cycle = Math.floor(i/paletteNodes.length);
      if (!cycle) return color(ctx,baseNode);
      if (variations.length) return applyVariation(baseNode,variations[(cycle-1)%variations.length]);
      return mix(color(ctx,baseNode),cycle%2 ? [0,0,0,1] : [255,255,255,1],.4);
    }
    if (palette === 0) return tone(tier === 5 ? 'lt1' : 'dk1',tier === 5 ? 'shade' : 'tint',[.885,.55,.78,.925,.7,.3][i%6]);
    if (palette === 1) {
      const base = themeColor(ctx,'accent'+(i%6+1)), cycle = Math.floor(i/6);
      return cycle ? mix(base,cycle%2 ? [0,0,0,1] : [255,255,255,1],.4) : base;
    }
    const low = count < 2 ? 1 : [.765,.65,.58,.535,.5][count-2] ?? .47, half = (count-1)/2, far = half ? Math.abs(i-half)/half : 0;
    return tone('accent'+(palette-1),i < half ? 'shade' : 'tint',1-(1-low)*far);
  };
  const muted = asCss(tone('tx1','tint',.75));
  const ink = tier === 5 ? asCss(themeColor(ctx,'lt1')) : styled || chartStyle?.defaultBackground ? muted : asCss(themeColor(ctx,'tx1'));
  const line = (props: Element | undefined,fallback: string,size = 1) => {
    const ln = child(props,'ln'), w = attr(ln,'w') ? emu(num(ln,'w')) : size;
    return {stroke:solid(ln,fallback),'stroke-width':w,'stroke-dasharray':dashOf(ln,w,false),'stroke-linejoin':'round',fill:'none'};
  };
  let target: Element = canvas;
  const add = (tag: string,values: Record<string,string | number | undefined>) => target.append(svg(tag,values));
  const layer = {path:[...ctx.deck.parts].find(entry => entry[1] === doc)?.[0] ?? '',doc};
  let servers = 0;
  /** Relleno completo (degradado, trama o imagen) para una zona del gráfico. */
  const rich = (props: Element | undefined,zone: Box,fallback: string) => {
    const fill = fillOf(props);
    if (!fill || !['gradFill','pattFill','blipFill'].includes(fill.localName) || ++servers > 400) return solid(props,fallback);
    const defs = svg('defs',{}), value = svgFill(ctx,layer,fill,zone.w,zone.h,defs), id = /#([^)]+)/.exec(value)?.[1];
    const node = [...defs.children].find(item => item.id === id), name = node?.localName === 'pattern' ? 'patternTransform' : 'gradientTransform';
    if (node) { node.setAttribute(name,'translate('+zone.x+' '+zone.y+') '+(node.getAttribute(name) ?? '')); canvas.append(defs); }
    return value === 'none' ? solid(props,fallback) : value;
  };

  const area = child(space,'spPr');
  const defaultAreaFill = tier === 5 ? asCss(themeColor(ctx,'dk1')) : chartStyle?.defaultBackground || tier === 4 ? asCss(themeColor(ctx,'bg1')) : 'none';
  const defaultAreaLine = tier === 5 ? 'none' : chartStyle?.defaultBackground || tier === 4 ? muted : 'none';
  add('rect',{width,height,...line(area,styleStroke('chartArea',defaultAreaLine)),fill:rich(area,{x:0,y:0,w:width,h:height},styleFill('chartArea',defaultAreaFill))});

  /* Series */
  const groups = children(plot).filter(item => item.localName.endsWith('Chart'));
  const series: Series[] = groups.flatMap(group => children(group,'ser').map(node => {
    const index = num(child(node,'idx'),'val');
    const cats = points(child(node,'cat') ?? child(node,'xVal')), values = points(child(node,'val') ?? child(node,'yVal'));
    return {node,index,group,kind:group.localName.replace(/3D|Chart/g,''),name:points(child(node,'tx')).list[0] ?? child(child(node,'tx'),'v')?.textContent ?? 'Serie '+(index+1),
      cats:cats.list.map((text,i) => text === undefined ? '' : cats.numeric && cats.format !== 'General' ? formatNumber(Number(text),cats.format) : text || String(i+1)),
      xs:values.list.map((_,i) => { const n = Number(cats.list[i]); return cats.numeric && Number.isFinite(n) ? n : i+1; }),
      values:values.list.map(text => text === undefined || text === '' || !Number.isFinite(Number(text)) ? undefined : Number(text)),format:values.format,
      color:[0,0,0,1] as RGBA};
  }));
  for (const item of series) item.color = swatchOf(item.index,series.length);
  const solid3d = groups.some(item => item.localName.endsWith('3DChart'));
  const circular = series.some(item => item.kind === 'pie' || item.kind === 'doughnut' || item.kind === 'ofPie');
  const inverted = (item: Series,i: number) => item.kind === 'bar' && (item.values[i] ?? 0) < 0 && flag(item.node,'invertIfNegative',true);
  const pointColor = (item: Series,i: number,zone?: Box) => {
    const own = children(item.node,'dPt').find(pt => num(child(pt,'idx'),'val') === i);
    const varied = flag(item.group,'varyColors',true) && (circular || series.length === 1);
    const fallback = varied ? asCss(swatchOf(i,item.values.length)) : asCss(item.color);
    // Office deja en blanco las barras negativas salvo que el archivo diga lo contrario.
    if (inverted(item,i)) return solid(child(own,'spPr'),'#fff');
    if (zone) return fillOf(child(own,'spPr')) ? rich(child(own,'spPr'),zone,fallback) : rich(child(item.node,'spPr'),zone,fallback);
    return solid(child(own,'spPr'),solid(child(item.node,'spPr'),fallback));
  };
  /** Eje «en miles», «en millones»…: los números se muestran divididos por esa unidad. */
  const unitOf = (axis: Element | undefined) => { const node = child(axis,'dispUnits'); return node ? UNITS[val(node,'builtInUnit')]?.[0] ?? (num(child(node,'custUnit'),'val') || 1) : 1; };
  const unitFor = (item: Series) => { const ids = children(item.group,'axId').map(id => attr(id,'val')); return unitOf(children(plot,'valAx').filter(axis => ids.includes(val(axis,'axId'))).at(-1)); };
  /** Con una sola serie de colores variados, la leyenda enumera las categorías. */
  const byPoint = circular || series.length === 1 && series[0].kind === 'bar' && flag(series[0].group,'varyColors',true);
  const strokeColor = (item: Series) => { const stroke = child(child(item.node,'spPr'),'ln'); return solid(stroke,asCss(item.color)); };

  /* Título y leyenda */
  // Márgenes fijos: no dependen del tamaño del gráfico.
  const body: Box = {x:13,y:11.5,w:Math.max(1,width-27),h:Math.max(1,height-22.8)};
  const manual = (node: Element | undefined): Partial<Box> | undefined => {
    const layout = child(child(node,'layout'),'manualLayout');
    if (!layout) return undefined;
    const read = (name: string,scale: number) => child(layout,name) ? num(child(layout,name),'val')*scale : undefined;
    return {x:read('x',width),y:read('y',height),w:read('w',width),h:read('h',height)};
  };
  const title = child(chart,'title');
  const auto = !title && !flag(chart,'autoTitleDeleted') && series.length === 1 && (series[0].kind !== 'scatter' || !!child(chart,'autoTitleDeleted'));
  if (title || auto) {
    const rich = child(child(title,'tx'),'rich');
    const text = rich ? children(rich,'p').map(p => descendants(p,'t').map(t => t.textContent).join('')) : [points(child(title,'tx')).list[0] ?? (series.length === 1 ? series[0].name : 'Título del gráfico')];
    const base = fontOf(rich ? child(title,'tx') : child(title,'txPr'),child(title,'txPr'));
    const font = descendants(title,'defRPr').some(item => attr(item,'sz')) || descendants(title,'rPr').some(item => attr(item,'sz')) ? base : rich ? {...base,size:base.size*1.0667} : {...base,size:base.size*1.2,weight:'bold'};
    const at = manual(title);
    text.forEach((item,i) => write(item,at?.x !== undefined ? at.x+widthOf(item,font)/2+4 : width/2,(at?.y ?? body.y)+font.size*(.5+i*1.2),font));
    if (!flag(title,'overlay')) { const used = font.size*1.2*(text.length-1)+font.size*.8+18; body.y += used; body.h -= used; }
  }
  /** Símbolo de un punto; sin indicación, Office los alterna según el número de serie. */
  const markerOf = (item: Series) => {
    const marker = child(item.node,'marker'), automatic = ['diamond','square','triangle','x','star','circle'][item.index%6];
    const allowed = item.kind === 'line' ? flag(item.group,'marker') : item.kind === 'radar' ? val(item.group,'radarStyle') === 'marker' && !!marker : item.kind === 'scatter';
    const symbol = val(marker,'symbol',allowed ? automatic : 'none');
    return {symbol:symbol === 'auto' ? automatic : symbol,r:num(child(marker,'size'),'val',7)*PT/2,look:child(marker,'spPr')};
  };
  const drawMarker = (item: Series,x: number,y: number) => {
    const {symbol,r,look} = markerOf(item);
    if (symbol === 'none') return;
    const open = ['x','star','plus'].includes(symbol), paints = {...line(look,strokeColor(item),1),fill:open ? 'none' : solid(look,strokeColor(item))};
    const cross = 'M'+(x-r)+' '+(y-r)+'l'+2*r+' '+2*r+'m0 '+-2*r+'l'+-2*r+' '+2*r, upright = 'M'+x+' '+(y-r)+'v'+2*r;
    if (symbol === 'square') add('rect',{x:x-r,y:y-r,width:2*r,height:2*r,...paints});
    else if (symbol === 'circle' || symbol === 'dot') add('circle',{cx:x,cy:y,r,...paints});
    else if (symbol === 'dash') add('rect',{x:x-r,y:y-r/4,width:2*r,height:r/2,...paints});
    else add('path',{...paints,d:symbol === 'diamond' ? 'M'+x+' '+(y-r)+'l'+r+' '+r+'l'+-r+' '+r+'l'+-r+' '+-r+'z' : symbol === 'x' ? cross : symbol === 'star' ? cross+upright :
      symbol === 'plus' ? upright+'M'+(x-r)+' '+y+'h'+2*r : 'M'+x+' '+(y-r)+'l'+r+' '+2*r+'h'+-2*r+'z'});
  };
  const trendName = (item: Series,node: Element) => child(node,'name')?.textContent || val(node,'trendlineType') === 'movingAvg' && num(child(node,'period'),'val',2)+' per. med. móv. ('+item.name+')' ||
    ({exp:'Exponencial',linear:'Lineal',log:'Logarítmica',movingAvg:'Media móvil',poly:'Polinómica',power:'Potencial'}[val(node,'trendlineType','linear')] ?? 'Lineal')+' ('+item.name+')';
  const legend = child(chart,'legend');
  if (legend) {
    const font = fontOf(child(legend,'txPr')), position = val(legend,'legendPos','r');
    const lined = (kind: string) => !solid3d && ['line','scatter','radar'].includes(kind);
    const hidden = new Set(children(legend,'legendEntry').filter(item => flag(item,'delete')).map(item => num(child(item,'idx'),'val')));
    const entries = (byPoint ? (series[0]?.values ?? []).map((_,i) => ({text:series[0].cats[i] || String(i+1),fill:pointColor(series[0],i),kind:'pie',index:i})) :
      series.map(item => ({text:item.name,fill:lined(item.kind) ? strokeColor(item) : pointColor(item,-1),kind:item.kind,index:item.index}))).filter(item => !hidden.has(item.index));
    const trends = byPoint ? [] : series.flatMap(item => children(item.node,'trendline').map(node => ({text:trendName(item,node),fill:asCss(item.color),kind:'line',index:-1,node})));
    trends.forEach((item,i) => { if (!hidden.has(series.length+i)) entries.push(item); });
    const setupsMixed = new Set(series.map(item => item.kind)).size > 1;
    const mark = font.size*.55, at = manual(legend), vertical = position === 'r' || position === 'l' || position === 'tr', row = vertical ? font.size*1.2+8.2 : font.size*1.54;
    // La muestra de una línea es un trazo de 28 px con su marcador; la de un relleno, un cuadrado.
    const mixed = !byPoint && entries.some(item => lined(item.kind)), keyOf = (item: typeof entries[number]) => mixed ? 28 : mark+font.size*.32;
    const swatch = (item: typeof entries[number],x: number,y: number) => {
      const source = series.find(one => one.index === item.index), trend = (item as { node?: Element }).node;
      if (trend) { add('path',{...line(child(trend,'spPr'),item.fill,2),d:'M'+(x+1.5)+' '+y+'h25'}); return; }
      if (lined(item.kind)) {
        const stroke = line(child(source?.node,'spPr'),item.fill,3);
        if (!(item.kind === 'scatter' && source && val(source.group,'scatterStyle') === 'marker')) add('path',{...stroke,d:'M'+(x+1.5)+' '+y+'h25','stroke-linecap':'round'});
        if (source) drawMarker(source,x+14,y);
      } else if (item.kind === 'bubble') add('circle',{cx:x+mark/2,cy:y,r:mark/2,fill:item.fill});
      else {
        // La muestra lleva el borde de la serie; en una leyenda con líneas ocupa lo mismo que ellas.
        const edge = byPoint ? child(children(series[0].node,'dPt').find(pt => num(child(pt,'idx'),'val') === item.index),'spPr') ?? child(series[0].node,'spPr') : child(source?.node,'spPr');
        add('rect',{...line(edge,'none'),x:mixed ? x+1.5 : x,y:y-mark/2,width:mixed ? 25 : mark,height:mark,fill:item.fill});
      }
    };
    // Office ordena la leyenda como se ven las series: de arriba abajo en las apiladas y al revés en las barras horizontales agrupadas.
    const backwards = (column: boolean) => {
      const first = series[0], piled = val(first?.group,'grouping').includes('tacked'), flat = val(first?.group,'barDir') === 'bar';
      return first?.kind === 'bar' && flat ? !piled : column && piled && ['bar','area'].includes(first?.kind ?? '');
    };
    if (!vertical && backwards(false)) entries.reverse();
    if (vertical) {
      const w = Math.min(width*.45,Math.max(0,...entries.map(item => widthOf(item.text,font)+keyOf(item)))-3), h = entries.length*row;
      const x = at?.x ?? (position === 'l' ? body.x : body.x+body.w-w), y = at?.y ?? (position === 'tr' ? body.y : body.y+Math.max(0,(body.h-h)/2));
      const ordered = backwards(true) ? [...entries].reverse() : entries;
      ordered.forEach((item,i) => { swatch(item,x,y+row*(i+.5)); write(item.text,x+keyOf(item),y+row*(i+.5),font,'start'); });
      if (!flag(legend,'overlay')) { body.w -= w+22; if (position === 'l') body.x += w+22; }
    } else {
      const airy = modern && mixed && setupsMixed && trends.length ? 3 : 0, sizes = entries.map(item => widthOf(item.text,font)+keyOf(item)+font.size*.65+airy*3), lines: number[][] = [[]];
      let used = 0;
      sizes.forEach((size,i) => { if (used+size > width*.95 && lines.at(-1)!.length) { lines.push([]); used = 0; } lines.at(-1)!.push(i); used += size; });
      const h = lines.length*row, y = at?.y ?? (position === 't' ? body.y-4 : body.y+body.h-h);
      lines.forEach((items,n) => {
        let x = at?.x ?? (width-items.reduce((sum,i) => sum+sizes[i],0))/2+font.size*.32;
        for (const i of items) { swatch(entries[i],x,y+row*(n+.5)); write(entries[i].text,x+keyOf(entries[i])+airy,y+row*(n+.5),font,'start'); x += sizes[i]; }
      });
      if (!flag(legend,'overlay')) { const taken = h+(position === 't' ? 13 : mixed && series.length > 1 && setupsMixed ? 12 : 8); body.h -= taken; if (position === 't') body.y += taken; }
    }
  }

  /** Office reparte el redondeo para que los porcentajes de una tarta sumen 100. */
  const evenShare = (item: Series,i: number,share: number,format: string) => {
    const unit = 100*10**(/\.([0#]+)/.exec(format)?.[1].length ?? 0), total = item.values.reduce<number>((sum,v) => sum+Math.abs(v ?? 0),0);
    if (!total) return share;
    const exact = item.values.map(v => Math.abs(v ?? 0)/total*unit), whole = exact.map(v => Math.floor(v+1e-9));
    const left = Math.round(unit-whole.reduce((a,b) => a+b,0));
    const order = exact.map((v,n) => ({n,rest:v-whole[n]})).sort((a,b) => Math.abs(b.rest-a.rest) < 1e-9 ? a.n-b.n : b.rest-a.rest);
    return (whole[i]+(order.slice(0,left).some(entry => entry.n === i) ? 1 : 0))/unit;
  };
  const label = (item: Series,i: number,x: number,y: number,anchor = 'middle',share?: number,away?: Point) => {
    const own = child(item.node,'dLbls') ?? child(item.group,'dLbls');
    const single = children(own,'dLbl').find(node => num(child(node,'idx'),'val') === i), options = single ?? own;
    if (!options || flag(options,'delete') || item.values[i] === undefined) return;
    const rich = child(child(single,'tx'),'rich');
    const format = attr(child(options,'numFmt') ?? child(own,'numFmt'),'formatCode');
    const parts = rich ? [descendants(rich,'t').map(t => t.textContent).join('')] : [
      flag(options,'showSerName') && item.name,flag(options,'showCatName') && item.cats[i],
      flag(options,'showVal') && formatNumber(item.values[i]!/unitFor(item),format || item.format),
      flag(options,'showPercent') && share !== undefined && formatNumber(evenShare(item,i,share,/%/.test(format) ? format : '0%'),/%/.test(format) ? format : '0%'),
    ].filter((text): text is string => !!text);
    if (!parts.length) return;
    const font = fontOf(child(options,'txPr'),child(own,'txPr'));
    // En tartas y anillos, categoría y porcentaje van por defecto en dos líneas.
    const twoLines = share !== undefined && parts.length === 2 && flag(options,'showCatName') && flag(options,'showPercent');
    const text = parts.join(child(options,'separator')?.textContent ?? (twoLines ? '\n' : '; ')).split('\n');
    const turn = font.turn ?? 0, wide = Math.max(...text.map(part => widthOf(part,font)))/2, tall = text.length*font.size*.6, upright = Math.abs(turn) > 45;
    if (away) {
      // `away` apunta desde el borde de la figura hacia donde queda la etiqueta.
      const [ew,eh] = upright ? [tall,wide] : [wide,tall], far = Math.abs(away[0])*ew+Math.abs(away[1])*eh+(share === undefined ? padded(item) ? 7.5 : 3 : 6);
      x += away[0]*far; y += away[1]*far; anchor = 'middle';
    }
    // Si se arrastró en Office, el archivo guarda el desplazamiento respecto al sitio automático.
    const moved = child(child(single,'layout'),'manualLayout');
    if (moved) { x += num(child(moved,'x'),'val')*width; y += num(child(moved,'y'),'val')*height; }
    const box = child(options,'spPr') ?? child(own,'spPr'), back = solid(box,'none'), rim = line(box,'none');
    if (back !== 'none' || rim.stroke !== 'none') {
      const w = wide*2+font.size*.6, h = tall*2+font.size*.3, left = anchor === 'middle' ? x-w/2 : anchor === 'end' ? x-w+font.size*.3 : x-font.size*.3;
      canvas.append(svg('rect',{...rim,x:left,y:y-h/2,width:w,height:h,fill:back}));
    }
    text.forEach((part,n) => { const shift = (n-(text.length-1)/2)*font.size*1.2; upright ? write(part,x+shift,y,font,anchor,turn) : write(part,x,y+shift,font,anchor,turn); });
  };
  /** Los gráficos de Office 2013 y posteriores dan a las etiquetas un margen propio. */
  const padded = (item: Series) => ['dLbls'].some(name => [child(item.node,name),child(item.group,name)].some(own => !!attr(child(child(own,'txPr'),'bodyPr'),'tIns')));
  const turned = (item: Series) => Math.abs(fontOf(child(child(item.node,'dLbls') ?? child(item.group,'dLbls'),'txPr')).turn ?? 0) > 45;
  const labelPosition = (item: Series,fallback: string) => val(child(item.node,'dLbls') ?? child(item.group,'dLbls'),'dLblPos',fallback);

  /** Sombra de una figura de datos. */
  const cast = (props: Element | undefined): Record<string,string> => { const shadow = shadowOf(props); return shadow ? {style:'filter:'+shadow} : {}; };
  const given = manual(plot);
  if (circular) {
    const box: Box = given?.w ? {x:given.x ?? 0,y:given.y ?? 0,w:given.w,h:given.h ?? given.w} : body;
    // Una tarta sólo muestra la primera serie; en 3D se ve inclinada y con canto.
    const shownSeries = series[0].kind === 'doughnut' ? series : series.slice(0,1);
    const tilt = solid3d ? Math.max(.17,Math.sin(num(child(child(chart,'view3D'),'rotX'),'val',30)*Math.PI/180)) : 1;
    const rings = shownSeries.length, letter = fontOf(child(chart,'txPr')).size, free = 6.2+Math.max(0,letter-13.3)*(series[0].kind === 'doughnut' ? .94 : 1.5);
    // Las etiquetas exteriores quitan sitio a la tarta.
    const options = child(series[0].node,'dLbls') ?? child(series[0].group,'dLbls'), labelled = series[0].kind !== 'doughnut' && !!options && ['showVal','showPercent','showCatName','showSerName'].some(name => flag(options,name)), outside = labelled && labelPosition(series[0],'bestFit') === 'outEnd';
    // Sin posición fijada, Office guarda sitio por si alguna etiqueta tuviera que salir.
    const fitting = labelled && padded(series[0]) && labelPosition(series[0],'bestFit') === 'bestFit';
    const labelRoom = fitting ? fontOf(child(options,'txPr')).size*1.2+5.8 : outside ? fontOf(child(options,'txPr')).size*1.2*(flag(options,'showCatName') && (flag(options,'showPercent') || flag(options,'showVal')) ? 2 : 1)*.7 : 0;
    const flatRadius = Math.max(1,Math.min(box.w,box.h)/2-(given?.w ? 0 : Math.min(free,Math.min(box.w,box.h)*.1)+Math.min(labelRoom,Math.min(box.w,box.h)*.25)));
    const secondary = series[0].kind === 'ofPie' ? num(child(series[0].group,'secondPieSize'),'val',75)/100 : 0, bars = val(series[0].group,'ofPieType','pie') === 'bar', apart = num(child(series[0].group,'gapWidth'),'val',100)/100*(bars ? .5 : 1);
    const spread = 1+num(child(series[0].node,'explosion'),'val')/100;
    const radius = secondary ? Math.min(flatRadius,(box.w-3)/(2+apart+secondary*(bars ? 1 : 2))) : solid3d ? Math.max(1,Math.min(box.w*.47,box.h*.495/(tilt+.12))) : flatRadius/spread, depth = solid3d ? radius*.264*Math.sqrt(1-tilt*tilt) : 0;
    // Office mira la tarta en perspectiva: la mitad cercana ocupa más que la lejana.
    const near = solid3d ? Math.sqrt(1-tilt*tilt)*num(child(child(chart,'view3D'),'perspective'),'val',30)/133 : 0;
    const flat = solid3d ? tilt*.925 : 1, cx = box.x+box.w/2, cy = box.y+box.h/2-depth/2-(solid3d ? radius*tilt*near/(1+near)+3 : 0);
    // La sombra es del disco entero: si cada porción llevara la suya, oscurecería a las vecinas.
    const veil = !solid3d && series[0].kind !== 'doughnut' ? cast(child(child(series[0].node,'dPt') ?? series[0].node,'spPr')) : {};
    if (veil.style && !child(series[0].node,'explosion')) add('circle',{cx,cy,r:radius,fill:pointColor(series[0],0),...veil});
    if (secondary) {
      // Circular con subgráfico: los valores pequeños salen a una segunda tarta o a una columna, unidos por dos líneas.
      const item = series[0], n = item.values.length, how = val(item.group,'splitType','auto'), limit = num(child(item.group,'splitPos'),'val'), sizes = item.values.map(v => Math.abs(v ?? 0)), sum = sizes.reduce((a,b) => a+b,0) || 1;
      const picked = new Set(children(child(item.group,'custSplit'),'secondPiePt').map(node => num(node,'val')));
      const moved = (i: number) => how === 'val' ? sizes[i] < limit : how === 'percent' ? sizes[i]/sum*100 < limit : how === 'cust' ? picked.has(i) : i >= n-(how === 'pos' ? limit : Math.ceil(n/3));
      const rest = sizes.flatMap((_,i) => moved(i) ? [i] : []), kept = sizes.flatMap((_,i) => moved(i) ? [] : [i]), other = rest.reduce((a,i) => a+sizes[i],0), half = other/sum*Math.PI;
      const wide = radius*(2+apart+secondary*(bars ? 1 : 2)), x1 = box.x+box.w/2-wide/2+radius+.5, y1 = box.y+box.h/2, r2 = radius*secondary, x2 = x1+radius*(1+apart)+(bars ? 0 : r2);
      const own = (i: number) => child(children(item.node,'dPt').find(pt => num(child(pt,'idx'),'val') === i),'spPr') ?? child(item.node,'spPr');
      const slice = (cx: number,r: number,i: number,from: number,to: number,text = i) => {
        if (to-from < 1e-6) return;
        const end = Math.min(to,from+2*Math.PI-1e-4), p = (a: number) => (cx+r*Math.cos(a))+' '+(y1+r*Math.sin(a)), mid = (from+end)/2;
        add('path',{...line(own(i),'none'),d:'M'+cx+' '+y1+'L'+p(from)+'A'+r+' '+r+' 0 '+(end-from > Math.PI ? 1 : 0)+' 1 '+p(end)+'Z',fill:pointColor(item,i)});
        if (text === n) {
          const ghost = {...item,values:[...item.values,other],cats:[...item.cats,'Otros']};
          label(ghost,n,cx+r*Math.cos(mid),y1+r*Math.sin(mid),'middle',other/sum,[-1,0]);
        } else if (text < n) { const side = labelPosition(item,'bestFit') === 'outEnd' ? 1 : -1; label(item,i,cx+r*Math.cos(mid),y1+r*Math.sin(mid),'middle',sizes[i]/sum,[side*Math.cos(mid),side*Math.sin(mid)]); }
      };
      const joint = child(item.group,'serLines');
      if (joint && rest.length) for (const side of [-1,1]) {
        const px = x1+radius*Math.cos(half), py = y1+side*radius*Math.sin(half);
        let qx = x2, qy = y1+side*r2;
        if (!bars) { const far = Math.hypot(px-x2,py-y1), a = Math.atan2(py-y1,px-x2)-side*Math.acos(Math.min(1,r2/far)); qx = x2+r2*Math.cos(a); qy = y1+r2*Math.sin(a); }
        add('path',{d:'M'+px+' '+py+'L'+qx+' '+qy,...line(child(joint,'spPr'),ink,1)});
      }
      let angle = half;
      for (const i of kept) { const to = angle+sizes[i]/sum*2*Math.PI; slice(x1,radius,i,angle,to); angle = to; }
      if (rest.length) slice(x1,radius,n,-half,half);
      if (bars) {
        let top = y1-r2;
        for (const i of rest) {
          const h = sizes[i]/(other || 1)*r2*2;
          add('rect',{x:x2,y:top,width:r2,height:h,...line(own(i),'none'),fill:pointColor(item,i)});
          label(item,i,x2+r2,top+h/2,'middle',sizes[i]/sum,[1,0]);
          top += h;
        }
      } else { angle = half; for (const i of rest) { const to = angle+sizes[i]/(other || 1)*2*Math.PI; slice(x2,r2,i,angle,to); angle = to; } }
      return wrap;
    }
    shownSeries.forEach((item,ring) => {
      const doughnut = item.kind === 'doughnut', hole = doughnut ? num(child(item.group,'holeSize'),'val',50)/100 : 0;
      const outer = radius*(hole+(1-hole)*(ring+1)/rings), inner = radius*(hole+(1-hole)*ring/rings);
      const total = item.values.reduce<number>((sum,v) => sum+Math.abs(v ?? 0),0) || 1;
      let angle = (solid3d ? num(child(child(chart,'view3D'),'rotY'),'val') : num(child(item.group,'firstSliceAng'),'val'))*Math.PI/180-Math.PI/2;
      const border = line(child(item.node,'spPr'),'none');
      item.values.forEach((value,i) => {
        const share = Math.abs(value ?? 0)/total, end = angle+share*2*Math.PI, mid = (angle+end)/2;
        const own = children(item.node,'dPt').find(pt => num(child(pt,'idx'),'val') === i);
        const push = num(child(own,'explosion') ?? child(item.node,'explosion'),'val')/100*radius;
        const ox = cx+Math.cos(mid)*push, oy = cy+Math.sin(mid)*push;
        const spot = (r: number,a: number): Point => { const k = solid3d ? Math.sqrt(1-near*near)/(1-near*Math.sin(a)*r/radius) : 1; return [ox+r*Math.cos(a)*k,oy+r*Math.sin(a)*flat*k]; };
        const sweep = (r: number,from: number,to: number,drop = 0) => { const steps = Math.max(2,Math.ceil(Math.abs(to-from)/.05)); return Array.from({length:steps+1},(_,n) => { const [x,y] = spot(r,from+(to-from)*n/steps); return x.toFixed(2)+' '+(y+drop).toFixed(2); }).join('L'); };
        const at = (r: number,a: number) => spot(r,a).join(' '), large = share > .5 ? 1 : 0;
        const stroke = child(own,'spPr') ? line(child(own,'spPr'),border.stroke) : border;
        // Canto visible: la parte de la porción que mira hacia abajo.
        const front = [Math.max(angle,0),Math.min(end,Math.PI)], again = [Math.max(angle,2*Math.PI),Math.min(end,3*Math.PI)];
        const rim = depth ? 'uvppt-rim-'+Math.random().toString(36).slice(2) : '';
        if (depth) canvas.append(svg('defs',{},svg('linearGradient',{id:rim,gradientUnits:'userSpaceOnUse',x1:cx-radius,y1:0,x2:cx+radius,y2:0},...RIM.map(([offset,alpha]) => svg('stop',{offset,'stop-color':'#000','stop-opacity':alpha})))));
        if (depth) for (const [a,b] of [front,again]) if (b > a) {
          const d = 'M'+sweep(outer,a,b)+'L'+sweep(outer,b,a,depth)+'Z';
          add('path',{d,fill:pointColor(item,i)}); add('path',{d,fill:'url(#'+rim+')'});
        }
        if (share > .9999 && !solid3d) add('circle',{cx:ox,cy:oy,r:(outer+inner)/2,fill:'none',stroke:pointColor(item,i),'stroke-width':outer-inner});
        else if (share && solid3d) add('path',{...stroke,'stroke-width':Number(stroke['stroke-width'])*.5,d:'M'+at(0,0)+'L'+sweep(outer,angle,end)+'Z',fill:pointColor(item,i)});
        else if (share) add('path',{...stroke,...veil.style ? {} : cast(child(own,'spPr') ?? child(item.node,'spPr')),d:'M'+at(inner,angle)+'L'+at(outer,angle)+'A'+outer+' '+outer*tilt+' 0 '+large+' 1 '+at(outer,share > .9999 ? end-.001 : end)+'L'+at(inner,end)+
          (inner ? 'A'+inner+' '+inner+' 0 '+large+' 0 '+at(inner,angle) : '')+'Z',fill:pointColor(item,i,{x:cx-outer,y:cy-outer,w:outer*2,h:outer*2})});
        const position = labelPosition(item,fitting ? 'inEnd' : 'bestFit'), r = doughnut ? (outer+inner)/2 : labelPosition(item,'inEnd') === 'outEnd' ? outer*1.1 : labelPosition(item,'inEnd') === 'ctr' ? outer*.5 : outer*.75;
        if (share && !doughnut && !solid3d && ['inEnd','outEnd'].includes(position)) {
          const side = position === 'outEnd' ? 1 : -1, edge = spot(outer,mid);
          label(item,i,edge[0],edge[1],'middle',share,[side*Math.cos(mid),side*Math.sin(mid)]);
        } else if (share) { const [x,y] = spot(r,mid); label(item,i,x,y,'middle',share); }
        angle = end;
      });
    });
    return wrap;
  }

  /* Ejes */
  const axes = children(plot).filter(item => /^(cat|val|date|ser)Ax$/.test(item.localName));
  const axesOf = (group: Element) => children(group,'axId').flatMap(id => axes.find(axis => val(axis,'axId') === attr(id,'val')) ?? []);
  const isScatter = (item: Series) => item.kind === 'scatter' || item.kind === 'bubble';
  const setups = [...new Set(groups.map(group => axesOf(group).map(axis => val(axis,'axId')).join()))].map(key => {
    const own = series.filter(item => axesOf(item.group).map(axis => val(axis,'axId')).join() === key), list = own.length ? axesOf(own[0].group) : [];
    const scatter = own.some(isScatter);
    const x = scatter ? list.find(axis => ['b','t'].includes(val(axis,'axPos'))) ?? list[0] : list.find(axis => axis.localName !== 'valAx');
    return {own,scatter,x,y:list.find(axis => axis !== x),horizontal:own.some(item => item.kind === 'bar' && val(item.group,'barDir') === 'bar')};
  }).filter(setup => setup.own.length);
  if (!setups.length) return wrap;

  const stackOf = (group: Element) => val(group,'grouping','standard');
  const stacked = new Map<Series,[number,number][]>();
  for (const group of groups) {
    const mode = stackOf(group), own = series.filter(item => item.group === group);
    if (!mode.toLowerCase().includes('stacked')) continue;
    const count = Math.max(0,...own.map(item => item.values.length));
    for (let i = 0; i < count; i++) {
      const total = mode === 'percentStacked' ? own.reduce((sum,item) => sum+Math.abs(item.values[i] ?? 0),0) || 1 : 1;
      let up = 0, down = 0;
      for (const item of own) {
        const v = (item.values[i] ?? 0)/total, from = v < 0 ? down : up;
        if (v < 0) down += v; else up += v;
        const list = stacked.get(item) ?? [];
        list[i] = [from,from+v];
        stacked.set(item,list);
      }
    }
  }
  const main = setups[0];
  const cats = main.own.reduce<string[]>((best,item) => item.cats.length > best.length ? item.cats : best,[]);
  const count = Math.max(1,cats.length,...series.map(item => item.values.length));
  const names = Array.from({length:count},(_,i) => cats[i] ?? String(i+1));
  /** Niveles superiores de un eje con categorías agrupadas: cada texto abarca hasta el siguiente. */
  const tiers = flag(main.x,'noMultiLvlLbl') || solid3d ? [] : children(descendants(child(main.own.find(item => child(item.node,'cat'))?.node,'cat'),'multiLvlStrCache')[0],'lvl').slice(1).map(level => {
    const list = children(level,'pt').map(pt => ({text:child(pt,'v')?.textContent ?? '',from:num(pt,'idx')})).sort((a,b) => a.from-b.from);
    return list.map((item,n) => ({...item,to:list[n+1]?.from ?? count}));
  });
  const lane = (node: Element | undefined) => points(node).list.map(text => { const n = Number(text); return text === undefined || text === '' || !Number.isFinite(n) ? undefined : n; });
  type Errors = { node: Element; alongX: boolean; center?: number; spans: [number,number][] };
  const errors = new Map(series.map((item): [Series,Errors[]] => [item,children(item.node,'errBars').map(node => {
    const alongX = val(node,'errDir',isScatter(item) ? 'x' : 'y') === 'x', side = val(node,'errBarType','both');
    const found = errorsOf(val(node,'errValType','fixedVal'),num(child(node,'val'),'val'),alongX ? item.xs : item.values,lane(child(node,'plus')),lane(child(node,'minus')));
    return {node,alongX,center:found.center,spans:found.spans.map(([up,down]): [number,number] => [side === 'minus' ? 0 : up,side === 'plus' ? 0 : down])};
  })]));
  const horizontalRows = main.horizontal || main.own.some(item => stacked.has(item)) || main.own[0].kind === 'bar' && stackOf(main.own[0].group) !== 'standard';
  const scales = setups.map(setup => {
    const values = setup.own.flatMap(item => stacked.get(item)?.flat() ?? item.values.filter((v): v is number => v !== undefined));
    // La escala también debe abarcar las barras de error.
    for (const item of setup.own) for (const error of errors.get(item)!) if (!error.alongX) item.values.forEach((v,i) => { if (v !== undefined) { const base = error.center ?? stacked.get(item)?.[i]?.[1] ?? v; values.push(base+error.spans[i][0],base-error.spans[i][1]); } });
    const percent = setup.own.some(item => stackOf(item.group) === 'percentStacked'), xs = setup.own.flatMap(item => item.xs);
    const font = fontOf(child(setup.y,'txPr')), fontX = fontOf(child(setup.x,'txPr'));
    const zero = setup.own.some(item => item.kind === 'bar' || item.kind === 'area');
    const low = values.reduce((a,b) => Math.min(a,b),zero ? 0 : Infinity), high = values.reduce((a,b) => Math.max(a,b),zero ? 0 : -Infinity);
    return {font,fontX,percent,y:scaleOf(setup.y,Number.isFinite(low) ? low : 0,Number.isFinite(high) ? high : 1,setup.horizontal ? body.w/font.size/4 : body.h*(solid3d && !horizontalRows && setup.own.length > 1 ? .75 : 1)/font.size/(setup.own.some(item => item.kind === 'radar') ? 3 : 1.8),percent,setup.own.some(item => item.kind === 'bubble') ? .17 : solid3d || setup.own.some(item => item.kind === 'radar') ? 0 : .05,setup.own.some(item => item.kind === 'bubble')),
      x:setup.scatter ? scaleOf(setup.x,Math.min(...xs),Math.max(...xs),body.w/fontX.size/4,false,setup.own.some(item => item.kind === 'bubble') ? .17 : .05,setup.own.some(item => item.kind === 'bubble')) : undefined};
  });
  const shown = (axis?: Element) => !!axis && !flag(axis,'delete') && val(axis,'tickLblPos') !== 'none';
  const axisFormat = (axis: Element | undefined,own: Series[],percent: boolean) => {
    const format = child(axis,'numFmt');
    return percent && (!format || attr(format,'formatCode') === 'General') ? '0%' : format && attr(format,'sourceLinked') !== '1' ? attr(format,'formatCode') : percent ? '0%' : own[0]?.format ?? 'General';
  };

  /** Reparte un texto en líneas sin partir palabras. */
  const wrapped = (text: string,f: Font,limit: number) => {
    const lines: string[] = [];
    for (const word of text.split(' ')) { const joined = lines.length ? lines.at(-1)+' '+word : word; if (lines.length && widthOf(joined,f) <= limit) lines[lines.length-1] = joined; else lines.push(word); }
    return lines;
  };
  const solidOf = (): Solid => {
    const group = main.own[0].group, piled = main.own.some(item => stacked.has(item)), kind = main.own[0].kind;
    const rows = !piled && (kind !== 'bar' || stackOf(group) === 'standard') ? main.own.length : 1, lanes = kind === 'bar' && rows === 1 && !piled ? main.own.length : 1;
    return {rows,lanes,gap:kind === 'bar' ? num(child(group,'gapWidth'),'val',150)/100 : RELATIVE_GAP,count,horizontal:main.horizontal,edge:kind === 'area',gapDepth:num(child(group,'gapDepth'),'val',150)/100};
  };
  const radar = main.own.some(item => item.kind === 'radar');
  const area2: Box = {...body};
  const labelsX = (setup: typeof main,i: number) => setup.horizontal ? names : scales[i].x?.ticks.map(v => formatNumber(v,axisFormat(setup.x,setup.own,false))) ?? names;
  let rotated = 0;
  // Las etiquetas se separan del eje lo que ocupa la marca más un pequeño margen.
  const mode = (axis?: Element) => { const tick = child(axis,'majorTickMark'); return tick ? attr(tick,'val','cross') : 'cross'; };
  const outer = (axis?: Element) => ['out','cross'].includes(mode(axis)) ? fontOf(child(axis,'txPr')).size*.32 : 0;
  // Si el eje de categorías cruza por dentro, sus textos quedan junto al cero y no al pie.
  const inside = (setup: typeof main,i: number) => !solid3d && scales[i].y.min < 0 && val(setup.x,'tickLblPos','nextTo') === 'nextTo';
  // El eje de valores cruza al de categorías por su origen: si este se invierte, pasa al lado contrario.
  const opposite = (setup: typeof main,i: number) => i === 0 && !setup.scatter && !!setup.x &&
    (val(child(setup.x,'scaling'),'orientation') === 'maxMin') !== (val(setup.y,'crosses') === 'max');
  /* Tabla de datos bajo el gráfico: sustituye a las etiquetas del eje. */
  const table = !solid3d && !main.horizontal && !main.scatter && !radar ? child(plot,'dTable') : undefined, tableFont = fontOf(child(table,'txPr')), tableRow = tableFont.size*1.58;
  const tableKey = series.some(item => ['line','scatter'].includes(item.kind)) ? 28 : tableFont.size*.65;
  const tableSide = table ? Math.max(0,...series.map(item => widthOf(item.name,tableFont)))+tableFont.size*(flag(table,'showKeys') ? .75 : .6)+(flag(table,'showKeys') ? tableKey : 0) : 0;
  if (!radar) setups.forEach((setup,i) => {
    const far = opposite(setup,i);
    const {font,fontX,percent,y} = scales[i], format = axisFormat(setup.y,setup.own,percent);
    const values = y.ticks.map(v => formatNumber(v/unitOf(setup.y),format));
    const wide = (list: string[],f: Font) => Math.max(0,...list.map(text => widthOf(text,f)));
    const axisTitle = (axis: Element | undefined,left: boolean,far: boolean) => {
      const node = child(axis,'title');
      if (!node) return;
      const own = fontOf(child(node,'tx'),child(node,'txPr')), weighted = [...descendants(node,'defRPr'),...descendants(node,'rPr')].some(item => attr(item,'b'));
      const f: Font = weighted ? own : {...own,weight:'bold'}, text = descendants(node,'t').map(t => t.textContent).join('') || 'Título del eje', size = f.size*1.2+11;
      if (left) { const right = i > 0 || far; write(text,right ? area2.x+area2.w-size/2 : area2.x+f.size*.7,area2.y+area2.h/2,f,'middle',-90); if (!right) area2.x += size; area2.w -= size; }
      else { write(text,area2.x+area2.w/2,far ? area2.y+f.size*.7 : area2.y+area2.h-f.size*.7,f); if (far) area2.y += size; area2.h -= size; }
    };
    axisTitle(setup.y,!setup.horizontal,far);
    axisTitle(setup.x,setup.horizontal,false);
    const unitNote = child(child(setup.y,'dispUnits'),'dispUnitsLbl');
    if (unitNote) {
      const f: Font = {...fontOf(child(unitNote,'tx'),child(unitNote,'txPr')),weight:'bold'}, text = descendants(unitNote,'t').map(t => t.textContent).join('') || UNITS[val(child(setup.y,'dispUnits'),'builtInUnit')]?.[1] || '', size = f.size*1.2+11, right = i > 0 || far;
      if (setup.horizontal) { write(text,area2.x+area2.w-widthOf(text,f)/2,area2.y+area2.h-f.size*.7,f); area2.h -= size; }
      else { write(text,right ? area2.x+area2.w-size/2 : area2.x+f.size*.7,area2.y+widthOf(text,f)/2+8,f,'middle',-90); if (!right) area2.x += size; area2.w -= size; }
    }
    if (given?.w) return;
    if (setup.horizontal) {
      if (shown(setup.x)) {
        const used = Math.min(width*.4,wide(names,fontX)+fontX.size*.62+outer(setup.x))+(i === 0 ? tiers.length*(fontX.size*1.2+10.6) : 0);
        const w = inside(setup,i) ? Math.max(wide(values.slice(0,1),font)/2,used-area2.w*y.share(0)) : used;
        area2.x += w; area2.w -= w;
      }
      if (shown(setup.y)) { const used = font.size*1.2+5.8+outer(setup.y); area2.h -= used+(far ? 1 : 0); if (far) area2.y += used-3; }
      area2.w -= wide(values.slice(-1),font)/2;
    } else {
      if (shown(setup.y)) { const spanX = scales[i].x, w = Math.max(0,wide(values,font)+font.size*.62+outer(setup.y)-(spanX && spanX.min < 0 && spanX.max > 0 ? area2.w*spanX.share(0) : 0)); area2.w -= i > 0 && (!legend || ['b','t'].includes(val(legend,'legendPos','r'))) ? w-5 : w; if (i === 0 && !far) area2.x += w; }
      if (table && i === 0) {
        const lack = Math.max(0,body.x+9+tableSide-area2.x);
        area2.x += lack; area2.w -= lack; area2.h -= tableRow*(series.length+1)-4;
      } else if (shown(setup.x) && i === 0) {
        const list = labelsX(setup,i);
        // La última etiqueta de un área sobresale por la derecha.
        if (setup.scatter) area2.w -= Math.max(0,widthOf(list.at(-1) ?? '',fontX)/2-3);
        if (setup.own.some(item => item.kind === 'area') && list.length > 1) area2.w -= Math.min(Math.max(...wrapped(list.at(-1)!,fontX,area2.w/list.length).map(part => widthOf(part,fontX))),area2.w/(list.length-1))/2;
        const lead = solid3d ? 1+depthOf(child(chart,'view3D'),solidOf())*Math.abs(Math.sin(num(child(child(chart,'view3D'),'rotY'),'val',20)*Math.PI/180)) : 1, step = area2.w/lead/list.length;
        rotated = !setup.scatter && wide(list.map(text => text.split(' ').reduce((a,b) => b.length > a.length ? b : a,'')),fontX) > step*1.05 ? -45 : 0;
        if (fontX.turn !== undefined) rotated = fontX.turn;
        const lean = Math.abs(Math.sin(rotated*Math.PI/180)), used = rotated ? Math.min(height*.35,wide(list,fontX)*(lean > .7 && lean < .72 ? .72 : lean)+fontX.size+(lean > .95 ? 5 : 0)) : fontX.size*1.2*Math.min(3,Math.max(...list.map(text => scales[i].x ? 1 : wrapped(text,fontX,step*1.04).length)))+5.8+(modern ? 0 : outer(setup.x))+tiers.length*(fontX.size*1.2+8.3);
        const above = y.reversed && !far && !setup.scatter;
        if (above && !inside(setup,i)) area2.y += used;
        area2.h -= above && inside(setup,i) ? font.size*.6 : inside(setup,i) ? Math.max(font.size*.6,used-area2.h*-scales[i].y.min/(scales[i].y.max-scales[i].y.min)) : used;
      }
    }
    if (i === 0) { area2.y += font.size*.4; area2.h -= font.size*.4; }
  });
  const box: Box = given?.w ? {x:given.x ?? area2.x,y:given.y ?? area2.y,w:given.w,h:given.h ?? area2.h} : area2;
  if (given?.w && val(child(child(plot,'layout'),'manualLayout'),'layoutTarget') !== 'inner' && !radar) {
    const extra = scales[0].font.size*1.7, side = shown(main.y) ? Math.max(...scales[0].y.ticks.map(v => widthOf(formatNumber(v,axisFormat(main.y,main.own,scales[0].percent)),scales[0].font)))+8 : 0;
    box.x += side; box.w -= side; box.h -= shown(main.x) ? extra : 0;
  }
  const plotProps = child(plot,'spPr');
  const defaultPlotFill = tier === 4 ? asCss(palette < 2 ? tone('dk1','tint',.2) : tone('accent'+(palette-1),'tint',.2)) : tier === 5 ? asCss(tone('dk1','tint',.95)) : 'none';
  if (!radar && !solid3d) add('rect',{x:box.x,y:box.y,width:Math.max(0,box.w),height:Math.max(0,box.h),...line(plotProps,styleStroke('plotArea','none')),fill:rich(plotProps,box,styleFill('plotArea',defaultPlotFill))});
  const faint = styleStroke('gridlineMajor',ink);
  const axisLine = styleStroke('valueAxis',ink);
  const catAxisLine = styleStroke('categoryAxis',ink);

  if (radar) {
    const {font,y} = scales[0], fontX = scales[0].fontX, cx = box.x+box.w/2, cy = box.y+box.h/2, r = Math.max(1,Math.min(box.h/2-fontX.size*1.5,box.w/2-Math.max(0,...names.map(text => widthOf(text,fontX)))));
    const at = (i: number,v: number) => { const a = i/count*2*Math.PI-Math.PI/2, d = r*(v-y.min)/(y.max-y.min); return [cx+d*Math.cos(a),cy+d*Math.sin(a)]; };
    const ring = (list: number[][]) => 'M'+list.map(p => p.join(' ')).join('L')+'Z';
    for (const tick of y.ticks) add('path',{d:ring(names.map((_,i) => at(i,tick))),...line(child(child(main.y,'majorGridlines'),'spPr'),asCss(mix(themeColor(ctx,'tx1'),themeColor(ctx,'bg1'),.6)),1)});
    if (y.ticks.length) names.forEach((_,i) => add('path',{d:'M'+cx+' '+cy+'L'+at(i,y.max).join(' '),...line(child(main.y,'spPr'),asCss(mix(themeColor(ctx,'tx1'),themeColor(ctx,'bg1'),.6)),1)}));
    names.forEach((text,i) => { const [x,top] = at(i,y.max), side = Math.abs(x-cx) < 2 ? 0 : Math.sign(x-cx), lean = (top-cy)/r; write(text,x+side*3,top+lean*fontX.size*(side ? .5 : 1.05),fontX,side ? side > 0 ? 'start' : 'end' : 'middle'); });
    for (const item of main.own) {
      const filled = val(item.group,'radarStyle') === 'filled';
      add('path',{d:ring(item.values.map((v,i) => at(i,v ?? y.min))),...line(child(item.node,'spPr'),asCss(item.color),4),...filled ? {fill:pointColor(item,-1)} : {}});
    }
    if (shown(main.y)) y.ticks.forEach(tick => { const [x,top] = at(0,tick); write(formatNumber(tick,axisFormat(main.y,main.own,false)),x-4,top,font,'end'); });
    return wrap;
  }

  if (solid3d) {
    // En 3D queda un pequeño margen a la derecha y al pie.
    if (!given?.w) { const lead = main.horizontal ? 0 : 8; box.x += solidOf().rows > 1 ? Math.min(3,lead) : lead; box.w -= lead+scales[0].font.size*(main.horizontal ? .5 : .85)-3; if (solidOf().rows > 1 && shown(axes.find(axis => axis.localName === 'serAx'))) box.w -= Math.max(0,...main.own.map(item => widthOf(item.name,fontOf(child(axes.find(axis => axis.localName === 'serAx'),'txPr')))-8)); box.y += 2; box.h -= 4; }
    const {font,fontX,percent,y} = scales[0], horizontal = main.horizontal, group = main.own[0].group, piled = main.own.some(item => stacked.has(item)), kind = main.own[0].kind;
    const shape3d = solidOf(), {rows,lanes,gap} = shape3d;
    const space = spaceOf(child(chart,'view3D'),box,shape3d), {at} = space, near = space.right ? 0 : 1, away = 1-near;
    const ratio = (v: number) => { const t = Math.max(0,Math.min(1,(v-y.min)/(y.max-y.min))); return y.reversed ? 1-t : t; };
    const between = kind !== 'surface' && (kind === 'bar' || val(main.y,'crossBetween','between') !== 'midCat') || count < 2, reversed = val(child(main.x,'scaling'),'orientation') === 'maxMin';
    const slot = (n: number) => reversed ? count-1-n : n, center = (n: number) => between ? (slot(n)+.5)/count : slot(n)/(count-1);
    const list3d = (item: Series) => item.values.forEach((value,k) => { if (value !== undefined && (child(item.node,'dLbls') ?? child(item.group,'dLbls'))) { const [px,py] = at(center(k),ratio(stacked.get(item)?.[k]?.[1] ?? value),rowDepth(shape3d,rows > 1 ? main.own.indexOf(item) : 0)[0]); label(item,k,px,py-8); } });
    const wall = (name: string,corners: Point[]) => { const paint = solid(child(child(chart,name),'spPr') ?? plotProps,'none'); if (paint !== 'none') add('path',{d:pathOf(corners),fill:paint}); };
    wall('backWall',[at(0,0,1),at(1,0,1),at(1,1,1),at(0,1,1)]);
    wall('sideWall',[at(near,0,0),at(near,0,1),at(near,1,1),at(near,1,0)]);
    wall('floor',[at(0,0,0),at(1,0,0),at(1,0,1),at(0,0,1)]);
    const grid = child(main.y,'majorGridlines'), format = axisFormat(main.y,main.own,percent);
    if (grid) for (const tick of y.ticks) {
      const t = ratio(tick);
      add('path',{d:pathOf(horizontal ? [at(t,0,0),at(t,0,1),at(t,1,1)] : [at(near,t,0),at(near,t,1),at(away,t,1)],false),...line(child(grid,'spPr'),faint,1)});
    }
    if (!horizontal) add('path',{d:pathOf([at(away,0,0),at(away,0,1)],false),...line(child(child(chart,'floor'),'spPr'),'#868686',1)});
    const stroke = line(child(main.y,'spPr'),axisLine,1), strokeX = line(child(main.x,'spPr'),catAxisLine,1), left = near ? 1 : -1;
    if (!flag(main.y,'delete')) {
      add('path',{d:pathOf(horizontal ? [at(0,0,0),at(1,0,0)] : [at(near,0,0),at(near,1,0)],false),...stroke});
      const tickSize = font.size*.32;
      for (const tick of y.ticks) {
        const [px,py] = horizontal ? at(ratio(tick),0,0) : at(near,ratio(tick),0), text = formatNumber(tick/unitOf(main.y),format);
        if (mode(main.y) !== 'none') add('path',{d:'M'+px+' '+py+(horizontal ? 'v'+tickSize : 'h'+left*tickSize),...stroke});
        if (shown(main.y)) horizontal ? write(text,px,py+font.size*1.1+outer(main.y),font) : write(text,px+left*(font.size*.62+outer(main.y)),py,font,near ? 'start' : 'end');
      }
    }
    if (!flag(main.x,'delete')) {
      add('path',{d:pathOf(horizontal ? [at(near,0,0),at(near,1,0)] : [at(0,0,0),at(1,0,0)],false),...strokeX});
      const marks = between ? count+1 : count, size = fontX.size*.32;
      if (mode(main.x) !== 'none' && marks < 400) for (let n = 0; n < marks; n++) {
        const t = n/Math.max(1,marks-1), [px,py] = horizontal ? at(near,t,0) : at(t,0,0);
        add('path',{d:'M'+px+' '+py+(horizontal ? 'h'+left*size : 'v'+size),...strokeX});
      }
      if (shown(main.x)) names.forEach((text,n) => {
        const step = (horizontal ? box.h : box.w)/count, skip = Number(val(main.x,'tickLblSkip')) || Math.max(1,Math.ceil(fontX.size*1.2/step));
        if (n%skip) return;
        const [px,py] = horizontal ? at(near,center(n),0) : at(center(n),0,0);
        if (horizontal) { write(text,px+left*(fontX.size*.62+outer(main.x)),py,fontX,near ? 'start' : 'end'); return; }
        const top = py+fontX.size*1.05+outer(main.x);
        if (rotated) { write(text,px,top,fontX,'end',rotated); return; }
        wrapped(text,fontX,Math.abs(at(1,0,0)[0]-at(0,0,0)[0])/count*skip*.9).slice(0,3).forEach((part,row) => write(part,px,top+row*fontX.size*1.2,fontX));
      });
    }
    const depthAxis = axes.find(axis => axis.localName === 'serAx');
    if (rows > 1 && shown(depthAxis)) { const f = fontOf(child(depthAxis,'txPr')); main.own.forEach((item,n) => { const [px,py] = at(away,0,(n+.5)/rows); write(item.name,px-left*f.size*.7,py+f.size*.3,f,near ? 'end' : 'start'); }); }
    const face = (item: { d: string; shade: number; round?: boolean },paint: string,edge: Record<string,string | number | undefined>) => {
      add('path',{d:item.d,...edge,fill:paint,...item.shade === 1 ? {} : {style:'filter:brightness('+item.shade.toFixed(3)+')'}});
      if (item.round) add('path',{d:item.d,fill:'url(#'+roundness()+')'});
    };
    let shadeId = '';
    const roundness = () => {
      if (!shadeId) {
        shadeId = 'uvppt-round-'+Math.random().toString(36).slice(2);
        canvas.append(svg('defs',{},svg('linearGradient',{id:shadeId,...horizontal ? {x1:0,y1:0,x2:0,y2:1} : {}},...ROUND.map(([offset,tone,alpha]) => svg('stop',{offset,'stop-color':tone,'stop-opacity':alpha})))));
      }
      return shadeId;
    };
    const zero = ratio(Math.min(y.max,Math.max(y.min,0)));
    const order = Array.from({length:rows},(_,n) => rows-1-n);
    if (kind === 'bar') {
      const bar = 1/count/(lanes+gap), slots = Array.from({length:count},(_,n) => n);
      if (!horizontal && !space.right !== reversed) slots.reverse();
      for (const row of order) for (const k of slots) {
        const members = rows > 1 ? [main.own[row]] : !horizontal && !space.right && lanes > 1 ? [...main.own].reverse() : main.own;
        for (const item of members) {
          const value = item.values[k];
          if (value === undefined) continue;
          const [from,to] = stacked.get(item)?.[k] ?? [undefined,value], a = from === undefined ? zero : ratio(from), b = ratio(to), lane = lanes > 1 ? main.own.indexOf(item) : 0;
          const start = slot(k)/count+bar*gap/2+lane*bar, across: [number,number] = [start,start+bar], along: [number,number] = [Math.min(a,b),Math.max(a,b)];
          const shape = val(item.node,'shape') || val(group,'shape','box'), props = child(item.node,'spPr'), depth = rowDepth(shape3d,rows > 1 ? row : 0);
          const paint = pointColor(item,k), edge = line(props,'none');
          for (const one of barFaces(space,shape,horizontal ? along : across,horizontal ? across : along,depth,horizontal)) face(one,paint,edge);
          const options = child(item.node,'dLbls') ?? child(group,'dLbls');
          if (options) {
            const size = fontOf(child(options,'txPr')).size, middle = (across[0]+across[1])/2, inside = piled ? (a+b)/2 : b, [px,py] = horizontal ? at(inside,middle,depth[0]) : at(middle,inside,depth[0]);
            horizontal ? label(item,k,px+(piled ? 0 : 8),py,piled ? 'middle' : 'start') : label(item,k,px,py-(piled ? 0 : size*.7));
          }
        }
      }
      return wrap;
    }
    if (kind === 'surface') {
      const cuts = y.ticks.map(ratio).sort((a,b) => a-b), wire = flag(group,'wireframe'), shape = Math.abs(at(0,1,0)[1]-at(0,0,0)[1])/Math.max(1,Math.hypot(at(1,0,0)[0]-at(0,0,0)[0],at(1,0,0)[1]-at(0,0,0)[1]));
      const formats = children(child(group,'bandFmts'),'bandFmt'), tint = (band: number) => solid(child(formats.find(node => num(child(node,'idx'),'val') === band),'spPr'),asCss(swatchOf(band,cuts.length-1)));
      const heights = main.own.map(item => item.values.map(value => value === undefined ? undefined : ratio(value)));
      for (const {d,band,shade} of surfaceFaces(space,heights,cuts,depthOf(child(chart,'view3D'),shape3d),shape)) {
        const paint = tint(band), light = wire ? undefined : 'filter:brightness('+shade.toFixed(3)+')';
        add('path',wire ? {d,fill:'none',stroke:paint,'stroke-width':1.5} : {d,fill:paint,stroke:paint,'stroke-width':.6,'stroke-linejoin':'round',style:light});
      }
      return wrap;
    }
    const later: (() => void)[] = [];
    for (const row of order) for (const item of rows > 1 ? [main.own[row]] : main.own) {
      const [z0,z1] = rowDepth(shape3d,rows > 1 ? row : 0), props = child(item.node,'spPr'), paint = kind === 'line' && !fillOf(props) ? strokeColor(item) : pointColor(item,-1), edge = line(props,'none');
      const list = item.values.flatMap((value,k) => value === undefined ? [] : [{x:center(k),y:ratio(stacked.get(item)?.[k]?.[1] ?? value),low:stacked.has(item) ? ratio(stacked.get(item)![k][0]) : zero,k}]);
      if (!list.length) continue;
      const strip = () => list.slice(1).forEach((p,n) => {
        const q = list[n], corners = [at(q.x,q.y,z0),at(p.x,p.y,z0),at(p.x,p.y,z1),at(q.x,q.y,z1)];
        const shade = slopeShade(corners[0],corners[1]), tint = 'filter:brightness('+shade.toFixed(3)+')';
        add('path',{d:pathOf(corners),fill:paint,stroke:paint,'stroke-width':.5,style:tint});
        if (kind === 'line') add('path',{d:pathOf(corners.slice(0,2),false),fill:'none',stroke:paint,'stroke-width':1.5});
      });
      if (kind === 'line') { strip(); continue; }
      strip();
      const end = space.right ? list[list.length-1] : list[0];
      add('path',{d:pathOf([at(end.x,end.low,z0),at(end.x,end.y,z0),at(end.x,end.y,z1),at(end.x,end.low,z1)]),fill:paint,style:'filter:brightness('+SIDE+')'});
      const front = () => add('path',{d:pathOf([...list.map(p => at(p.x,p.y,z0)),...[...list].reverse().map(p => at(p.x,p.low,z0))]),...edge,fill:paint});
      if (rows > 1) front(); else later.push(front);
    }
    later.forEach(run => run());
    for (const item of main.own) list3d(item);
    return wrap;
  }

  const project = setups.map((setup,i) => {
    const {x,y} = scales[i], reverseX = val(child(setup.x,'scaling'),'orientation') === 'maxMin';
    const ratio = (v: number) => { const t = y.share(v); return y.reversed ? 1-t : t; };
    const slot = (n: number) => reverseX ? count-1-n : n;
    const between = val(setup.y,'crossBetween','between') !== 'midCat' || count < 2;
    return {
      value:(v: number) => setup.horizontal ? box.x+box.w*ratio(v) : box.y+box.h*(1-ratio(v)),
      // En los gráficos de barras horizontales la primera categoría queda abajo.
      start:(n: number) => setup.horizontal ? box.y+box.h*(1-(slot(n)+1)/count) : box.x+box.w*slot(n)/count,
      size:(setup.horizontal ? box.h : box.w)/count,flipped:reverseX,
      across:(v: number) => { const t = x ? x.share(v) : between ? (v-.5)/count : (v-1)/(count-1); return box.x+box.w*((x ? x.reversed : reverseX) ? 1-t : t); },
      center:(n: number,series?: Series) => {
        if (x && series) { const t = x.share(series.xs[n]); return box.x+box.w*(x.reversed ? 1-t : t); }
        if (setup.horizontal) return box.y+box.h*(1-(slot(n)+.5)/count);
        return between ? box.x+box.w*(slot(n)+.5)/count : box.x+box.w*slot(n)/(count-1);
      },
    };
  });

  const later: (() => void)[] = [];
  setups.forEach((setup,i) => {
    const {font,fontX,percent,x,y} = scales[i], place = project[i], format = axisFormat(setup.y,setup.own,percent);
    const grid = child(setup.y,'majorGridlines');
    if (grid) for (const tick of y.ticks) {
      const at = place.value(tick);
      add('path',{d:setup.horizontal ? 'M'+at+' '+box.y+'v'+box.h : 'M'+box.x+' '+at+'h'+box.w,...line(child(grid,'spPr'),faint,1)});
    }
    const minor = (axis: Element | undefined,scale: Scale | undefined,draw: (v: number,props: Element | undefined) => void) => {
      const node = child(axis,'minorGridlines');
      if (!node || !scale || scale.ticks.length < 2) return;
      const log = num(child(child(axis,'scaling'),'logBase'),'val') > 1, step = scale.ticks[1]-scale.ticks[0], small = Number(val(axis,'minorUnit')) || step/5;
      const list = log ? scale.ticks.slice(0,-1).flatMap((v,n) => Array.from({length:8},(_,k) => v+(scale.ticks[n+1]-v)*(k+1)/9)) : Array.from({length:Math.min(400,Math.floor((scale.max-scale.min)/small+1e-6)+1)},(_,k) => scale.min+k*small);
      for (const v of list) draw(v,child(node,'spPr'));
    };
    const pale = styleStroke('gridlineMinor',faint);
    minor(setup.y,y,(v,props) => { const at = place.value(v); add('path',{d:setup.horizontal ? 'M'+at+' '+box.y+'v'+box.h : 'M'+box.x+' '+at+'h'+box.w,...line(props,pale,1)}); });
    minor(setup.x,x,(v,props) => add('path',{d:'M'+place.across(v)+' '+box.y+'v'+box.h,...line(props,pale,1)}));
    const gridX = child(setup.x,'majorGridlines');
    if (gridX && x) for (const tick of x.ticks) add('path',{d:'M'+place.across(tick)+' '+box.y+'v'+box.h,...line(child(gridX,'spPr'),faint,1)});
    if (gridX && !x) {
      const slots = val(setup.y,'crossBetween','between') !== 'midCat' ? count : Math.max(1,count-1);
      if (slots < 400) for (let n = 0; n <= slots; n++) add('path',{d:setup.horizontal ? 'M'+box.x+' '+(box.y+box.h*n/slots)+'h'+box.w : 'M'+(box.x+box.w*n/slots)+' '+box.y+'v'+box.h,...line(child(gridX,'spPr'),faint,1)});
    }
    const far = opposite(setup,i), right = i > 0 || far, foot = far ? box.y : box.y+box.h, down = far ? -1 : 1;
    const crossX = x && x.min < 0 && x.max > 0 && val(setup.x && setup.y,'crosses','autoZero') === 'autoZero' ? place.across(0) : undefined;
    const edge = crossX !== undefined && val(setup.y,'tickLblPos','nextTo') === 'nextTo' ? crossX : box.x;
    if (shown(setup.y)) for (const tick of y.ticks) {
      const text = formatNumber(tick/unitOf(setup.y),format), at = place.value(tick);
      if (setup.horizontal) write(text,at,foot+down*(font.size*.95+outer(setup.y)),font);
      else write(text,right ? box.x+box.w+font.size*.62+outer(setup.y) : edge-font.size*.62-outer(setup.y),at,font,right ? 'start' : 'end');
    }
    if (setup.y && !flag(setup.y,'delete')) {
      const d = setup.horizontal ? 'M'+box.x+' '+foot+'h'+box.w : 'M'+(right ? box.x+box.w : crossX ?? box.x)+' '+box.y+'v'+box.h;
      add('path',{d,...line(child(setup.y,'spPr'),axisLine,1)});
      const m = mode(setup.y), size = font.size*.32, out = m === 'in' ? 0 : size, all = m === 'cross' ? size*2 : size;
      if (m !== 'none') for (const tick of y.ticks) {
        const at = place.value(tick);
        add('path',{d:setup.horizontal ? 'M'+at+' '+(foot+down*out)+'v'+-all*down : 'M'+(right ? box.x+box.w+out : box.x-out)+' '+at+'h'+(right ? -all : all),...line(child(setup.y,'spPr'),axisLine,1)});
      }
    }
    if (i > 0) return;
    if (shown(setup.x) && !table) (inside(setup,i) ? later.push.bind(later) : (run: () => void) => run())(() => {
      const list = labelsX(setup,i), skip = Number(val(setup.x,'tickLblSkip')) || Math.max(1,Math.ceil(fontX.size*1.2*list.length/(setup.horizontal ? box.h : box.w)));
      list.forEach((text,n) => {
        if (n%skip) return;
        if (setup.horizontal) { write(text,(inside(setup,i) ? place.value(0) : box.x)-fontX.size*.62-outer(setup.x),place.center(n),fontX,'end'); return; }
        const at = x ? place.across(x.ticks[n]) : place.center(n), above = y.reversed && !far, top = above ? place.value(Math.min(y.max,Math.max(y.min,0)))-fontX.size*.95-outer(setup.x)-3 : (inside(setup,i) ? place.value(0) : box.y+box.h)+fontX.size*.95+outer(setup.x)+(modern ? 1.7 : 0);
        if (rotated) { write(text,at,top,fontX,rotated < 0 ? 'end' : 'start',rotated); return; }
        const lines = x ? [text] : wrapped(text,fontX,place.size*skip*1.04).slice(0,3);
        lines.forEach((part,row) => write(part,at,above ? top-(lines.length-1-row)*fontX.size*1.2 : top+row*fontX.size*1.2,fontX));
      });
      tiers.forEach((tier,level) => {
        const stroke = line(child(setup.x,'spPr'),catAxisLine,1), deep = fontX.size*1.2+(setup.horizontal ? 10.6 : 8.3), near = setup.horizontal ? box.x-(box.x-body.x-(tiers.length-1-level)*deep) : box.y+box.h+(level+1)*deep;
        const bound = (n: number) => setup.horizontal ? place.flipped ? place.start(n) : place.start(n)+place.size : place.start(place.flipped ? n-1 : n);
        for (const part of tier) {
          const middle = (bound(part.from)+bound(part.to))/2;
          if (setup.horizontal) write(part.text,near-2,middle,fontX,'middle',-90); else write(part.text,middle,near+fontX.size*.95+outer(setup.x),fontX);
        }
        // Cada separador baja desde el eje hasta el final de su nivel.
        for (const n of new Set([...tier.map(part => part.from),count])) add('path',{d:setup.horizontal ? 'M'+box.x+' '+bound(n)+'H'+(near-fontX.size*.6-3) : 'M'+bound(n)+' '+(box.y+box.h)+'V'+(near+deep),...stroke});
      });
    });
    if (setup.x && !flag(setup.x,'delete')) {
      const zero = Math.min(y.max,Math.max(y.min,0)), at = place.value(zero);
      add('path',{d:setup.horizontal ? 'M'+at+' '+box.y+'v'+box.h : 'M'+box.x+' '+at+'h'+box.w,...line(child(setup.x,'spPr'),catAxisLine,1)});
      const m = mode(setup.x), size = fontX.size*.32, out = m === 'in' ? 0 : size, all = m === 'cross' ? size*2 : size;
      const between = val(setup.y,'crossBetween','between') !== 'midCat', marks = x ? x.ticks.map(v => x.share(v)) :
        Array.from({length:between ? count+1 : count},(_,n) => n/Math.max(1,between ? count : count-1));
      if (m !== 'none' && marks.length < 400) for (const t of marks) add('path',{d:setup.horizontal ? 'M'+(at-out)+' '+(box.y+box.h*(1-t))+'h'+all : 'M'+(box.x+box.w*t)+' '+(at+out)+'v'+-all,...line(child(setup.x,'spPr'),catAxisLine,1)});
    }
  });

  /* Datos: primero áreas, luego barras y por último líneas y puntos. */
  const order = ['area','bar','line','stock','scatter','bubble'];
  // Con límites fijados a mano, lo que se sale del eje se recorta.
  const beyond = setups.some((setup,i) => { const {y,x} = scales[i]; return setup.own.some(item => item.values.some((v,k) => { const at = stacked.get(item)?.[k]?.[1] ?? v; return at !== undefined && (at > y.max*1.0001+1e-9 || at < y.min-Math.abs(y.min)*1e-4-1e-9) || !!x && (item.xs[k] > x.max || item.xs[k] < x.min); })); });
  if (beyond) {
    const id = 'uvppt-clip-'+Math.random().toString(36).slice(2);
    canvas.append(svg('defs',{},svg('clipPath',{id},svg('rect',{x:box.x,y:box.y,width:Math.max(0,box.w),height:Math.max(0,box.h)}))));
    canvas.append(target = svg('g',{'clip-path':'url(#'+id+')'}));
  }
  const links = (group: Element,place: typeof project[number],own: Series[],base: number) => {
    const spread = (k: number) => own.map(item => item.values[k]).filter((v): v is number => v !== undefined);
    const high = child(group,'hiLowLines'), drop = child(group,'dropLines'), body = child(group,'upDownBars');
    for (let k = 0; k < count; k++) {
      const list = spread(k), x = place.center(k);
      if (!list.length) continue;
      if (high) add('path',{d:'M'+x+' '+place.value(Math.max(...list))+'V'+place.value(Math.min(...list)),...line(child(high,'spPr'),ink,1)});
      if (drop) add('path',{d:'M'+x+' '+place.value(Math.max(...list))+'V'+base,...line(child(drop,'spPr'),ink,1)});
      const a = own[0]?.values[k], b = own.at(-1)?.values[k];
      if (!body || a === undefined || b === undefined) continue;
      const w = place.size/(1+num(child(body,'gapWidth'),'val',150)/100), y0 = place.value(a), y1 = place.value(b), look = child(child(body,b >= a ? 'upBars' : 'downBars'),'spPr'), zone = {x:x-w/2,y:Math.min(y0,y1),w,h:Math.abs(y1-y0)};
      add('rect',{x:zone.x,y:zone.y,width:w,height:zone.h,...line(look,ink,1),fill:rich(look,zone,b >= a ? asCss(themeColor(ctx,'bg1')) : ink)});
    }
  };
  /** Centro de la barra (o del punto) de una serie, perpendicular al eje de valores. */
  const laneCenter = (setup: typeof main,item: Series,i: number,k: number) => {
    const place = project[i];
    if (item.kind !== 'bar') return place.center(k,isScatter(item) ? item : undefined);
    const own = setup.own.filter(one => one.kind === 'bar'), together = own.some(one => stacked.has(one)), overlap = together ? 1 : num(child(item.group,'overlap'),'val')/100, gap = num(child(item.group,'gapWidth'),'val',150)/100;
    const lanes = together ? 1 : own.length, bar = place.size/(lanes-(lanes-1)*overlap+gap), n = own.indexOf(item), lane = together ? 0 : setup.horizontal !== place.flipped ? lanes-1-n : n;
    return place.start(k)+bar*gap/2+lane*bar*(1-overlap)+bar/2;
  };
  for (const kind of order) setups.forEach((setup,i) => {
    const place = project[i], scale = scales[i].y, zero = place.value(Math.min(scale.max,Math.max(scale.min,0)));
    const own = setup.own.filter(item => item.kind === kind);
    if (kind === 'bar') {
      const group = own[0]?.group, together = own.some(item => stacked.has(item));
      const overlap = together ? 1 : num(child(group,'overlap'),'val')/100, gap = num(child(group,'gapWidth'),'val',150)/100;
      const lanes = together ? 1 : own.length, bar = place.size/(lanes-(lanes-1)*overlap+gap);
      own.forEach((item,n) => item.values.forEach((value,k) => {
        if (value === undefined) return;
        const [from,to] = stacked.get(item)?.[k] ?? [undefined,value];
        const a = from === undefined ? zero : place.value(from), b = place.value(to);
        const lane = together ? 0 : setup.horizontal !== place.flipped ? lanes-1-n : n, at = place.start(k)+bar*gap/2+lane*bar*(1-overlap);
        const start = Math.min(a,b), length = Math.abs(b-a), props = child(item.node,'spPr'), own = child(children(item.node,'dPt').find(pt => num(child(pt,'idx'),'val') === k),'spPr');
        const zone: Box = setup.horizontal ? {x:start,y:at,w:length,h:bar} : {x:at,y:start,w:bar,h:length};
        add('rect',{x:zone.x,y:zone.y,width:zone.w,height:zone.h,...inverted(item,k) && (line(child(own,'ln') ? own : props,'none').stroke === 'none') ? {stroke:'#000','stroke-width':1} : line(child(own,'ln') ? own : props,'none'),...cast(props),fill:pointColor(item,k,zone)});
        if (turned(item)) {
          const position = labelPosition(item,together ? 'ctr' : 'outEnd'), sign = (to < 0 ? -1 : 1)*(position === 'inEnd' ? -1 : 1), spot = position === 'ctr' ? (a+b)/2 : position === 'inBase' ? a : b, away: Point | undefined = position === 'ctr' ? undefined : setup.horizontal ? [sign,0] : [0,-sign];
          setup.horizontal ? label(item,k,spot,at+bar/2,'middle',undefined,away) : label(item,k,at+bar/2,spot,'middle',undefined,away);
          return;
        }
        const position = labelPosition(item,together ? 'ctr' : 'outEnd'), size = fontOf(child(child(item.node,'dLbls') ?? child(item.group,'dLbls'),'txPr')).size+(padded(item) ? 6 : 0), sign = to < 0 ? -1 : 1;
        const middle = at+bar/2, along = position === 'outEnd' ? b+(setup.horizontal ? 5*sign : -size*.75*sign) : position === 'inEnd' ? b+(setup.horizontal ? -5*sign : size*.75*sign) : position === 'inBase' ? a+(setup.horizontal ? 5 : -size*.75)*sign : (a+b)/2;
        if (setup.horizontal) label(item,k,along,middle,position === 'outEnd' || position === 'inBase' ? 'start' : position === 'inEnd' ? 'end' : 'middle');
        else label(item,k,middle,along);
      }));
      return;
    }
    if (own.length && (kind === 'line' || kind === 'stock' || kind === 'area')) for (const group of new Set(own.map(item => item.group))) links(group,place,own.filter(item => item.group === group),zero);
    for (const item of own) {
      const props = child(item.node,'spPr');
      const runs: number[][][] = [[]];
      item.values.forEach((value,k) => {
        if (value === undefined) { if (runs.at(-1)!.length) runs.push([]); return; }
        runs.at(-1)!.push([place.center(k,isScatter(item) ? item : undefined),place.value(stacked.get(item)?.[k]?.[1] ?? value),k]);
      });
      const smooth = flag(item.node,'smooth',false) && kind !== 'area';
      const curve = (list: number[][]) => 'M'+list[0][0]+' '+list[0][1]+list.slice(1).map((p,n) => {
        if (!smooth) return 'L'+p[0]+' '+p[1];
        const a = list[Math.max(0,n-1)], b = list[n], d = list[Math.min(list.length-1,n+2)];
        return 'C'+[b[0]+(p[0]-a[0])/6,b[1]+(p[1]-a[1])/6,p[0]-(d[0]-b[0])/6,p[1]-(d[1]-b[1])/6,p[0],p[1]].join(' ');
      }).join('');
      for (const run of runs) {
        if (!run.length) continue;
        if (kind === 'area') {
          const base = [...run].reverse().map(p => [p[0],stacked.has(item) ? place.value(stacked.get(item)![p[2]][0]) : zero]);
          add('path',{d:curve(run)+'L'+base.map(p => p.join(' ')).join('L')+'Z',...line(props,'none'),...cast(props),fill:pointColor(item,-1,{x:run[0][0],y:Math.min(...run.map(p => p[1])),w:run.at(-1)![0]-run[0][0],h:Math.max(...run.map(p => p[1]),...base.map(p => p[1]))-Math.min(...run.map(p => p[1]))})});
          continue;
        }
        const hidden = kind === 'bubble' || kind === 'scatter' && val(item.group,'scatterStyle') === 'marker' || kind === 'stock';
        if (!hidden && run.length > 1) add('path',{d:curve(run),...line(props,asCss(item.color),3),...cast(props),'stroke-linecap':'round'});
        const bubbles = kind === 'bubble' ? points(child(item.node,'bubbleSize')).list.map(Number) : [], biggest = Math.max(1e-9,...bubbles.map(Math.abs).filter(Number.isFinite));
        const size = markerOf(item).r;
        for (const [x,y,k] of run) {
          const r = kind === 'bubble' ? Math.sqrt(Math.abs(bubbles[k] || 0)/biggest)*Math.sqrt(box.w*box.h)*.089*num(child(item.group,'bubbleScale'),'val',100)/100 : size;
          if (kind === 'bubble') add('circle',{cx:x,cy:y,r,...line(props,'none'),fill:pointColor(item,k)}); else drawMarker(item,x,y);
          const font = fontOf(child(child(item.node,'dLbls') ?? child(item.group,'dLbls'),'txPr')), position = labelPosition(item,kind === 'line' || kind === 'scatter' ? 'r' : 'ctr');
          if (position === 'r') label(item,k,x+r+4,y,'start');
          else if (position === 'l') label(item,k,x-r-4,y,'end');
          else if (turned(item) && (position === 't' || position === 'b')) label(item,k,x,position === 't' ? y-r : y+r,'middle',undefined,[0,position === 't' ? -1 : 1]);
          else label(item,k,x,position === 't' ? y-r-font.size*.7-(padded(item) ? 4.5 : 0) : position === 'b' ? y+r+font.size*.7+(padded(item) ? 4.5 : 0) : y);
        }
      }
    }
  });

  later.forEach(run => run());

  /* Tendencias y barras de error, por encima de los datos. */
  setups.forEach((setup,i) => {
    const place = project[i], scale = scales[i].y;
    for (const item of setup.own) {
      const spots = item.values.flatMap((value,k) => value === undefined ? [] : [{k,x:isScatter(item) ? item.xs[k] : k+1,y:value}]);
      for (const node of children(item.node,'trendline')) {
        const kind = val(node,'trendlineType','linear'), own = line(child(node,'spPr'),asCss(item.color),2), stroke = {...own,...own['stroke-dasharray'] ? {} : {'stroke-linecap':'round'}}, sorted = [...spots].sort((a,b) => a.x-b.x);
        const spot = (x: number,y: number): Point => setup.horizontal ? [place.value(y),box.y+box.h*(1-(x-.5)/count)] : [place.across(x),place.value(y)];
        if (kind === 'movingAvg') {
          const period = Math.max(2,num(child(node,'period'),'val',2)), line = spots.slice(period-1).map((p,n) => spot(p.x,spots.slice(n,n+period).reduce((sum,q) => sum+q.y,0)/period));
          if (line.length > 1) add('path',{d:pathOf(line,false),...stroke});
          continue;
        }
        const cross = child(node,'intercept'), fit = fitOf(kind,spots.map(p => p.x),spots.map(p => p.y),num(child(node,'order'),'val',2),cross ? num(cross,'val') : undefined);
        if (!fit) continue;
        const from = sorted[0].x-num(child(node,'backward'),'val'), to = sorted.at(-1)!.x+num(child(node,'forward'),'val'), steps = kind === 'linear' ? 1 : 60;
        const path = Array.from({length:steps+1},(_,n) => from+(to-from)*n/steps).filter(x => Number.isFinite(fit.at(x))).map(x => spot(x,fit.at(x)));
        if (path.length > 1) add('path',{d:pathOf(path,false),...stroke});
        const text = [flag(node,'dispEq') ? equationOf(kind,fit) : '',flag(node,'dispRSqr') && fit.r2 !== undefined ? r2Text(fit.r2) : ''].filter(Boolean);
        if (!text.length || !path.length) continue;
        const note = child(node,'trendlineLbl'), f = fontOf(child(note,'tx'),child(note,'txPr')), moved = child(child(note,'layout'),'manualLayout'), wide = Math.max(...text.map(part => widthOf(part,f)));
        const x = path.at(-1)![0]-wide/2-f.size*.9+num(child(moved,'x'),'val')*width, y = Math.max(box.y+f.size*text.length*.6,path.at(-1)![1])+num(child(moved,'y'),'val')*height;
        text.forEach((part,n) => write(part,x,y+(n-(text.length-1)/2)*f.size*1.2,f));
      }
      for (const error of errors.get(item)!) for (const p of spots) {
        const [up,down] = error.spans[p.k], stroke = line(child(error.node,'spPr'),ink,1), cap = flag(error.node,'noEndCap') ? 0 : 4;
        const base = error.alongX ? p.x : error.center ?? stacked.get(item)?.[p.k]?.[1] ?? p.y;
        const pin = error.alongX ? place.value(p.y) : laneCenter(setup,item,i,p.k);
        const ends = [base+up,base-down].map(v => error.alongX ? place.across(v) : place.value(Math.max(scale.min,v)));
        const flat = error.alongX || setup.horizontal;
        add('path',{d:(flat ? 'M'+ends[1]+' '+pin+'H'+ends[0] : 'M'+pin+' '+ends[1]+'V'+ends[0])+(cap ? ends.map((end,n) => (n ? down : up) ? flat ? 'M'+end+' '+(pin-cap)+'v'+cap*2 : 'M'+(pin-cap)+' '+end+'h'+cap*2 : '').join('') : ''),...stroke});
      }
    }
  });

  if (table) {
    const stroke = line(child(table,'spPr'),ink,1), left = box.x-tableSide, top = box.y+box.h, bottom = top+tableRow*(series.length+1), format = (item: Series,v?: number) => v === undefined ? '' : formatNumber(v,item.format);
    const outline = flag(table,'showOutline'), across = flag(table,'showHorzBorder'), down = flag(table,'showVertBorder'), step = box.w/count;
    for (let row = 1; row <= series.length+1; row++) if (row > series.length ? outline : across) add('path',{d:'M'+left+' '+(top+tableRow*row)+'H'+(box.x+box.w),...stroke});
    for (let n = 0; n <= count; n++) if (n === 0 || n === count ? outline || down : down) add('path',{d:'M'+(box.x+step*n)+' '+top+'V'+bottom,...stroke});
    if (outline) add('path',{d:'M'+left+' '+(top+tableRow)+'V'+bottom,...stroke});
    const flipped = project[0].flipped, column = (n: number) => box.x+step*((flipped ? count-1-n : n)+.5);
    names.forEach((text,n) => write(text,column(n),top+tableRow/2,tableFont));
    series.forEach((item,row) => {
      const y = top+tableRow*(row+1.5), key = tableFont.size*.55;
      if (flag(table,'showKeys')) {
        const lined = ['line','scatter'].includes(item.kind);
        add('rect',{...line(child(item.node,'spPr'),'none'),x:left+3,y:y-(lined ? 1.5 : key/2),width:tableKey === 28 ? 27 : key,height:lined ? 3 : key,rx:lined ? 1.5 : 0,fill:lined ? strokeColor(item) : pointColor(item,-1)});
      }
      write(item.name,left+(flag(table,'showKeys') ? tableKey+tableFont.size*.4 : tableFont.size*.3),y,tableFont,'start');
      // Lo que no cabe en la casilla se corta, letra a letra.
      const fits = (text: string) => { while (text.length > 1 && widthOf(text,tableFont) > step-1) text = text.slice(0,-1); return text.trimEnd(); };
      item.values.forEach((v,n) => write(fits(format(item,v)),column(n),y,tableFont));
    });
  }
  return wrap;
}
