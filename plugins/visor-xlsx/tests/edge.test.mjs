import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { once } from 'node:events';
import ExcelJS from 'exceljs';
import * as SheetJS from 'xlsx';
import { chromium } from 'playwright-core';

const html = '<!doctype html><html lang="es"><meta charset="UTF-8"><link rel="stylesheet" href="/viewer.css"><style>html,body,#mount{margin:0;width:100%;height:100%}body{overflow:hidden}</style><main id="mount"></main><script type="module" src="/boot.js"></script></html>';
const boot = [
  'window.violations = []; window.output = []; window.notices = [];',
  'document.addEventListener("securitypolicyviolation", event => violations.push([event.violatedDirective, event.blockedURI]));',
  'const module = await import("/viewer.js?v=1.3.0");',
  'const mount = document.querySelector("#mount");',
  'window.openSheet = async (path, theme = "light") => {',
  '  window.plugin?.destroy();',
  '  const host = { apiVersion: "1.0", pluginId: "visor.xlsx", assetBaseUrl: location.origin, filePath: path,',
  '    fileName: path.slice(1), theme, setDirty: dirty => window.dirty = dirty, setStatus: state => window.statusItems = state,',
  '    notify: (...message) => notices.push(message), readFile: async () => new Uint8Array(await (await fetch(path.toLowerCase())).arrayBuffer()),',
  '    pickSavePath: async name => "/" + name, saveFile: async (bytes, target) => { output.push([target, Array.from(bytes)]); return target; },',
  '  };',
  '  window.plugin = await module.createPlugin(mount, host);',
  '};',
  'await openSheet("/ventas.csv");',
].join('\n');

test('bundle offline en Edge bajo CSP, edición, exportación y virtualización bidimensional', { timeout: 90_000 }, async t => {
  const csv = '\uFEFFGrupo;Importe;Texto\r\nNorte;42,5;"áéíóúñ€; ""sí""\r\nsegunda línea"\r\nSur;4;sur\r\nNorte;3;norte';
  const big = new ExcelJS.Workbook(), large = big.addWorksheet('Grande');
  for (let row = 1; row <= 50_025; row++) large.addRow(['Fila ' + row, row]);
  large.getCell('ALM50000').value = 'Columna 1001';
  big.addWorksheet('Auxiliar').getCell('A1').value = 'Otra hoja';
  const tall = await big.xlsx.writeBuffer();
  const legacy = SheetJS.utils.book_new();
  SheetJS.utils.book_append_sheet(legacy, SheetJS.utils.aoa_to_sheet([['Dato original'], [42]]), 'Prueba');
  const files = new Map([
    ['/', ['text/html', html]], ['/boot.js', ['text/javascript', boot]],
    ['/ventas.csv', ['text/csv', csv]], ['/grande.xlsx', ['application/octet-stream', tall]],
    ['/ventas.ods', ['application/octet-stream', SheetJS.write(legacy, { bookType: 'ods', type: 'buffer' })]],
    ['/viewer.js', ['text/javascript', await readFile(new URL('../dist/viewer.js', import.meta.url))]],
    ['/viewer.css', ['text/css', await readFile(new URL('../dist/viewer.css', import.meta.url))]],
  ]);
  for (const name of await readdir(new URL('../dist/chunks/', import.meta.url))) {
    const bytes = await readFile(new URL('../dist/chunks/' + name, import.meta.url));
    assert.doesNotMatch(bytes.toString('utf8'), /\bnew Function\b|\beval\s*\(/);
    files.set('/chunks/' + name, ['text/javascript', bytes]);
  }
  assert.ok(files.get('/viewer.js')[1].length < 560_000);
  const requests = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    requests.push(path);
    const file = files.get(path);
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
    const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
    const errors = [], external = [];
    const origin = 'http://127.0.0.1:' + server.address().port;
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (!request.url().startsWith(origin + '/')) external.push(request.url()); });
    await page.goto(origin);
    await page.waitForFunction(() => !!window.plugin);
    const optional = () => requests.filter(path => /\/chunks\/(?:exceljs\.min|xlsx|charts|dashboard|pivot)-/.test(path));
    assert.deepEqual(optional(), []);
    const cell = address => page.locator('[data-cell="' + address + '"]');
    const textOf = async (address, value) => {
      await page.waitForFunction(([address, value]) => document.querySelector('[data-cell="' + address + '"]')?.textContent === value, [address, value]);
    };
    const go = async address => {
      const field = page.getByRole('textbox', { name: 'Nombre o rango' });
      await field.fill(address); await field.press('Enter');
    };
    assert.equal(await page.getByRole('button', { name: 'Restablecer zoom' }).textContent(), '100 %');
    assert.match(await cell('C2').textContent(), /áéíóúñ€/);
    await cell('B2').dblclick({ delay: 75 });
    const edit = page.getByRole('textbox', { name: 'Editar B2' });
    await edit.fill('12');
    await edit.press('Enter');
    await textOf('B2', '12');
    assert.equal(await page.getByRole('textbox', { name: 'Nombre o rango' }).inputValue(), 'B3');
    await go('B2:B4');
    assert.match(await page.evaluate(() => window.statusItems.center), /Recuento 3 · Suma 19/);
    await go('B2');
    await page.getByRole('button', { name: 'Ordenar A → Z' }).click();
    await textOf('B2', '3');
    await textOf('B4', '12');
    await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await page.getByRole('button', { name: 'Filtrar columna A', exact: true }).click();
    const filter = page.getByRole('dialog', { name: 'Filtrar columna A' });
    await filter.getByRole('checkbox', { name: /Sur/ }).uncheck();
    await filter.getByRole('button', { name: 'Aplicar filtro', exact: true }).click();
    assert.match(await page.evaluate(() => window.statusItems.left), /Mostrando 2 de 3 filas/);
    await cell('A3').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
    await go('A2:B4');
    await page.getByRole('button', { name: 'Colorear por grupos', exact: true }).click();
    const groups = page.getByRole('dialog', { name: 'Colorear por grupos' });
    assert.match(await groups.locator('.uvxls-legend').textContent(), /Norte/);
    await groups.getByRole('combobox', { name: 'Alcance del coloreado' }).selectOption('Colorear toda la fila');
    await groups.getByRole('button', { name: 'Aplicar coloreado', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-cell=B2]')?.style.backgroundColor === 'rgb(207, 230, 254)');
    await go('D2');
    const formula = page.getByRole('textbox', { name: 'Barra de fórmulas' });
    await formula.fill('=SUMA(B2:B4)'); await formula.press('Enter');
    await textOf('D2', '19');
    await page.getByRole('button', { name: 'Guardar como, exportar e imprimir' }).click();
    await page.getByRole('button', { name: 'Exportar a XLSX…' }).click();
    await page.waitForFunction(() => output.length === 1);
    const [target, bytes] = await page.evaluate(() => output[0]);
    assert.equal(target, '/ventas.xlsx');
    const read = new ExcelJS.Workbook();
    await read.xlsx.load(Buffer.from(bytes));
    const exported = read.worksheets[0];
    assert.equal(exported.getCell('B2').fill.fgColor.argb, 'FFCFE6FE');
    assert.equal(exported.getCell('D2').formula, 'SUM(B2:B4)');
    assert.equal(exported.getCell('D2').result, 19);
    assert.deepEqual(optional().map(path => path.replace(/-[^/]+\.js$/, '')), ['/chunks/exceljs.min']);
    await page.keyboard.press('Control+H');
    const search = page.getByRole('search');
    await search.getByRole('textbox', { name: 'Buscar en las celdas' }).fill('sur');
    assert.equal(await search.locator('.uvxls-search-count').textContent(), '1 de 2');
    await search.getByRole('textbox', { name: 'Reemplazar por' }).fill('Sur oeste');
    await search.getByRole('button', { name: 'Reemplazar todo' }).click();
    await search.getByRole('button', { name: 'Cerrar búsqueda' }).click();
    await textOf('A3', 'Sur oeste');

    const boxOf = async target => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const box = await target.boundingBox();
        if (box) return box;
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      }
      assert.fail('La celda o cabecera no apareció en el viewport');
    };
    const edge = async (target, dimension) => {
      const box = await boxOf(target);
      return dimension === 'width' ? [box.x + box.width - 2, box.y + box.height / 2]
        : [box.x + box.width / 2, box.y + box.height - 2];
    };
    const square = async (address, dimension, comparison, value) => page.waitForFunction(([address, dimension, comparison, value]) => {
      const pixels = document.querySelector('[data-cell="' + address + '"]')?.getBoundingClientRect()[dimension];
      return comparison === '>' ? pixels > value + 1 : pixels < value - 1;
    }, [address, dimension, comparison, value]);
    const resize = async (target, address, dimension) => {
      const start = (await boxOf(cell(address)))[dimension];
      const [x, y] = await edge(target, dimension);
      await page.mouse.move(x, y);
      await page.waitForFunction(axis => document.querySelector('.uvxls-viewport').dataset.resizeCursor === axis, dimension === 'width' ? 'col' : 'row');
      await page.mouse.down();
      await page.mouse.move(x + (dimension === 'width' ? 45 : 0), y + (dimension === 'height' ? 45 : 0), { steps: 4 });
      await square(address, dimension, '>', start); // la geometría cambia antes de soltar
      assert.match(await page.locator('.uvxls-size-hint').textContent(), /^(Ancho|Alto): \d+ px$/);
      await page.mouse.up();
      await square(address, dimension, '>', start);
      const expanded = (await boxOf(cell(address)))[dimension];
      await page.mouse.dblclick(...await edge(target, dimension));
      await square(address, dimension, '<', expanded);
    };
    await resize(page.locator('.uvxls-col-header[data-col="1"]'), 'A2', 'width');
    await resize(cell('A2'), 'A2', 'width');
    await resize(page.locator('.uvxls-row-header[data-row="2"]'), 'A2', 'height');
    await resize(cell('A2'), 'A2', 'height');
    const headerA = page.locator('.uvxls-col-header[data-col="1"]');
    const headerB = page.locator('.uvxls-col-header[data-col="2"]');
    const [bx, by] = await edge(headerB, 'width');
    await page.mouse.move(bx, by);
    await page.mouse.down();
    await page.mouse.move(bx + 80, by, { steps: 4 });
    await page.mouse.up();
    const wide = (await boxOf(cell('B2'))).width;
    await headerA.click();
    await headerB.click({ modifiers: ['Shift'] });
    await page.mouse.dblclick(...await edge(headerA, 'width'));
    await square('B2', 'width', '<', wide);
    await headerB.click({ button: 'right' });
    assert.ok(await page.getByRole('button', { name: 'Autoajustar ancho de columna' }).isVisible());
    assert.ok(await page.getByRole('button', { name: 'Autoajustar alto de fila' }).isVisible());
    await page.keyboard.press('Escape');
    await go('E4');
    const beforeLine = await (await page.waitForFunction(() => document.querySelector('[data-cell=E4]')?.getBoundingClientRect().height)).jsonValue();
    await page.keyboard.type('uno');
    await page.keyboard.press('Alt+Enter');
    await page.keyboard.type('dos');
    await page.keyboard.press('Enter');
    await textOf('E4', 'uno\ndos');
    await square('E4', 'height', '>', beforeLine);
    await page.keyboard.press('Control+z');
    await textOf('E4', '');
    await page.keyboard.press('Control+y');
    await textOf('E4', 'uno\ndos');
    await go('F1');
    await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '1\t=F1*10\r\n2\t=F2*10');
      document.querySelector('[role=grid]').dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
    });
    await textOf('G2', '20');
    await go('F1:G2');
    await page.waitForFunction(() => {
      const handle = document.querySelector('.uvxls-fill-handle')?.getBoundingClientRect();
      const end = document.querySelector('[data-cell=G2]')?.getBoundingClientRect();
      return handle && end && Math.abs(handle.right - end.right) <= 1 && Math.abs(handle.bottom - end.bottom) <= 1;
    });
    const handle = await page.locator('.uvxls-fill-handle').boundingBox();
    const targetCell = await cell('G5').boundingBox();
    await page.mouse.move(handle.x + 4, handle.y + 4);
    await page.mouse.down();
    await page.mouse.move(targetCell.x + targetCell.width / 2, targetCell.y + targetCell.height / 2, { steps: 8 });
    await page.mouse.up();
    await textOf('F5', '5');
    await textOf('G5', '50');
    await page.keyboard.press('Control+z');
    await textOf('G5', '');
    await page.keyboard.press('Control+y');
    await textOf('G5', '50');
    await go('C4');
    await page.evaluate(() => window.plugin.save());
    const csvBytes = await page.evaluate(() => output[1][1]);
    assert.match(new TextDecoder().decode(Uint8Array.from(csvBytes)), /áéíóúñ€; ""sí""\r\nsegunda línea/);
    await page.evaluate(() => {
      window.print = () => window.printedRows = document.querySelectorAll('.uvxls-print tbody tr').length;
      window.plugin.onCommand('print');
    });
    assert.equal(await page.evaluate(() => window.printedRows), 5);
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await page.locator('.uvxls-print').count(), 0);

    await page.evaluate(() => openSheet('/grande.xlsx', 'dark'));
    const viewport = page.getByRole('grid', { name: 'Cuadrícula de la hoja' });
    assert.ok(Number(await viewport.getAttribute('aria-rowcount')) > 50_000);
    assert.ok(Number(await viewport.getAttribute('aria-colcount')) > 1_000);
    for (const action of ['Fijar primera fila', 'Fijar primera columna']) {
      await page.getByRole('button', { name: 'Inmovilizar paneles' }).click();
      await page.getByRole('button', { name: action }).click();
    }
    await go('ALM50000');
    await cell('ALM50000').waitFor();
    assert.equal(await cell('ALM50000').textContent(), 'Columna 1001');
    assert.ok(await viewport.getByRole('gridcell').count() < 850, 'solo deben montarse las celdas cercanas al viewport');
    assert.ok(await viewport.getByRole('rowheader').count() < 60);
    assert.ok(await viewport.getByRole('columnheader').count() < 30);
    assert.ok(await viewport.evaluate(el => el.scrollTop > 950_000 && el.scrollLeft > 100_000));
    const header = await viewport.getByRole('columnheader').first().boundingBox();
    assert.ok(Math.abs(header.y - (await viewport.boundingBox()).y) <= 1, 'las cabeceras siguen fijadas al desplazar');
    const frozen = await cell('A1').boundingBox();
    const viewportBounds = await viewport.boundingBox();
    assert.ok(Math.abs(frozen.x - viewportBounds.x - 50) <= 1 && Math.abs(frozen.y - viewportBounds.y - 29) <= 1);
    // Las fija el navegador: ya están en su sitio antes de que el visor atienda el evento de desplazamiento.
    const drift = await viewport.evaluate(element => {
      const nodes = [...element.querySelectorAll('.uvxls-pin-x, .uvxls-pin-y')].filter(node => !node.matches('.uvxls-fill-handle'));
      const read = () => nodes.map(node => node.getBoundingClientRect());
      const before = read(), dx = 90, dy = 340;
      element.scrollTop -= dy; element.scrollLeft -= dx;
      const after = read();
      element.scrollTop += dy; element.scrollLeft += dx;
      const wrong = nodes.filter((node, i) => {
        const x = node.classList.contains('uvxls-pin-x') ? 0 : dx, y = node.classList.contains('uvxls-pin-y') ? 0 : dy;
        return Math.abs(after[i].x - before[i].x - x) > 1 || Math.abs(after[i].y - before[i].y - y) > 1;
      }).map(node => node.className + ' ' + node.textContent);
      return { wrong, headers: nodes.filter(node => node.matches('.uvxls-header')).length, cells: nodes.filter(node => node.matches('.uvxls-cell')).length };
    });
    assert.deepEqual(drift.wrong, []);
    assert.ok(drift.headers > 20 && drift.cells > 20);
    const scroll = await viewport.evaluate(async element => {
      const frames = [];
      let previous = await new Promise(resolve => requestAnimationFrame(resolve));
      for (let i = 0; i < 38; i++) {
        element.scrollTop -= 67;
        element.scrollLeft -= 113;
        const now = await new Promise(resolve => requestAnimationFrame(resolve));
        if (i > 3) frames.push(now - previous);
        previous = now;
      }
      const mean = frames.reduce((sum, duration) => sum + duration, 0) / frames.length;
      return { cells: element.querySelectorAll('[role=gridcell]').length, fps: Math.round(1000 / mean) };
    });
    t.diagnostic('Desplazamiento diagonal en Edge: ' + scroll.fps + ' FPS de media, ' + scroll.cells + ' celdas montadas al final.');
    assert.ok(scroll.cells < 850);
    await page.getByRole('tab', { name: 'Hoja Auxiliar' }).click();
    await page.getByRole('button', { name: 'Ampliar zoom' }).click();
    await page.getByRole('button', { name: 'Ampliar zoom' }).click();
    await page.evaluate(() => openSheet('/GRANDE.XLSX', 'dark'));
    assert.equal(await page.getByRole('button', { name: 'Restablecer zoom' }).textContent(), '120 %');
    assert.equal(await page.getByRole('tab', { name: 'Hoja Auxiliar' }).getAttribute('aria-selected'), 'true');
    await textOf('A1', 'Otra hoja');
    await page.getByRole('tab', { name: 'Hoja Grande' }).dblclick();
    const nameDialog = page.getByRole('dialog', { name: 'Renombrar hoja' });
    await nameDialog.getByRole('textbox').fill('Datos');
    await nameDialog.getByRole('button', { name: 'Aplicar nombre' }).click();
    assert.equal(await page.getByRole('tab', { name: 'Hoja Datos' }).getAttribute('aria-selected'), 'true');
    await page.getByRole('tab', { name: 'Hoja Auxiliar' }).click({ button: 'right' });
    await page.getByRole('button', { name: 'Duplicar hoja' }).click();
    assert.equal(await page.getByRole('tab', { name: 'Hoja Auxiliar (copia)' }).getAttribute('aria-selected'), 'true');
    assert.ok(!optional().some(path => path.startsWith('/chunks/xlsx-')));
    await page.evaluate(() => openSheet('/ventas.ods'));
    await textOf('A1', 'Dato original');
    await textOf('A2', '42');
    assert.ok(optional().some(path => path.startsWith('/chunks/xlsx-')));
    assert.deepEqual(await page.evaluate(() => violations), []);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    await page.evaluate(() => window.plugin.destroy());
    assert.equal(await page.locator('.uvxls-root').count(), 0);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
