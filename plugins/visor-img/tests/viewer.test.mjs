import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright-core';

const base = new URL('..', import.meta.url);
const samples = new URL('../../test-data/muestras-imagenes/', base);
const routes = new Map([
  ['/tests/harness.html', ['text/html', new URL('tests/harness.html', base)]],
  ['/tests/harness.css', ['text/css', new URL('tests/harness.css', base)]],
  ['/tests/harness.mjs', ['text/javascript', new URL('tests/harness.mjs', base)]],
  ['/dist/viewer.js', ['text/javascript', new URL('dist/viewer.js', base)]],
  ['/dist/viewer.css', ['text/css', new URL('dist/viewer.css', base)]],
  ...[
    ['01-transparencia.png', 'image/png'], ['02-orbita.webp', 'image/webp'], ['03-geometria.bmp', 'image/bmp'],
  ].map(([name, mime]) => ['/samples/' + name, [mime, new URL(name, samples)]]),
]);

const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'";
const server = createServer(async (req, res) => {
  if (req.url === '/favicon.ico') return res.writeHead(204).end();
  const route = routes.get(req.url.split('?')[0]);
  if (!route) return res.writeHead(404).end();
  const [type, file] = route;
  res.writeHead(200, { 'Content-Security-Policy': csp, 'Content-Type': type + '; charset=utf-8' });
  res.end(await readFile(file));
});
let browser;
let origin;
before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
  const executablePath = process.env.UVIMG_EDGE_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: process.env.UV_TEST_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') });
});
after(async () => {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
});

const named = (page, name) => page.getByRole('button', { name, exact: true });
const content = page => page.locator('.uvimg-content > *');
const canvas = page => page.locator('.uvimg-content > canvas');
const status = page => page.evaluate(() => window.fixture.status);
const writes = page => page.evaluate(() => window.fixture.writes);

async function session(t, query = '') {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  const external = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (!request.url().startsWith(origin + '/') && !request.url().startsWith('blob:' + origin + '/')) {
      external.push(request.url());
    }
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
  });
  const response = await page.goto(origin + '/tests/harness.html' + query);
  assert.equal(response.headers()['content-security-policy'], csp);
  await content(page).waitFor();
  await page.waitForFunction(() => document.querySelector('.uvimg-viewer')?.getAttribute('aria-busy') === 'false');
  return page;
}

async function current(page, name) {
  await page.waitForFunction(value => window.fixture.status?.right?.startsWith(value), name);
}

async function drag(page, fromX, fromY, toX, toY) {
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(toX, toY, { steps: 6 });
  await page.mouse.up();
}

async function dimensions(page, width, height) {
  await page.waitForFunction(([w, h]) => {
    const image = document.querySelector('.uvimg-content > *');
    return (image?.naturalWidth ?? image?.width) === w && (image?.naturalHeight ?? image?.height) === h;
  }, [width, height]);
}

test('abre PNG transparente, conserva WebP animado y navega por vistas y teclado', async t => {
  const page = await session(t);
  await current(page, '01-transparencia.png');
  await dimensions(page, 1600, 1000);
  assert.match((await status(page)).left, /PNG.*1 de 3 en carpeta/);
  assert.equal((await status(page)).center, 'Ajustar');
  assert.equal(await page.locator('.uvimg-stage').getAttribute('data-background'), 'checker');
  await page.getByLabel('Fondo', { exact: true }).selectOption('light');
  assert.equal(await page.locator('.uvimg-stage').getAttribute('data-background'), 'light');
  assert.equal(await content(page).evaluate(image => {
    const surface = new OffscreenCanvas(1, 1);
    const ctx = surface.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, 1, 1).data[3];
  }), 0);

  await named(page, '1:1').click();
  assert.equal((await status(page)).center, '100 %');
  const stage = await page.locator('.uvimg-stage').boundingBox();
  const before = await content(page).boundingBox();
  const anchor = { x: stage.x + stage.width * 0.62, y: stage.y + stage.height * 0.36 };
  await page.mouse.move(anchor.x, anchor.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -180);
  await page.keyboard.up('Control');
  await page.waitForFunction(() => parseInt(window.fixture.status.center, 10) > 100);
  const zoomed = await content(page).boundingBox();
  assert.ok(Math.abs((anchor.x - before.x) / before.width - (anchor.x - zoomed.x) / zoomed.width) < 0.002);
  assert.ok(Math.abs((anchor.y - before.y) / before.height - (anchor.y - zoomed.y) / zoomed.height) < 0.002);
  await drag(page, anchor.x, anchor.y, anchor.x + 98, anchor.y + 52);
  const moved = await content(page).boundingBox();
  assert.ok(Math.abs(moved.x - zoomed.x - 98) < 1);
  assert.ok(Math.abs(moved.y - zoomed.y - 52) < 1);
  await named(page, 'Ajustar').click();

  await page.keyboard.press('ArrowRight');
  await current(page, '02-orbita.webp');
  await dimensions(page, 960, 720);
  assert.equal(await content(page).evaluate(node => node.tagName), 'IMG');
  const firstFrame = await content(page).screenshot();
  let animated = false;
  for (let attempt = 0; attempt < 4 && !animated; attempt++) {
    await page.waitForTimeout(190);
    animated = !firstFrame.equals(await content(page).screenshot());
  }
  assert.ok(animated, 'el WebP cambia de fotograma en el elemento nativo');
  await named(page, 'Editar').click();
  await named(page, 'Rotar 90° a la derecha').click();
  await dimensions(page, 720, 960);
  assert.equal(await content(page).evaluate(node => node.tagName), 'CANVAS');
  await page.keyboard.press('Control+z');
  assert.equal(await content(page).evaluate(node => node.tagName), 'IMG');

  await named(page, 'Miniaturas').click();
  await named(page, '03-geometria.bmp').click();
  await dimensions(page, 800, 600);
  await current(page, '03-geometria.bmp');
  assert.equal(await page.locator('.uvimg-counter').textContent(), '3 / 3');
  await named(page, 'Anterior').click();
  await current(page, '02-orbita.webp');
  await page.keyboard.press('ArrowLeft');
  await current(page, '01-transparencia.png');
  assert.deepEqual(await page.evaluate(() => window.fixture.extensions),
    ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'avif']);
});

test('rota, voltea, arrastra un recorte, redimensiona, anota y guarda PNG real', async t => {
  const page = await session(t);
  await named(page, 'Siguiente').click();
  await current(page, '02-orbita.webp');
  await named(page, 'Siguiente').click();
  await current(page, '03-geometria.bmp');
  await named(page, 'Editar').click();
  await named(page, 'Rotar 90° a la derecha').click();
  await dimensions(page, 600, 800);
  const pixel = (x, y) => canvas(page).evaluate((node, at) =>
    [...node.getContext('2d').getImageData(...at, 1, 1).data], [x, y]);
  const beforeFlip = await pixel(600 - 1 - 345, 310);
  assert.deepEqual(beforeFlip, [181, 74, 51, 255]);
  await named(page, 'Voltear horizontal').click();
  assert.deepEqual(await pixel(345, 310), beforeFlip);
  await named(page, 'Voltear vertical').click();
  assert.deepEqual(await pixel(345, 489), beforeFlip);

  await named(page, 'Recortar').click();
  await page.getByLabel('Proporción de recorte').selectOption({ label: '1:1' });
  const selection = page.locator('.uvimg-crop');
  const selectionBefore = await selection.boundingBox();
  await drag(page, selectionBefore.x + 45, selectionBefore.y + 45,
    selectionBefore.x + 64, selectionBefore.y + 62);
  const selectionMoved = await selection.boundingBox();
  assert.ok(selectionMoved.x > selectionBefore.x && selectionMoved.y > selectionBefore.y);
  const handle = await page.locator('.uvimg-handle[data-corner="se"]').boundingBox();
  await drag(page, handle.x + 9, handle.y + 9, handle.x - 42, handle.y - 31);
  const selectionResized = await selection.boundingBox();
  assert.ok(selectionResized.width < selectionMoved.width);
  assert.ok(Math.abs(selectionResized.width - selectionResized.height) < 1);
  await named(page, 'Aplicar recorte').click();
  const cropped = await canvas(page).evaluate(node => [node.width, node.height]);
  assert.ok(cropped[0] < 480 && Math.abs(cropped[0] - cropped[1]) <= 1);

  await named(page, 'Redimensionar').click();
  await page.getByLabel('Ancho (px)', { exact: true }).fill('360');
  assert.ok(Math.abs(Number(await page.getByLabel('Alto (px)', { exact: true }).inputValue()) - 360) <= 1);
  await page.getByLabel('Mantener proporción').uncheck();
  await page.getByLabel('Alto (px)', { exact: true }).fill('240');
  await page.getByLabel('Alto (px)', { exact: true }).press('Enter');
  await dimensions(page, 360, 240);

  const first = await canvas(page).evaluate(node => node.toDataURL());
  await named(page, 'Flecha').click();
  let bounds = await canvas(page).boundingBox();
  await drag(page, bounds.x + 20, bounds.y + 30, bounds.x + 140, bounds.y + 63);
  const arrow = await canvas(page).evaluate(node => node.toDataURL());
  assert.notEqual(arrow, first);

  await named(page, 'Rectángulo').click();
  await named(page, 'negro').click();
  await page.getByLabel('Relleno sólido').check();
  bounds = await canvas(page).boundingBox();
  await drag(page, bounds.x + 28, bounds.y + 100, bounds.x + 90, bounds.y + 152);
  assert.deepEqual(await pixel(40, 120), [21, 25, 35, 255]);
  const rectangle = await canvas(page).evaluate(node => node.toDataURL());

  await named(page, 'Texto').click();
  bounds = await canvas(page).boundingBox();
  await page.mouse.click(bounds.x + 175, bounds.y + 125);
  await page.getByLabel('Texto de la anotación').fill('Visor Universal');
  await named(page, 'Añadir texto').click();
  const text = await canvas(page).evaluate(node => node.toDataURL());
  assert.notEqual(text, rectangle);
  await page.keyboard.press('Control+z');
  assert.equal(await canvas(page).evaluate(node => node.toDataURL()), rectangle);
  await page.keyboard.press('Control+y');
  assert.equal(await canvas(page).evaluate(node => node.toDataURL()), text);

  page.once('dialog', dialog => dialog.dismiss());
  await page.keyboard.press('ArrowLeft');
  await current(page, '03-geometria.bmp');
  assert.equal(await page.evaluate(() => window.fixture.dirty), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.uvimg-editbar').isVisible(), false);
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.fixture.writes.length === 1 && !window.fixture.dirty);
  const [saved] = await writes(page);
  assert.deepEqual(saved.header.slice(0, 8), [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([saved.width, saved.height, saved.target], [360, 240, '/output/03-geometria.png']);
  assert.equal(await page.evaluate(() => window.fixture.dialogs[0].name), '03-geometria.png');
});

test('guarda JPEG de verdad, permite cancelar y degrada en un host sin navegación', async t => {
  const page = await session(t, '?jpeg');
  await named(page, 'Editar').click();
  await named(page, 'Redimensionar').click();
  await named(page, '50 %').click();
  await named(page, 'Aplicar tamaño').click();
  await dimensions(page, 800, 500);
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.fixture.writes.length === 1 && !window.fixture.dirty);
  const [saved] = await writes(page);
  assert.deepEqual(saved.header.slice(0, 3), [255, 216, 255]);
  assert.deepEqual([saved.width, saved.height, saved.target], [800, 500, '/jpeg/prueba.jpeg']);

  await named(page, 'Rotar 90° a la izquierda').click();
  await page.evaluate(() => { window.fixture.cancelSave = true; });
  await page.keyboard.press('Control+Shift+s');
  await page.waitForFunction(() => window.fixture.dialogs.length === 1);
  assert.equal(await page.evaluate(() => window.fixture.dirty), true);
  assert.equal((await writes(page)).length, 1);
  await page.evaluate(() => { window.fixture.cancelSave = false; });
  await page.keyboard.press('Control+Shift+s');
  await page.waitForFunction(() => window.fixture.writes.length === 2);
  const [, copy] = await writes(page);
  assert.deepEqual(copy.header.slice(0, 3), [255, 216, 255]);
  assert.deepEqual([copy.width, copy.height, copy.target], [500, 800, '/output/prueba.jpeg']);

  const legacy = await session(t, '?legacy');
  assert.equal(await named(legacy, 'Siguiente').isVisible(), false);
  await named(legacy, 'Editar').click();
  await named(legacy, 'Rotar 90° a la izquierda').click();
  await dimensions(legacy, 1000, 1600);
  await legacy.evaluate(() => window.closeFixture());
  assert.equal(await legacy.locator('.uvimg-viewer').count(), 0);
});

test('prepara una copia PNG y una página de impresión centrada', async t => {
  const page = await session(t, '?effects');
  await named(page, 'Editar').click();
  await named(page, 'Lápiz').click();
  const bounds = await content(page).boundingBox();
  await drag(page, bounds.x + 55, bounds.y + 55, bounds.x + 100, bounds.y + 70);
  assert.equal(await canvas(page).count(), 1);
  await named(page, 'Copiar imagen').click();
  await page.waitForFunction(() => window.fixture.clipboard);
  assert.deepEqual(await page.evaluate(() => window.fixture.clipboard), ['image/png', 1600, 1000]);
  await page.keyboard.press('Control+c');
  await page.waitForFunction(() => window.fixture.browserCopies === 2);
  await page.keyboard.press('Control+p');
  await page.waitForFunction(() => window.fixture.print);
  assert.deepEqual(await page.evaluate(() => window.fixture.print), [1, 1600, 1000, 'center']);
  assert.equal(await page.locator('.uvimg-print-frame').count(), 0);

  page.once('dialog', dialog => dialog.accept());
  await page.keyboard.press('ArrowRight');
  await current(page, '02-orbita.webp');
  assert.equal(await page.evaluate(() => window.fixture.dirty), false);
});

test('copia el PNG con el SDK y usa la ruta solo para imágenes guardadas', async t => {
  const page = await session(t, '?effects&native-copy');
  const copies = () => page.evaluate(() => window.fixture.nativeCopies);
  const copied = count => page.waitForFunction(expected => window.fixture.nativeCopies.length === expected, count);
  const file = '01-transparencia.png';
  const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
  const original = await readFile(new URL(file, samples));
  const hash = createHash('sha256').update(original).digest('hex');
  await named(page, 'Copiar imagen').click();
  await copied(1);
  assert.deepEqual((await copies())[0], {
    fileName: file, sourcePath: '/samples/' + file, width: 1600, height: 1000, signature: pngSignature, hash,
  });
  assert.equal(await page.evaluate(() => window.fixture.notices.at(-1).message),
    'Imagen copiada (pega con Ctrl+V en apps o carpetas)');

  await named(page, 'Editar').click();
  await named(page, 'Redimensionar').click();
  await page.getByLabel('Ancho (px)', { exact: true }).press('Control+c');
  await named(page, 'Cancelar tamaño').click();
  await named(page, 'Texto').click();
  const bounds = await content(page).boundingBox();
  await page.mouse.click(bounds.x + 50, bounds.y + 50);
  const text = page.getByLabel('Texto de la anotación');
  await text.fill('Texto seleccionado');
  await text.press('Control+a');
  await text.press('Control+c');
  await named(page, 'Cancelar texto').click();
  await named(page, 'Recortar').click();
  await named(page, 'Aplicar recorte').click();
  await dimensions(page, 1280, 800);
  assert.equal((await copies()).length, 1);
  await page.keyboard.press('Control+c');
  await copied(2);
  const [, crop] = await copies();
  assert.equal(crop.fileName, file);
  assert.equal(crop.sourcePath, undefined);
  assert.deepEqual([crop.width, crop.height, crop.signature], [1280, 800, pngSignature]);
  assert.notEqual(crop.hash, hash);

  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.fixture.writes.length === 1 && !window.fixture.dirty);
  await page.keyboard.press('Control+c');
  await copied(3);
  const [, , saved] = await copies();
  assert.equal(saved.sourcePath, '/samples/' + file);
  assert.equal(saved.hash, crop.hash);
  assert.equal(await page.evaluate(() => window.fixture.browserCopies), 0);
});
