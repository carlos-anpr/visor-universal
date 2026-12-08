import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser, parseHTML } from 'linkedom';
import {
  BlobUrlRegistry,
  detectFormat,
  findInText,
  isComic,
  loadBook,
  naturalCompare,
  resolveHref,
  sanitizeCss,
  searchChapters
} from './.build/book.mjs';
import { buildCbz, buildEpub2, buildEpub3, buildFb2, buildFb2Cp1251 } from './fixtures.mjs';

const load = (bytes, fileName, urls = new BlobUrlRegistry()) => loadBook(bytes, { fileName, Parser: DOMParser, urls });

/** Texto que tendría el DOM tras insertar el HTML (debe coincidir con chapter.text). */
function domText(html) {
  const { document } = parseHTML(`<!doctype html><html><body><div id="r">${html}</div></body></html>`);
  return document.getElementById('r').textContent;
}

function flatToc(list, out = []) {
  for (const entry of list) {
    out.push(entry);
    flatToc(entry.children, out);
  }
  return out;
}

test('detecta el formato por contenido y extensión', () => {
  assert.equal(detectFormat(buildEpub3(), 'x.epub'), 'epub');
  assert.equal(detectFormat(buildEpub3(), 'sin-extension'), 'epub');
  assert.equal(detectFormat(buildFb2(), 'x.fb2'), 'fb2');
  assert.equal(detectFormat(buildCbz(), 'x.cbz'), 'cbz');
  assert.throws(() => detectFormat(new TextEncoder().encode('hola'), 'x.txt'));
});

test('EPUB 3: metadatos, portada, spine y CSS', () => {
  const urls = new BlobUrlRegistry();
  const book = load(buildEpub3(), 'moby.epub', urls);
  assert.equal(book.format, 'epub');
  assert.equal(book.title, 'Moby Dick sintético');
  assert.equal(book.author, 'Autora Ficticia');
  assert.equal(book.language, 'es');
  assert.equal(book.description, 'Una descripción');
  assert.match(book.coverUrl, /^blob:/);
  assert.equal(book.chapters.length, 3);
  // La imagen se reutiliza: portada y capítulo comparten la misma Blob URL.
  assert.ok(book.chapters[0].html.includes(`src="${book.coverUrl}"`));
  assert.equal(urls.size, 1);
  // Ruta con espacio codificado (%20) resuelta.
  assert.match(book.chapters[2].text, /Fin & epílogo/);
});

test('EPUB 3: índice desde nav.xhtml (epub:type="toc"), anidado y con fragmentos', () => {
  const book = load(buildEpub3(), 'moby.epub');
  assert.deepEqual(
    book.toc.map((entry) => [entry.title, entry.chapter]),
    [['Llamadme Ismael', 0], ['Trampas', 1], ['Parte final', 2]]
  );
  assert.deepEqual(book.toc[0].children[0], { title: 'La ballena', chapter: 0, fragment: 'ancla', children: [] });
  assert.equal(book.toc[2].children[0].title, 'Epílogo');
  assert.deepEqual(book.chapters.map((chapter) => chapter.title), ['Llamadme Ismael', 'Trampas', 'Epílogo']);
});

test('EPUB 2: índice desde toc.ncx, varios autores y portada por <meta name="cover">', () => {
  const book = load(buildEpub2(), 'dos.epub');
  assert.equal(book.title, 'Libro EPUB2');
  assert.equal(book.author, 'Uno, Dos');
  assert.match(book.coverUrl, /^blob:/);
  const flat = flatToc(book.toc).map((entry) => [entry.title, entry.chapter, entry.fragment ?? null]);
  assert.deepEqual(flat, [['Primero', 0, null], ['Sub', 0, 's'], ['Segundo', 1, null]]);
});

test('sanitización XSS estricta del HTML de los capítulos', () => {
  const book = load(buildEpub3(), 'moby.epub');
  const html = book.chapters[1].html;
  for (const forbidden of [/<script/i, /<iframe/i, /<object/i, /<form/i, /<input/i, /<svg/i, /<link/i,
    /\son\w+=/i, /javascript:/i, /tracker\.example/, /evil\.example/, /href=/i, /foreignObject/i, /oculto/]) {
    assert.doesNotMatch(html, forbidden, `no debe contener ${forbidden}`);
  }
  assert.match(html, /data-external="https:\/\/example\.com\/x"/);
  assert.match(html, /style="text-align: center"/); // color y url() eliminados
  assert.match(html, /id="uv-epub-peligro"/);
  // Enlace interno → capítulo 0 + fragmento.
  assert.match(html, /data-chapter="0" data-fragment="ancla"/);
  const c1 = book.chapters[0].html;
  assert.match(c1, /class="center"/); // clase uv-* filtrada
  assert.doesNotMatch(c1, /uv-active/);
  assert.match(c1, /<td colspan="2">celda<\/td>/);
});

test('el texto plano coincide exactamente con el texto del DOM renderizado', () => {
  for (const [bytes, name] of [[buildEpub3(), 'a.epub'], [buildEpub2(), 'b.epub'], [buildFb2(), 'c.fb2']]) {
    const book = load(bytes, name);
    for (const chapter of book.chapters) {
      assert.equal(domText(chapter.html), chapter.text, `${name} ${chapter.id}`);
    }
  }
});

test('CSS del libro: sin @import/@font-face/@media/url(), colores ni fuentes, acotado al contenedor', () => {
  const book = load(buildEpub3(), 'moby.epub');
  const css = book.css;
  assert.doesNotMatch(css, /@|url\(|color|font-family|behavior|12px|display: none/);
  // body { text-align: justify } se descarta: la alineación general la elige el lector.
  assert.doesNotMatch(css, /justify/);
  assert.match(css, /\.uv-epub-content p\.center, \.uv-epub-content #uv-epub-ancla \{ text-align: center; font-style: italic; \}/);
  assert.match(css, /\.uv-epub-content \.x \{ margin: 1em; \}/);
  assert.equal(sanitizeCss('a{color:red}</style><script>x</script>'), '');
});

test('FB2: metadatos, portada base64, secciones, índice anidado y notas', () => {
  const urls = new BlobUrlRegistry();
  const book = load(buildFb2(), 'viaje.fb2', urls);
  assert.equal(book.format, 'fb2');
  assert.equal(book.title, 'Viaje FB2');
  assert.equal(book.author, 'Ana M. Pérez');
  assert.equal(book.publisher, 'Editorial X');
  assert.equal(book.description, 'Resumen del viaje.');
  assert.match(book.coverUrl, /^blob:/);
  assert.deepEqual(book.chapters.map((chapter) => chapter.title), [
    'Viaje FB2',
    'Capítulo 1 La partida',
    'Capítulo 2',
    'Notas'
  ]);
  assert.equal(book.toc[1].children[0].title, '1.1 El puerto');
  assert.equal(book.toc[1].children[0].chapter, 1);
  assert.match(book.toc[1].children[0].fragment, /^fb2s-/);
  const c1 = book.chapters[1].html;
  assert.match(c1, /<em>amanecer<\/em>/);
  assert.match(c1, /<sup class="fb2-note"><a data-chapter="3" data-fragment="n1"/);
  assert.match(c1, /<img src="blob:/);
  const c2 = book.chapters[2].html;
  assert.doesNotMatch(c2, /javascript|href=/);
  assert.match(c2, /data-external="https:\/\/example.org"/);
  assert.match(c2, /class="fb2-v">Verso uno/);
  assert.equal(urls.size, 1); // el binario text/html se ignora
});

test('FB2 en windows-1251', () => {
  const book = load(buildFb2Cp1251(), 'ru.fb2');
  assert.equal(book.title, 'Привет');
});

test('CBZ: orden natural, sin basura, ComicInfo, índice y URLs bajo demanda', () => {
  const urls = new BlobUrlRegistry();
  const book = load(buildCbz(), 'comic.cbz', urls);
  assert.ok(isComic(book));
  assert.deepEqual(book.chapters.map((chapter) => chapter.path), ['p1.png', 'p2.png', 'P3.PNG', 'p10.png']);
  assert.equal(book.title, 'Serie #7');
  assert.equal(book.author, 'Guionista');
  assert.equal(book.toc.length, 4);
  assert.equal(urls.size, 0);
  assert.match(book.pageUrl(2), /^blob:/);
  assert.equal(book.pageUrl(2), book.pageUrl(2));
  assert.equal(urls.size, 1);
  assert.equal(book.pageUrl(99), undefined);

  const chaptered = load(buildCbz({ folders: true }), 'tomo.cbz');
  assert.deepEqual(chaptered.toc.map((entry) => [entry.title, entry.chapter, entry.children.length]), [
    ['Cap 1', 0, 2],
    ['Cap 2', 2, 1],
    ['Cap 10', 3, 1]
  ]);
});

test('búsqueda en todos los capítulos, sin distinguir mayúsculas ni acentos', () => {
  const book = load(buildEpub3(), 'moby.epub');
  const matches = searchChapters(book.chapters, 'ballena');
  assert.deepEqual(matches.map((match) => match.chapter), [0, 0, 0, 0, 0, 1, 1]);
  for (const match of matches) {
    assert.equal(book.chapters[match.chapter].text.slice(match.start, match.end).toLowerCase(), 'ballena');
  }
  assert.equal(searchChapters(book.chapters, 'EPILOGO').length, 1);
  assert.equal(searchChapters(book.chapters, '   ').length, 0);
  // Los bloques quedan separados: no hay coincidencias falsas entre párrafos/líneas de título.
  const fb2 = load(buildFb2(), 'viaje.fb2');
  assert.equal(searchChapters(fb2.chapters, 'Capítulo 1La').length, 0);
  assert.equal(searchChapters(fb2.chapters, 'puertoEl').length, 0);
  const found = findInText('Ñandú ñandu', 'NANDU');
  assert.deepEqual(found, [{ start: 0, end: 5 }, { start: 6, end: 11 }]);
});

test('Blob URLs: revokeAll() las revoca todas', async () => {
  const urls = new BlobUrlRegistry();
  const book = load(buildEpub3(), 'moby.epub', urls);
  const url = book.coverUrl;
  assert.ok(await (await fetch(url)).arrayBuffer());
  urls.revokeAll();
  assert.equal(urls.size, 0);
  await assert.rejects(fetch(url));
});

test('utilidades: rutas y orden natural', () => {
  assert.deepEqual(resolveHref('OEBPS/text/a.xhtml', '../img/x%20y.png#f'), { path: 'OEBPS/img/x y.png', fragment: 'f' });
  assert.deepEqual(resolveHref('a/b.xhtml', '#solo'), { path: 'a/b.xhtml', fragment: 'solo' });
  assert.equal(resolveHref('a/b.xhtml', 'javascript:alert(1)'), null);
  assert.deepEqual(['p10', 'p2', 'p1', 'P3'].sort(naturalCompare), ['p1', 'p2', 'P3', 'p10']);
});

test('errores claros con archivos dañados', () => {
  assert.throws(() => load(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), 'roto.epub'));
  assert.throws(() => load(new TextEncoder().encode('<FictionBook><description/></FictionBook>'), 'x.fb2'), /cuerpo/);
});
