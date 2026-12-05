import type { DataNode } from './data-types.ts';

export const pathKey = (name: string) => /^[\p{L}_$][\p{L}\d_$]*$/u.test(name) ? '.' + name : '[' + JSON.stringify(name) + ']';

interface Ancestor { value: object; parent?: Ancestor }
export function objectTree(value: unknown, asText: (input: unknown) => string, path = '$', key = 'raíz', ancestors?: Ancestor): DataNode {
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    for (let item = ancestors; item; item = item.parent) {
      if (item.value === value) return { key, path, type: 'meta', label: 'Referencia circular', copy: () => asText(value) };
    }
    const array = Array.isArray(value);
    const keys = Object.keys(value);
    return {
      key, path, type: array ? 'array' : 'object', label: array ? '[' + keys.length + ']' : '{' + keys.length + '}',
      count: keys.length, copy: () => asText(value),
      children: () => keys.map(name => objectTree((value as Record<string, unknown>)[name], asText,
        path + (array ? '[' + name + ']' : pathKey(name)), name, { value, parent: ancestors })),
    };
  }
  const type = value === null || value === undefined ? 'null' : typeof value === 'number' || typeof value === 'bigint' ? 'number'
    : typeof value === 'boolean' ? 'boolean' : 'string';
  const display = value instanceof Date ? value.toISOString() : value;
  return { key, path, type, label: type === 'string' ? JSON.stringify(display) : String(value ?? 'null'), copy: () => String(display ?? 'null') };
}
