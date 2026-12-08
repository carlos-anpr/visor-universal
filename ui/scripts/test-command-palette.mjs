import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: "export * from './command-palette.ts';",
    resolveDir: fileURLToPath(new URL('../src/', import.meta.url))
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false
});

const {
  normalizeSearchText,
  scorePaletteMatch,
  CommandPaletteUI
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
);

test('normalizeSearchText lowercases and strips diacritics', () => {
  assert.equal(normalizeSearchText('Canción ÑANDÚ'), 'cancion nandu');
  assert.equal(normalizeSearchText('  Árbol Épsilon ÍÓÚÜ  '), '  arbol epsilon iouu  ');
  assert.equal(normalizeSearchText(''), '');
  assert.equal(normalizeSearchText(null), '');
  assert.equal(normalizeSearchText(undefined), '');
});

test('scorePaletteMatch ranks exact > prefix > word boundary > substring > fuzzy', () => {
  const exact = scorePaletteMatch('informe', 'informe');
  const prefix = scorePaletteMatch('informe', 'informe anual');
  const wordBoundary = scorePaletteMatch('informe', 'el informe final');
  const substring = scorePaletteMatch('informe', 'elinforme final');
  const fuzzy = scorePaletteMatch('ifr', 'informe');

  assert.ok(exact > prefix, `exact ${exact} > prefix ${prefix}`);
  assert.ok(prefix > wordBoundary, `prefix ${prefix} > word boundary ${wordBoundary}`);
  assert.ok(
    wordBoundary > substring,
    `word boundary ${wordBoundary} > substring ${substring}`
  );
  assert.ok(substring > fuzzy, `substring ${substring} > fuzzy ${fuzzy}`);
  assert.ok(fuzzy > 0, `fuzzy ${fuzzy} > 0`);
});

test('scorePaletteMatch returns 0 for no match and 1 for an empty query', () => {
  assert.equal(scorePaletteMatch('zzz', 'informe'), 0);
  assert.equal(scorePaletteMatch('', 'cualquier texto'), 1);
  assert.equal(scorePaletteMatch('   ', 'cualquier texto'), 1);
  assert.equal(scorePaletteMatch('informe', ''), 0);
});

test('scorePaletteMatch uses secondary text with a lower weight', () => {
  const secondaryExact = scorePaletteMatch('informe', 'documento', 'informe');
  const primaryExact = scorePaletteMatch('informe', 'informe', 'documento');

  assert.ok(secondaryExact > 0);
  assert.ok(primaryExact > secondaryExact);
  assert.equal(scorePaletteMatch('nada', 'documento', 'ruta'), 0);
});

test('scorePaletteMatch handles > action mode and punctuation', () => {
  assert.equal(scorePaletteMatch('>', 'Abrir documento'), 1);
  assert.equal(
    scorePaletteMatch('>abrir', 'Abrir documento'),
    scorePaletteMatch('abrir', 'Abrir documento')
  );
  assert.equal(scorePaletteMatch('>xyz', 'Abrir documento'), 0);
  assert.equal(scorePaletteMatch('index.html', 'index html'), 1000);
  assert.equal(scorePaletteMatch('index html', 'index.html'), 1000);
});

test('scorePaletteMatch is accent-insensitive for queries and candidates', () => {
  assert.ok(scorePaletteMatch('cancion', 'Canción de prueba') > 0);
  assert.ok(scorePaletteMatch('canción', 'cancion de prueba') > 0);
  assert.ok(scorePaletteMatch('nandu', 'Ñandú') > 0);
});

test('CommandPaletteUI is constructible without touching the DOM until open()', () => {
  const callbacks = {
    getData: () => ({ tabs: [], groups: [], recent: [], actions: [] }),
    onSelectTab: () => {},
    onToggleGroup: () => {},
    onOpenRecent: () => {},
    onRunAction: () => {}
  };
  const palette = new CommandPaletteUI({}, callbacks);
  assert.equal(palette.isOpen(), false);
  palette.refresh();
  palette.close();
  palette.destroy();
  assert.equal(palette.isOpen(), false);
});
