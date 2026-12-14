import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  breadcrumbLabels, buildTree, compressionPercent, extensionOf, flattenTree, formatDate,
  formatEntryRatio, formatRatio, formatSize, formatSummary, getBreadcrumbs, getFolderItems,
  getNode, kindOf, normalizePath, normalizeText, parentDir, searchEntries, sortItems,
} from '../src/tree.ts';

const entry = (path, size = 0, compressedSize = size, modifiedMs = 0, extra = {}) => ({
  path,
  name: path.replace(/[/\\]+$/, '').split(/[/\\]/).pop(),
  isDir: extra.isDir ?? /[/\\]$/.test(path),
  size,
  compressedSize,
  modifiedMs,
  encrypted: extra.encrypted ?? false,
});

// Sin entradas de directorio explícitas: las carpetas son implícitas.
const sample = () => [
  entry('docs/facturas/factura-enero.pdf', 1000, 300, 3000),
  entry('docs/facturas/factura-febrero.pdf', 2000, 600, 2000),
  entry('docs/presupuesto 2026.xlsx', 4000, 1000, 1000),
  entry('fotos/vacaciones playa.jpg', 8000, 7500, 4000, { encrypted: true }),
  entry('leeme.txt', 100, 90, 500),
];

test('crea carpetas intermedias implícitas y navega por ellas', () => {
  const tree = buildTree(sample());
  assert.deepEqual(getFolderItems(tree, '').map(n => n.name), ['docs', 'fotos', 'leeme.txt']);
  assert.deepEqual(getFolderItems(tree, 'docs').map(n => n.name), ['facturas', 'presupuesto 2026.xlsx']);
  assert.deepEqual(
    getFolderItems(tree, 'docs/facturas').map(n => n.name),
    ['factura-enero.pdf', 'factura-febrero.pdf'],
  );
  assert.equal(getNode(tree, 'docs/facturas/factura-enero.pdf').isDir, false);
  assert.deepEqual(getFolderItems(tree, 'no/existe'), []);
  assert.equal(flattenTree(tree).length, 8);
});

test('calcula tamaños agregados y contadores por carpeta', () => {
  const tree = buildTree(sample());
  const docs = getNode(tree, 'docs');
  assert.equal(docs.size, 7000);
  assert.equal(docs.compressedSize, 1900);
  assert.equal(docs.fileCount, 3);
  assert.equal(docs.dirCount, 1);
  assert.equal(docs.modifiedMs, 3000);
  const facturas = getNode(tree, 'docs/facturas');
  assert.equal(facturas.size, 3000);
  assert.equal(facturas.fileCount, 2);
  assert.equal(tree.size, 15100);
  assert.equal(tree.compressedSize, 9490);
  assert.equal(tree.fileCount, 5);
  assert.equal(tree.dirCount, 3);
  assert.equal(getNode(tree, 'fotos').encrypted, true);
  assert.equal(getNode(tree, 'docs').encrypted, false);
});

test('fusiona la entrada de directorio explícita con la carpeta implícita', () => {
  const tree = buildTree([
    entry('docs/', 0, 0, 999),
    entry('docs/a.txt', 10, 4, 100),
    entry('docs\\sub\\b.txt', 20, 8, 200),
  ]);
  const docs = getNode(tree, 'docs');
  assert.equal(docs.isDir, true);
  assert.equal(docs.modifiedMs, 999);
  assert.deepEqual(getFolderItems(tree, 'docs').map(n => n.name), ['sub', 'a.txt']);
  assert.equal(getNode(tree, 'docs/sub/b.txt').size, 20);
});

test('devuelve breadcrumbs con la raíz y las rutas destino', () => {
  assert.deepEqual(getBreadcrumbs('', 'archivo.zip'), [{ label: 'archivo.zip', path: '' }]);
  assert.deepEqual(getBreadcrumbs('docs/facturas', 'archivo.zip'), [
    { label: 'archivo.zip', path: '' },
    { label: 'docs', path: 'docs' },
    { label: 'facturas', path: 'docs/facturas' },
  ]);
  assert.deepEqual(breadcrumbLabels('docs/facturas'), ['docs', 'facturas']);
  assert.equal(parentDir('docs/facturas'), 'docs');
  assert.equal(parentDir('docs'), '');
  assert.equal(parentDir(''), '');
});

test('busca sin acentos ni mayúsculas, en la ruta completa', () => {
  const entries = sample();
  assert.deepEqual(searchEntries(entries, 'FACTURA').map(e => e.path), [
    'docs/facturas/factura-enero.pdf',
    'docs/facturas/factura-febrero.pdf',
  ]);
  assert.deepEqual(
    searchEntries([entry('Facturación 2026.pdf', 1)], 'facturacion 2026').map(e => e.path),
    ['Facturación 2026.pdf'],
  );
  assert.deepEqual(searchEntries(entries, 'playa').map(e => e.name), ['vacaciones playa.jpg']);
  assert.deepEqual(searchEntries(entries, 'presupuesto 2026').map(e => e.path), ['docs/presupuesto 2026.xlsx']);
  assert.deepEqual(searchEntries(entries, 'inexistente'), []);
  assert.equal(searchEntries(entries, '  ').length, entries.length);
  assert.equal(normalizeText('ÁÉÍÓÚ Ñandú'), 'aeiou nandu');
  const tree = buildTree(entries);
  assert.deepEqual(searchEntries(flattenTree(tree), 'facturas').filter(n => !n.isDir).length, 2);
});

test('ordena con las carpetas primero por nombre, tamaño, comprimido y fecha', () => {
  const entries = [
    entry('z.txt', 100, 90, 100),
    entry('carpeta/', 0, 0, 50),
    entry('a.txt', 9000, 100, 900),
    entry('media.txt', 500, 400, 500),
  ];
  assert.deepEqual(sortItems(entries, 'name', 'asc').map(e => e.name), ['carpeta', 'a.txt', 'media.txt', 'z.txt']);
  assert.deepEqual(sortItems(entries, 'name', 'desc').map(e => e.name), ['carpeta', 'z.txt', 'media.txt', 'a.txt']);
  assert.deepEqual(sortItems(entries, 'size', 'desc').map(e => e.path), ['carpeta/', 'a.txt', 'media.txt', 'z.txt']);
  assert.deepEqual(sortItems(entries, 'compressedSize', 'asc').map(e => e.name), ['carpeta', 'z.txt', 'a.txt', 'media.txt']);
  assert.deepEqual(sortItems(entries, 'modifiedMs', 'asc').map(e => e.name), ['carpeta', 'z.txt', 'media.txt', 'a.txt']);
  const original = [...entries];
  sortItems(entries, 'size', 'asc');
  assert.deepEqual(entries.map(e => e.path), original.map(e => e.path));
});

test('formatea tamaños, fechas y ratio en español', () => {
  assert.equal(formatSize(0), '0 B');
  assert.equal(formatSize(512), '512 B');
  assert.equal(formatSize(1023), '1023 B');
  assert.equal(formatSize(1024), '1 KB');
  assert.equal(formatSize(1536), '1,5 KB');
  assert.equal(formatSize(1048576), '1 MB');
  assert.equal(formatSize(1073741824), '1 GB');
  assert.equal(formatDate(0), '—');
  const stamp = new Date(2026, 11, 14, 10, 30).getTime();
  assert.match(formatDate(stamp), /14\/12\/2026/);
  assert.match(formatDate(stamp), /10:30/);
  assert.equal(compressionPercent(1000, 330), 67);
  assert.equal(formatRatio(1000, 330), '67 %');
  assert.equal(formatEntryRatio({ size: 1000, compressedSize: 330 }), '67 %');
  assert.equal(formatRatio(0, 0), '0 %');
  assert.equal(formatRatio(100, 150), '0 %');
});

test('resume el listado como en la barra superior', () => {
  const listing = {
    format: 'zip', totalEntries: 45, totalFiles: 42, totalDirs: 3,
    totalSize: 9 * 1048576, totalCompressedSize: 3 * 1048576, entries: [],
  };
  assert.equal(formatSummary(listing), 'ZIP · 42 archivos · 3 MB → 9 MB (67 %)');
  assert.equal(formatSummary({ ...listing, totalFiles: 1 }), 'ZIP · 1 archivo · 3 MB → 9 MB (67 %)');
});

test('normaliza rutas y clasifica por extensión', () => {
  assert.equal(normalizePath('./docs\\facturas//a.pdf'), 'docs/facturas/a.pdf');
  assert.equal(normalizePath('/docs/facturas/'), 'docs/facturas');
  assert.equal(extensionOf('foto.JPG'), 'jpg');
  assert.equal(kindOf('informe.pdf'), 'pdf');
  assert.equal(kindOf('hoja.xlsx'), 'sheet');
  assert.equal(kindOf('foto.png'), 'image');
  assert.equal(kindOf('app.ts'), 'code');
  assert.equal(kindOf('copia.zip'), 'archive');
  assert.equal(kindOf('desconocido.bin'), 'generic');
});
