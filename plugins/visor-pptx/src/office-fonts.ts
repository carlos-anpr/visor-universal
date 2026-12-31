import type { PluginHostContext } from '../../../ui/src/types';
import type { Presentation } from './pptx-parser';

/** Lee de una fuente TrueType/OpenType lo necesario para declararla: grosor, cursiva y revisión. */
export function describeFont(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let weight = 400, italic = false, revision = 0;
  for (let i = 0, count = view.getUint16(4); i < count; i++) {
    const at = 12+i*16, tag = String.fromCharCode(...bytes.subarray(at,at+4)), offset = view.getUint32(at+8);
    if (tag === 'OS/2') { weight = view.getUint16(offset+4); italic = !!(view.getUint16(offset+62) & 1); }
    if (tag === 'head') revision = view.getUint32(offset+4);
  }
  return {weight,italic,revision};
}

const loaded = new Map<string,Promise<void>>();
/** Aptos y otras fuentes de Microsoft 365 no se instalan en Windows: Office las guarda en su propia caché, de donde se leen. */
export async function loadOfficeFonts(host: PluginHostContext,deck: Presentation) {
  if (!host.officeFonts) return;
  const names = new Set<string>();
  for (const doc of [deck.doc,...deck.parts.values(),...deck.slides.map(slide => slide.doc)]) {
    for (const node of doc.querySelectorAll('[typeface]')) {
      const name = node.getAttribute('typeface')!;
      // Las tablas de fuentes por idioma del tema (<a:font script>) no cuentan como usadas.
      if (name && !name.startsWith('+') && node.localName !== 'font') names.add(name);
    }
  }
  const wanted = [...names].filter(name => !loaded.has(name));
  if (wanted.length) {
    const found = await host.officeFonts(wanted).catch(() => ({} as Record<string,string[]>));
    for (const name of wanted) loaded.set(name,declare(host,name,Object.hasOwn(found,name) ? found[name] : []));
  }
  await Promise.all([...names].map(name => loaded.get(name)));
}

async function declare(host: PluginHostContext,family: string,paths: string[]) {
  const best = new Map<string,{ bytes: Uint8Array; weight: number; italic: boolean; revision: number }>();
  for (const path of paths) {
    try {
      const bytes = await host.readFile(path), info = describeFont(bytes), key = info.weight+(info.italic ? 'i' : '');
      if (info.revision > (best.get(key)?.revision ?? -1)) best.set(key,{bytes,...info});
    } catch { /* Un archivo ilegible deja la fuente de sustitución. */ }
  }
  await Promise.all([...best.values()].map(async item => {
    const face = new FontFace(family,item.bytes.slice().buffer,{weight:String(item.weight),style:item.italic ? 'italic' : 'normal'});
    await face.load().then(() => document.fonts.add(face),() => undefined);
  }));
}
