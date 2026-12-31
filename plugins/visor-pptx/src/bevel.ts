import { attr, child, num } from './xml';

/*
 * Relieve de `a:sp3d`. Las tablas salen de medir semiesferas y marcos dibujados por PowerPoint: su iluminación es un
 * modelo de Phong con focos direccionales y el ajuste reproduce las medidas con menos de un 1 % de error.
 */

/** Por foco predefinido: luz ambiente | x y z difusa brillo | … (con «/» cuando el tono no es gris). */
const rigs: Record<string,string> = {
  threePt:'0|-.28 -.66 .7 1.14 .34|-.28 .57 -.77 .9 .29|.24 .85 .47 .51 .14',
  balanced:'.14|.77 .09 -.63 .44 .14|-.41 .53 .74 1.03 .31|.35 -.94 .03 .99 .28',
  soft:'.54|.14 -.37 .92 .39 .01|-.42 -.91 -.06 .15 0|.25 -.71 .66 .07 .23|.92 -.39 -.08 .15 0',
  harsh:'.27|-.73 -.59 .33 .88 .25|-.67 .67 .32 .88 .25',
  flood:'.13|.14 -.9 .41 .55 .16|-.77 .57 .31 1.09 .31|-.96 -.24 .15 1.1 .31',
  contrasting:'.99|-1 0 -.02 .01 .28|1 0 -.02 .01 .28',
  morning:'.02|-.63 .66 .41 .92/.88/.85 .01|.97 -.18 -.19 .88/.81/.7 .25/.24/.2|-.43 -.27 .86 .43/.42/.35 0|-.73 .66 .15 .63/.61/.56 .17/.17/.15',
  sunrise:'.02|-.63 .66 .41 .86/.75/.67 .01|-.73 .66 .15 .61/.58/.48 .17/.17/.14|.97 -.18 -.18 1.46/1.28/.96 0|-.45 -.27 .85 .43/.43/.34 0',
  sunset:'.01|-.33 .09 .94 .43/.42/.3 0|.89 -.42 -.17 .72/.66/.38 0|-.73 .66 .16 .66/.18/.17 .18/.04/.04|-.62 .67 .42 .79/.6/.51 .01',
  chilly:'.1|-.62 .67 .41 1.02/1/1.13 0|.8 -.57 -.17 .4/.44/.46 .11/.12/.13|-.14 -.35 .93 .46 0|-.73 .66 .16 .33/.34/.34 .08',
  freezing:'0|-.62 .67 .41 .63/.62/.88 0|.97 -.18 -.17 .96/1.18/1.35 .27/.33/.38|-.45 -.27 .85 .36/.45/.45 0|-.73 .66 .18 .54/.58/.67 .14/.15/.18',
  flat:'.99|-.16 -.95 .26 0 .23|.87 0 -.5 .01/.03/.03 .61/.74/.85|-.73 .66 .18 .01 1.08',
  twoPt:'.23|.25 -.89 .38 .32 .08|-.41 .54 .74 .85 .24',
  glow:'.99|-1 0 0 1 .28|1 0 -.01 .7 .19',
  brightRoom:'1|-.99 -.14 -.04 1.24 0|-.2 .83 .53 0 .29|.96 -.26 -.12 .81 0|.07 .99 -.13 .41 .01',
  legacyFlat1:'.6|-.05 .05 1 .56 .11|.1 -.07 .99 .29 .06',
  legacyFlat2:'.46|.71 .68 -.19 .27 0|-.69 -.71 .12 .44 .16|.72 -.65 -.24 .13 0|.42 -.39 .82 .26 0',
  legacyFlat3:'.59|.97 -0 -.23 .26 0|-.98 .01 .18 .32 .16|.28 0 .96 .12 0',
  legacyFlat4:'.46|-.69 .71 .12 .42 .16|.75 -.65 -.14 .28 0|.65 .72 -.26 .13 0|.38 .43 .82 .26 0',
  legacyNormal1:'.32|.11 -.02 .99 .27 .07|-.04 .02 1 .6 .14',
  legacyNormal2:'.24|.76 .64 -.11 .18 0|-.69 -.7 .14 .57 .18|.64 -.72 -.26 .09 0|.39 -.42 .82 .16 0',
  legacyNormal3:'.33|.98 .01 -.21 .21 0|-.34 -.02 .94 .08 0|-.98 .01 .2 .46 .18',
  legacyNormal4:'.27|-.68 .72 .14 .54 .18|.38 .61 .69 .16 0|.82 -.56 -.12 .19 0',
  legacyHarsh1:'.08|.15 -.04 .99 .27 .07|-.05 .02 1 .71 .17',
  legacyHarsh2:'.05|-.7 -.7 .14 .79 .22|.98 -.01 .21 .21 0',
  legacyHarsh3:'.06|.97 .01 .22 .2 0|-.98 0 .19 .79 .22',
  legacyHarsh4:'.06|-.7 .7 .13 .79 .22|.98 .01 .2 .21 0'
};
/** Ambiente, difusa, brillo, brillo rasante, exponente, opacidad y, con relleno liso, velo blanco de cada material. */
const materials: Record<string,number[]> = {
  matte:[1,1,0,0,8],
  warmMatte:[1,1,1,0,8],
  plastic:[1,1,2,0,12],
  metal:[0.95,0.96,4.2,0.78,12],
  dkEdge:[0.86,0.89,2.7,0,26],
  softEdge:[0.96,0.97,3.2,0.73,34],
  flat:[0,0,2,0,34],
  softmetal:[1,1,1.9,0,8],
  legacyMatte:[1,1,0,0,8],
  legacyPlastic:[1,1,2.8,0,10],
  legacyMetal:[0.71,0.76,0.7,0,12],
  clear:[1,1,6.5,1,8,0.1],
  powder:[1,1,2.1,0.9,4,1,0.48],
  translucentPowder:[1,1,3.2,1.5,4,0.7]
};
/** Inclinación en grados desde el borde hacia dentro, con alto igual al ancho. */
const profiles: Record<string,number[]> = {
  circle:[81,76,70,66,63,60,56,55,54,51,47,46,44,42,40,38,36,34,33,32,30,28,27,24,22,21,20,19,18,16,14,12,12,10,8,6,6,4,2,1],
  relaxedInset:[82,77,74,70,66,63,60,56,54,52,49,46,42,40,38,36,34,32,30,28,-8,-50,-50,-50,-50,-50,-48,-46,-44,-42,-38,-34,-30,-26,-20,-15,-11,-8,-5,-2],
  cross:[63,40,22,7,0,0,0,0,0,0,0,0,0,0,0,0,6,21,40,63,63,40,22,7,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  angle:[45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45,45],
  softRound:[82,80,78,76,66,48,-20,-46,-57,-60,-60,-60,-59,-57,-56,-54,-52,-50,-48,-45,-42,-40,-38,-34,-32,-30,-28,-25,-24,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0],
  convex:[58,30,12,2,4,7,10,12,16,18,20,24,26,28,30,32,34,36,38,40,42,43,44,46,48,48,50,52,54,55,56,59,62,64,68,78,61,34,14,4],
  slope:[82,77,77,77,77,76,66,56,42,31,18,10,8,5,2,0,0,0,0,0,-2,-5,-8,-10,-18,-31,-42,-56,-66,-76,-77,-77,-77,-77,-77,-66,-48,-32,-12,-6],
  divot:[81,78,75,70,68,64,62,59,56,52,47,44,42,38,36,32,30,26,22,19,15,6,-19,0,0,0,0,0,0,0,0,0,0,0,64,33,12,12,8,2],
  riblet:[80,74,68,64,62,60,56,54,53,52,50,50,48,46,46,44,44,42,40,36,32,26,20,13,10,8,5,2,1,0,0,0,0,0,0,11,52,48,13,6],
  hardEdge:[82,78,78,78,78,78,79,45,20,6,1,0,0,0,0,0,0,0,0,0,0,0,0,0,-1,-20,-64,-52,-41,-34,-28,-27,-21,-14,-14,-12,-10,-7,-4,-2],
  artDeco:[68,59,54,47,40,34,30,25,20,14,11,8,2,20,74,65,61,56,54,52,47,44,40,38,35,33,32,28,26,22,20,16,15,14,12,10,8,6,4,2],
  coolSlant:[76,71,68,68,66,66,66,65,65,65,64,60,55,51,44,38,32,26,22,14,10,6,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]
};

/** Desplazamiento por unidad de fondo en las cámaras oblicuas. */
const OBLIQUE = .21;
type Light = { x: number; y: number; z: number; diffuse: number[]; shine: number[] };
export interface Relief {
  bevel?: { type: string; w: number; h: number };
  ambient: number[]; lights: Light[]; material: number[];
  /** Dirección hacia la cámara desde la forma, distancia a ella (0 = sin perspectiva) y volteos. */
  view: [number,number,number]; distance: number; flip: [number,number];
  depth: number; edge?: Element; contour: number; rim?: Element;
}
const tone = (text: string) => { const parts = text.split('/').map(Number); return parts.length === 3 ? parts : [parts[0],parts[0],parts[0]]; };

/** Lee el relieve; sin `scene3d` o sin `sp3d` PowerPoint no dibuja nada en 3D. La luz va fija a la forma, aunque gire. */
export function reliefOf(scene: Element | undefined,solid: Element | undefined,camera: string,flipH: boolean,flipV: boolean): Relief | undefined {
  if (!scene || !solid) return;
  const top = child(solid,'bevelT'), w = num(top,'w',76200)/9525, h = num(top,'h',76200)/9525, type = attr(top,'prst','circle');
  const rig = child(scene,'lightRig'), text = rigs[attr(rig,'rig','threePt')] ?? rigs.threePt, spin = num(child(rig,'rot'),'rev')/60000*Math.PI/180;
  const [ambient,...rest] = text.split('|'), cos = Math.cos(spin), sin = Math.sin(spin);
  const lights = rest.map(item => {
    const [x,y,z,diffuse,shine] = item.split(' ');
    return {x:Number(x)*cos-Number(y)*sin,y:Number(x)*sin+Number(y)*cos,z:Number(z),diffuse:tone(diffuse),shine:tone(shine)};
  });
  const matrix = new DOMMatrix(camera.replace(/perspective\([^)]*\)/,'')), oblique = /^oblique(Top|Bottom)?(Left|Right)?/.exec(attr(child(scene,'camera'),'prst'));
  // Sin perspectiva, dos giros distintos proyectan igual la cara; las tablas de cámaras con más de 90° describen el opuesto.
  const tilt = /rotateX\(([-\d.]+)/.exec(camera), behind = !camera.includes('perspective') && tilt && Math.cos(Number(tilt[1])*Math.PI/180) < 0 ? -1 : 1;
  const view: Relief['view'] = oblique ? [oblique[2] === 'Left' ? -OBLIQUE : oblique[2] ? OBLIQUE : 0,oblique[1] === 'Top' ? -OBLIQUE : oblique[1] ? OBLIQUE : 0,1] : [matrix.m13*behind,matrix.m23*behind,matrix.m33];
  return {bevel:top && type !== 'none' && w > 0 && h > 0 ? {type,w,h} : undefined,ambient:tone(ambient),lights,material:materials[attr(solid,'prstMaterial','warmMatte')] ?? materials.warmMatte,
    view,distance:Number(/perspective\(([\d.]+)/.exec(camera)?.[1] ?? 0),flip:[flipH ? -1 : 1,flipV ? -1 : 1],
    depth:num(solid,'extrusionH')/9525,edge:child(solid,'extrusionClr'),contour:num(solid,'contourW')/9525,rim:child(solid,'contourClr')};
}

/** Luz difusa (multiplica al color) y brillo (se suma) para una normal de la forma. */
function shade(relief: Relief,nx: number,ny: number,nz: number,out: Float32Array | number[],at: number) {
  const [vx,vy,vz] = relief.view, x = nx*relief.flip[0], y = ny*relief.flip[1], z = nz, facing = x*vx+y*vy+z*vz;
  const [ambient,diffuse,shine,rim,power] = relief.material, self = relief.material === materials.flat ? 1 : 0;
  const edge = rim*(1-Math.max(0,facing))**4;
  for (let k = 0; k < 3; k++) { out[at+k] = self+ambient*relief.ambient[k]; out[at+3+k] = edge; }
  for (const light of relief.lights) {
    const lit = x*light.x+y*light.y+z*light.z, mirror = 2*lit*facing-light.x*vx-light.y*vy-light.z*vz, spark = shine && mirror > 0 ? shine*mirror**power : 0;
    for (let k = 0; k < 3; k++) { if (lit > 0) out[at+k] += diffuse*light.diffuse[k]*lit; out[at+3+k] += spark*light.shine[k]; }
  }
}
/** Luz sobre la cara plana. */
export function faceLight(relief: Relief) { const out = [0,0,0,0,0,0]; shade(relief,0,0,1,out,0); return out; }

const lit = (relief: Relief,base: number[],nx: number,ny: number,nz: number) => {
  const out = [0,0,0,0,0,0];
  shade(relief,nx,ny,nz,out,0);
  return 'rgb('+base.map((value,k) => Math.round(Math.max(0,Math.min(255,value*out[k]+255*out[3+k])))).join(' ')+')';
};
/** Contorno en polilíneas; los trazados sólo usan M, L, C, Q y Z. */
function outlines(path: string) {
  const lists: number[][][] = [], parts = path.match(/[MLCQZ]|-?[\d.]+(?:e-?\d+)?/gi) ?? [];
  let list: number[][] = [], i = 0, command = '';
  const read = () => Number(parts[i++]);
  while (i < parts.length) {
    if (/[MLCQZ]/i.test(parts[i])) command = parts[i++].toUpperCase();
    if (command === 'Z') { command = ''; continue; }
    if (command === 'M') { list = [[read(),read()]]; lists.push(list); command = 'L'; continue; }
    if (command === 'L') { list.push([read(),read()]); continue; }
    if (command !== 'C' && command !== 'Q') { i++; continue; }
    const from = list[list.length-1], points = [from,...Array.from({length:command === 'C' ? 3 : 2},() => [read(),read()])];
    const steps = Math.max(3,Math.min(24,Math.ceil(points.reduce((sum,p,k) => k ? sum+Math.hypot(p[0]-points[k-1][0],p[1]-points[k-1][1]) : 0,0)/4)));
    for (let s = 1; s <= steps; s++) {
      let line = points;
      while (line.length > 1) line = line.slice(1).map((p,k) => [line[k][0]+(p[0]-line[k][0])*s/steps,line[k][1]+(p[1]-line[k][1])*s/steps]);
      list.push(line[0]);
    }
  }
  return lists;
}
/** Paredes visibles de la extrusión, ya proyectadas sobre el plano de la cara y ordenadas de atrás adelante. */
export function reliefWalls(relief: Relief,path: string,w: number,h: number,base: number[]) {
  const [vx,vy,vz] = [relief.view[0]*relief.flip[0],relief.view[1]*relief.flip[1],relief.view[2]], depth = relief.depth;
  if (!depth || Math.hypot(vx,vy) < .01 || vz <= .01) return [];
  const far = relief.distance, back = ([x,y]: number[]) => {
    if (!far) return [x+vx/vz*depth,y+vy/vz*depth];
    const ex = w/2+vx*far, ey = h/2+vy*far, t = vz*far/(vz*far+depth);
    return [ex+(x-ex)*t,ey+(y-ey)*t];
  };
  const walls: { d: string; fill: string; near: number }[] = [];
  for (const list of outlines(path)) {
    let area = 0;
    list.forEach((p,k) => { const q = list[(k+1)%list.length]; area += p[0]*q[1]-q[0]*p[1]; });
    list.forEach((p,k) => {
      const q = list[(k+1)%list.length], long = Math.hypot(q[0]-p[0],q[1]-p[1]);
      if (long < .01) return;
      const sign = area > 0 ? 1 : -1, nx = sign*(q[1]-p[1])/long, ny = -sign*(q[0]-p[0])/long;
      if (nx*vx+ny*vy <= 0 && !far) return;
      const a = back(p), b = back(q);
      walls.push({d:'M'+[p,q,b,a].map(item => item.map(v => v.toFixed(2)).join(' ')).join('L')+'Z',fill:lit(relief,base,nx,ny,0),near:(p[0]+q[0])/2*vx+(p[1]+q[1])/2*vy});
    });
  }
  return walls.sort((a,b) => a.near-b.near);
}

/** Distancia euclídea de cada píxel interior al borde (Felzenszwalb), en píxeles. */
function distances(inside: Uint8Array,w: number,h: number) {
  const far = 1e9, field = new Float32Array(w*h);
  const span = Math.max(w,h), line = new Float32Array(span), out = new Float32Array(span), v = new Int32Array(span), z = new Float32Array(span+1);
  const pass = (n: number) => {
    let k = 0; v[0] = 0; z[0] = -far; z[1] = far;
    for (let q = 1; q < n; q++) {
      let s = 0;
      do { const p = v[k]; s = (line[q]+q*q-line[p]-p*p)/(2*q-2*p); } while (s <= z[k] && --k >= 0);
      v[++k] = q; z[k] = s; z[k+1] = far;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k+1] < q) k++; out[q] = (q-v[k])**2+line[v[k]]; }
  };
  for (let i = 0; i < field.length; i++) field[i] = inside[i] ? far : 0;
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) line[y] = field[y*w+x]; pass(h); for (let y = 0; y < h; y++) field[y*w+x] = out[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) line[x] = field[y*w+x]; pass(w); for (let x = 0; x < w; x++) field[y*w+x] = Math.sqrt(out[x]); }
  return field;
}

export type Layer = { mode: 'normal' | 'multiply' | 'color-dodge' | 'plus-lighter'; url: string };
const cache = new Map<string,Layer[]>();
/**
 * Imágenes que, puestas sobre la forma, le dan relieve. Con relleno liso basta una con el color final; si no, tres capas
 * que oscurecen, aclaran y añaden brillo a lo que haya debajo.
 */
export function reliefLayers(relief: Relief,path: string,width: number,height: number,base?: number[],line = 0): Layer[] {
  const key = JSON.stringify([relief,path,width,height,base,line]), known = cache.get(key);
  if (known) return known;
  // Un píxel de margen para que el borde nunca quede a medio cubrir.
  const zoom = zoomOf(width,height), [mx,my] = reliefMargin(width,height,line), w = Math.round((width+2*mx)*zoom), h = Math.round((height+2*my)*zoom), size = w*h;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const context = canvas.getContext('2d',{willReadFrequently:true});
  if (!context) return [];
  const light = new Float32Array(size*6), flat = faceLight(relief);
  const bevel = relief.bevel;
  if (bevel) {
    const shape = new Path2D(path);
    context.setTransform(zoom,0,0,zoom,mx*zoom,my*zoom);
    context.fill(shape,'evenodd');
    // La línea forma parte del volumen: el bisel empieza en su borde exterior.
    if (line) { context.lineWidth = line; context.stroke(shape); }
    const alpha = context.getImageData(0,0,w,h).data, inside = new Uint8Array(size);
    for (let i = 0; i < size; i++) inside[i] = alpha[i*4+3] > 127 ? 1 : 0;
    const deep = distances(inside,w,h);
    for (let i = 0; i < size; i++) inside[i] = 1-inside[i];
    const out = distances(inside,w,h), smooth = new Float32Array(size), column = new Float32Array(size);
    // El borde escalonado del trazado dejaría rayas en las curvas: la dirección se toma de un campo suavizado.
    for (let i = 0; i < size; i++) smooth[i] = deep[i]-out[i];
    for (let pass = 0; pass < 7; pass++) {
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) column[i] = (smooth[i-(x ? 1 : 0)]+2*smooth[i]+smooth[i+(x < w-1 ? 1 : 0)])/4;
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) smooth[i] = (column[i-(y ? w : 0)]+2*column[i]+column[i+(y < h-1 ? w : 0)])/4;
    }
    const profile = profiles[bevel.type] ?? profiles.circle, reach = bevel.w*zoom, steep = bevel.h/bevel.w;
    const slopes = profile.map(angle => Math.atan(Math.tan(angle*Math.PI/180)*steep));
    const at = (x: number,y: number) => smooth[Math.max(0,Math.min(h-1,y))*w+Math.max(0,Math.min(w-1,x))];
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const depth = Math.max(0,deep[i]-.5);
      if (depth >= reach) { light.set(flat,i*6); continue; }
      const gx = at(x-1,y)-at(x+1,y)+(at(x-1,y-1)+at(x-1,y+1)-at(x+1,y-1)-at(x+1,y+1))/2, gy = at(x,y-1)-at(x,y+1)+(at(x-1,y-1)+at(x+1,y-1)-at(x-1,y+1)-at(x+1,y+1))/2;
      const norm = Math.hypot(gx,gy), place = depth/reach*slopes.length-.5, low = Math.max(0,Math.floor(place)), part = Math.max(0,place-low);
      const angle = slopes[low]*(1-part)+(slopes[low+1] ?? 0)*part, side = norm ? Math.sin(angle)/norm : 0;
      shade(relief,gx*side,gy*side,Math.cos(angle),light,i*6);
    }
  } else for (let i = 0; i < size; i++) light.set(flat,i*6);
  const image = context.createImageData(w,h), data = image.data;
  const layer = (mode: Layer['mode'],value: (multiply: number,add: number,k: number) => number): Layer => {
    for (let i = 0; i < size; i++) { for (let k = 0; k < 3; k++) data[i*4+k] = Math.max(0,Math.min(1,value(light[i*6+k],light[i*6+3+k],k)))*255+.5; data[i*4+3] = 255; }
    context.putImageData(image,0,0);
    return {mode,url:canvas.toDataURL()};
  };
  const layers = base ? [layer('normal',(multiply,add,k) => base[k]/255*multiply+add)]
    : [layer('multiply',multiply => multiply),layer('color-dodge',multiply => multiply > 1 ? 1-1/multiply : 0),layer('plus-lighter',(_,add) => add)];
  if (cache.size > 200) cache.clear();
  cache.set(key,layers);
  return layers;
}
const zoomOf = (width: number,height: number) => Math.min(2,Math.sqrt(7e5/(width*height)),1600/Math.max(width,height));
/** Margen de las imágenes, en unidades de la forma. */
export function reliefMargin(width: number,height: number,line = 0) {
  const zoom = zoomOf(width,height), pad = (length: number) => (Math.ceil((length+line+2/zoom)*zoom)/zoom-length)/2;
  return [pad(width),pad(height)];
}
