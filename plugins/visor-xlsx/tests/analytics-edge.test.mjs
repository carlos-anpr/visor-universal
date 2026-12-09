// Tabla dinámica, gráficos, objetos flotantes y dashboard sobre el bundle real en Edge con CSP estricta.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { once } from 'node:events';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';

const data = new URL('../../../test-data/', import.meta.url);
const html = '<!doctype html><html lang="es"><meta charset="UTF-8"><link rel="stylesheet" href="/viewer.css"><style>html,body,#mount{margin:0;width:100%;height:100%}body{overflow:hidden}</style><main id="mount"></main><script type="module" src="/boot.js"></script></html>';
const boot = [
  'window.violations = []; window.output = []; window.notices = [];',
  'document.addEventListener("securitypolicyviolation", event => violations.push([event.violatedDirective, event.blockedURI]));',
  'const module = await import("/viewer.js");',
  'const mount = document.querySelector("#mount");',
  'window.openSheet = async (path, theme = "light") => {',
  '  window.plugin?.destroy();',
  '  const host = { apiVersion: "1.0", pluginId: "visor.xlsx", assetBaseUrl: location.origin, filePath: path,',
  '    fileName: path.slice(1), theme, setDirty: dirty => window.dirty = dirty, setStatus: state => window.statusItems = state,',
  '    notify: (...message) => notices.push(message), readFile: async () => new Uint8Array(await (await fetch(path)).arrayBuffer()),',
  '    pickSavePath: async name => "/salida/" + name, saveFile: async (bytes, target) => { output.push([target, Array.from(bytes)]); return target; },',
  '  };',
  '  window.plugin = await module.createPlugin(mount, host);',
  '};',
  'window.ready = true;',
].join('\n');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('tabla dinámica, gráficos y dashboard en Edge bajo CSP estricta', { timeout: 120_000 }, async t => {
  const files = new Map([
    ['/', ['text/html', html]], ['/boot.js', ['text/javascript', boot]],
    ['/muestra-excel.xlsx', ['application/octet-stream', await readFile(new URL('muestra-excel.xlsx', data))]],
    ['/muestra-datos.csv', ['text/csv', await readFile(new URL('muestra-datos.csv', data))]],
    ['/viewer.js', ['text/javascript', await readFile(new URL('../dist/viewer.js', import.meta.url))]],
    ['/viewer.css', ['text/css', await readFile(new URL('../dist/viewer.css', import.meta.url))]],
  ]);
  const requests = [];
  for (const name of await readdir(new URL('../dist/chunks/', import.meta.url))) {
    files.set('/chunks/' + name, ['text/javascript', await readFile(new URL('../dist/chunks/' + name, import.meta.url))]);
  }
  const server = createServer((req, res) => {
    requests.push(req.url);
    const file = files.get(req.url);
    if (!file) { res.writeHead(404).end(); return; }
    res.writeHead(200, {
      'Content-Type': file[0],
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src data:",
    }).end(file[1]);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.UV_TEST_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome'), headless: true });
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.ready);
    const toolbar = name => page.locator('.uvxls-toolbar button[aria-label="' + name + '"]');
    const lastSaved = async () => Buffer.from(await page.evaluate(() => window.output.at(-1)[1]));

    await t.test('tabla dinámica Departamento × Estado: suma, recuento, insertar en hoja y guardar .xlsx', async () => {
      await page.evaluate(() => openSheet('/muestra-datos.csv'));
      assert.ok(!requests.some(path => /\/chunks\/(?:charts|dashboard|pivot|xlsx|exceljs\.min)-/.test(path)));
      await toolbar('Tabla dinámica').click();
      await page.locator('.uvxla-pivot-controls select').first().waitFor();
      assert.ok(requests.some(path => path.startsWith('/chunks/pivot-')));
      assert.ok(!requests.some(path => /\/chunks\/(?:charts|dashboard|xlsx|exceljs\.min)-/.test(path)));
      const pick = async (index, text) => page.evaluate(([index, text]) => {
        const select = document.querySelectorAll('.uvxla-pivot-controls select')[index];
        select.value = [...select.options].find(option => option.text.startsWith(text)).value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }, [index, text]);
      await pick(0, 'Departamento'); await pick(1, 'Estado'); await pick(2, 'Total'); await pick(3, 'Suma');
      const grand = () => page.locator('.uvxla-pivot tfoot td').last().textContent();
      assert.match(await grand(), /^287\.568,90\s€$/);
      assert.deepEqual(await page.locator('.uvxla-pivot thead th').allTextContents(),
        ['Departamento / Estado', 'Cancelado', 'Enviado', 'Pagado', 'Pendiente', 'Reembolsado', 'Total general']);
      await pick(3, 'Recuento');
      assert.equal(await grand(), '120');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.uvxla-overlay').count(), 0);

      await page.evaluate(() => openSheet('/muestra-excel.xlsx'));
      await page.locator('.uvxls-tab', { hasText: 'Personal' }).click();
      await toolbar('Tabla dinámica').click();
      await page.locator('.uvxla-pivot-controls select').first().waitFor();
      await pick(0, 'Departamento'); await pick(1, 'Estado'); await pick(2, 'Salario'); await pick(3, 'Suma');
      await page.locator('.uvxla-modal-footer .uvxla-primary').click();
      assert.equal(await page.locator('.uvxls-tab[aria-selected="true"]').textContent(), 'Dinámica - Departamento');
      assert.ok(await page.evaluate(() => window.dirty));
      assert.ok(await page.evaluate(() => plugin.save()));
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await lastSaved());
      const pivot = book.getWorksheet('Dinámica - Departamento');
      assert.ok(pivot);
      assert.equal(pivot.getCell('A4').fill.fgColor.argb, 'FF2563EB');
      const total = pivot.getRow(5 + 8);
      assert.equal(total.getCell(1).value, 'Total general');
      assert.equal(total.getCell(1).font.bold, true);
      assert.equal(total.getCell(7).value, 992_500);
    });

    await t.test('gráficos: colores por categoría, paletas y manipulación del PNG sobre la hoja', async () => {
      await page.evaluate(() => openSheet('/muestra-excel.xlsx'));
      await page.locator('.uvxls-tab', { hasText: 'Ventas 2026' }).click();
      await toolbar('Gráficos').click();
      for (const kind of ['barras-h', 'lineas', 'area', 'tarta', 'anillo', 'barras']) {
        await page.locator('.uvxla-chart-controls select').first().selectOption(kind);
        await pause(50);
      }
      const chart = page.locator('.uvxla-chart-box canvas');
      const chartColors = candidates => chart.evaluate((canvas, candidates) => {
        const ctx = canvas.getContext('2d');
        const bytes = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const matched = new Set();
        const rgb = candidates.map(hex => [0, 2, 4].map(pos => parseInt(hex.slice(pos, pos + 2), 16)));
        for (let i = 0; i < bytes.length; i += 4) {
          if (bytes[i + 3] < 210 || bytes[i + 3] > 232) continue;
          rgb.forEach(([r, g, b], j) => {
            if (Math.abs(bytes[i] - r) <= 2 && Math.abs(bytes[i + 1] - g) <= 2 && Math.abs(bytes[i + 2] - b) <= 2) matched.add(candidates[j]);
          });
        }
        return [...matched].sort();
      }, candidates);
      const vibrant = ['4F46E5', '0EA5E9', '14B8A6', 'F59E0B', 'F43F5E'];
      const ocean = ['0EA5E9', '0D9488', '6366F1', '22C1B3', '3B82F6'];
      assert.equal(await page.getByRole('checkbox', { name: 'Colores variados' }).isChecked(), true);
      assert.ok(new Set(await chartColors(vibrant)).size > 1);
      await page.getByRole('combobox', { name: 'Paleta de colores' }).selectOption('Océano');
      assert.ok(new Set(await chartColors(ocean)).size > 1);
      assert.ok((await chartColors(ocean)).includes('0D9488'));
      await page.getByRole('checkbox', { name: 'Colores variados' }).uncheck();
      assert.deepEqual(await chartColors(ocean), ['0EA5E9']);
      await page.getByRole('checkbox', { name: 'Colores variados' }).check();
      await page.locator('.uvxla-modal-footer button', { hasText: 'Exportar PNG' }).click();
      await page.waitForFunction(() => window.output.at(-1)?.[0]?.endsWith('grafico.png'));
      assert.deepEqual([...(await lastSaved()).subarray(0, 4)], [0x89, 0x50, 0x4E, 0x47]);
      await page.getByRole('button', { name: 'Insertar en hoja', exact: true }).click();
      await page.waitForFunction(() => window.notices.some(([text]) => text === 'Gráfico insertado en la hoja'));
      assert.equal(await page.locator('.uvxla-overlay').count(), 0);
      const object = page.locator('.uvxls-objects .uvxls-object');
      await page.waitForFunction(() => document.querySelector('.uvxls-objects img')?.naturalWidth > 0);
      const box = await object.boundingBox();
      const viewport = await page.locator('.uvxls-viewport').boundingBox();
      assert.ok(box.x >= viewport.x && box.y >= viewport.y && box.x + box.width <= viewport.x + viewport.width);
      const frame = () => object.evaluate(node => ['left', 'top', 'width', 'height'].map(key => parseFloat(node.style[key])));
      const original = await frame();
      await page.mouse.move(box.x + 60, box.y + 75);
      await page.mouse.down();
      await page.mouse.move(box.x + 127, box.y + 113, { steps: 4 });
      await page.mouse.up();
      const moved = await frame();
      assert.ok(moved[0] > original[0] + 30 && moved[1] > original[1] + 22);
      const handle = await object.getByRole('button', { name: 'Redimensionar objeto' }).boundingBox();
      await page.mouse.move(handle.x + 8, handle.y + 8);
      await page.mouse.down();
      await page.mouse.move(handle.x + 74, handle.y + 51, { steps: 4 });
      await page.mouse.up();
      const resized = await frame();
      assert.ok(resized[2] > moved[2] + 40 && resized[3] > moved[3] + 25);
      await page.getByRole('button', { name: 'Ampliar zoom' }).click();
      assert.ok(Math.abs((await frame())[2] - resized[2] * 1.1) < 0.1);
      await page.getByRole('button', { name: 'Restablecer zoom' }).click();
      assert.deepEqual(await frame(), resized);
      await object.getByRole('button', { name: 'Eliminar objeto' }).click();
      await object.waitFor({ state: 'detached' });
      await page.keyboard.press('Control+z');
      await object.waitFor();
      assert.deepEqual(await frame(), resized);
      await page.keyboard.press('Control+y');
      await object.waitFor({ state: 'detached' });
      await page.keyboard.press('Control+z');
      await object.waitFor();
      assert.ok(await page.evaluate(() => plugin.save()));
      const book = new ExcelJS.Workbook();
      const bytes = await lastSaved();
      await book.xlsx.load(bytes);
      const images = book.getWorksheet('Ventas 2026').getImages();
      assert.equal(images.length, 1);
      assert.equal(book.getImage(Number(images[0].imageId)).extension, 'png');
      assert.ok(Math.abs(images[0].range.ext.width - resized[2]) < 0.1);
      assert.ok(Math.abs(images[0].range.ext.height - resized[3]) < 0.1);
      assert.equal(book.getWorksheet('Ventas 2026').getCell('A4').value, 'Departamento');
      files.set('/reabierto.xlsx', ['application/octet-stream', bytes]);
      await page.evaluate(() => openSheet('/reabierto.xlsx'));
      await page.getByRole('tab', { name: 'Hoja Ventas 2026' }).click();
      await page.waitForFunction(() => document.querySelector('.uvxls-objects img')?.naturalWidth > 0);
      const restored = await frame();
      resized.forEach((value, i) => assert.ok(Math.abs(restored[i] - value) < 0.1, [restored, resized].join(' / ')));
      await object.hover();
      await object.getByRole('button', { name: 'Descargar PNG' }).click();
      await page.waitForFunction(() => window.output.at(-1)?.[0]?.endsWith('imagen.png'));
      assert.deepEqual([...(await lastSaved()).subarray(0, 4)], [0x89, 0x50, 0x4E, 0x47]);
    });

    for (const file of ['/muestra-excel.xlsx', '/muestra-datos.csv']) {
      await t.test('dashboard automático en ' + file.slice(1), async () => {
        await page.evaluate(file => openSheet(file), file);
        if (file.endsWith('.xlsx')) await page.locator('.uvxls-tab', { hasText: 'Ventas 2026' }).click();
        await toolbar('Dashboard automático').click();
        await page.waitForSelector('.uvxla-dashboard');
        await pause(500);
        const kpis = () => page.locator('.uvxla-kpi-value').allTextContents();
        const before = await kpis();
        assert.ok(before.length >= 3 && before.length <= 5, before.join());
        assert.equal(await page.locator('.uvxla-dashboard canvas').count(), 3);
        assert.ok(await page.locator('.uvxla-top-table tbody tr').count() > 0);
        await page.locator('.uvxla-filter-group').last().locator('.uvxla-chip').nth(1).click();
        assert.notDeepEqual(await kpis(), before);
        assert.equal(await page.locator('.uvxla-dashboard canvas').count(), 3);
        await page.evaluate(() => plugin.onThemeChange('dark'));
        assert.equal(await page.locator('.uvxla-dashboard').evaluate(node => getComputedStyle(node).colorScheme), 'dark');
        await page.evaluate(() => plugin.onThemeChange('light'));
        await page.locator('.uvxla-clear').click();
        assert.deepEqual(await kpis(), before);
        await page.locator('.uvxla-dash-actions .uvxla-primary').click();
        await page.waitForFunction(() => window.output.at(-1)?.[0]?.endsWith('dashboard.html'));
        const report = (await lastSaved()).toString('utf8');
        assert.equal(report.match(/data:image\/png;base64,iVBORw0KGgo/g)?.length, 3);
        await page.locator('.uvxla-dashboard').press('Escape');
        assert.equal(await page.locator('.uvxla-dashboard').count(), 0);
        assert.equal(await toolbar('Dashboard automático').getAttribute('aria-pressed'), 'false');
        assert.ok(await page.locator('.uvxls-grid, [data-cell="A1"]').count() > 0);
      });
    }
    await page.evaluate(() => plugin.destroy());
    assert.deepEqual(await page.evaluate(() => window.violations), []);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
  }
});
