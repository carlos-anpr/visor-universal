/** Utilidades de rutas internas de ZIP (siempre con `/`). */

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function dirOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index >= 0 ? path.slice(0, index + 1) : '';
}

/** Normaliza `a/./b/../c` → `a/c` y elimina `/` inicial. */
export function normalizePath(path: string): string {
  const out: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') {
      continue;
    }
    if (part === '..') {
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join('/');
}

/**
 * Resuelve `href` (relativo, posiblemente con `#fragmento`) respecto al
 * archivo `base`. Devuelve `null` para esquemas externos.
 */
export function resolveHref(base: string, href: string): { path: string; fragment: string } | null {
  const trimmed = href.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//')) {
    return null;
  }
  const hashIndex = trimmed.indexOf('#');
  const rawPath = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
  const fragment = hashIndex >= 0 ? safeDecode(trimmed.slice(hashIndex + 1)) : '';
  const withoutQuery = rawPath.split('?')[0] ?? '';
  if (withoutQuery === '') {
    return { path: normalizePath(base), fragment };
  }
  const joined = withoutQuery.startsWith('/') ? withoutQuery : dirOf(base) + withoutQuery;
  return { path: normalizePath(safeDecode(joined)), fragment };
}

/** Comparación en «orden natural»: `p2` < `p10`, sin distinguir mayúsculas. */
export function naturalCompare(a: string, b: string): number {
  const tokenize = (value: string) => value.toLowerCase().match(/\d+|\D+/g) ?? [];
  const ta = tokenize(a);
  const tb = tokenize(b);
  const length = Math.min(ta.length, tb.length);
  for (let index = 0; index < length; index += 1) {
    const x = ta[index]!;
    const y = tb[index]!;
    if (x === y) {
      continue;
    }
    const nx = /^\d/.test(x);
    const ny = /^\d/.test(y);
    if (nx && ny) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) {
        return diff;
      }
      if (x.length !== y.length) {
        return x.length - y.length;
      }
      continue;
    }
    return x < y ? -1 : 1;
  }
  return ta.length - tb.length;
}
