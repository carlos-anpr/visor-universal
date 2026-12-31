import { child, num } from './xml';

/*
 * Gráficos con volumen. El fondo, la proyección y el sombreado siguen reglas medidas en PowerPoint: con ejes en ángulo
 * recto el fondo se desplaza según el seno de cada giro; si no, hay una cámara en perspectiva.
 */

export type Box = { x: number; y: number; w: number; h: number };
export type Point = [number,number];
/** Lleva un punto del espacio del gráfico (0…1 en ancho, alto y fondo) al papel. */
export type Space = { at: (x: number,y: number,z: number) => Point; right: boolean };

/** Fracción oscura de cada cara respecto al color de la serie. */
export const TOP = .76, SIDE = .645;
export const RELATIVE_GAP = 1.5;

export interface Solid { rows: number; lanes: number; gap: number; count: number; horizontal: boolean; gapDepth: number; /** Las áreas llegan de borde a borde. */ edge?: boolean }
/** Fondo del gráfico respecto a su frente. */
export const depthOf = (view: Element | undefined,solid: Solid) => solid.rows*(1+solid.gapDepth)*num(child(view,'depthPercent'),'val',100)/100/solid.count/(solid.lanes+solid.gap);

export function spaceOf(view: Element | undefined,box: Box,solid: Solid): Space {
  const rotX = num(child(view,'rotX'),'val',15), turn = num(child(view,'rotY'),'val',20)%360, rotY = turn > 180 ? turn-360 : turn;
  const angled = child(view,'rAngAx'), straight = !angled || !['0','false'].includes(angled.getAttribute('val') ?? '1');
  const deep = depthOf(view,solid);
  const a = rotX*Math.PI/180, b = Math.max(-80,Math.min(80,rotY))*Math.PI/180, right = b >= 0;
  if (straight) {
    const sx = Math.sin(a), sy = Math.sin(b);
    let w: number, h: number, depth: number;
    if (solid.horizontal) { h = box.h/(1+deep*Math.abs(sx)); depth = deep*h; w = box.w-depth*Math.abs(sy); }
    else { w = box.w/(1+deep*Math.abs(sy)); depth = deep*w; h = box.h-depth*Math.abs(sx); }
    if (solid.rows > 1 && !solid.horizontal) {
      // Con varias filas, la altura guarda proporción con la base y el conjunto queda centrado.
      const tall = 1.02*box.h/box.w*(1+deep)/2*num(child(view,'hPercent'),'val',100)/100;
      w = Math.min(box.w/(1+deep*Math.abs(sy)),box.h/(tall+deep*Math.abs(sx))); depth = deep*w; h = tall*w;
      const sideways = (box.w-w-depth*Math.abs(sy))*.4, spare = (box.h-h-depth*Math.abs(sx))/2;
      box = {...box,x:box.x+sideways,y:box.y+spare,h:box.h-spare*2};
    }
    const left = box.x+(right ? 0 : depth*-sy), foot = box.y+box.h-(sx < 0 ? depth*-sx : 0);
    return {right,at:(x,y,z) => [left+x*w+z*depth*sy,foot-y*h-z*depth*sx]};
  }
  const shape = solid.rows > 1 ? (1+deep)/2*(solid.edge ? 1-1.4/solid.count : 1) : 1.07/(1+.685*deep);
  const tall = shape*box.h/box.w*num(child(view,'hPercent'),'val',100)/100, far = 2.23*30/Math.max(5,num(child(view,'perspective'),'val',30));
  const raw = (x: number,y: number,z: number): Point => {
    const px = x-.5, py = (y-.5)*tall, pz = (z-.5)*deep, back = -px*Math.sin(b)+pz*Math.cos(b);
    const scale = far/(far-py*Math.sin(a)+back*Math.cos(a));
    return [(px*Math.cos(b)+pz*Math.sin(b))*scale,-(py*Math.cos(a)+back*Math.sin(a))*scale];
  };
  const corners = [0,1].flatMap(x => [0,1].flatMap(y => [0,1].map(z => raw(x,y,z))));
  const [x0,x1] = [Math.min(...corners.map(p => p[0])),Math.max(...corners.map(p => p[0]))], [y0,y1] = [Math.min(...corners.map(p => p[1])),Math.max(...corners.map(p => p[1]))];
  const zoom = Math.min(box.w/(x1-x0),box.h/(y1-y0)), ox = box.x+box.w/2-(x0+x1)/2*zoom, oy = box.y+box.h/2-(y0+y1)/2*zoom;
  return {right,at:(x,y,z) => { const p = raw(x,y,z); return [ox+p[0]*zoom,oy+p[1]*zoom]; }};
}

/** Franja de fondo que ocupa una fila de series. */
export const rowDepth = (solid: Solid,row: number): [number,number] => {
  const free = solid.gapDepth/2/(1+solid.gapDepth);
  return [(row+free)/solid.rows,(row+1-free)/solid.rows];
};
export const pathOf = (points: Point[],closed = true) => 'M'+points.map(p => p[0].toFixed(2)+' '+p[1].toFixed(2)).join('L')+(closed ? 'Z' : '');

export type Face = { d: string; shade: number; round?: boolean };
type Range = [number,number];
/** Caras visibles de una barra, en el orden en que deben pintarse. */
export function barFaces(space: Space,shape: string,x: Range,y: Range,z: Range,horizontal: boolean): Face[] {
  const { at, right } = space, side = right ? x[1] : x[0];
  if (shape === 'box' || !shape) return [
    {d:pathOf([at(side,y[0],z[0]),at(side,y[1],z[0]),at(side,y[1],z[1]),at(side,y[0],z[1])]),shade:SIDE},
    {d:pathOf([at(x[0],y[1],z[0]),at(x[1],y[1],z[0]),at(x[1],y[1],z[1]),at(x[0],y[1],z[1])]),shade:TOP},
    {d:pathOf([at(x[0],y[0],z[0]),at(x[1],y[0],z[0]),at(x[1],y[1],z[0]),at(x[0],y[1],z[0])]),shade:1}];
  const sharp = shape.startsWith('cone') || shape.startsWith('pyramid'), square = shape.startsWith('pyramid'), steps = square ? 4 : 36;
  const ring = (end: number,size: number): Point[] => Array.from({length:steps},(_,k) => {
    const angle = (k+(square ? .5 : 0))/steps*2*Math.PI, reach = square ? Math.SQRT1_2 : .5, u = .5+Math.cos(angle)*reach*size, v = .5+Math.sin(angle)*reach*size;
    const depth = z[0]+(z[1]-z[0])*v;
    return horizontal ? at(end,y[0]+(y[1]-y[0])*u,depth) : at(x[0]+(x[1]-x[0])*u,end,depth);
  });
  const [from,to] = horizontal ? x : y, base = ring(from,1), tip = ring(to,sharp ? .001 : 1);
  if (square) {
    const center = tip[0], order = [2,3].map(k => [base[k],base[(k+1)%4],center] as Point[]);
    return [{d:pathOf([base[3],base[0],center]),shade:SIDE},{d:pathOf(order[0]),shade:1}];
  }
  const faces: Face[] = [{d:pathOf(hull([...base,...tip])),shade:1,round:true}];
  if (!sharp) faces.push({d:pathOf(tip),shade:horizontal ? SIDE : TOP});
  return faces;
}
/** Envolvente convexa (Andrew). */
function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a,b) => a[0]-b[0] || a[1]-b[1]), turn = (o: Point,a: Point,b: Point) => (a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) { while (out.length > 1 && turn(out[out.length-2],out[out.length-1],p) <= 0) out.pop(); out.push(p); }
    return out.slice(0,-1);
  };
  return [...half(sorted),...half([...sorted].reverse())];
}
/** Triángulos de una superficie, del más lejano al más cercano, cortados por franjas de valor y con su luz. */
export function surfaceFaces(space: Space,heights: (number | undefined)[][],cuts: number[],deep: number,tall: number): { d: string; band: number; shade: number }[] {
  type Vertex = [number,number,number];
  const rows = heights.length, count = Math.max(0,...heights.map(row => row.length)), out: { d: string; band: number; shade: number }[] = [];
  const vertex = (row: number,k: number): Vertex | undefined => heights[row]?.[k] === undefined ? undefined : [count > 1 ? k/(count-1) : .5,heights[row][k]!,rows > 1 ? row/(rows-1) : .5];
  /** Parte del polígono con la altura por encima (o por debajo) de un corte. */
  const clip = (list: Vertex[],cut: number,above: boolean) => list.flatMap((p,i) => {
    const q = list[(i+1)%list.length], inP = above ? p[1] >= cut : p[1] <= cut, inQ = above ? q[1] >= cut : q[1] <= cut, t = (cut-p[1])/(q[1]-p[1]);
    return [...inP ? [p] : [],...inP !== inQ ? [p.map((v,n) => v+(q[n]-v)*t) as Vertex] : []];
  });
  const columns = Array.from({length:Math.max(0,count-1)},(_,k) => k);
  if (!space.right) columns.reverse();
  for (let row = rows-2; row >= 0; row--) for (const k of columns) {
    const a = vertex(row,k), b = vertex(row,k+1), c = vertex(row+1,k+1), d = vertex(row+1,k);
    if (!a || !b || !c || !d) continue;
    // Cada casilla se dobla por la diagonal más alta.
    const halves = a[1]+c[1] >= b[1]+d[1] ? [[a,c,d],[a,b,c]] : space.right ? [[a,b,d],[b,c,d]] : [[b,c,d],[a,b,d]];
    if (a[1]+c[1] < b[1]+d[1]) halves.sort((one,two) => two.reduce((sum,p) => sum+p[2],0)-one.reduce((sum,p) => sum+p[2],0));
    for (const [p,q,r] of halves) {
      const u = q.map((v,i) => v-p[i]), v = r.map((n,i) => n-p[i]);
      const scaled = (w: number[]) => [w[0],w[1]*tall,w[2]*deep], [e,f] = [scaled(u),scaled(v)];
      const normal = [e[1]*f[2]-e[2]*f[1],e[2]*f[0]-e[0]*f[2],e[0]*f[1]-e[1]*f[0]], size = Math.hypot(...normal) || 1, up = normal[1] < 0 ? -1 : 1;
      const shade = .42+.95*Math.max(0,(normal[0]*.72+normal[1]*.6-normal[2]*.35)*up/size);
      for (let band = 0; band < cuts.length-1; band++) {
        const part = clip(clip([p,q,r],cuts[band],true),cuts[band+1],false);
        if (part.length > 2) out.push({d:pathOf(part.map(([x,y,z]) => space.at(x,y,z))),band,shade});
      }
    }
  }
  return out;
}
/** Cuánta luz recibe la cara superior de un tramo inclinado: cuesta abajo hacia la derecha se aclara. */
export const slopeShade = (from: Point,to: Point) => {
  const angle = Math.atan2(to[1]-from[1],to[0]-from[0]);
  return Math.max(.6,Math.min(.92,TOP+angle*.12));
};
