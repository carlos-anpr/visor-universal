import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const html = '<!doctype html><html lang="es"><meta charset="UTF-8"><link rel="stylesheet" href="/viewer.css"><style>html,body,#mount{margin:0;width:100%;height:100%}body{overflow:hidden}</style><main id="mount"></main><script type="module" src="/boot.js"></script></html>';
const boot = [
  'window.violations = []; window.output = []; window.notices = [];',
  'document.addEventListener("securitypolicyviolation", event => violations.push([event.violatedDirective, event.blockedURI]));',
  'const module = await import("/viewer.js");',
  'window.bothExports = module.default === module.createPlugin;',
  'window.openFile = async path => {',
  '  window.plugin?.destroy();',
  '  const ctx = { apiVersion: "1.0", pluginId: "visor.code", assetBaseUrl: location.origin + "/",',
  '    filePath: path, fileName: path.slice(1), theme: "light", setDirty: dirty => window.dirty = dirty,',
  '    setStatus: state => window.statusItems = state, notify: (...message) => notices.push(message),',
  '    readFile: async () => new Uint8Array(await (await fetch("/data" + path.toLowerCase())).arrayBuffer()),',
  '    pickSavePath: async name => "/copia/" + name, saveFile: async (bytes, target) => { output.push([target, Array.from(bytes)]); return target; },',
  '  };',
  '  window.plugin = await module.createPlugin(document.querySelector("#mount"), ctx);',
  '};',
  'window.ready = true;',
].join('\n');
const frameHtml = '<!doctype html><title>Ejemplo</title><style>body{color:rgb(24,62,110)}</style>' +
  '<meta http-equiv=refresh content="0;url=/blocked"><h1 id="demo">Documento</h1><a href="/blocked">Enlace</a><button id="leave">Navegar</button>' +
  '<img src="/blocked" alt=""><iframe src="/blocked"></iframe><script src="/blocked"></script>' +
  '<script>document.getElementById("demo").textContent="Script activo";try{parent.document.body.textContent="Fuga";}catch(e){document.body.dataset.isolated="sí";}' +
  'fetch("/blocked").catch(()=>document.body.dataset.offline="sí");document.getElementById("leave").onclick=()=>location.assign("/blocked");</script>';
const fixtures = {
  '/compacto.json': '{"grupo":[{"id":7,"nombre":"Pera"},{"id":8,"nombre":"Limón"}],"activo":true}',
  '/anotado.jsonc': '{ // notas útiles\n "activo":true,\n "lista":[1,2],\n}',
  '/datos.xml': '<?xml version="1.0"?><!-- prólogo --><raiz tipo="demo"><item id="x">A</item><item id="y"><![CDATA[<y>]]></item></raiz>',
  '/datos.yaml': 'modulo:\n  lista: [uno, dos]\n  habilitado: true\n',
  '/datos.toml': '[modulo]\nclave="texto"\nlista=[1,2]\n',
  '/pagina.html': frameHtml,
  '/grafico.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120"><rect id="figura" width="60" height="40" fill="#2277cc"/></svg>',
  '/codigo.js': 'const foo={mensaje:"Hola"}; function show(){return foo.mensaje;}',
  '/codigo.py': 'def greet():\n    return "¡Hola!"\n',
  '/codigo.css': '.aviso{color:red;padding:2px}',
  '/codigo.sql': "select id,nombre from clientes where pais='España';",
  '/ordenar.txt': 'zeta\nAlfa\nzeta\nbeta\n',
  '/occidental.log': Buffer.from([99, 97, 102, 233, 13, 10, 128, 13, 10]),
  '/grande.txt': Array.from({ length: 4000 }, (_, i) => 'línea ' + (i + 1)).join('\n'),
};

test('plugin completo en Edge con CSP estricta', { timeout: 100_000 }, async t => {
  const files = new Map([
    ['/', ['text/html', html]], ['/boot.js', ['text/javascript', boot]],
    ...Object.entries(fixtures).map(([name, text]) => ['/data' + name, ['application/octet-stream', text]]),
  ]);
  for (const [file, type] of [['viewer.js', 'text/javascript'], ['viewer.css', 'text/css'],
    ['preview-shell.html', 'text/html'], ['preview-shell.js', 'text/javascript']]) {
    files.set('/' + file, [type, await readFile(new URL('../dist/' + file, import.meta.url))]);
  }
  for (const name of await readdir(new URL('../dist/chunks/', import.meta.url))) {
    const bytes = await readFile(new URL('../dist/chunks/' + name, import.meta.url));
    assert.doesNotMatch(bytes.toString('utf8'), /\bnew Function\b|\beval\s*\(/);
    files.set('/chunks/' + name, ['text/javascript', bytes]);
  }
  assert.ok(files.get('/viewer.js')[1].length < 450_000);
  assert.doesNotMatch(files.get('/viewer.js')[1].toString('utf8'), /\bnew Function\b|\beval\s*\(|\.dom\.scrollIntoView\s*\(/);
  const served = [];
  const assets = createServer((req, res) => {
    served.push(req.url);
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = files.get(path);
    if (!file || !/^\/(?:viewer\.(?:js|css)|preview-shell\.(?:html|js)|chunks\/[\w.-]+\.js)$/.test(path)) {
      res.writeHead(404).end(); return;
    }
    res.writeHead(200, {
      'Content-Type': file[0], 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff',
    }).end(file[1]);
  });
  assets.listen(0, '127.0.0.1');
  await once(assets, 'listening');
  const pluginOrigin = 'http://127.0.0.1:' + assets.address().port;
  const server = createServer((req, res) => {
    served.push(req.url);
    const file = files.get(req.url);
    if (!file) { res.writeHead(404).end(); return; }
    const header = { 'Content-Type': file[0] };
    let response = file[1];
    if (req.url === '/') {
      header['Content-Security-Policy'] = "default-src 'none'; script-src 'self' " + pluginOrigin +
        "; style-src 'self' 'unsafe-inline' " + pluginOrigin + "; frame-src " + pluginOrigin +
        "; connect-src 'self'; img-src data:; worker-src blob:";
      response = html.replace('href="/viewer.css"', 'href="' + pluginOrigin + '/viewer.css"');
    } else if (req.url === '/boot.js') {
      response = boot.replace('import("/viewer.js")', 'import("' + pluginOrigin + '/viewer.js?v=1.1.0")')
        .replace('assetBaseUrl: location.origin + "/"', 'assetBaseUrl: "' + pluginOrigin + '/"');
    }
    res.writeHead(200, header).end(response);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.UV_TEST_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome'), headless: true });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const context = await browser.newContext({ viewport: { width: 1200, height: 780 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const page = await context.newPage();
    const errors = [], external = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (/^https?:/.test(request.url()) && ![origin, pluginOrigin].some(allowed => request.url().startsWith(allowed + '/'))) {
        external.push(request.url());
      }
    });
    await page.goto(origin);
    await page.waitForFunction(() => window.ready);
    assert.ok(await page.evaluate(() => bothExports));
    const open = name => page.evaluate(file => openFile(file), name);
    const tool = name => page.getByRole('button', { name, exact: true });
    const edit = page.getByRole('textbox', { name: 'Editor de código' });
    const source = () => page.locator('.cm-line').allTextContents().then(lines => lines.join('\n'));
    const tree = page.getByRole('tree');
    const row = path => tree.locator('[data-path=' + JSON.stringify(path) + ']');
    const valid = () => tool('Válido').waitFor();
    const errorAt = line => tool('Error (lín. ' + line + ')');
    const encoding = expected => page.waitForFunction(text => statusItems.right.startsWith(text), expected);

    await t.test('texto y registros solo descargan el núcleo del editor', async () => {
      const before = served.length;
      await open('/ordenar.txt');
      await open('/occidental.log');
      assert.match(await source(), /café/);
      assert.deepEqual(served.slice(before).filter(path => path.startsWith('/chunks/')), []);
      assert.ok(served.filter(path => path.startsWith('/chunks/')).every(path => path.startsWith('/chunks/chunk-')));
    });

    await t.test('JSON, JSONC, validación por línea, divisor y árbol con copiado', async () => {
      await open('/compacto.json');
      await valid();
      assert.equal(await source(), fixtures['/compacto.json']);
      assert.equal(await page.getByRole('textbox', { name: 'Zoom', exact: true }).inputValue(), '100 %');
      await tool('Pretty Print').click();
      await page.waitForFunction(() => document.querySelectorAll('.cm-line').length > 4);
      assert.match(await source(), /^\{\n  "grupo": \[/);
      await tool('Minificar').click();
      await page.waitForFunction(() => document.querySelectorAll('.cm-line').length === 1);
      assert.equal(await source(), fixtures['/compacto.json']);
      await tool('Dividida').click();
      const divider = page.getByRole('separator');
      const box = await divider.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + 35);
      await page.mouse.down();
      await page.mouse.move(box.x + 113, box.y + 35, { steps: 4 });
      await page.mouse.up();
      assert.ok(Number(await divider.getAttribute('aria-valuenow')) > 55);
      await tool('Árbol').click();
      await tool('Expandir todo').click();
      const filter = page.getByRole('textbox', { name: 'Filtrar claves o valores' });
      await filter.fill('limón');
      await row('$.grupo[1].nombre').waitFor();
      await row('$.grupo[0].nombre').waitFor({ state: 'detached' });
      await row('$.grupo[1].nombre').hover();
      await row('$.grupo[1].nombre').getByRole('button', { name: 'Copiar ruta', exact: true }).click();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '$.grupo[1].nombre');
      await row('$.grupo[1].nombre').getByRole('button', { name: 'Copiar valor', exact: true }).click();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Limón');
      await tool('Copiar como YAML').click();
      await page.waitForFunction(async () => /nombre: Limón/.test(await navigator.clipboard.readText()));
      await tool('Código').click();
      await edit.fill('{\n  "ok": 1,\n  "error": ]\n}');
      await errorAt(3).waitFor();
      await errorAt(3).click();
      assert.match(await page.evaluate(() => statusItems.left), /^Lín 3, Col /);
      assert.match(await page.locator('.uvcode-validation-note').textContent(), /valor|símbolo/i);
      await open('/anotado.jsonc');
      await valid();
      await tool('Pretty Print').click();
      await page.waitForFunction(() => document.querySelector('.cm-content').textContent.includes('notas útiles'));
      assert.match(await source(), /\/\/ notas útiles/);
    });

    await t.test('XML, YAML y TOML: formato, árbol y errores localizados', async () => {
      await open('/datos.xml');
      await valid();
      await tool('Formatear').click();
      await page.waitForFunction(() => document.querySelectorAll('.cm-line').length > 4);
      assert.match(await source(), /<!-- prólogo -->\n<raiz tipo="demo">\n  <item id="x">A<\/item>/);
      await tool('Árbol').click();
      await tool('Expandir todo').click();
      assert.match(await row('/raiz/item[2]/@id').textContent(), /"y"/);
      assert.match(await row('/raiz/item[2]/text()').textContent(), /CDATA/);
      await tool('Código').click();
      await edit.fill('<raiz>\n  <item>\n</raiz>');
      await errorAt(3).waitFor();
      for (const [file, key, expected, invalid] of [
        ['/datos.yaml', '$.modulo.lista[1]', 'dos', 'abc: true\nabc: false'],
        ['/datos.toml', '$.modulo.clave', 'texto', '[modulo]\nclave ='],
      ]) {
        await open(file);
        await valid();
        await tool('Formatear').click();
        await page.waitForFunction(part => document.querySelector('.cm-content').textContent.includes(part), file.endsWith('.yaml') ? '- dos' : 'clave = ');
        await tool('Árbol').click();
        await tool('Expandir todo').click();
        assert.match(await row(key).textContent(), new RegExp(expected));
        await tool('Código').click();
        await edit.fill(invalid);
        await errorAt(2).waitFor();
      }
    });

    await t.test('HTML y SVG aislados, tamaños de viewport y scripts solo por elección', async () => {
      await open('/pagina.html');
      const iframe = page.locator('.uvcode-iframe');
      assert.equal(await tool('Dividida').getAttribute('aria-pressed'), 'true');
      assert.equal(await iframe.getAttribute('sandbox'), '');
      assert.equal(await iframe.getAttribute('src'), null);
      const passive = page.frameLocator('.uvcode-iframe');
      assert.equal(await passive.locator('#demo').textContent(), 'Documento');
      assert.equal(await passive.getByRole('link', { name: 'Enlace' }).count(), 0);
      assert.equal(await passive.locator('iframe').count(), 0);
      await page.getByRole('combobox', { name: 'Tamaño de vista previa' }).selectOption({ label: 'Móvil (390 px)' });
      const mobile = await page.locator('.uvcode-web-frame').evaluate(node => node.getBoundingClientRect().width);
      assert.equal(mobile, 390);
      await page.getByRole('combobox', { name: 'Tamaño de vista previa' }).selectOption({ label: 'Escritorio (100 %)' });
      assert.ok(await page.locator('.uvcode-web-frame').evaluate(node => node.getBoundingClientRect().width) > 390);
      await tool('Vista previa').click();
      assert.equal(await edit.isVisible(), false);
      await tool('Código').click();
      await iframe.waitFor({ state: 'detached' });
      await tool('Dividida').click();
      await tool('Scripts').click();
      assert.equal(await iframe.getAttribute('sandbox'), 'allow-scripts');
      const wrapper = page.frameLocator('.uvcode-iframe');
      const active = wrapper.frameLocator('iframe');
      assert.equal(await active.locator('#demo').textContent(), 'Script activo');
      assert.equal(await active.locator('body').getAttribute('data-isolated'), 'sí');
      await active.locator('body[data-offline="sí"]').waitFor();
      await active.locator('#leave').click();
      await page.waitForFunction(() => true);
      assert.ok(!served.includes('/blocked'));
      await tool('Scripts').click();
      assert.equal(await passive.locator('#demo').textContent(), 'Documento');

      await open('/grafico.svg');
      assert.equal(await tool('Dividida').getAttribute('aria-pressed'), 'true');
      assert.equal(await iframe.getAttribute('sandbox'), '');
      assert.equal(await passive.locator('svg').getAttribute('width'), '240');
      assert.match(await page.locator('.uvcode-dimensions').textContent(), /240 × 120/);
      assert.equal(await page.locator('.uvcode-transparency').count(), 1);
      const mainZoom = page.getByRole('textbox', { name: 'Zoom', exact: true });
      const svgZoom = page.getByRole('textbox', { name: 'Zoom del SVG', exact: true });
      const baseSvgBox = await passive.locator('svg').boundingBox();
      assert.equal(Math.round(baseSvgBox.width), 240);
      await tool('Ampliar zoom del SVG').click();
      await passive.locator('svg').waitFor();
      assert.equal(await svgZoom.inputValue(), '125 %');
      assert.equal(Math.round((await passive.locator('svg').boundingBox()).width), 300);

      await tool('Vista previa').click();
      assert.equal(await edit.isVisible(), false);
      assert.equal(await mainZoom.inputValue(), '125 %');
      await tool('Reducir zoom').click();
      await passive.locator('svg').waitFor();
      assert.equal(await mainZoom.inputValue(), '100 %');
      assert.equal(await svgZoom.inputValue(), '100 %');
      assert.equal(Math.round((await passive.locator('svg').boundingBox()).width), 240);

      await mainZoom.fill('110');
      await mainZoom.press('Enter');
      await passive.locator('svg').waitFor();
      assert.equal(await mainZoom.inputValue(), '110 %');
      assert.equal(await svgZoom.inputValue(), '110 %');
      assert.equal(Math.round((await passive.locator('svg').boundingBox()).width), 264);

      await svgZoom.fill('50%');
      await svgZoom.press('Enter');
      await passive.locator('svg').waitFor();
      assert.equal(await svgZoom.inputValue(), '50 %');
      assert.equal(await mainZoom.inputValue(), '50 %');
      assert.equal(Math.round((await passive.locator('svg').boundingBox()).width), 120);
      await tool('Formatear').click();
      await page.waitForFunction(() => document.querySelectorAll('.cm-line').length > 2);
    });

    await t.test('JavaScript, Python, CSS y SQL con resaltado, formateo y tema oscuro', async () => {
      for (const [file, label, expected] of [
        ['/codigo.js', 'JavaScript', /const foo = \{ mensaje: "Hola" \}/],
        ['/codigo.py', 'Python', null],
        ['/codigo.css', 'CSS', /color: red;\n  padding: 2px;/],
        ['/codigo.sql', 'SQL', /SELECT[\s\S]+FROM[\s\S]+WHERE/],
      ]) {
        await open(file);
        assert.equal(await page.getByRole('combobox', { name: 'Lenguaje' }).locator('option:checked').textContent(), label);
        await page.waitForFunction(() => !!document.querySelector('.cm-line [class*="uvcode-token-"]'));
        if (expected) {
          await tool('Formatear').click();
          await page.waitForFunction(text => document.querySelector('.cm-content').textContent !== text.replaceAll('\n', ''), fixtures[file]);
          assert.match(await source(), expected);
        }
      }
      await page.evaluate(() => plugin.onThemeChange('dark'));
      assert.equal(await page.locator('.uvcode-root').getAttribute('data-theme'), 'dark');
      assert.equal(await page.locator('.cm-editor').evaluate(node => getComputedStyle(node.closest('.uvcode-root')).colorScheme), 'dark');
    });

    await t.test('texto, Regex, reemplazos, utilidades, CP1252, zoom e ir a línea', async () => {
      await open('/ordenar.txt');
      await encoding('UTF-8 · LF · 100%');
      await tool('Utilidades de texto').click();
      await tool('Ordenar líneas A→Z').click();
      await page.waitForFunction(() => document.querySelector('.cm-line').textContent === 'Alfa');
      await tool('Utilidades de texto').click();
      await tool('Eliminar líneas duplicadas').click();
      assert.equal(await source(), 'Alfa\nbeta\nzeta\n');
      await page.keyboard.press('Control+h');
      await tool('Expresión regular').click();
      const find = page.getByRole('textbox', { name: 'Buscar', exact: true });
      const change = page.getByRole('textbox', { name: 'Reemplazar por' });
      await find.fill('^(b)(eta)$');
      await change.fill('$1anco');
      await page.waitForFunction(() => document.querySelector('.uvcode-search-count').value === '1 de 1');
      await tool('Reemplazar todo').click();
      await page.waitForFunction(() => [...document.querySelectorAll('.cm-line')].some(item => item.textContent === 'banco'));
      await find.fill('[');
      await page.waitForFunction(() => document.querySelector('.uvcode-search-error').textContent.includes('no válida'));
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('search').isVisible(), false);
      await page.keyboard.press('Control+z');
      assert.match(await source(), /beta/);
      await page.keyboard.press('Control+y');
      assert.match(await source(), /banco/);
      await page.keyboard.press('Control+Shift+s');
      await page.waitForFunction(() => output.at(-1)?.[0] === '/copia/ordenar.txt');
      assert.equal(Buffer.from(await page.evaluate(() => output.at(-1)[1])).toString('utf8'), 'Alfa\nbanco\nzeta\n');
      await open('/occidental.log');
      await encoding('Windows-1252 · CRLF · 100%');
      assert.equal(await source(), 'café\n€\n');
      await edit.fill('café\nÁrea €');
      await tool('Guardar (Ctrl+S)').click();
      await page.waitForFunction(() => output.at(-1)?.[0] === '/occidental.log');
      assert.deepEqual(await page.evaluate(() => output.at(-1)[1]), [99, 97, 102, 233, 13, 10, 193, 114, 101, 97, 32, 128]);
      await tool('Ampliar zoom').click();
      await tool('Ajuste de línea').click();
      await open('/OCCIDENTAL.LOG');
      await encoding('Windows-1252 · CRLF · 110%');
      assert.equal(await tool('Ajuste de línea').getAttribute('aria-pressed'), 'true');
      await open('/grande.txt');
      await page.keyboard.press('Control+g');
      const line = page.getByRole('textbox', { name: 'Línea o línea:columna' });
      await line.fill('2500:5');
      await line.press('Enter');
      await page.waitForFunction(() => statusItems.left.startsWith('Lín 2500, Col 5') || statusItems.left.startsWith('Lín 2.500, Col 5'));
      await page.waitForFunction(() => document.querySelector('.cm-scroller').scrollTop > 10000);
      await page.evaluate(() => {
        window.print = () => window.printed = document.querySelector('.uvcode-print-source').textContent;
        plugin.onCommand('print');
      });
      assert.match(await page.evaluate(() => printed), /^línea 1\n/);
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      assert.equal(await page.locator('.uvcode-print').count(), 0);
    });

    assert.deepEqual(await page.evaluate(() => violations), []);
    assert.deepEqual(external, []);
    assert.ok(!served.includes('/blocked'));
    assert.deepEqual(errors, []);
    await page.evaluate(() => plugin.destroy());
    assert.equal(await page.locator('.uvcode-root').count(), 0);
  } finally {
    await browser?.close();
    await Promise.all([new Promise(resolve => server.close(resolve)), new Promise(resolve => assets.close(resolve))]);
  }
});
