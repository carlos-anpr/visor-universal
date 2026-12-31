import { attr, child, children, num } from './xml';

export type RGBA = [number,number,number,number];
export type Palette = { theme?: Element; map: Map<string,string> };
const defaults: Record<string,string> = {
  dk1:'000000',lt1:'FFFFFF',dk2:'44546A',lt2:'E7E6E6',accent1:'4472C4',accent2:'ED7D31',
  accent3:'A5A5A5',accent4:'FFC000',accent5:'5B9BD5',accent6:'70AD47',hlink:'0563C1',folHlink:'954F72',
};
const colorTags = ['srgbClr','sysClr','schemeClr','scrgbClr','prstClr','hslClr'];
export const firstColor = (node?: Element) => children(node).find(item => colorTags.includes(item.localName));
export const clamp = (n: number) => Math.max(0,Math.min(1,n));
const toLinear = (v: number) => { const c = clamp(v/255); return c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4; };
const toGamma = (v: number) => { const c = clamp(v); return (c <= .0031308 ? c*12.92 : 1.055*c**(1/2.4)-.055)*255; };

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
export function themeColor(ctx: Palette,key: string,depth = 0): RGBA {
  key = ctx.map.get(key) ?? key;
  const entry = firstColor(child(child(ctx.theme,'clrScheme'),key));
  return entry && depth < 6 ? color(ctx,entry,undefined,depth+1) : hex(defaults[key] ?? '');
}
export function color(ctx: Palette,el: Element,ph?: RGBA,depth = 0): RGBA {
  const val = attr(el,'val');
  let result = hex(attr(el,'lastClr',val));
  switch (el.localName) {
    case 'schemeClr': result = val === 'phClr' ? ph ?? result : themeColor(ctx,val,depth); break;
    case 'scrgbClr': result = ['r','g','b'].map(key => toGamma(num(el,key)/100000)).concat(1) as RGBA; break;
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
    const name = transform.localName, amount = num(transform,'val')/100000;
    const operation = /^(lum|sat|hue|alpha|red|green|blue)(Mod|Off)?$/.exec(name);
    if (operation) {
      const [,channel,mode] = operation;
      const change = (n: number,value = amount) => mode === 'Mod' ? n*value : mode === 'Off' ? n+value : value;
      if (channel === 'alpha') result[3] = clamp(change(result[3]));
      else if (channel === 'red' || channel === 'green' || channel === 'blue') {
        const i = ['red','green','blue'].indexOf(channel);
        result[i] = toGamma(change(toLinear(result[i])));
      } else {
        const channels = hsl(result);
        if (channel === 'hue') channels[0] = ((mode === 'Mod' ? channels[0]*amount : change(channels[0],num(transform,'val')/21600000))%1+1)%1;
        else {
          const i = channel === 'sat' ? 1 : 2;
          channels[i] = clamp(change(channels[i]));
        }
        result = rgb(channels);
      }
      continue;
    }
    switch (name) {
      case 'tint': for (const i of [0,1,2]) result[i] = toGamma(toLinear(result[i])*amount+1-amount); break;
      case 'shade': for (const i of [0,1,2]) result[i] = toGamma(toLinear(result[i])*amount); break;
      case 'gray': { const g = result[0]*.299+result[1]*.587+result[2]*.114; result = [g,g,g,result[3]]; break; }
      case 'inv': for (const i of [0,1,2]) result[i] = 255-result[i]; break;
      case 'comp': { const channels = hsl(result); channels[0] = (channels[0]+.5)%1; result = rgb(channels); break; }
      case 'gamma': for (const i of [0,1,2]) result[i] = toGamma(result[i]/255); break;
      case 'invGamma': for (const i of [0,1,2]) result[i] = toLinear(result[i])*255; break;
    }
  }
  return result;
}
export const asCss = (rgba: RGBA) => 'rgba('+rgba.slice(0,3).map(v => Math.round(clamp(v/255)*255)).concat(rgba[3]).join(',')+')';
export const mix = (a: RGBA,b: RGBA,t: number) => a.map((v,i) => v+(b[i]-v)*t) as RGBA;
/** Color intermedio recorriendo el tono por el camino más corto, como las series de colores de SmartArt. */
export function mixHue(a: RGBA,b: RGBA,t: number): RGBA {
  const from = hsl(a), to = hsl(b);
  if (!from[1]) from[0] = to[0]; else if (!to[1]) to[0] = from[0];
  if (to[0]-from[0] > .5) from[0] += 1; else if (from[0]-to[0] > .5) to[0] += 1;
  const value = mix(from,to,t);
  return rgb([value[0]%1,value[1],value[2],value[3]]);
}
/** Las caras de cubos, cilindros y biseles se aclaran u oscurecen mezclando con blanco o negro. */
export function faceColor(rgba: RGBA,mode: string): RGBA {
  const amount: Record<string,[number,number]> = {lighten:[255,.4],lightenLess:[255,.2],darken:[0,.4],darkenLess:[0,.2]};
  const [target,t] = amount[mode] ?? [0,0];
  return mix(rgba,[target,target,target,rgba[3]],t);
}
export type Stop = { value: RGBA; position: number };
/** PowerPoint interpola en luz lineal con entrada y salida suaves; se añaden paradas intermedias para reproducirlo. */
export function gradientStops(stops: Stop[]): Stop[] {
  return stops.flatMap((stop,i) => {
    const next = stops[i+1];
    if (!next || next.position-stop.position < .002) return [stop];
    const steps = 12;
    return Array.from({length:steps},(_,n) => {
      const t = n/steps, eased = (1-Math.cos(Math.PI*t))/2;
      const channel = (c: number) => toGamma(toLinear(stop.value[c])*(1-eased)+toLinear(next.value[c])*eased);
      return {position:stop.position+(next.position-stop.position)*t,
        value:n ? [channel(0),channel(1),channel(2),stop.value[3]+(next.value[3]-stop.value[3])*t] as RGBA : stop.value};
    });
  });
}
