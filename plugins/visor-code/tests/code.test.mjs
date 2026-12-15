import assert from 'node:assert/strict';
import test from 'node:test';
import { readText, writeText } from '../src/text-file.ts';
import { convertData, transformData, validateData } from '../src/data.ts';
import { formatXml } from '../src/xml-data.ts';
import { formatSource } from '../src/format-source.ts';
import { findMatches } from '../src/search-engine.ts';
import { secureDocument } from '../src/web-document.ts';
import { parseZoomPercent } from '../src/dom.ts';
import { remember, restore } from '../src/doc-state.ts';

test('codificaciones UTF-8 y UTF-16, BOM, CP1252 y finales de línea', () => {
  const cases = [
    { encoding: 'UTF-8', bom: false, eol: 'LF' }, { encoding: 'UTF-8', bom: true, eol: 'CRLF' },
    { encoding: 'UTF-16 LE', bom: true, eol: 'CRLF' }, { encoding: 'UTF-16 BE', bom: true, eol: 'CR' },
    { encoding: 'UTF-16 LE', bom: false, eol: 'LF' }, { encoding: 'UTF-16 BE', bom: false, eol: 'CRLF' },
    { encoding: 'Windows-1252', bom: false, eol: 'CRLF' },
  ];
  for (const format of cases) {
    const text = 'Visor Universal\nÁrea, ñ, € y œ.';
    const bytes = writeText(text, format);
    const decoded = readText(bytes);
    assert.deepEqual(decoded, { text, format });
    assert.deepEqual(writeText(decoded.text, decoded.format), bytes);
  }
  assert.throws(() => writeText('😀', cases.at(-1)), /Windows-1252/);
});

test('JSON y JSONC: formato léxico, diagnóstico y nombres ordenados como en el original', () => {
  const input = '{"10":18446744073709551615,"2":true,"lista":[1,{"c":"texto con espacios"}]}';
  const pretty = transformData(input, 'json');
  assert.match(pretty, /\n  "10": 18446744073709551615,\n  "2": true,/);
  assert.equal(transformData(pretty, 'json', true), input);
  const original = '{// comentario\n"lista": [1,2],\n}';
  assert.match(transformData(original, 'jsonc'), /\/\/ comentario/);
  assert.equal(transformData(original, 'jsonc', true), '{"lista":[1,2],}');
  assert.equal(validateData(original, 'json').error.line, 1);
  assert.equal(validateData('{\n "a": 1,\n "b": ]\n}', 'json').error.line, 3);
  assert.equal(validateData(input, 'json').root.children()[2].children()[1].children()[0].path, '$.lista[1].c');
  assert.match(convertData(input, 'json'), /18446744073709551615/);
  assert.throws(() => convertData('{"x":1,"x":2}', 'json'), /claves repetidas/);
});

test('YAML y TOML: validación, sangría y enteros grandes', () => {
  const yaml = 'lista: [uno, dos]\nimporte: 18446744073709551615\n';
  assert.match(transformData(yaml, 'yaml'), /lista:\n  - uno\n  - dos\nimporte: 18446744073709551615/);
  assert.equal(validateData(yaml, 'yaml').root.children()[0].children()[1].path, '$.lista[1]');
  assert.equal(validateData('a: 1\na: 2', 'yaml').error.line, 2);
  assert.throws(() => convertData(yaml, 'yaml'), /rango seguro/);
  assert.equal(convertData('lista: [a, b]', 'yaml'), '{\n  "lista": [\n    "a",\n    "b"\n  ]\n}');
  const recursive = validateData('ciclo: &x [*x]', 'yaml').root.children()[0].children()[0];
  assert.equal(recursive.label, 'Referencia circular');
  const toml = '[opciones]\nactivo=true\nlote=9007199254740993';
  assert.match(transformData(toml, 'toml'), /\[opciones\]\nactivo = true\nlote = 9007199254740993/);
  assert.equal(validateData(toml, 'toml').root.children()[0].children()[1].label, '9007199254740993');
  assert.equal(validateData('[a]\nvalor =', 'toml').error.line, 2);
});

test('XML conserva declaración, CDATA, espacios significativos y comentarios', () => {
  const xml = '<?xml version="1.0"?><!-- prólogo --><raiz z="1" a="2"><item/><nota><![CDATA[<a>]]></nota><p>Antes <b>negrita</b> después</p><s xml:space="preserve"> <i/> </s></raiz>';
  const pretty = formatXml(xml);
  assert.match(pretty, /^<\?xml version="1.0"\?>\n<!-- prólogo -->\n<raiz z="1" a="2">\n  <item\/>/);
  assert.match(pretty, /<nota><!\[CDATA\[<a>\]\]><\/nota>/);
  assert.match(pretty, /<p>Antes <b>negrita<\/b> después<\/p>/);
  assert.equal(formatXml(pretty, true), xml);
});

test('formateadores CSS, JS, TSX, HTML y SQL independientes del navegador', async () => {
  assert.match(await formatSource('a{color:red}', 'css'), /a \{\n  color: red;\n\}/);
  assert.match(await formatSource('const x={a:1};', 'js'), /const x = \{ a: 1 \};/);
  assert.match(await formatSource('const x:JSX.Element=<b/>', 'tsx'), /const x: JSX.Element = <b \/>;/);
  assert.match(await formatSource('<div><section><p>Prueba</p></section></div>', 'html'), /<div>\n  <section>\s*<p>Prueba<\/p>/);
  assert.match(await formatSource('select id,name from users where id=1;', 'sql'), /SELECT[\s\S]+FROM[\s\S]+WHERE/);
});

test('búsqueda literal, grupos, regex inválida y coincidencias vacías', () => {
  const input = { document: 'ABC-12\nabc-47\nABC-12', query: '^([A-Z]+)-(\\d+)$', regex: true, caseSensitive: true, replace: '$2:$1' };
  const found = findMatches(input);
  assert.equal(found.matches.length, 2);
  assert.equal(found.matches[0].substitute, '12:ABC');
  assert.equal(findMatches({ ...input, caseSensitive: false }).matches.length, 3);
  assert.ok(findMatches({ ...input, query: '[' }).error);
  assert.equal(findMatches({ ...input, document: '😀', query: '(?:)' }).matches.length, 2);
  assert.equal(findMatches({ ...input, document: 'uno.$[]', query: '.$[]', regex: false }).matches.length, 1);
});

test('HTML inerte limpia recursos de red y SVG mantiene formas locales', () => {
  const input = '<meta http-equiv=refresh content="0;url=https://example.invalid"><base href="https://example.invalid"><link rel=prefetch href="/s"><button onclick=alert(1)>X</button><a href="&#x68;ttps://example.invalid">Y</a><script src="/s"></script><script>1+1</script><img src="https://example.invalid/image" srcset="/r 1x"><iframe src="/r"></iframe><svg><use href="#local"></use></svg>';
  const passive = secureDocument(input, false);
  assert.doesNotMatch(passive, /example\.invalid|<base|<iframe|<script|onclick|srcset/);
  assert.match(passive, /<use href="#local">/);
  assert.match(passive, /script-src 'none'/);
  const active = secureDocument(input, true);
  assert.match(active, /<script>1\+1<\/script>/);
  assert.doesNotMatch(active, /src="\/[rs]"|allow-same-origin|unsafe-eval/);

  const scaled = secureDocument('<svg width="1200" height="700" viewBox="0 0 1200 700"><rect width="1200" height="700"/></svg>', false, true, 0.5);
  assert.doesNotMatch(scaled, /\bzoom:/);
  assert.match(scaled, /width:600px!important;height:350px!important/);

  const noViewBox = secureDocument('<svg width="240" height="120"><rect width="240" height="120"/></svg>', false, true, 0.5);
  assert.match(noViewBox, /viewBox="0 0 240 120"/);
  assert.match(noViewBox, /width:120px!important;height:60px!important/);

  const percentSvg = secureDocument('<svg width="100%" height="100%" viewBox="0 0 800 400"><circle r="50"/></svg>', false, true, 0.25);
  assert.match(percentSvg, /width:200px!important;height:100px!important/);

  assert.equal(parseZoomPercent('110%'), 110);
  assert.equal(parseZoomPercent('110'), 110);
  assert.equal(parseZoomPercent(' 75 % '), 75);
  assert.equal(parseZoomPercent('0'), undefined);
  assert.equal(parseZoomPercent('abc'), undefined);
});

test('LRU de 200 rutas y restauración según los modos compatibles', () => {
  const saved = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) },
  });
  try {
    for (let i = 0; i < 200; i++) remember('C:/Prueba/' + i, { zoom: 130, viewMode: 'tree', wrap: true });
    assert.deepEqual(restore('c:/prueba/0', ['code', 'tree'], 'code'), { zoom: 130, viewMode: 'tree', wrap: true });
    remember('C:/Prueba/200', { zoom: 200, viewMode: 'split', wrap: false });
    const data = JSON.parse(saved.get('uvcode:docState'));
    assert.equal(Object.keys(data).length, 200);
    assert.ok(data['c:/prueba/0']);
    assert.ok(!data['c:/prueba/1']);
    assert.equal(restore('C:/PRUEBA/200', ['code'], 'code').viewMode, 'code');
  } finally { delete globalThis.localStorage; }
});
