import type { Presentation, Slide } from './pptx-parser';
import { shapeTree } from './pptx-parser';
import { attr, child, children, descendants, emu, num, relId, relationships, relPath } from './xml';
import { bindParagraph, bindRun } from './rich-text';

type RGBA = [number, number, number, number];
type Layer = { path: string; doc: Document; tree?: Element };
type Context = { deck: Presentation; slide: Slide; layers: Layer[]; theme?: Element; map: Map<string, string>; options?: RenderOptions };
export interface RenderOptions {
  imageUrls?: Map<string, string>;
  onText?: (body: Element, dom: HTMLElement, shape: Element, redraw: () => HTMLElement) => void;
  onShape?: (shape: Element, dom: HTMLElement) => void;
}
const defaults: Record<string, string> = {
  dk1:'000000', lt1:'FFFFFF', dk2:'44546A', lt2:'E7E6E6', accent1:'4472C4', accent2:'ED7D31',
  accent3:'A5A5A5', accent4:'FFC000', accent5:'5B9BD5', accent6:'70AD47', hlink:'0563C1', folHlink:'954F72',
};
const colorTags = ['srgbClr','sysClr','schemeClr','scrgbClr','prstClr','hslClr'];
const firstColor = (node?: Element) => children(node).find(item => colorTags.includes(item.localName));
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const on = (value: string) => value === '1' || value === 'true';
const px = (node: Element | undefined, key: string, fallback = 0) => emu(num(node, key, fallback));

export function html<K extends keyof HTMLElementTagNameMap>(tag: K, name?: string) {
  const node = document.createElement(tag);
  if (name) node.className = 'uvppt-' + name;
  return node;
}
function svg(tag: string, values: Record<string, string | number>) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, val] of Object.entries(values)) node.setAttribute(key, String(val));
  return node;
}
function hex(value: string): RGBA {
  if (!/^[\da-f]{6}$/i.test(value)) return [0,0,0,1];
  return [0,2,4].map(i => parseInt(value.slice(i,i+2),16)).concat(1) as RGBA;
}
function hsl([red,green,blue,a]: RGBA): RGBA {
  const r = red/255, g = green/255, b = blue/255;
  const max = Math.max(r,g,b), min = Math.min(r,g,b), d = max-min, l = (max+min)/2;
  const h = !d ? 0 : (max === r ? (g-b)/d+(g<b?6:0) : max === g ? (b-r)/d+2 : (r-g)/d+4)/6;
  return [h,d ? d/(1-Math.abs(2*l-1)) : 0,l,a];
}
function rgb([h,s,l,a]: RGBA): RGBA {
  const channel = (n: number) => {
    const k = (n+h*12)%12;
    return (l-s*Math.min(l,1-l)*Math.max(-1,Math.min(k-3,9-k,1)))*255;
  };
  return [channel(0),channel(8),channel(4),a];
}
function themeColor(ctx: Context, key: string, depth = 0): RGBA {
  key = ctx.map.get(key) ?? key;
  const entry = firstColor(child(child(ctx.theme, 'clrScheme'), key));
  return entry && depth < 6 ? color(ctx, entry, undefined, depth+1) : hex(defaults[key] ?? '');
}
function color(ctx: Context, el: Element, ph?: RGBA, depth = 0): RGBA {
  const val = attr(el,'val');
  let result = hex(attr(el,'lastClr',val));
  switch (el.localName) {
    case 'schemeClr': result = val === 'phClr' ? ph ?? result : themeColor(ctx,val,depth); break;
    case 'scrgbClr':
      result = ['r','g','b'].map(key => {
        const c = clamp(num(el,key)/100000);
        return (c <= .0031308 ? c*12.92 : 1.055*c**(1/2.4)-.055)*255;
      }).concat(1) as RGBA;
      break;
    case 'hslClr': result = rgb([num(el,'hue')/21600000,num(el,'sat')/100000,num(el,'lum')/100000,1]); break;
    case 'prstClr': {
      const probe = document.createElement('canvas').getContext('2d');
      if (probe) probe.fillStyle = val.replace(/^dk/,'dark').replace(/^lt/,'light').replace(/^med/,'medium');
      result = hex(typeof probe?.fillStyle === 'string' ? probe.fillStyle.slice(1) : '');
      break;
    }
  }
  result = [...result];
  for (const transform of children(el)) {
    const amount = num(transform,'val')/100000;
    switch (transform.localName) {
      case 'lumMod':
      case 'lumOff': {
        const channels = hsl(result);
        channels[2] = clamp(transform.localName === 'lumMod' ? channels[2]*amount : channels[2]+amount);
        result = rgb(channels);
        break;
      }
      case 'tint':
      case 'shade':
        for (const i of [0,1,2]) result[i] = result[i]*amount+(transform.localName === 'tint' ? 255*(1-amount) : 0);
        break;
      case 'alpha': result[3] = clamp(amount); break;
      case 'alphaMod': result[3] = clamp(result[3]*amount); break;
      case 'alphaOff': result[3] = clamp(result[3]+amount); break;
    }
  }
  return result;
}
const asCss = (rgba: RGBA) => 'rgba('+rgba.slice(0,3).map(v => Math.round(clamp(v/255)*255)).concat(rgba[3]).join(',')+')';
function paint(ctx: Context, node?: Element, ph?: RGBA) {
  const entry = firstColor(node);
  return entry ? asCss(color(ctx,entry,ph)) : undefined;
}
function imageUrl(ctx: Context, layer: Layer, fill?: Element) {
  const blip = child(fill,'blip');
  const ids = [relId(descendants(blip,'svgBlip')[0],'embed'),relId(blip,'embed')];
  const doc = layer.path === ctx.slide.path ? ctx.slide.rels : ctx.deck.parts.get(relPath(layer.path));
  const links = doc ? relationships(doc,layer.path) : [];
  for (const id of ids) {
    if (!id) continue;
    const path = links.find(rel => rel.id === id && rel.type === 'image')?.target;
    const url = path && (ctx.options?.imageUrls?.get(path) ?? ctx.deck.images.get(path)?.url);
    if (url) return url;
  }
}
function fillOf(node?: Element) {
  return children(node).find(item => ['noFill','solidFill','gradFill','blipFill'].includes(item.localName));
}
function gradient(ctx: Context, node: Element, ph?: RGBA) {
  return children(child(node,'gsLst'),'gs').flatMap(stop => {
    const value = paint(ctx,stop,ph);
    return value ? [{ value, position:clamp(num(stop,'pos')/100000) }] : [];
  }).sort((a,b) => a.position-b.position);
}
const angle = (fill?: Element) => num(child(fill,'lin'),'ang')/60000;
function cssFill(ctx: Context, layer: Layer, fill?: Element, ph?: RGBA) {
  switch (fill?.localName) {
    case 'noFill': return 'transparent';
    case 'solidFill': return paint(ctx,fill,ph);
    case 'blipFill': {
      const url = imageUrl(ctx,layer,fill);
      return url ? 'center / 100% 100% no-repeat url("'+url+'")' : undefined;
    }
    case 'gradFill': {
      const stops = gradient(ctx,fill,ph);
      return stops.length < 2 ? stops[0]?.value : 'linear-gradient('+(90+angle(fill))+'deg,'+
        stops.map(stop => stop.value+' '+stop.position*100+'%').join(',')+')';
    }
  }
}
function reference(ctx: Context, node?: Element) {
  const i = num(node,'idx');
  const format = child(ctx.theme,'fmtScheme');
  const fill = children(child(format,i >= 1001 ? 'bgFillStyleLst' : 'fillStyleLst'))[i >= 1001 ? i-1001 : i-1];
  const entry = firstColor(node);
  return { fill, ph:entry && color(ctx,entry), fallback:paint(ctx,node) };
}
export function placeholder(shape: Element) {
  return child(child(children(shape).find(item => item.localName.startsWith('nv')),'nvPr'),'ph');
}
function inherited(ctx: Context, node: Element, layer: Layer) {
  const chain = [node];
  for (const parent of ctx.layers.slice(ctx.layers.indexOf(layer)+1)) {
    const ph = placeholder(chain[chain.length-1]);
    if (!ph) break;
    const type = attr(ph,'type','obj'), idx = attr(ph,'idx','0');
    const candidates = children(parent.tree).filter(item => placeholder(item));
    const typeOf = (item: Element) => attr(placeholder(item),'type','obj');
    const family = (key: string) => ({ ctrTitle:'title',subTitle:'body',obj:'body',pic:'body',tbl:'body',chart:'body' })[key] ?? key;
    const match = parent.path === ctx.slide.master ?
      candidates.find(item => typeOf(item) === type) ?? candidates.find(item => family(typeOf(item)) === family(type)) :
      candidates.find(item => attr(placeholder(item),'idx','0') === idx && typeOf(item) === type) ??
      candidates.find(item => attr(placeholder(item),'idx','0') === idx) ?? candidates.find(item => typeOf(item) === type);
    if (match) chain.push(match);
  }
  return chain;
}
export const transformOf = (node: Element) => child(child(node,'spPr') ?? child(node,'grpSpPr'),'xfrm') ?? child(node,'xfrm');
export function positionOf(node: Element, dom: HTMLElement) {
  const offset = child(transformOf(node),'off');
  return { x:offset ? num(offset,'x') : Math.round(parseFloat(dom.style.left)*9525),
    y:offset ? num(offset,'y') : Math.round(parseFloat(dom.style.top)*9525) };
}

function pathFor(key: string, w: number, h: number, preset?: Element): string {
  const adjust = (name: string, fallback: number, max = 1) => {
    const formula = attr(children(child(preset,'avLst')).find(item => attr(item,'name') === name),'fmla').match(/^val (-?\d+)$/);
    return formula ? Math.min(max,Math.max(0,Number(formula[1])/100000)) : fallback;
  };
  const path = (points: number[][]) => 'M'+points.map(([x,y]) => x*w+' '+y*h).join('L')+'Z';
  if (/^(left|right|up|down)Arrow$/.test(key)) {
    const axis = /^(up|down)/.test(key) ? h : w;
    const d = Math.min(.95,Math.min(w,h)/(axis||1)*adjust('adj2',.5,5));
    const s = adjust('adj1',.5)/2;
    const points = [[0,.5-s],[1-d,.5-s],[1-d,0],[1,.5],[1-d,1],[1-d,.5+s],[0,.5+s]];
    return path(points.map(([x,y]) => key === 'leftArrow' ? [1-x,y] : key === 'downArrow' ? [y,x] : key === 'upArrow' ? [y,1-x] : [x,y]));
  }
  if (key === 'line' || key === 'straightConnector1') return 'M0 0L'+w+' '+h;
  if (key === 'ellipse' && w > 0 && h > 0) return 'M0 '+h/2+'a'+w/2+' '+h/2+' 0 1 0 '+w+' 0a'+w/2+' '+h/2+' 0 1 0 -'+w+' 0Z';
  if (key === 'roundRect') {
    const r = Math.min(w,h)*adjust('adj',1/6,.5);
    return 'M'+r+' 0H'+(w-r)+'Q'+w+' 0 '+w+' '+r+'V'+(h-r)+'Q'+w+' '+h+' '+(w-r)+' '+h+
      'H'+r+'Q0 '+h+' 0 '+(h-r)+'V'+r+'Q0 0 '+r+' 0Z';
  }
  const points: Record<string, number[][]> = {
    triangle:[[adjust('adj',.5),0],[1,1],[0,1]], rtTriangle:[[0,0],[1,1],[0,1]], diamond:[[.5,0],[1,.5],[.5,1],[0,.5]],
    parallelogram:[[.25,0],[1,0],[.75,1],[0,1]], trapezoid:[[.25,0],[.75,0],[1,1],[0,1]],
    hexagon:[[.25,0],[.75,0],[1,.5],[.75,1],[.25,1],[0,.5]],
    octagon:[[.3,0],[.7,0],[1,.3],[1,.7],[.7,1],[.3,1],[0,.7],[0,.3]],
    chevron:[[0,0],[.65,0],[1,.5],[.65,1],[0,1],[.35,.5]],
  };
  if (Object.hasOwn(points,key)) return path(points[key]);
  const polygon: Record<string,number> = { pentagon:5,heptagon:7,decagon:10,dodecagon:12 };
  const star = key.match(/^star(\d{1,2})$/);
  const corners = (star ? Number(star[1])*2 : Object.hasOwn(polygon,key) ? polygon[key] : 0);
  if (corners > 2) return path(Array.from({ length:corners },(_,i) => {
    const r = star && i%2 ? .22 : .5;
    const a = i/corners*2*Math.PI-Math.PI/2;
    return [.5+r*Math.cos(a),.5+r*Math.sin(a)];
  }));
  return path([[0,0],[1,0],[1,1],[0,1]]);
}

function freeformPath(node: Element, w: number, h: number) {
  const sx = w / (num(node,'w') || w*9525 || 1);
  const sy = h / (num(node,'h') || h*9525 || 1);
  const commands: Record<string,string> = {moveTo:'M',lnTo:'L',quadBezTo:'Q',cubicBezTo:'C',close:'Z'};
  const parts: string[] = [];
  for (const item of children(node)) {
    const cmd = item.localName;
    if (!Object.hasOwn(commands,cmd)) return undefined;
    const points = children(item,'pt');
    const expected = cmd === 'close' ? 0 : cmd === 'quadBezTo' ? 2 : cmd === 'cubicBezTo' ? 3 : 1;
    if (points.length !== expected || points.some(pt => !/^-?\d+$/.test(attr(pt,'x')) || !/^-?\d+$/.test(attr(pt,'y')))) return undefined;
    parts.push(commands[cmd]+points.map(pt => num(pt,'x')*sx+' '+num(pt,'y')*sy).join(' '));
  }
  return parts.join(' ');
}

let gradientId = 0;
function drawing(ctx: Context, chain: Element[], w: number, h: number) {
  const props = chain.map(node => child(node,'spPr'));
  const style = chain.map(node => child(node,'style')).find(Boolean);
  const preset = props.map(p => child(p,'prstGeom')).find(Boolean);
  const custom = props.map(p => child(p,'custGeom')).find(Boolean);
  const key = attr(preset,'prst',chain[0].localName === 'cxnSp' ? 'line' : 'rect');
  const ref = reference(ctx,child(style,'fillRef'));
  const fill = props.map(fillOf).find(Boolean) ?? ref.fill;
  const outline = props.map(p => child(p,'ln')).find(Boolean);
  const lineRef = child(style,'lnRef'), lineEntry = firstColor(lineRef);
  const lineModel = children(child(child(ctx.theme,'fmtScheme'),'lnStyleLst'),'ln')[num(lineRef,'idx')-1];
  const strokeFill = fillOf(outline) ?? fillOf(lineModel);
  const stroke = strokeFill?.localName === 'noFill' ? 'none' :
    paint(ctx,strokeFill,lineEntry && color(ctx,lineEntry)) ?? paint(ctx,lineRef) ?? (key === 'line' ? '#000' : 'none');
  const node = svg('svg',{ class:'uvppt-drawing', width:Math.max(w,1),height:Math.max(h,1),'aria-hidden':'true' });
  let value = fill?.localName === 'noFill' ? 'none' : paint(ctx,fill,ref.ph) ?? ref.fallback ?? 'none';
  if (fill?.localName === 'gradFill') {
    const id = 'uvppt-gradient-'+ ++gradientId;
    const radians = angle(fill)*Math.PI/180, dx = Math.cos(radians), dy = Math.sin(radians);
    const length = (Math.abs(dx)*w+Math.abs(dy)*h)/2;
    const def = svg('linearGradient',{id,gradientUnits:'userSpaceOnUse',x1:w/2-dx*length,y1:h/2-dy*length,x2:w/2+dx*length,y2:h/2+dy*length});
    for (const stop of gradient(ctx,fill,ref.ph)) def.append(svg('stop',{offset:stop.position,'stop-color':stop.value}));
    if (def.children.length) { node.append(def); value = 'url(#'+id+')'; }
  }
  const width = Math.max(0,px(outline ?? lineModel,'w',9525));
  const dash: Record<string,number[]> = { dash:[4,3],dot:[1,3],sysDot:[1,2],sysDash:[3,2],lgDash:[8,3],dashDot:[4,3,1,3] };
  const pattern = attr(child(outline ?? lineModel,'prstDash'),'val');
  const paths = children(child(custom,'pathLst'),'path').flatMap(item => {
    const d = freeformPath(item,w,h);
    return d ? [{d,fill:attr(item,'fill') === 'none' ? 'none' : value,stroke:['false','0'].includes(attr(item,'stroke')) ? 'none' : stroke}] : [];
  });
  if (!paths.length) paths.push({d:pathFor(key,w,h,preset),fill:key === 'line' ? 'none' : value,stroke});
  for (const attributes of paths) {
    const path = svg('path',{...attributes,'stroke-width':width});
    if (Object.hasOwn(dash,pattern)) path.setAttribute('stroke-dasharray',dash[pattern].map(n => n*width).join(' '));
    node.append(path);
  }
  return node;
}

function font(ctx: Context, dom: HTMLElement, props: (Element | undefined)[], fallback: string, fallbackColor: string) {
  const get = (name: string) => props.map(item => attr(item,name)).find(Boolean);
  const face = props.map(item => attr(child(item,'latin'),'typeface')).find(Boolean) ?? fallback;
  const family = face.startsWith('+') ? attr(child(child(child(ctx.theme,'fontScheme'),face.startsWith('+mj')?'majorFont':'minorFont'),'latin'),'typeface') : face;
  dom.style.fontFamily = (family ? '"'+family.replace(/["\\\r\n]/g,'')+'", ' : '')+'Arial, "Liberation Sans", "DejaVu Sans", sans-serif';
  dom.style.fontSize = ((Number(get('sz')) || 1800)/100)+'pt';
  if (get('b')) dom.style.fontWeight = on(get('b')!) ? 'bold' : 'normal';
  if (get('i')) dom.style.fontStyle = on(get('i')!) ? 'italic' : 'normal';
  const decoration = [get('u') && get('u') !== 'none' ? 'underline' : '', ['sngStrike','dblStrike'].includes(get('strike') ?? '') ? 'line-through' : ''].filter(Boolean).join(' ');
  if (decoration) dom.style.textDecorationLine = decoration;
  dom.style.color = props.map(item => paint(ctx,child(item,'solidFill'))).find(Boolean) ?? fallbackColor;
}

function numberBullet(value: number, type: string) {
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
  return type.endsWith('ParenBoth') ? '('+label+')' : type.endsWith('ParenR') ? label+')' : type.endsWith('Plain') ? label : label+'.';
}

function renderText(ctx: Context, body: Element, chain: Element[], shape: Element, edit: boolean, cell?: Element, cellText?: Element) {
  const dom = html('div','textbox');
  const bodies = chain.slice(1).map(item => child(item,'txBody'));
  const bodyProps = [body,...bodies].map(item => child(item,'bodyPr'));
  const getBody = (key: string, fallback: string) => bodyProps.map(item => attr(item,key)).find(Boolean) ?? fallback;
  const anchor = cell ? attr(cell,'anchor','ctr') : getBody('anchor','t');
  dom.style.justifyContent = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
  const sides = cell ? ['marT','marR','marB','marL'] : ['tIns','rIns','bIns','lIns'];
  dom.style.padding = sides.map((key,i) => {
    const fallback = i%2 ? 91440 : 45720;
    return (cell ? px(cell,key,fallback) : emu(Number(getBody(key,String(fallback)))||0))+'px';
  }).join(' ');
  if (getBody('wrap','') === 'none') dom.style.whiteSpace = 'pre';
  if (['vert','vert270'].includes(getBody('vert',''))) {
    dom.style.writingMode = 'vertical-rl';
    if (getBody('vert','') === 'vert270') dom.style.rotate = '180deg';
  }
  const type = attr(placeholder(chain[chain.length-1] ?? shape),'type');
  const master = child(ctx.deck.parts.get(ctx.slide.master ?? '')?.documentElement,'txStyles');
  const masterStyle = child(master,/title/i.test(type) ? 'titleStyle' : type && !['dt','ftr','hdr','sldNum'].includes(type) ? 'bodyStyle' : 'otherStyle');
  const defaultStyle = child(ctx.deck.doc.documentElement,'defaultTextStyle');
  const ref = chain.map(item => child(child(item,'style'),'fontRef')).find(Boolean);
  const fontFallback = attr(ref,'idx') === 'major' ? '+mj-lt' : '+mn-lt';
  const fontColor = paint(ctx,cellText) ?? paint(ctx,ref) ?? asCss(themeColor(ctx,'tx1'));
  const counters = new Map<number,number>();
  for (const [i,para] of children(body,'p').entries()) {
    const p = html('p','paragraph');
    bindParagraph(p,para);
    const props = child(para,'pPr');
    const level = Math.max(0,Math.min(8,num(props,'lvl')));
    const key = 'lvl'+(level+1)+'pPr';
    const sources = [props,child(child(body,'lstStyle'),key),...bodies.flatMap(item => [
      child(child(item,'lstStyle'),key),child(children(item,'p')[i] ?? child(item,'p'),'pPr'),
    ]),child(masterStyle,key),child(defaultStyle,key),child(defaultStyle,'defPPr')];
    const get = (name: string) => sources.map(item => attr(item,name)).find(Boolean);
    const aligns: Record<string,string> = { ctr:'center',r:'right',just:'justify',justLow:'justify',dist:'justify' };
    const align = get('algn') ?? '';
    p.style.textAlign = Object.hasOwn(aligns,align) ? aligns[align] : 'left';
    const runDefaults = [...sources.map(item => child(item,'defRPr')),child(para,'endParaRPr'),cellText];
    font(ctx,p,runDefaults,fontFallback,fontColor);
    p.style.paddingInlineStart = emu(Number(get('marL'))||0)+'px';
    p.style.paddingInlineEnd = emu(Number(get('marR'))||0)+'px';
    p.style.textIndent = emu(Number(get('indent'))||0)+'px';
    for (const [name,property] of [['lnSpc','lineHeight'],['spcBef','marginTop'],['spcAft','marginBottom']] as const) {
      const node = sources.map(item => child(item,name)).find(Boolean);
      const points = child(node,'spcPts'), percent = child(node,'spcPct');
      if (points) p.style[property] = num(points,'val')/100+'pt';
      else if (percent) p.style[property] = num(percent,'val')/1000+'%';
    }
    const bullet = sources.map(item => children(item).find(x => ['buChar','buAutoNum','buNone'].includes(x.localName))).find(Boolean);
    for (const prior of counters.keys()) if (prior > level) counters.delete(prior);
    if (bullet && bullet.localName !== 'buNone') {
      const marker = html('span','bullet');
      marker.contentEditable = 'false';
      marker.dataset.uvpptBullet = bullet.localName === 'buAutoNum' ? 'number' : 'char';
      const size = sources.map(item => child(item,'buSzPct')).find(Boolean);
      if (size) marker.style.fontSize = num(size,'val')/1000+'%';
      const face = sources.map(item => attr(child(item,'buFont'),'typeface')).find(Boolean);
      if (face) marker.style.fontFamily = '"'+face.replace(/["\\]/g,'')+'"';
      marker.style.color = sources.map(item => paint(ctx,child(item,'buClr'))).find(Boolean) ?? '';
      if (bullet.localName === 'buChar') {
        marker.textContent = attr(bullet,'char','•')+' ';
        counters.delete(level);
      } else {
        const value = (counters.get(level) ?? num(bullet,'startAt',1)-1)+1;
        counters.set(level,value);
        marker.textContent = numberBullet(value,attr(bullet,'type','arabicPeriod'))+' ';
      }
      p.append(marker);
    } else counters.delete(level);
    for (const run of children(para)) {
      if (run.localName === 'br') {
        const lineBreak = html('br');
        bindRun(lineBreak,run);
        p.append(lineBreak);
        continue;
      }
      const text = child(run,'t')?.textContent;
      if (text == null) continue;
      const span = html('span');
      bindRun(span,run);
      font(ctx,span,[child(run,'rPr'),...runDefaults],fontFallback,fontColor);
      span.textContent = text;
      p.append(span);
    }
    if (!Array.from(p.children).some(node => !node.classList.contains('uvppt-bullet') && !!node.textContent) ||
        p.lastElementChild?.localName === 'br') {
      const empty = html('br');
      empty.dataset.uvpptEmpty = '';
      p.append(empty);
    }
    dom.append(p);
  }
  if (edit) ctx.options?.onText?.(body,dom,shape,() => renderText(ctx,body,chain,shape,false,cell,cellText));
  return dom;
}

function tableGrid(ctx: Context, layer: Layer, shape: Element, table: Element, edit: boolean) {
  const grid = html('div','table');
  grid.setAttribute('role','table');
  const cols = children(child(table,'tblGrid'),'gridCol');
  const rows = children(table,'tr');
  const tableProps = child(table,'tblPr');
  const stylePath = relationships(ctx.deck.rels,ctx.deck.main).find(rel => rel.type === 'tableStyles')?.target;
  const styles = ctx.deck.parts.get(stylePath ?? '')?.documentElement;
  const styleId = child(tableProps,'tableStyleId')?.textContent?.trim() || attr(styles,'def');
  const style = children(styles,'tblStyle').find(item => attr(item,'styleId') === styleId);
  grid.style.gridTemplateColumns = cols.map(col => 'minmax(0,'+Math.max(.001,px(col,'w'))+'fr)').join(' ');
  grid.style.gridTemplateRows = rows.map(row => 'minmax(0,'+Math.max(.001,px(row,'h'))+'fr)').join(' ');
  for (const [y,row] of rows.entries()) {
    let x = 0;
    const cells = children(row,'tc');
    const domRow = html('div','table-row');
    domRow.setAttribute('role','row');
    for (const [i,cell] of cells.entries()) {
      if (on(attr(cell,'hMerge')) || on(attr(cell,'vMerge'))) { x++; continue; }
      const colspan = Math.max(1,num(cell,'gridSpan',1)), rowspan = Math.max(1,num(cell,'rowSpan',1));
      const box = html('div','cell');
      box.setAttribute('role','cell');
      box.style.gridArea = (y+1)+' / '+(x+1)+' / span '+rowspan+' / span '+colspan;
      x += colspan-cells.slice(i+1,i+colspan).filter(item => on(attr(item,'hMerge'))).length;
      const props = child(cell,'tcPr');
      const activeStyles = [
        ['wholeTbl',true],
        [y % 2 ? 'band2H' : 'band1H',on(attr(tableProps,'bandRow'))],
        [(x-colspan) % 2 ? 'band2V' : 'band1V',on(attr(tableProps,'bandCol'))],
        ['firstCol',i === 0 && on(attr(tableProps,'firstCol'))],
        ['lastCol',i === cells.length-1 && on(attr(tableProps,'lastCol'))],
        ['firstRow',y === 0 && on(attr(tableProps,'firstRow'))],
        ['lastRow',y === rows.length-1 && on(attr(tableProps,'lastRow'))],
      ] as const;
      const applied = activeStyles.flatMap(([key,use]) => {
        const part = use && child(style,key);
        return part ? [part] : [];
      }).reverse();
      const cellStyles = applied.map(part => child(part,'tcStyle'));
      const styleFill = cellStyles.map(part => fillOf(child(part,'fill'))).find(Boolean);
      const cellRef = reference(ctx,cellStyles.map(part => child(part,'fillRef')).find(Boolean));
      box.style.background = cssFill(ctx,layer,fillOf(props) ?? styleFill ?? cellRef.fill,cellRef.ph) ?? cellRef.fallback ?? 'transparent';
      for (const [side,tag] of [['top','lnT'],['right','lnR'],['bottom','lnB'],['left','lnL']]) {
        const line = child(props,tag) ?? cellStyles.map(part => child(child(child(part,'tcBdr'),side),'ln')).find(Boolean);
        const fill = fillOf(line);
        if (line && fill?.localName !== 'noFill') box.style.setProperty('border-'+side,px(line,'w',9525)+'px solid '+(paint(ctx,fill) ?? '#000'));
      }
      const body = child(cell,'txBody');
      if (body) box.append(renderText(ctx,body,[],shape,edit,props ?? cell,applied.map(part => child(part,'tcTxStyle')).find(Boolean)));
      domRow.append(box);
    }
    grid.append(domRow);
  }
  return grid;
}

function renderNode(ctx: Context, layer: Layer, node: Element, edit: boolean): HTMLElement | undefined {
  const tag = node.localName;
  if (!['sp','cxnSp','pic','graphicFrame','grpSp'].includes(tag)) return undefined;
  const chain = inherited(ctx,node,layer);
  const transforms = chain.map(transformOf).filter(Boolean);
  const transform = transforms[0];
  const off = transforms.map(item => child(item,'off')).find(Boolean);
  const ext = transforms.map(item => child(item,'ext')).find(Boolean);
  const w = Math.max(0,px(ext,'cx')), h = Math.max(0,px(ext,'cy'));
  const dom = html('div','shape');
  Object.assign(dom.style,{ left:px(off,'x')+'px',top:px(off,'y')+'px',width:w+'px',height:h+'px',
    transform:'rotate('+num(transform,'rot')/60000+'deg) scale('+(on(attr(transform,'flipH'))?-1:1)+','+(on(attr(transform,'flipV'))?-1:1)+')' });
  if (tag === 'grpSp') {
    const off = child(transform,'chOff'), ext = child(transform,'chExt');
    const inner = html('div','group');
    inner.style.transform = 'scale('+w/(px(ext,'cx')||w||1)+','+h/(px(ext,'cy')||h||1)+') translate('+-px(off,'x')+'px,'+-px(off,'y')+'px)';
    for (const item of children(node)) {
      const content = renderNode(ctx,layer,item,edit);
      if (content) inner.append(content);
    }
    dom.append(inner);
  } else if (tag === 'pic') {
    const fill = child(node,'blipFill'), url = imageUrl(ctx,layer,fill);
    if (url) {
      const frame = html('div','image'), image = html('img');
      image.src = url;
      image.alt = attr(descendants(node,'cNvPr')[0],'descr');
      image.draggable = false;
      const crop = child(fill,'srcRect');
      const l = num(crop,'l')/100000, r = num(crop,'r')/100000, t = num(crop,'t')/100000, b = num(crop,'b')/100000;
      const cw = Math.max(.0001,1-l-r), ch = Math.max(.0001,1-t-b);
      Object.assign(image.style,{ width:100/cw+'%',height:100/ch+'%',left:-100*l/cw+'%',top:-100*t/ch+'%' });
      frame.append(image);
      dom.append(frame);
    }
  } else if (tag === 'graphicFrame') {
    const table = descendants(node,'tbl')[0];
    if (table) dom.append(tableGrid(ctx,layer,node,table,edit));
  } else {
    dom.append(drawing(ctx,chain,w,h));
    const body = child(node,'txBody');
    if (body) dom.append(renderText(ctx,body,chain,node,edit));
  }
  if (edit && tag !== 'grpSp') ctx.options?.onShape?.(node,dom);
  return dom;
}

export function renderSlide(deck: Presentation, slide: Slide, options?: RenderOptions) {
  const layer: Layer = { path:slide.path,doc:slide.doc,tree:shapeTree(slide.doc) };
  const layers = [layer,...[slide.layout,slide.master].flatMap(path => {
    const doc = path && deck.parts.get(path);
    return path && doc ? [{path,doc,tree:shapeTree(doc)}] : [];
  })];
  const theme = child(deck.parts.get(slide.theme ?? '')?.documentElement,'themeElements');
  const map = new Map(Object.entries({ bg1:'lt1',tx1:'dk1',bg2:'lt2',tx2:'dk2' }));
  const master = layers.find(item => item.path === slide.master);
  const layout = layers.find(item => item.path === slide.layout);
  const mapping = child(master?.doc.documentElement,'clrMap');
  const apply = (node?: Element) => {
    for (const item of Array.from(node?.attributes ?? [])) map.set(item.localName,item.value);
  };
  apply(mapping);
  for (const item of [layout,layer]) {
    const override = child(item?.doc.documentElement,'clrMapOvr');
    if (child(override,'masterClrMapping')) apply(mapping);
    else apply(child(override,'overrideClrMapping'));
  }
  const ctx: Context = { deck,slide,layers,theme,map,options };
  const page = html('div','canvas');
  Object.assign(page.style,{width:deck.width+'px',height:deck.height+'px'});
  for (const item of layers) {
    const bg = child(child(item.doc.documentElement,'cSld'),'bg');
    if (!bg) continue;
    const ref = reference(ctx,child(bg,'bgRef'));
    const value = cssFill(ctx,item,fillOf(child(bg,'bgPr')) ?? ref.fill,ref.ph) ?? ref.fallback;
    if (value) { page.style.background = value; break; }
  }
  const showMaster = [layer,layout].every(item => !['0','false'].includes(attr(item?.doc.documentElement,'showMasterSp')));
  for (const item of [...layers].reverse()) {
    if (item === master && !showMaster) continue;
    for (const node of children(item.tree)) {
      if (item !== layer && placeholder(node)) continue;
      const rendered = renderNode(ctx,item,node,item === layer);
      if (rendered) page.append(rendered);
    }
  }
  return page;
}
