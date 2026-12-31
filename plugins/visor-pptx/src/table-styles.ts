import definitions from './builtin-table-styles.json';
import { ns, xml } from './xml';

/** Los 64 estilos de tabla integrados de PowerPoint: mandan sobre la copia del archivo, que a veces está anticuada o falta. */
const ids = definitions.ids as unknown as Record<string,[number,number]>;
const cache = new Map<string,Element | undefined>();
export function builtinTableStyle(id: string): Element | undefined {
  const entry = Object.hasOwn(ids,id) ? ids[id] : undefined;
  if (entry && !cache.has(id)) cache.set(id,xml('<a:tblStyle xmlns:a="'+ns.a+'">'+definitions.bodies[entry[0]].replaceAll('accent#','accent'+entry[1])+'</a:tblStyle>').documentElement);
  return cache.get(id);
}
