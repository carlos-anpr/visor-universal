// Generadores de libros sintéticos para los tests (sin archivos binarios en el repo).
import { strToU8, zipSync } from 'fflate';

export const PNG_1X1 = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
  (c) => c.charCodeAt(0)
);

const XSS_CHAPTER = `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Peligro</title><script>window.__pwned = 1</script><link rel="stylesheet" href="../css/book.css"/></head>
<body onload="window.__pwned = 2">
  <h1 id="peligro">Capítulo con trampas</h1>
  <p onclick="alert(1)" style="color: red; text-align: center; background: url(javascript:alert(1))">Texto <a href="javascript:alert(1)">malicioso</a> y <a href="https://example.com/x">externo</a>.</p>
  <iframe src="https://evil.example"></iframe>
  <img src="x" onerror="alert(1)"/>
  <img src="https://tracker.example/pixel.png" alt="remota"/>
  <object data="evil.swf"></object>
  <svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><foreignObject><p>oculto</p></foreignObject></svg>
  <form action="https://evil.example"><input name="q"/></form>
  <p>Una ballena aparece aquí también: BALLENA.</p>
  <a href="cap1.xhtml#ancla">Volver al ancla</a>
</body></html>`;

export function buildEpub3() {
  const files = {
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`),
    'OEBPS/content.opf': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:12345</dc:identifier>
    <dc:title>Moby Dick sintético</dc:title>
    <dc:creator>Autora Ficticia</dc:creator>
    <dc:language>es</dc:language>
    <dc:description>&lt;p&gt;Una &lt;b&gt;descripción&lt;/b&gt;&lt;/p&gt;</dc:description>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="cover" href="images/cover.png" media-type="image/png" properties="cover-image"/>
    <item id="css" href="css/book.css" media-type="text/css"/>
    <item id="c1" href="text/cap1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/cap2.xhtml" media-type="application/xhtml+xml"/>
    <item id="c3" href="text/cap%203.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/></spine>
</package>`),
    'OEBPS/nav.xhtml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
<nav epub:type="landmarks"><ol><li><a href="text/cap2.xhtml">No es el índice</a></li></ol></nav>
<nav epub:type="toc"><ol>
  <li><a href="text/cap1.xhtml">Llamadme Ismael</a>
    <ol><li><a href="text/cap1.xhtml#ancla">La ballena</a></li></ol>
  </li>
  <li><a href="text/cap2.xhtml">Trampas</a></li>
  <li><span>Parte final</span><ol><li><a href="text/cap%203.xhtml">Epílogo</a></li></ol></li>
</ol></nav></body></html>`),
    'OEBPS/css/book.css': strToU8(`@import url("evil.css");
body { color: red; text-align: justify; font-family: Comic Sans; }
p.center, #ancla { text-align: center; background: url(javascript:alert(1)); font-size: 12px; font-style: italic; }
@font-face { font-family: X; src: url(x.ttf); }
@media screen { p { display: none; } }
.x { behavior: url(x.htc); margin: 1em; }`),
    'OEBPS/images/cover.png': PNG_1X1,
    'OEBPS/text/cap1.xhtml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Cap 1</title></head><body>
<h1>Capítulo uno</h1>
<p class="center uv-active">Llamadme Ismael. Hace unos años salí a navegar.</p>
<p><img src="../images/cover.png" alt="Ilustración"/></p>
<h2 id="ancla">La ballena</h2>
<p>La ballena blanca era enorme. Ballena, ballena y más ballena.</p>
<p><a href="cap2.xhtml">Ir al capítulo dos</a></p>
<pre>
primera línea de código</pre>
<table><tr><td colspan="2" onmouseover="x()">celda</td></tr></table>
</body></html>`),
    'OEBPS/text/cap2.xhtml': strToU8(XSS_CHAPTER),
    'OEBPS/text/cap 3.xhtml': strToU8(`<html><body><p>Fin &amp; epílogo sin XML estricto<br>con HTML laxo</p></body></html>`)
  };
  return zipSync(files);
}

export function buildEpub2() {
  const files = {
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(`<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
    'content.opf': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
  <dc:title>Libro EPUB2</dc:title><dc:creator opf:role="aut">Uno</dc:creator><dc:creator>Dos</dc:creator>
  <meta name="cover" content="cov"/>
</metadata>
<manifest>
  <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
  <item id="cov" href="img/c.png" media-type="image/png"/>
  <item id="a" href="a.html" media-type="application/xhtml+xml"/>
  <item id="b" href="b.html" media-type="application/xhtml+xml"/>
</manifest>
<spine toc="ncx"><itemref idref="a"/><itemref idref="b"/></spine></package>`),
    'toc.ncx': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>
  <navPoint id="n1" playOrder="1"><navLabel><text>Primero</text></navLabel><content src="a.html"/>
    <navPoint id="n2" playOrder="2"><navLabel><text>Sub</text></navLabel><content src="a.html#s"/></navPoint>
  </navPoint>
  <navPoint id="n3" playOrder="3"><navLabel><text>Segundo</text></navLabel><content src="b.html"/></navPoint>
</navMap></ncx>`),
    'img/c.png': PNG_1X1,
    'a.html': strToU8('<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Alfa</p><p id="s">Sub alfa</p></body></html>'),
    'b.html': strToU8('<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Beta</p></body></html>')
  };
  return zipSync(files);
}

export function buildFb2() {
  const png = btoa(String.fromCharCode(...PNG_1X1));
  return strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info>
  <genre>sf</genre>
  <author><first-name>Ana</first-name><middle-name>M.</middle-name><last-name>Pérez</last-name></author>
  <book-title>Viaje FB2</book-title>
  <annotation><p>Resumen del viaje.</p></annotation>
  <coverpage><image l:href="#cover.png"/></coverpage>
  <lang>es</lang>
</title-info><publish-info><publisher>Editorial X</publisher></publish-info></description>
<body>
  <title><p>Viaje FB2</p></title>
  <epigraph><p>Todo viaje empieza con un paso.</p><text-author>Anónimo</text-author></epigraph>
  <section id="s1">
    <title><p>Capítulo 1</p><p>La partida</p></title>
    <p>Salimos al <emphasis>amanecer</emphasis> con <strong>prisa</strong>.<a l:href="#n1" type="note">[1]</a></p>
    <section><title><p>1.1 El puerto</p></title><p>El puerto estaba lleno.</p></section>
    <image l:href="#cover.png"/>
  </section>
  <section>
    <title><p>Capítulo 2</p></title>
    <p>Llegamos a <a l:href="javascript:alert(1)">ninguna parte</a>. <a l:href="https://example.org">Web</a></p>
    <poem><stanza><v>Verso uno</v><v>Verso dos</v></stanza></poem>
    <p>El amanecer otra vez.</p>
  </section>
</body>
<body name="notes"><title><p>Notas</p></title>
  <section id="n1"><title><p>1</p></title><p>Nota sobre el amanecer.</p></section>
</body>
<binary id="cover.png" content-type="image/png">${png}</binary>
<binary id="evil" content-type="text/html">PHNjcmlwdD4=</binary>
</FictionBook>`);
}

export function buildFb2Cp1251() {
  // «Привет» en windows-1251 con declaración de codificación.
  const head = strToU8('<?xml version="1.0" encoding="windows-1251"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>');
  const title = Uint8Array.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
  const tail = strToU8('</book-title></title-info></description><body><section><p>texto</p></section></body></FictionBook>');
  const out = new Uint8Array(head.length + title.length + tail.length);
  out.set(head, 0);
  out.set(title, head.length);
  out.set(tail, head.length + title.length);
  return out;
}

export function buildCbz({ folders = false, pages = 0 } = {}) {
  const names = pages
    ? Array.from({ length: pages }, (_, index) => `pagina-${index + 1}.png`)
    : folders
      ? ['Cap 2/p1.png', 'Cap 1/p2.png', 'Cap 1/p1.png', 'Cap 10/p1.png']
      : ['p10.png', 'p2.png', 'p1.png', 'P3.PNG'];
  const files = {};
  for (const name of names) {
    files[name] = PNG_1X1;
  }
  files['__MACOSX/._p1.png'] = PNG_1X1;
  files['.hidden.png'] = PNG_1X1;
  files['notas.txt'] = strToU8('no es una página');
  files['ComicInfo.xml'] = strToU8(
    '<?xml version="1.0"?><ComicInfo><Series>Serie</Series><Number>7</Number><Writer>Guionista</Writer></ComicInfo>'
  );
  return zipSync(files);
}
