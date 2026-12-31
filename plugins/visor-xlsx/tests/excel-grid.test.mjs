import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { once } from 'node:events';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';

const html = '<!doctype html><html lang="es"><meta charset="UTF-8"><link rel="stylesheet" href="/viewer.css"><style>html,body,#mount{margin:0;width:100%;height:100%}body{overflow:hidden}</style><main id="mount"></main><script type="module" src="/boot.js"></script></html>';
const boot = [
  'window.violations = [];',
  'document.addEventListener("securitypolicyviolation", event => violations.push([event.violatedDirective, event.blockedURI]));',
  'const module = await import("/viewer.js");',
  'const mount = document.querySelector("#mount");',
  'window.openSheet = async (path, theme = "light") => {',
  '  window.plugin?.destroy();',
  '  const host = { apiVersion: "1.0", pluginId: "visor.xlsx", assetBaseUrl: location.origin, filePath: path,',
  '    fileName: path.slice(1), theme, setDirty() {}, setStatus() {}, notify() {},',
  '    readFile: async () => new Uint8Array(await (await fetch(path)).arrayBuffer()),',
  '    pickSavePath: async name => "/" + name, saveFile: async bytes => "/" + bytes.length,',
  '  };',
  '  window.plugin = await module.createPlugin(mount, host);',
  '};',
].join('\n');
const rgb = hex => {
  const raw = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(raw.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
};

async function syntheticWorkbook() {
  const book = new ExcelJS.Workbook();
  const ws = book.addWorksheet('Estilos');
  ws.getCell('A1').value = 'Texto muy largo que debe desbordar sobre las celdas vacías de al lado';
  ws.getCell('D1').value = 'Fin';
  ws.getCell('A2').value = 'Texto largo bloqueado porque la celda vecina no está vacía';
  ws.getCell('B2').value = 'Bloqueo';
  ws.getColumn(6).width = 5;
  ws.getColumn(8).width = 5;
  ws.getCell('F3').value = 123456789.123;
  ws.getCell('B5').value = 1;
  ws.getCell('B5').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102030' } };
  ws.getCell('B5').font = { color: { argb: 'FFFF0000' } };
  ws.getCell('C5').value = 1;
  ws.getCell('C5').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102030' } };
  ws.getCell('D5').value = 1;
  ws.getCell('D5').font = { color: { theme: 4, tint: -0.25 } };
  ws.getCell('E5').value = 'trama';
  ws.getCell('E5').fill = { type: 'pattern', pattern: 'darkGrid', fgColor: { argb: 'FFFF0000' }, bgColor: { argb: 'FFFFFFFF' } };
  ws.getCell('G5').value = 'degradado';
  ws.getCell('G5').fill = { type: 'gradient', gradient: 'angle', degree: 0, stops: [
    { position: 0, color: { argb: 'FFFF0000' } }, { position: 1, color: { argb: 'FF0000FF' } },
  ] };
  const borders = ['thin', 'dotted', 'hair', 'medium', 'double', 'thick', 'dashed', 'dashDot',
    'dashDotDot', 'slantDashDot', 'mediumDashed', 'mediumDashDot', 'mediumDashDotDot'];
  borders.forEach((style, index) => {
    ws.getCell(7, index + 1).value = style;
    ws.getCell(7, index + 1).border = { top: { style, color: { argb: 'FF000000' } } };
  });
  ws.getCell('A9').value = 'diag';
  ws.getCell('A9').border = { diagonal: { style: 'thin', color: { argb: 'FFFF0000' }, up: true, down: true } };
  ws.getCell('B9').value = 'girado';
  ws.getCell('B9').alignment = { textRotation: 45 };
  ws.getCell('C9').value = 'vertical';
  ws.getCell('C9').alignment = { textRotation: 'vertical' };
  ws.getCell('H9').value = 'Texto muy largo que se encoge';
  ws.getCell('H9').alignment = { shrinkToFit: true };
  ws.getCell('I9').value = 'Doble';
  ws.getCell('I9').font = { underline: 'double' };
  ws.getCell('J9').value = 'Super';
  ws.getCell('J9').font = { vertAlign: 'superscript' };
  ws.getCell('K9').value = { richText: [
    { font: { bold: true, color: { argb: 'FFFF0000' } }, text: 'Rojo' },
    { font: { italic: true, color: { argb: 'FF0000FF' } }, text: 'Azul' },
  ] };
  ws.getCell('A11').value = 'Texto';
  ws.getCell('B11').value = 123;
  ws.getCell('C11').value = new Date('2023-03-15T00:00:00Z');
  ws.getCell('C11').numFmt = 'dd/mm/yyyy';
  ws.getCell('D11').value = true;
  ws.getCell('E11').value = { formula: '1/0' };
  ws.getCell('L11').value = 1234.5;
  ws.getCell('L11').numFmt = '#,##0.00 "€"';
  ws.getCell('M11').value = -1234.5;
  ws.getCell('M11').numFmt = '#,##0.00;[Red]-#,##0.00';

  const tableSheet = book.addWorksheet('Tabla');
  tableSheet.addTable({
    name: 'T1', ref: 'A1', headerRow: true, totalsRow: true,
    style: { theme: 'TableStyleMedium2', showRowStripes: true, showFirstColumn: true, showLastColumn: true, showColumnStripes: false },
    columns: [
      { name: 'Col1', totalsRowFunction: 'sum' }, { name: 'Col2', totalsRowFunction: 'sum' },
      { name: 'Col3', totalsRowFunction: 'none' },
    ],
    rows: [[1, 2, 3], [4, 5, 6], [7, 8, 9]],
  });
  tableSheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00FF00' } };
  tableSheet.getCell('C1').font = { color: { argb: 'FF0000FF' } };

  const noGrid = book.addWorksheet('Cuadricula');
  noGrid.views = [{ showGridLines: false }];
  noGrid.getCell('A1').value = 'sin cuadrícula';
  noGrid.getCell('B1').value = 'con borde';
  noGrid.getCell('B1').border = { top: { style: 'thin', color: { argb: 'FF000000' } } };
  return new Uint8Array(await book.xlsx.writeBuffer());
}

test('celdas: formatos, estilos, alineación, desbordamiento y tablas en el visor', { timeout: 90_000 }, async () => {
  const files = new Map([
    ['/', ['text/html', html]], ['/boot.js', ['text/javascript', boot]],
    ['/estilos.xlsx', ['application/octet-stream', Buffer.from(await syntheticWorkbook())]],
    ['/tabla.xlsx', ['application/octet-stream', Buffer.from(await syntheticWorkbook())]],
    ['/cuadricula.xlsx', ['application/octet-stream', Buffer.from(await syntheticWorkbook())]],
    ['/viewer.js', ['text/javascript', await readFile(new URL('../dist/viewer.js', import.meta.url))]],
    ['/viewer.css', ['text/css', await readFile(new URL('../dist/viewer.css', import.meta.url))]],
  ]);
  for (const name of await readdir(new URL('../dist/chunks/', import.meta.url))) {
    files.set('/chunks/' + name, ['text/javascript', await readFile(new URL('../dist/chunks/' + name, import.meta.url))]);
  }
  const server = createServer((req, res) => {
    const file = files.get(new URL(req.url, 'http://127.0.0.1').pathname);
    if (!file) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': file[0], 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src data:" }).end(file[1]);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.UV_TEST_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome'), headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => !!window.openSheet);
    const open = async (path, theme = 'light') => {
      await page.evaluate(([path, theme]) => window.openSheet(path, theme), [path, theme]);
      await page.locator('[data-cell="A1"]').waitFor();
    };
    const cell = address => page.locator('[data-cell="' + address + '"]');
    const styleOf = (address, property) => page.evaluate(([address, property]) =>
      getComputedStyle(document.querySelector('[data-cell="' + address + '"]')).getPropertyValue(property), [address, property]);

    await open('/estilos.xlsx');
    assert.match(await cell('A1').textContent(), /desbordar sobre las celdas vacías/);
    assert.ok(await cell('A1').evaluate(node => {
      const text = node.querySelector('.uvxls-text').getBoundingClientRect();
      return node.classList.contains('uvxls-overflow') && text.width > node.getBoundingClientRect().width;
    }));
    assert.ok(!(await cell('A2').evaluate(node => node.classList.contains('uvxls-overflow'))));
    assert.match(await cell('F3').textContent(), /^#{4,}$/);
    assert.equal(await styleOf('B5', 'background-color'), 'rgb(16, 32, 48)');
    assert.equal(await styleOf('D5', 'color'), 'rgb(54, 96, 146)');
    assert.match(await styleOf('E5', 'background-image'), /data:image\/svg\+xml/);
    assert.equal(await styleOf('E5', 'background-color'), 'rgb(255, 255, 255)');
    assert.match(await styleOf('G5', 'background-image'), /linear-gradient/);
    assert.match(await styleOf('G5', 'background-image'), /rgb\(255, 0, 0\)/);
    assert.equal(await styleOf('G5', 'background-color'), 'rgb(255, 0, 0)');
    const borders = [
      ['thin', '1px', 'solid'], ['dotted', '1px', 'dotted'], ['hair', '1px', 'solid'],
      ['medium', '2px', 'solid'], ['double', '3px', 'double'], ['thick', '3px', 'solid'],
      ['dashed', '1px', 'dashed'], ['dashDot', '1px', 'dashed'], ['dashDotDot', '1px', 'dotted'],
      ['slantDashDot', '1px', 'dashed'], ['mediumDashed', '2px', 'dashed'],
      ['mediumDashDot', '2px', 'dashed'], ['mediumDashDotDot', '2px', 'dotted'],
    ];
    for (let i = 0; i < borders.length; i++) {
      const address = String.fromCharCode(65 + i) + '7';
      assert.equal(await styleOf(address, 'border-top-width'), borders[i][1], address);
      assert.equal(await styleOf(address, 'border-top-style'), borders[i][2], address);
      // Los trazos discontinuos se pintan con la cadencia de Excel sobre un borde transparente.
      const drawn = /ash|dotted|hair/.test(borders[i][0]);
      if (drawn) assert.match(await styleOf(address, 'background-image'), /repeating-linear-gradient\(.*rgb\(0, 0, 0\)/, address);
      else assert.equal(await styleOf(address, 'border-top-color'), 'rgb(0, 0, 0)', address);
    }
    const diagonal = await styleOf('A9', 'background-image');
    assert.match(diagonal, /data:image\/svg\+xml.*%23FF0000/);
    assert.equal(await cell('B9').evaluate(node => node.querySelector('.uvxls-text').style.transform), 'translate(-50%, -50%) rotate(-45deg)');
    assert.equal(await cell('C9').evaluate(node => node.classList.contains('uvxls-vertical')), true);
    assert.equal(await cell('C9').evaluate(node => getComputedStyle(node.querySelector('.uvxls-text')).writingMode), 'vertical-rl');
    assert.notEqual(await cell('H9').evaluate(node => node.querySelector('.uvxls-text').style.fontSize), '');
    assert.equal(await styleOf('I9', 'text-decoration-style'), 'double');
    assert.match(await styleOf('I9', 'text-decoration-line'), /underline/);
    assert.equal(await cell('J9').evaluate(node => getComputedStyle(node.querySelector('.uvxls-text')).verticalAlign), 'super');
    const rich = await cell('K9').evaluate(node => [...node.querySelectorAll('.uvxls-text span')].map(span => ({
      text: span.textContent, color: getComputedStyle(span).color,
      weight: getComputedStyle(span).fontWeight, style: getComputedStyle(span).fontStyle,
    })));
    assert.deepEqual(rich, [
      { text: 'Rojo', color: 'rgb(255, 0, 0)', weight: '700', style: 'normal' },
      { text: 'Azul', color: 'rgb(0, 0, 255)', weight: '400', style: 'italic' },
    ]);
    for (const [address, align] of [['A11', 'left'], ['B11', 'right'], ['C11', 'right'], ['D11', 'center'], ['E11', 'center']]) {
      assert.equal(await styleOf(address, 'text-align'), align, address);
      assert.equal(await cell(address).evaluate(node => node.style.alignContent), 'end', address);
    }
    assert.match(await styleOf('A11', 'font-family'), /Calibri/);
    assert.ok(Math.abs(parseFloat(await styleOf('A11', 'font-size')) - 11 * 4 / 3) < 0.05);
    assert.ok(await cell('A11').evaluate(node => {
      const cellBox = node.getBoundingClientRect();
      const textBox = node.querySelector('.uvxls-text').getBoundingClientRect();
      return cellBox.bottom - textBox.bottom < 1.5;
    }));
    assert.equal(await cell('L11').textContent(), '1.234,50 €');
    assert.equal(await cell('M11').textContent(), '-1.234,50');
    assert.equal(await styleOf('M11', 'color'), 'rgb(255, 0, 0)');

    await open('/estilos.xlsx', 'dark');
    assert.equal(await styleOf('L11', 'color'), 'rgb(255, 255, 255)');
    assert.equal(await styleOf('B5', 'color'), 'rgb(255, 0, 0)');
    assert.equal(await styleOf('D5', 'color'), 'rgb(54, 96, 146)');
    assert.equal(await styleOf('A2', 'color'), 'rgb(255, 255, 255)');

    await open('/tabla.xlsx');
    await page.getByRole('tab', { name: 'Hoja Tabla' }).click();
    await cell('B1').waitFor();
    assert.equal(await styleOf('B1', 'background-color'), rgb('#4F81BD'));
    assert.equal(await styleOf('B1', 'color'), 'rgb(255, 255, 255)');
    assert.equal(await styleOf('B1', 'font-weight'), '700');
    assert.equal(await styleOf('A1', 'background-color'), 'rgb(0, 255, 0)');
    assert.equal(await styleOf('C1', 'color'), 'rgb(0, 0, 255)');
    assert.equal(await styleOf('B3', 'background-color'), 'rgb(255, 255, 255)');
    assert.equal(await styleOf('B2', 'background-color'), rgb('#DCE6F1'));
    assert.equal(await styleOf('B4', 'background-color'), rgb('#DCE6F1'));
    assert.equal(await styleOf('A2', 'font-weight'), '700');
    assert.equal(await styleOf('B2', 'font-weight'), '400');
    assert.equal(await styleOf('C2', 'font-weight'), '700');
    assert.equal(await styleOf('B5', 'background-color'), 'rgb(255, 255, 255)');
    assert.equal(await styleOf('B5', 'font-weight'), '700');

    await open('/cuadricula.xlsx');
    await page.getByRole('tab', { name: 'Hoja Cuadricula' }).click();
    await page.waitForFunction(() => document.querySelector('.uvxls-canvas')?.classList.contains('uvxls-no-grid'));
    assert.ok(await page.evaluate(() => document.querySelector('.uvxls-canvas').classList.contains('uvxls-no-grid')));
    assert.match(await styleOf('A1', 'border-right-color'), /rgba\(0, 0, 0, 0\)|transparent/);
    assert.equal(await styleOf('B1', 'border-top-width'), '1px');
    assert.equal(await styleOf('B1', 'border-top-style'), 'solid');
    assert.equal(await styleOf('B1', 'border-top-color'), 'rgb(0, 0, 0)');
    assert.deepEqual(await page.evaluate(() => violations), []);
    assert.deepEqual(errors, []);
    await page.evaluate(() => window.plugin.destroy());
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
