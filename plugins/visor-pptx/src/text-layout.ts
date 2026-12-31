/** Métrica vertical de PowerPoint: interlineado sencillo de 1,2 veces el cuerpo, repartido según ascendente y descendente. */
const cache = new Map<string,[number,number]>();
let context: CanvasRenderingContext2D | null | undefined;
function metrics(family: string): [number,number] {
  let found = cache.get(family);
  if (!found) {
    context ??= document.createElement('canvas').getContext('2d');
    if (context) context.font = '1000px '+family;
    const box = context?.measureText('H');
    found = [(box?.fontBoundingBoxAscent || 905)/1000,(box?.fontBoundingBoxDescent || 212)/1000];
    cache.set(family,found);
  }
  return found;
}
export const SINGLE = 1.2;
export type LineSpacing = { percent: number } | { px: number };
export function lineBox(family: string,size: number,spacing: LineSpacing) {
  const [ascent,descent] = metrics(family);
  const height = 'px' in spacing ? spacing.px : SINGLE*size*spacing.percent;
  const below = SINGLE*size*descent/(ascent+descent);
  const baseline = 'px' in spacing || spacing.percent > 1 ? .75*height : Math.max(.75*height,height-below);
  // Chromium redondea la caja de la fuente a píxeles enteros y la centra en la línea; `shift` lleva la base al lugar que usa PowerPoint.
  const top = Math.round(ascent*size), bottom = Math.round(descent*size);
  // `excess`: bajo la última línea PowerPoint sólo reserva el descendente, no el interlineado sobrante.
  return { height,excess:height-baseline-below,shift:baseline-(top+Math.floor((height-top-bottom)/2)) };
}
export const quoteFont = (name: string) => '"'+name.replace(/["\\\r\n]/g,'')+'"';
/** Sustituciones que aplica PowerPoint cuando una fuente no está instalada; el resto pasa a Calibri. */
const substitutes: Record<string,string> = {
  'helvetica neue':'Arial',helvetica:'Arial','liberation sans':'Arial','ms sans serif':'Arial',arimo:'Arial','dejavu sans':'Verdana',futura:'Century Gothic',
  palatino:'Palatino Linotype','myriad pro':'Segoe UI','lucida grande':'Segoe UI',courier:'Courier New','liberation mono':'Courier New',
  times:'Times New Roman','liberation serif':'Times New Roman',
};
export function fontStack(...names: string[]) {
  const list = names.filter(Boolean).flatMap(name => [name,substitutes[name.toLowerCase()] ?? '']).filter(Boolean);
  return [...new Set([...list,'Calibri'].map(quoteFont)),'Carlito','Arial','sans-serif'].join(', ');
}
const faux = new Map<string,boolean>();
/** ¿Carece la fuente de negrita propia? Entonces la simulada mide lo mismo que la normal. */
export function lacksBold(family: string) {
  let found = faux.get(family);
  if (found === undefined) {
    metrics(family);
    const width = (weight: string,text: string) => { if (!context) return 0; context.font = weight+' 200px '+family; return context.measureText(text).width; };
    const fixed = Math.abs(width('400','i')-width('400','M')) < .5;
    // En las de paso fijo el ancho no distingue: todas las habituales salvo Lucida Console traen negrita.
    found = fixed ? /^"lucida console"/i.test(family) : !!context && Math.abs(width('400','Modelo agns')-width('700','Modelo agns')) < .05;
    faux.set(family,found);
  }
  return found;
}
const advances = new Map<string,Map<string,number>>();
/**
 * PowerPoint redondea el avance de cada letra (con su ajuste de pares) a octavos de punto, y de ahí salen sus saltos de línea.
 * Devuelve lo que hay que sumar de media a cada letra y a cada espacio, en puntos, para ocupar lo mismo.
 */
/** Mayúsculas pequeñas: PowerPoint usa mayúsculas al 80 %, y el navegador las versalitas de la fuente, de otro ancho. */
export function smallCapsSpacing(text: string,font: string,size: number) {
  metrics('Calibri');
  if (!context || !text) return 0;
  const measure = (part: string,caps: 'normal' | 'small-caps' = 'normal') => { context!.fontVariantCaps = caps; const width = context!.measureText(part).width/1000; context!.fontVariantCaps = 'normal'; return width; };
  context.font = font.replace('{}','1000px'); context.fontKerning = 'none';
  let wanted = 0;
  for (const part of text.match(/\p{Ll}+|\P{Ll}+/gu) ?? []) wanted += /^\p{Ll}/u.test(part) ? measure(part.toUpperCase())*.8 : measure(part);
  return (wanted-measure(text,'small-caps'))*size/[...text].length;
}
export function gridSpacing(text: string,font: string,size: number,kerned: boolean) {
  // Las escrituras con letras enlazadas no admiten separación.
  if (!text || /[\u0590-\u109f\u1780-\u18af\ue000-\uf8ff\ud800-\udfff]/.test(text)) return;
  metrics('Calibri');
  if (!context) return;
  const key = font+kerned;
  let known = advances.get(key);
  if (!known) advances.set(key,known = new Map());
  let ready = false;
  const width = (part: string) => {
    let value = known.get(part);
    if (value === undefined) {
      if (!ready) { context!.font = font.replace('{}','1000px'); context!.fontKerning = kerned ? 'normal' : 'none'; ready = true; }
      known.set(part,value = context!.measureText(part).width/1000);
    }
    return value;
  };
  let letters = 0, spaces = 0, count = 0, gaps = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i], next = text[i+1];
    if (char < ' ') continue;
    const real = (next && kerned ? width(char+next)-width(next) : width(char))*size, extra = Math.floor(real*8+.5)/8-real;
    if (char === ' ' || char === '\u00a0') { spaces += extra; gaps++; } else { letters += extra; count++; }
  }
  return {letter:count ? letters/count : 0,space:gaps ? spaces/gaps : 0};
}
/** Medidor de texto (en puntos) para componer diagramas. */
export function textMeasure(family: string) {
  const [ascent,descent] = metrics(family), known = new Map<string,number>();
  const width = (text: string,size: number,bold: boolean) => {
    const key = (bold ? 'b' : 'n')+text;
    let value = known.get(key);
    if (value === undefined && context) { context.font = (bold ? 'bold ' : '')+'1000px '+family; known.set(key,value = context.measureText(text).width/1000); }
    return (value ?? text.length*.5)*size;
  };
  return Object.assign(width,{line:ascent+descent});
}
export const isSymbolFont = (name: string) => /^(wingdings|webdings|symbol)/i.test(name);
