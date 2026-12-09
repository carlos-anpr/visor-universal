/** Utilidades puras compartidas por el shell. Sin dependencias. */

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return character;
    }
  });
}

export const escapeAttr = escapeHtml;

export function normalizeExtension(value: string): string {
  return value.trim().toLowerCase().replace(/^\.+/, '');
}

export function baseName(filePath: string): string {
  const clean = filePath.replace(/[\\/]+$/, '');
  const index = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
  return index >= 0 ? clean.slice(index + 1) : clean;
}

export function dirName(filePath: string): string {
  const clean = filePath.replace(/[\\/]+$/, '');
  const index = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
  if (index <= 0) {
    return '';
  }
  return clean.slice(0, index);
}

export function extensionOf(filePath: string): string {
  const name = baseName(filePath);
  const index = name.lastIndexOf('.');
  if (index <= 0) {
    return '';
  }
  return normalizeExtension(name.slice(index + 1));
}

export function extensionLabel(extension: string): string {
  return extension ? `.${extension}` : 'sin extensión';
}

/**
 * Compara rutas de archivo del host.
 *
 * Windows (NTFS) no distingue mayúsculas, pero ext4/btrfs/XFS (Linux) sí: allí
 * `/x/Foto.JPG` y `/x/foto.jpg` son ficheros distintos, así que solo se pliegan
 * las mayúsculas en rutas con forma de Windows (letra de unidad o UNC).
 */
export function samePath(a: string, b: string): boolean {
  const normalize = (value: string) => {
    const posix = value.replace(/\\/g, '/').replace(/\/+$/, '');
    return /^(?:[a-z]:|\/\/)/i.test(posix) ? posix.toLowerCase() : posix;
  };
  return normalize(a) === normalize(b);
}

export function humanList(items: string[]): string {
  if (items.length === 0) {
    return '';
  }
  if (items.length === 1) {
    return items[0] ?? '';
  }
  if (items.length === 2) {
    return `${items[0]} y ${items[1]}`;
  }
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

export function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? singular : pluralForm;
}
