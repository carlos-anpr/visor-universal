import { asCss, color, mix, themeColor } from './color';
import { formatNumber, scaleOf, type ChartStyle } from './chart';
import { fontStack } from './text-layout';
import { fillOf, html, paint, svg, type Context } from './slide-renderer';
import { attr, child, children, descendants, emu, num } from './xml';

/*
 * Gráficos de Office 2016 (`cx:chartSpace`): cascada, embudo, rectángulos, proyección solar, histograma, Pareto y
 * cajas y bigotes. El archivo sólo guarda datos y opciones; el reparto de cada tipo sigue lo medido en Excel.
 */
type Font = { size: number; family: string; weight: string; style: string; color: string };
type Zone = { x: number; y: number; w: number; h: number };
type Leaf = { value: number; index: number };
type Branch = { name: string; value: number; tint: number; index: number; nodes: Branch[] };
const PT = 4/3;
const shows = (node: Element | undefined,name: string) => ['1','true'].includes(attr(node,name));

/** Cuartiles de Excel; el método exclusivo deja fuera los extremos. */
export function quartile(sorted: number[],share: number,exclusive: boolean) {
  const n = sorted.length, at = exclusive ? share*(n+1)-1 : share*(n-1), low = Math.max(0,Math.min(n-1,Math.floor(at))), high = Math.min(n-1,low+1);
  return sorted[low]+(sorted[high]-sorted[low])*Math.max(0,Math.min(1,at-low));
}
/** Intervalos de un histograma: ancho fijado en el archivo o regla de Scott redondeada a dos cifras. */
export function binsOf(values: number[],binning: Element | undefined) {
  const low = Math.min(...values), high = Math.max(...values), n = values.length, mean = values.reduce((a,b) => a+b,0)/n;
  const spread = Math.sqrt(values.reduce((sum,v) => sum+(v-mean)**2,0)/Math.max(1,n-1)), numberIn = (name: string) => { const v = Number(attr(child(binning,name),'val') || child(binning,name)?.textContent); return Number.isFinite(v) && v > 0 ? v : 0; };
  const under = Number(attr(binning,'underflow') || NaN), over = Number(attr(binning,'overflow') || NaN), start = Number.isFinite(under) ? under : low, stop = Number.isFinite(over) ? over : high;
  const wanted = Math.round(numberIn('binCount'));
  let size = numberIn('binSize') || (wanted ? (stop-start)/wanted : Number((3.5*spread/Math.cbrt(n)).toPrecision(2)));
  if (!(size > 0)) size = 1;
  const count = Math.max(1,Math.min(500,wanted || Math.ceil((stop-start)/size-1e-9))), left = attr(binning,'intervalClosed') === 'l', text = (v: number) => formatNumber(Number(v.toPrecision(10)),'General');
  const bins = Array.from({length:count},(_,i) => ({name:(left ? '[' : i || Number.isFinite(under) ? '(' : '[')+text(start+size*i)+', '+text(start+size*(i+1))+(left && i < count-1 ? ')' : ']'),value:0}));
  const before = {name:'≤ '+text(start),value:0}, after = {name:'> '+text(stop),value:0};
  for (const v of values) {
    if (Number.isFinite(under) && v <= start) { before.value++; continue; }
    if (Number.isFinite(over) && v > stop) { after.value++; continue; }
    const at = (v-start)/size, slot = left ? Math.floor(at+1e-9) : Math.ceil(at-1e-9)-1;
    bins[Math.max(0,Math.min(count-1,slot))].value++;
  }
  return [...Number.isFinite(under) ? [before] : [],...bins,...Number.isFinite(over) ? [after] : []];
}
/** Reparte una zona en rectángulos lo más cuadrados posible, de mayor a menor. */
export function squarify<T extends { value: number }>(items: T[],zone: Zone): { item: T; zone: Zone }[] {
  const out: { item: T; zone: Zone }[] = [], list = items.filter(item => item.value > 0).sort((a,b) => b.value-a.value);
  let {x,y,w,h} = zone, left = list.reduce((sum,item) => sum+item.value,0), i = 0;
  while (i < list.length && w > 0 && h > 0) {
    const wide = w >= h, side = wide ? h : w, unit = w*h/left;
    const worst = (group: T[]) => { const total = group.reduce((sum,item) => sum+item.value,0)*unit, thick = total/side; return Math.max(...group.map(item => { const long = item.value*unit/thick; return Math.max(long/thick,thick/long); })); };
    let end = i+1;
    while (end < list.length && worst(list.slice(i,end+1)) <= worst(list.slice(i,end))) end++;
    const group = list.slice(i,end), total = group.reduce((sum,item) => sum+item.value,0), thick = total*unit/side;
    let at = 0;
    for (const item of group) {
      const long = item.value/total*side;
      out.push({item,zone:wide ? {x,y:y+at,w:thick,h:long} : {x:x+at,y,w:long,h:thick}});
      at += long;
    }
    if (wide) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    left -= total; i = end;
  }
  return out;
}

export function renderChartEx(ctx: Context,doc: Document,width: number,height: number,chartStyle?: ChartStyle): HTMLElement {
  const wrap = html('div','chart'), space = doc.documentElement, chart = child(space,'chart'), region = child(child(chart,'plotArea'),'plotAreaRegion');
  const canvas = svg('svg',{class:'uvppt-drawing',width:Math.max(1,width),height:Math.max(1,height),role:'img'}), measure = document.createElement('canvas').getContext('2d');
  wrap.append(canvas);
  const soft = asCss(mix(themeColor(ctx,'tx1'),themeColor(ctx,'bg1'),.35)), faint = asCss(mix(themeColor(ctx,'tx1'),themeColor(ctx,'bg1'),.85)), white = asCss(themeColor(ctx,'bg1'));
  const add = (tag: string,values: Record<string,string | number | undefined>) => canvas.append(svg(tag,values));
  const solid = (props: Element | undefined,fallback: string) => { const fill = fillOf(props); return !fill ? fallback : fill.localName === 'noFill' ? 'none' : paint(ctx,fill.localName === 'gradFill' ? child(child(fill,'gsLst'),'gs') : fill.localName === 'pattFill' ? child(fill,'fgClr') : fill) ?? fallback; };
  const edge = (props: Element | undefined,fallback: string,size = 1) => { const ln = child(props,'ln'); return {stroke:solid(ln,fallback),'stroke-width':attr(ln,'w') ? emu(num(ln,'w')) : size}; };
  const fontOf = (size: number,...nodes: (Element | undefined)[]): Font => {
    const props = [...nodes,child(space,'txPr')].flatMap(node => { const p = child(child(node,'rich') ?? node,'p'); return [child(child(p,'r'),'rPr'),child(child(p,'pPr'),'defRPr')]; });
    const get = (name: string) => props.map(item => attr(item,name)).find(Boolean), face = props.map(item => attr(child(item,'latin'),'typeface')).find(Boolean) ?? '+mn-lt';
    const theme = face.startsWith('+') ? attr(child(child(child(ctx.theme,'fontScheme'),face.startsWith('+mj') ? 'majorFont' : 'minorFont'),'latin'),'typeface') : face;
    return {size:(Number(get('sz')) || size*100)/100*PT,family:fontStack(theme),weight:['1','true'].includes(get('b') ?? '') ? 'bold' : 'normal',style:['1','true'].includes(get('i') ?? '') ? 'italic' : 'normal',color:props.map(item => paint(ctx,child(item,'solidFill'))).find(Boolean) ?? soft};
  };
  const widthOf = (text: string,font: Font) => { if (!measure) return text.length*font.size*.5; measure.font = font.style+' '+font.weight+' '+font.size+'px '+font.family; return measure.measureText(text).width; };
  const write = (text: string,x: number,y: number,font: Font,anchor = 'middle',turn = 0) => {
    const node = svg('text',{x,y:y+font.size*.35,'text-anchor':anchor,fill:font.color,transform:turn ? 'rotate('+turn+' '+x+' '+y+')' : undefined});
    Object.assign(node.style,{fontFamily:font.family,fontSize:font.size+'px',fontWeight:font.weight,fontStyle:font.style});
    node.textContent = text;
    canvas.append(node);
  };
  const colors = children(chartStyle?.colors?.documentElement).filter(item => /Clr$/.test(item.localName));
  const swatch = (i: number) => {
    const base = colors.length ? color(ctx,colors[i%colors.length]) : themeColor(ctx,'accent'+(i%6+1)), turn = Math.floor(i/(colors.length || 6));
    return turn ? mix(base,turn%2 ? [0,0,0,1] : [255,255,255,1],.4) : base;
  };
  add('rect',{width,height,...edge(child(space,'spPr'),chartStyle?.defaultBackground ? faint : 'none'),fill:solid(child(space,'spPr'),chartStyle?.defaultBackground ? white : 'none')});

  /* Datos */
  const data = new Map(children(child(space,'chartData'),'data').map(node => {
    const read = (dim: Element | undefined) => children(dim,'lvl').map(level => { const list: string[] = Array.from({length:Math.min(num(level,'ptCount'),50000)},() => ''); for (const pt of children(level,'pt')) list[num(pt,'idx')] = pt.textContent ?? ''; return {list,format:attr(level,'formatCode','General')}; });
    const texts = children(node,'strDim').find(dim => attr(dim,'type') === 'cat'), numbers = children(node,'numDim')[0];
    const values = read(numbers)[0] ?? {list:[],format:'General'};
    return [attr(node,'id'),{levels:read(texts).map(level => level.list),values:values.list.map(text => text === '' || !Number.isFinite(Number(text)) ? undefined : Number(text)),format:values.format}] as const;
  }));
  const series = children(region,'series').filter(node => !shows(node,'hidden')).map((node,index) => {
    const own = data.get(attr(child(node,'dataId'),'val'));
    return {node,index,kind:attr(node,'layoutId'),name:descendants(child(node,'tx'),'v')[0]?.textContent ?? 'Serie '+(index+1),levels:own?.levels ?? [],values:own?.values ?? [],format:own?.format ?? 'General',options:child(node,'layoutPr')};
  });
  const first = series[0], kind = first?.kind ?? '';
  const fillOfPoint = (item: typeof first,i: number,tint: number) => solid(child(children(item.node,'dataPt').find(pt => num(pt,'idx') === i),'spPr'),solid(child(item.node,'spPr'),asCss(swatch(tint))));

  /* Título y leyenda */
  const area: Zone = {x:7,y:43,w:width-17,h:height-51}, title = child(chart,'title'), letter = fontOf(9,child(child(chart,'legend'),'txPr'));
  if (title) {
    const rich = descendants(title,'rich')[0], text = rich ? children(rich,'p').map(p => descendants(p,'t').map(t => t.textContent).join('')).join(' ') : descendants(title,'v')[0]?.textContent || 'Título del gráfico';
    const font = fontOf(14,child(title,'tx') && rich ? rich.parentElement! : undefined,child(title,'txPr'));
    write(text,width/2,9.5+font.size*.5,font);
    const more = font.size-18.67;
    area.y += more; area.h -= more;
  } else { area.y -= 28; area.h += 28; }
  const deep = kind === 'treemap' || kind === 'sunburst', levels = first?.levels ?? [], cats = levels[0] ?? [];
  const roots: Branch[] = [];
  if (deep) {
    // El primer nivel guardado es el de las hojas; una celda vacía repite el grupo anterior.
    const filled = levels.map((list,n) => { let last = ''; return n ? list.map(text => last = text || last) : list; }).reverse();
    first.values.forEach((value,i) => {
      if (!value || value < 0) return;
      let nodes = roots, tint = -1;
      const path = filled.length ? filled.map(list => list[i] ?? '') : [String(i+1)];
      path.forEach((name,n) => {
        if (n && !name) return;
        let branch = nodes.find(item => item.name === name);
        if (!branch) nodes.push(branch = {name,value:0,tint:tint < 0 ? nodes.length : tint,index:i,nodes:[]});
        tint = branch.tint; branch.value += value; nodes = branch.nodes;
      });
    });
  }
  const totals = new Set(children(child(first?.options,'subtotals'),'idx').map(node => num(node,'val')));
  const entries = deep ? roots.map(item => ({text:item.name,fill:fillOfPoint(first,item.index,item.tint)})) : kind === 'waterfall' ? ['Aumento','Disminución','Total'].map((text,i) => ({text,fill:asCss(swatch(i))})) : series.filter(item => item.kind !== 'paretoLine').map(item => ({text:item.name,fill:fillOfPoint(item,-1,item.index)}));
  const legend = child(chart,'legend');
  if (legend && entries.length) {
    const side = attr(legend,'pos','t'), key = letter.size*(kind === 'boxWhisker' ? .9 : .62), sizes = entries.map(item => key+letter.size*.4+widthOf(item.text,letter)+letter.size*.75);
    if (side === 'l' || side === 'r') {
      const w = Math.min(width*.4,Math.max(...sizes)), row = letter.size*1.2+8.2, x = side === 'l' ? area.x+3 : area.x+area.w-w;
      entries.forEach((item,i) => { const y = area.y+(area.h-row*entries.length)/2+row*(i+.5); add('rect',{x,y:y-key/2,width:key,height:key,fill:item.fill}); write(item.text,x+key+letter.size*.4,y,letter,'start'); });
      area.w -= w+8; if (side === 'l') area.x += w+8;
    } else {
      let x = (width-sizes.reduce((a,b) => a+b,0)+letter.size*.75)/2;
      const y = side === 'b' ? height-letter.size-8 : area.y+8.5;
      entries.forEach((item,i) => { add('rect',{x,y:y-key/2,width:key,height:key,fill:item.fill}); write(item.text,x+key+letter.size*.4,y,letter,'start'); x += sizes[i]; });
      if (side === 'b') area.h -= letter.size*1.8+8; else { const taken = kind === 'waterfall' || kind === 'boxWhisker' ? 37 : 30; area.y += taken; area.h -= taken; }
    }
  }
  if (!first) return wrap;

  /** Etiquetas de datos: qué partes se piden y con qué formato. */
  const labelOf = (item: typeof first,name: string,value: number,i: number) => {
    const own = child(item.node,'dataLabels'), single = children(own,'dataLabel').find(node => num(node,'idx') === i), look = child(single,'visibility') ?? child(own,'visibility');
    if (!own || children(own,'dataLabelHidden').some(node => num(node,'idx') === i)) return '';
    const format = attr(child(single,'numFmt') ?? child(own,'numFmt'),'formatCode'), parts = [shows(look,'seriesName') && item.name,shows(look,'categoryName') && name,(look ? shows(look,'value') : true) && formatNumber(value,format || item.format)];
    return parts.filter(Boolean).join(child(own,'separator')?.textContent ?? ', ');
  };
  const labelFont = (item: typeof first) => fontOf(9,child(child(item.node,'dataLabels'),'txPr'));
  const custom = (item: typeof first) => descendants(child(child(item.node,'dataLabels'),'txPr'),'solidFill').length > 0;
  /** Sobre un relleno, la letra es blanca salvo que el color sea muy claro. */
  const over = (item: typeof first,tint: number): Font => { const font = labelFont(item), [r,g,b] = swatch(tint); return custom(item) ? font : {...font,color:(r*.299+g*.587+b*.114) > 180 ? '#000' : '#fff'}; };

  if (kind === 'treemap') {
    const parents = attr(child(first.options,'parentLabelLayout'),'val','none'), box: Zone = {x:area.x-1,y:area.y,w:area.w+1,h:area.h};
    const draw = (list: Branch[],zone: Zone,depth: number) => {
      for (const {item,zone:part} of squarify(list,zone)) {
        const head = item.nodes.length && depth === 0 && parents === 'banner' && part.h > letter.size*3 ? letter.size*1.7 : 0;
        if (!item.nodes.length || head) add('rect',{x:part.x,y:part.y,width:part.w,height:part.h,fill:fillOfPoint(first,item.index,item.tint),stroke:white,'stroke-width':2});
        if (item.nodes.length) draw(item.nodes,{x:part.x,y:part.y+head,w:part.w,h:part.h-head},depth+1);
        else {
          const text = labelOf(first,item.name,item.value,item.index), font = custom(first) ? labelFont(first) : {...labelFont(first),color:'#fff'};
          if (text && widthOf(text,font) < part.w-8 && part.h > font.size*1.4) write(text,part.x+6,part.y+part.h-font.size,font,'start');
        }
        if (item.nodes.length && depth === 0 && parents !== 'none' && child(first.node,'dataLabels')) {
          const font = over(first,item.tint);
          if (widthOf(item.name,font) < part.w-8) write(item.name,part.x+6,part.y+font.size*.9,font,'start');
        }
      }
    };
    draw(roots,box,0);
    return wrap;
  }

  if (kind === 'sunburst') {
    const depthOf = (list: Branch[]): number => list.length ? 1+Math.max(...list.map(item => depthOf(item.nodes))) : 0;
    const top = area.y-7, reach = Math.max(1,Math.min(area.w,height-top-9)/2), rings = depthOf(roots), unit = reach/(rings+1), cx = width/2, cy = top+reach, total = roots.reduce((sum,item) => sum+item.value,0) || 1;
    const spot = (r: number,a: number) => (cx+r*Math.sin(a)).toFixed(2)+' '+(cy-r*Math.cos(a)).toFixed(2);
    const draw = (list: Branch[],from: number,ring: number) => {
      for (const item of [...list].sort((a,b) => b.value-a.value)) {
        const span = item.value/total*2*Math.PI, to = from+Math.min(span,2*Math.PI-1e-4), r0 = unit*(ring+1), r1 = r0+unit, large = to-from > Math.PI ? 1 : 0, mid = (from+to)/2;
        add('path',{d:'M'+spot(r0,from)+'L'+spot(r1,from)+'A'+r1+' '+r1+' 0 '+large+' 1 '+spot(r1,to)+'L'+spot(r0,to)+'A'+r0+' '+r0+' 0 '+large+' 0 '+spot(r0,from)+'Z',fill:fillOfPoint(first,item.index,item.tint),stroke:white,'stroke-width':2});
        const text = item.nodes.length && !shows(child(child(first.node,'dataLabels'),'visibility'),'categoryName') ? '' : labelOf(first,item.name,item.value,item.nodes.length ? -1 : item.index), font = over(first,item.tint);
        if (text && widthOf(text,font) < unit-4 && span*(r0+r1)/2 > font.size) {
          const lean = mid*180/Math.PI-90, r = (r0+r1)/2;
          write(text,cx+r*Math.sin(mid),cy-r*Math.cos(mid),font,'middle',lean > 90 ? lean-180 : lean);
        }
        draw(item.nodes,from,ring+1);
        from += span;
      }
    };
    draw(roots,0,0);
    return wrap;
  }

  if (kind === 'funnel') {
    const axis = children(child(chart,'plotArea'),'axis')[0], font = fontOf(9,child(axis,'txPr')), names = first.values.map((_,i) => cats[i] ?? String(i+1)), side = shows(axis,'hidden') ? 0 : Math.min(width*.35,Math.max(0,...names.map(text => widthOf(text,font)))+8);
    const box: Zone = {x:area.x+side,y:area.y-6,w:area.w-side,h:area.h+6}, step = box.h/Math.max(1,names.length), gap = Number(attr(child(axis,'catScaling'),'gapWidth','0.06')), bar = step/(1+(Number.isFinite(gap) ? gap : .06)), most = Math.max(1e-9,...first.values.map(v => Math.abs(v ?? 0)));
    first.values.forEach((value,i) => {
      const y = box.y+step*(i+.5), w = Math.abs(value ?? 0)/most*box.w;
      add('rect',{x:box.x+(box.w-w)/2,y:y-bar/2,width:w,height:bar,fill:fillOfPoint(first,i,0),...edge(child(first.node,'spPr'),'none')});
      if (side) write(names[i],box.x-7,y,font,'end');
      const text = value === undefined ? '' : labelOf(first,names[i],value,i), f = labelFont(first);
      if (text) write(text,box.x+box.w/2,y,widthOf(text,f) < w ? over(first,0) : f);
    });
    if (side) add('path',{d:'M'+box.x+' '+box.y+'v'+box.h,stroke:faint,'stroke-width':1});
    return wrap;
  }
  if (!['waterfall','clusteredColumn','boxWhisker'].includes(kind)) {
    write(kind === 'regionMap' ? 'Los gráficos de mapa necesitan los mapas en línea de Microsoft' : 'Tipo de gráfico no reconocido',width/2,area.y+area.h/2,letter);
    return wrap;
  }

  /* Tipos con ejes */
  const axes = children(child(chart,'plotArea'),'axis'), axisX = axes.find(axis => child(axis,'catScaling')), axisY = axes.find(axis => child(axis,'valScaling')), font = fontOf(9,child(axisY,'txPr')), fontX = fontOf(9,child(axisX,'txPr'));
  type Bar = { name: string; from: number; to: number; tint: number; index: number; value: number };
  const bars: Bar[] = [], pareto = series.find(item => item.kind === 'paretoLine');
  const groups = [...new Set(series.flatMap(item => item.values.map((_,i) => item.levels[0]?.[i] ?? '')))];
  if (kind === 'waterfall') {
    let level = 0;
    first.values.forEach((value = 0,i) => { const total = totals.has(i), from = total ? 0 : level, to = total ? value : level+value; bars.push({name:cats[i] ?? String(i+1),from,to,tint:total ? 2 : value < 0 ? 1 : 0,index:i,value}); level = to; });
  } else if (kind === 'clusteredColumn') {
    const list = first.values.filter((v): v is number => v !== undefined), binning = child(first.options,'binning');
    let columns: { name: string; value: number }[];
    if (binning && list.length) columns = binsOf(list,binning);
    else {
      const sums = new Map<string,number>();
      first.values.forEach((v,i) => { const name = cats[i] ?? String(i+1); sums.set(name,(sums.get(name) ?? 0)+(v ?? 0)); });
      columns = [...sums].map(([name,value]) => ({name,value}));
    }
    if (pareto) columns.sort((a,b) => b.value-a.value);
    columns.forEach((item,i) => bars.push({name:item.name,from:0,to:item.value,tint:0,index:i,value:item.value}));
  }
  const names = kind === 'boxWhisker' ? groups : bars.map(bar => bar.name), reach = kind === 'boxWhisker' ? series.flatMap(item => item.values.filter((v): v is number => v !== undefined)) : bars.flatMap(bar => [bar.from,bar.to]);
  const limits = child(axisY,'valScaling'), fake = svg('axis',{});
  for (const [from,to] of [['min','min'],['max','max']]) if (Number.isFinite(parseFloat(attr(limits,from)))) (fake.querySelector('scaling') ?? fake.appendChild(svg('scaling',{}))).append(svg(to,{val:attr(limits,from)}));
  if (Number.isFinite(parseFloat(attr(limits,'majorUnit')))) fake.append(svg('majorUnit',{val:attr(limits,'majorUnit')}));
  const y = scaleOf(fake,Math.min(...reach,kind === 'boxWhisker' ? Infinity : 0),Math.max(...reach,kind === 'boxWhisker' ? -Infinity : 0),area.h/font.size/1.8,false);
  const format = attr(child(axisY,'numFmt'),'formatCode') || (kind === 'clusteredColumn' ? 'General' : first.format), ticks = y.ticks.map(v => formatNumber(v,format)), hideX = shows(axisX,'hidden') || !axisX, hideY = shows(axisY,'hidden') || !axisY;
  const box: Zone = {...area};
  if (!hideY) { const side = Math.max(...ticks.map(text => widthOf(text,font)))+8+(pareto ? 8 : 0); box.x += side; box.w -= side; }
  if (pareto) box.w -= widthOf('100%',font)+15;
  const step = box.w/Math.max(1,names.length), crowded = names.some(text => widthOf(text,fontX) > step*.95), room = step*(crowded ? 1.9 : 1), clip = (text: string) => { if (widthOf(text,fontX) <= room) return text; const words = text.split(' '); while (words.length > 1) { words.pop(); const short = words.join(' ')+'…'; if (widthOf(short,fontX) <= room) return short; } let cut = words[0]; while (cut.length > 1 && widthOf(cut+'…',fontX) > room) cut = cut.slice(0,-1); return cut.trimEnd()+'…'; };
  box.h -= hideX ? 0 : crowded ? 41 : 24;
  const at = (v: number) => box.y+box.h*(1-y.share(v)), base = at(Math.max(y.min,Math.min(y.max,0)));
  if (child(axisY,'majorGridlines')) for (const tick of y.ticks) add('path',{d:'M'+box.x+' '+at(tick)+'h'+box.w,...edge(child(child(axisY,'majorGridlines'),'spPr'),faint)});
  if (!hideY) y.ticks.forEach((tick,i) => write(ticks[i],box.x-8,at(tick),font,'end'));
  if (kind === 'waterfall' && !hideY) add('path',{d:'M'+box.x+' '+box.y+'v'+box.h,stroke:faint,'stroke-width':1});
  if (!hideX) {
    names.forEach((text,i) => write(clip(text),box.x+step*(i+.5),box.y+box.h+16.5+(crowded && i%2 === 0 ? 15 : 0),fontX));
    add('path',{d:'M'+box.x+' '+base+'h'+box.w,stroke:faint,'stroke-width':1});
  }
  const spacing = Number(attr(child(axisX,'catScaling'),'gapWidth')), gap = Number.isFinite(spacing) && attr(child(axisX,'catScaling'),'gapWidth') ? spacing : kind === 'waterfall' ? .5 : 0;

  if (kind === 'boxWhisker') {
    const lane = step/(1.69*series.length+.49), w = lane*.91;
    for (const item of series) {
      const look = child(item.options,'visibility'), seen = (name: string,fallback: boolean) => attr(look,name) ? shows(look,name) : fallback, exclusive = attr(child(item.options,'statistics'),'quartileMethod','exclusive') !== 'inclusive';
      const fill = fillOfPoint(item,-1,item.index), dark = edge(child(item.node,'spPr'),asCss(mix(swatch(item.index),[0,0,0,1],.3))), means: string[] = [];
      groups.forEach((group,g) => {
        const list = item.values.filter((v,i): v is number => v !== undefined && (item.levels[0]?.[i] ?? '') === group).sort((a,b) => a-b);
        if (!list.length) return;
        const x = box.x+step*(g+.5)+lane*(item.index-(series.length-1)/2)-3, q1 = quartile(list,.25,exclusive), q2 = quartile(list,.5,exclusive), q3 = quartile(list,.75,exclusive), far = (q3-q1)*1.5;
        const inside = list.filter(v => v >= q1-far && v <= q3+far), low = Math.min(q1,...inside), high = Math.max(q3,...inside), mean = list.reduce((a,b) => a+b,0)/list.length;
        for (const [from,to] of [[q1,low],[q3,high]]) if (from !== to) add('path',{d:'M'+x+' '+at(from)+'V'+at(to)+'M'+(x-w*.16)+' '+at(to)+'h'+w*.32,fill:'none',...dark});
        add('rect',{x:x-w/2,y:at(q3),width:w,height:Math.max(0,at(q1)-at(q3)),fill,...dark});
        add('path',{d:'M'+(x-w/2)+' '+at(q2)+'h'+w,...dark});
        if (seen('nonoutliers',true)) for (const v of inside) if (v !== low && v !== high) add('circle',{cx:x,cy:at(v),r:2.3,fill:'none',...dark});
        if (seen('outliers',true)) for (const v of list) if (!inside.includes(v)) add('circle',{cx:x,cy:at(v),r:2.3,fill,...dark});
        if (seen('meanMarker',true)) add('path',{d:'M'+(x-4)+' '+(at(mean)-4)+'l8 8m0 -8l-8 8',fill:'none',...dark});
        means.push(x+' '+at(mean));
      });
      if (seen('meanLine',false) && means.length > 1) add('path',{d:'M'+means.join('L'),fill:'none',...dark});
    }
    return wrap;
  }

  const w = step/(1+gap), tight = gap === 0 && !child(child(first.node,'spPr'),'ln');
  bars.forEach((bar,i) => {
    const x = box.x+step*(i+.5)-w/2, a = at(bar.from), b = at(bar.to), top = Math.min(a,b);
    // Sin separación, Excel deja un píxel entre columnas.
    add('rect',{x:x+(tight && i ? .5 : 0),y:top,width:Math.max(.5,w-(tight ? 1 : 0)),height:Math.abs(b-a),fill:fillOfPoint(first,bar.index,bar.tint),...edge(child(first.node,'spPr'),'none')});
    if (kind === 'waterfall' && i < bars.length-1 && (!attr(child(first.options,'visibility'),'connectorLines') || shows(child(first.options,'visibility'),'connectorLines'))) add('path',{d:'M'+(x+w)+' '+b+'H'+(x+step),stroke:faint,'stroke-width':1});
    const text = labelOf(first,bar.name,bar.value,bar.index), f = labelFont(first);
    if (text) write(text,x+w/2,bar.value < 0 ? Math.max(a,b)+f.size*.7 : top-f.size*.7,f);
  });
  if (pareto) {
    const total = bars.reduce((sum,bar) => sum+bar.value,0) || 1, right = box.x+box.w;
    let sum = 0;
    const line = bars.map((bar,i) => { sum += bar.value; return (box.x+step*(i+.5))+' '+(box.y+box.h*(1-sum/total)); });
    add('path',{d:'M'+line.join('L'),fill:'none','stroke-linejoin':'round','stroke-linecap':'round',...edge(child(pareto.node,'spPr'),asCss(swatch(1)),3)});
    for (let n = 0; n <= 10; n++) write(n*10+'%',right+8,box.y+box.h*(1-n/10),font,'start');
    add('path',{d:'M'+right+' '+box.y+'v'+box.h,stroke:faint,'stroke-width':1});
    if (!hideY) add('path',{d:'M'+box.x+' '+box.y+'v'+box.h,stroke:faint,'stroke-width':1});
  }
  return wrap;
}
