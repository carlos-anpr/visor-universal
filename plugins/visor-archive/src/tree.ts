/** Lógica pura del árbol de un archivo comprimido: sin DOM, testeable con node:test. */

export interface ArchiveEntry {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  compressedSize: number;
  modifiedMs: number;
  encrypted: boolean;
}

export interface ArchiveListing {
  format: 'zip' | 'tar' | 'tar.gz' | 'gz';
  totalEntries: number;
  totalFiles: number;
  totalDirs: number;
  totalSize: number;
  totalCompressedSize: number;
  entries: ArchiveEntry[];
}

export interface ArchiveExtractResult {
  extractedFiles: number;
  totalBytes: number;
  destDir: string;
}

export interface ArchiveTreeNode {
  name: string;
  /** Ruta normalizada con `/`; la raíz es `''`. */
  path: string;
  isDir: boolean;
  /** Tamaño propio en archivos; agregado (suma de descendientes) en carpetas. */
  size: number;
  compressedSize: number;
  modifiedMs: number;
  /** `true` si la propia entrada lo está o si algún descendiente lo está. */
  encrypted: boolean;
  /** Archivos en la subárbol (incluye al propio nodo si es un archivo). */
  fileCount: number;
  /** Carpetas descendientes (no incluye al propio nodo). */
  dirCount: number;
  entry: ArchiveEntry | undefined;
  children: ArchiveTreeNode[];
}

export type SortKey = 'name' | 'size' | 'compressedSize' | 'modifiedMs';
export type SortDirection = 'asc' | 'desc';
export type EntryKind = 'folder' | 'pdf' | 'word' | 'sheet' | 'image' | 'code' | 'archive' | 'generic';

export interface Breadcrumb {
  label: string;
  path: string;
}

export interface FolderItemsOptions {
  sortKey?: SortKey;
  direction?: SortDirection;
}

/** Normaliza una ruta del archivo: separadores `/`, sin `./` inicial ni barras repetidas. */
export function normalizePath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

export function parentDir(path: string): string {
  const clean = normalizePath(path);
  const index = clean.lastIndexOf('/');
  return index >= 0 ? clean.slice(0, index) : '';
}
export const parentPath = parentDir;

export function baseName(path: string): string {
  const clean = normalizePath(path);
  const index = clean.lastIndexOf('/');
  return index >= 0 ? clean.slice(index + 1) : clean;
}

export function extensionOf(path: string): string {
  const name = baseName(path);
  const index = name.lastIndexOf('.');
  return index > 0 ? name.slice(index + 1).toLowerCase() : '';
}

const kindByExtension = new Map<string, EntryKind>();
function registerKind(kind: EntryKind, extensions: string[]): void {
  for (const ext of extensions) kindByExtension.set(ext, kind);
}
registerKind('pdf', ['pdf']);
registerKind('word', ['doc', 'docx', 'odt', 'rtf']);
registerKind('sheet', ['xls', 'xlsx', 'ods', 'csv']);
registerKind('image', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif', 'tif', 'tiff']);
registerKind('archive', ['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar']);
registerKind('code', [
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'json', 'html', 'htm', 'css', 'scss', 'xml', 'yml', 'yaml',
  'md', 'py', 'java', 'c', 'h', 'cpp', 'hpp', 'cs', 'go', 'rs', 'php', 'rb', 'sh', 'sql', 'txt',
]);

export function kindOf(pathOrName: string): EntryKind {
  return kindByExtension.get(extensionOf(pathOrName)) ?? 'generic';
}
export const kindOfEntry = (item: { path: string; name?: string; isDir?: boolean }): EntryKind =>
  item.isDir ? 'folder' : kindOf(item.name ?? item.path);

/** Minúsculas y sin acentos: `Facturación` y `facturacion` se comparan igual. */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}
export const withoutAccents = normalizeText;
export const foldText = normalizeText;

/** Filtra por nombre o ruta, sin acentos ni mayúsculas. Consulta vacía devuelve todo. */
export function searchEntries<T extends { path: string; name: string }>(items: T[], query: string): T[] {
  const needle = normalizeText(query);
  if (!needle) return [...items];
  return items.filter(item =>
    normalizeText(item.path).includes(needle) || normalizeText(item.name).includes(needle));
}
export const filterEntries = searchEntries;

/**
 * Comparador con carpetas siempre primero (también en orden descendente);
 * dentro de cada grupo manda la clave elegida.
 */
export function compareItems(
  a: { name: string; isDir: boolean; size: number; compressedSize: number; modifiedMs: number },
  b: { name: string; isDir: boolean; size: number; compressedSize: number; modifiedMs: number },
  key: SortKey = 'name',
  direction: SortDirection = 'asc',
): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
  const sign = direction === 'desc' ? -1 : 1;
  if (key === 'name') {
    return sign * a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true });
  }
  const diff = a[key] - b[key];
  if (diff !== 0) return sign * diff;
  return a.name.localeCompare(b.name, 'es', { sensitivity: 'base', numeric: true });
}
export const compareEntries = compareItems;

export function sortItems<T extends { name: string; isDir: boolean; size: number; compressedSize: number; modifiedMs: number }>(
  items: T[],
  key: SortKey = 'name',
  direction: SortDirection = 'asc',
): T[] {
  return [...items].sort((a, b) => compareItems(a, b, key, direction));
}
export const sortEntries = sortItems;
export const sortNodes = sortItems;

function newFolder(name: string, path: string): ArchiveTreeNode {
  return {
    name, path, isDir: true, size: 0, compressedSize: 0, modifiedMs: 0,
    encrypted: false, fileCount: 0, dirCount: 0, entry: undefined, children: [],
  };
}

function refreshNode(node: ArchiveTreeNode): void {
  if (!node.isDir) {
    node.fileCount = 1;
    node.dirCount = 0;
    return;
  }
  let size = 0;
  let compressedSize = 0;
  let modifiedMs = node.entry?.modifiedMs ?? 0;
  let encrypted = node.entry?.encrypted ?? false;
  let fileCount = 0;
  let dirCount = 0;
  for (const child of node.children) {
    refreshNode(child);
    size += child.size;
    compressedSize += child.compressedSize;
    modifiedMs = Math.max(modifiedMs, child.modifiedMs);
    encrypted = encrypted || child.encrypted;
    fileCount += child.fileCount;
    dirCount += child.dirCount + (child.isDir ? 1 : 0);
  }
  node.size = size;
  node.compressedSize = compressedSize;
  node.modifiedMs = modifiedMs;
  node.encrypted = encrypted;
  node.fileCount = fileCount;
  node.dirCount = dirCount;
}

/**
 * Construye el árbol virtual creando las carpetas intermedias implícitas
 * (un ZIP puede no traer entradas de directorio) y calculando los agregados.
 */
export function buildTree(entries: ArchiveEntry[]): ArchiveTreeNode {
  const root = newFolder('', '');
  for (const raw of entries) {
    const isDir = raw.isDir || /[/\\]$/.test(raw.path);
    const path = normalizePath(raw.path);
    if (!path) continue;
    const parts = path.split('/').filter(Boolean);
    const entry: ArchiveEntry = {
      path,
      name: raw.name || parts[parts.length - 1] || '',
      isDir,
      size: raw.size || 0,
      compressedSize: raw.compressedSize || 0,
      modifiedMs: raw.modifiedMs || 0,
      encrypted: Boolean(raw.encrypted),
    };
    let node = root;
    const isFileEntry = !isDir;
    const lastIndex = parts.length - 1;
    for (let i = 0; i < parts.length; i++) {
      const leaf = i === lastIndex;
      const partPath = parts.slice(0, i + 1).join('/');
      let child = node.children.find(candidate => candidate.name === parts[i]);
      if (!child) {
        child = leaf && isFileEntry
          ? {
              name: parts[i]!, path: partPath, isDir: false, size: entry.size,
              compressedSize: entry.compressedSize, modifiedMs: entry.modifiedMs,
              encrypted: entry.encrypted, fileCount: 1, dirCount: 0, entry, children: [],
            }
          : newFolder(parts[i]!, partPath);
        node.children.push(child);
      } else if (leaf && isFileEntry && !child.isDir) {
        child.size = entry.size;
        child.compressedSize = entry.compressedSize;
        child.modifiedMs = entry.modifiedMs;
        child.encrypted = entry.encrypted;
        child.entry = entry;
      }
      if (leaf && child.isDir) {
        child.entry = entry;
        if (entry.modifiedMs) child.modifiedMs = entry.modifiedMs;
        if (entry.encrypted) child.encrypted = true;
      }
      node = child;
      if (!leaf && !node.isDir) break;
    }
  }
  refreshNode(root);
  return root;
}
export const buildArchiveTree = buildTree;
export const createTree = buildTree;

export function getNode(tree: ArchiveTreeNode, dir: string): ArchiveTreeNode | undefined {
  const clean = normalizePath(dir);
  if (!clean) return tree;
  let node = tree;
  for (const part of clean.split('/').filter(Boolean)) {
    const next = node.children.find(candidate => candidate.name === part);
    if (!next) return undefined;
    node = next;
  }
  return node;
}
export const findFolder = getNode;

/** Hijos de una carpeta, ordenados por nombre con las carpetas primero por defecto. */
export function getFolderItems(
  tree: ArchiveTreeNode,
  currentDir: string,
  options?: FolderItemsOptions,
): ArchiveTreeNode[] {
  const folder = getNode(tree, currentDir);
  if (!folder || !folder.isDir) return [];
  return sortItems(folder.children, options?.sortKey ?? 'name', options?.direction ?? 'asc');
}
export const folderItems = getFolderItems;
export const listFolder = getFolderItems;

/** Todos los nodos salvo la raíz, en orden de recorrido (padres antes que hijos). */
export function flattenTree(tree: ArchiveTreeNode): ArchiveTreeNode[] {
  const out: ArchiveTreeNode[] = [];
  const walk = (node: ArchiveTreeNode): void => {
    for (const child of node.children) {
      out.push(child);
      walk(child);
    }
  };
  walk(tree);
  return out;
}
export const allNodes = flattenTree;

/**
 * Migas para la barra superior: `getBreadcrumbs('docs/facturas', 'archivo.zip')`
 * devuelve `archivo.zip / docs / facturas`, cada una con su ruta destino.
 */
export function getBreadcrumbs(currentDir: string, rootName?: string): Breadcrumb[] {
  const clean = normalizePath(currentDir);
  const crumbs: Breadcrumb[] = [];
  if (rootName) crumbs.push({ label: rootName, path: '' });
  if (!clean) return crumbs;
  const parts = clean.split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    crumbs.push({ label: parts[i]!, path: parts.slice(0, i + 1).join('/') });
  }
  return crumbs;
}
export const breadcrumbs = getBreadcrumbs;

export function breadcrumbLabels(currentDir: string, rootName?: string): string[] {
  return getBreadcrumbs(currentDir, rootName).map(crumb => crumb.label);
}

/** `67` para 100 → 33 bytes; nunca negativo y `0` si el tamaño es 0. */
export function compressionPercent(size: number, compressedSize: number): number {
  if (!size || size <= 0) return 0;
  const percent = Math.round((1 - compressedSize / size) * 100);
  return Math.min(100, Math.max(0, percent));
}
export const compressionRatio = compressionPercent;

export function formatRatio(size: number, compressedSize: number): string {
  return `${compressionPercent(size, compressedSize)} %`;
}

export function formatEntryRatio(entry: { size: number; compressedSize: number }): string {
  return formatRatio(entry.size, entry.compressedSize);
}
export const formatCompressionRatio = formatEntryRatio;

const sizeUnits = ['B', 'KB', 'MB', 'GB', 'TB'];

/** `512 B`, `1,5 KB`, `3,1 MB`… con coma decimal en español. */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < sizeUnits.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = value.toLocaleString('es-ES', { maximumFractionDigits: 1 });
  return `${text} ${sizeUnits[unit]}`;
}
export const formatBytes = formatSize;

/** Fecha y hora locales en español (`14/12/2026, 10:30`); `—` si no hay fecha. */
export function formatDate(modifiedMs: number): string {
  if (!modifiedMs || !Number.isFinite(modifiedMs)) return '—';
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(modifiedMs));
}
export const formatDateTime = formatDate;

/** `ZIP · 42 archivos · 3,1 MB → 9,4 MB (67 %)` (comprimido → original). */
export function formatSummary(listing: ArchiveListing): string {
  const files = listing.totalFiles;
  const label = files === 1 ? '1 archivo' : `${files} archivos`;
  const ratio = formatRatio(listing.totalSize, listing.totalCompressedSize);
  return `${listing.format.toUpperCase()} · ${label} · ${formatSize(listing.totalCompressedSize)} → ${formatSize(listing.totalSize)} (${ratio})`;
}
export const summaryText = formatSummary;
export const formatListingSummary = formatSummary;
