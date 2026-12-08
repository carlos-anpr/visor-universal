// Prueba de la interfaz en Chromium real (playwright-core). Se omite si no hay navegador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { buildCbz, buildEpub3, buildFb2 } from './fixtures.mjs';

function findChromium() {
  if (process.env.UV_CHROMIUM && existsSync(process.env.UV_CHROMIUM)) return process.env.UV_CHROMIUM;
  try {
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) return bundled;
  } catch {}
  const base = process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ms-playwright') : '';
  if (base && existsSync(base)) {
    for (const dir of readdirSync(base).filter((name) => /^chromium-\d+$/.test(name)).sort().reverse()) {
      for (const exe of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome']) {
        const candidate = join(base, dir, exe);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

const executablePath = findChromium();
const root = resolve('.');
const fixtures = {
  'libro.epub': buildEpub3(),
  'viaje.fb2': buildFb2(),
  'comic.cbz': buildCbz(),
  'largo.cbz': buildCbz({ pages: 30 })
};
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css' };

let server;
let browser;
let base;

test.before(async () => {
  if (!executablePath) return;
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.startsWith('/fixture/')) {
      const data = fixtures[path.slice(9)];
      res.writeHead(data ? 200 : 404).end(data ? Buffer.from(data) : undefined);
      return;
    }
    const file = resolve(root, '.' + path);
    if (!file.startsWith(root)) return res.writeHead(403).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath });
});

test.after(async () => {
  await browser?.close();
  server?.close();
});

async function open(context, book, query = '') {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const url = message.location()?.url ?? '';
    // Esperados: favicon inexistente del harness y la Blob URL revocada a propósito tras destroy().
    if (/favicon\.ico$/.test(url) || (url.startsWith('blob:') && /ERR_FILE_NOT_FOUND/.test(message.text()))) return;
    errors.push(`${message.text()} ${url}`);
  });
  await page.goto(`${base}/tests/harness.html?book=${book}${query}`);
  await page.waitForSelector('.uv-epub-content > *');
  return { page, errors };
}

const skip = executablePath ? false : 'Chromium no disponible (define UV_CHROMIUM)';

test('EPUB: lectura, índice, navegación, XSS, búsqueda, temas, persistencia y limpieza', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1200, height: 520 } });
  const { page, errors } = await open(context, 'libro.epub');

  assert.equal(await page.locator('.uv-epub-meta-title').textContent(), 'Moby Dick sintético');
  assert.equal(await page.locator('.uv-epub-toc > ul > li').count(), 3);
  assert.match(await page.locator('.uv-epub-content').textContent(), /Llamadme Ismael/);
  assert.equal(await page.locator('.uv-epub-position').textContent(), '1 / 3');
  const status = await page.evaluate(() => window.fixture.status.at(-1));
  assert.equal(status.center, 'Llamadme Ismael');
  assert.match(status.left, /EPUB · capítulo 1 de 3/);

  // Flechas → capítulo 2 (el de las trampas XSS): nada se ejecuta.
  await page.locator('.uv-epub-scroller').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.uv-epub-position').textContent(), '2 / 3');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.equal(await page.locator('.uv-epub-content script, .uv-epub-content iframe, .uv-epub-content [onclick]').count(), 0);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.uv-epub-position').textContent(), '1 / 3');

  // Índice: subentrada con fragmento.
  await page.locator('.uv-epub-toc-toggle').first().click();
  await page.locator('.uv-epub-toc-link', { hasText: 'La ballena' }).click();
  const anchor = await page.evaluate(() => {
    const scroller = document.querySelector('.uv-epub-scroller');
    const top = document.getElementById('uv-epub-ancla').getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const atMax = scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1;
    return { top, atMax, scrollTop: scroller.scrollTop };
  });
  // Arriba del todo, o lo más cerca posible si el capítulo no da para más desplazamiento.
  assert.ok(anchor.scrollTop > 0 && anchor.top >= 0 && (anchor.top < 60 || anchor.atMax), JSON.stringify(anchor));

  // Enlace interno del capítulo → capítulo 2.
  await page.locator('.uv-epub-content [data-chapter="1"]').click();
  assert.equal(await page.locator('.uv-epub-position').textContent(), '2 / 3');

  // Búsqueda en todo el libro (comando del host).
  await page.evaluate(() => window.fixture.plugin.onCommand('find'));
  await page.locator('.uv-epub-search-input').fill('ballena');
  await page.waitForFunction(() => document.querySelector('.uv-epub-search-count').textContent.includes('/'));
  assert.equal(await page.locator('.uv-epub-search-count').textContent(), '6/7');
  assert.ok(await page.evaluate(() => CSS.highlights.has('uv-epub-search-current')));
  await page.locator('.uv-epub-search-input').press('Enter');
  assert.equal(await page.locator('.uv-epub-search-count').textContent(), '7/7');
  await page.locator('.uv-epub-search-input').press('Enter');
  assert.equal(await page.locator('.uv-epub-search-count').textContent(), '1/7');
  assert.equal(await page.locator('.uv-epub-position').textContent(), '1 / 3');
  const highlighted = await page.evaluate(() => [...CSS.highlights.get('uv-epub-search-current')][0].toString());
  assert.equal(highlighted, 'ballena');
  await page.locator('.uv-epub-search-input').press('Escape');
  assert.equal(await page.locator('.uv-epub-searchbar').isHidden(), true);
  assert.equal(await page.evaluate(() => CSS.highlights.has('uv-epub-search-current')), false);

  // Tema sepia y tamaño de fuente.
  await page.locator('.uv-epub-theme-sepia').click();
  assert.equal(
    await page.locator('.uv-epub-scroller').evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(244, 236, 216)'
  );
  const before = await page.locator('.uv-epub-content').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  await page.locator('.uv-epub-font-up').click();
  const after = await page.locator('.uv-epub-content').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  assert.ok(after > before);
  await page.evaluate(() => window.fixture.plugin.onCommand('zoom-reset'));
  assert.equal(await page.locator('.uv-epub-font-reset').textContent(), '100 %');
  await page.locator('.uv-epub-content').evaluate(() => undefined);

  // Auto sigue al host.
  await page.locator('.uv-epub-theme-auto').click();
  await page.evaluate(() => window.fixture.plugin.onThemeChange('dark'));
  assert.equal(await page.locator('.uv-epub').getAttribute('data-reader-theme'), 'dark');

  // Posición recordada: ir al capítulo 3 y reabrir.
  await page.locator('.uv-epub-toc-link', { hasText: 'Trampas' }).click();
  await page.waitForTimeout(500);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('uv-epub:pos:C:/libros/libro.epub')));
  assert.equal(saved.chapter, 1);
  const coverUrl = await page.locator('.uv-epub-cover').getAttribute('src');
  assert.ok(await page.evaluate((url) => fetch(url).then((r) => r.ok), coverUrl));
  await page.evaluate(() => window.fixture.plugin.destroy());
  assert.equal(await page.evaluate(() => document.querySelector('main').childElementCount), 0);
  assert.equal(await page.evaluate((url) => fetch(url).then(() => 'ok', () => 'revocada'), coverUrl), 'revocada');

  const reopened = await open(context, 'libro.epub');
  assert.equal(await reopened.page.locator('.uv-epub-position').textContent(), '2 / 3');
  assert.match(await reopened.page.locator('.uv-epub-progress-label').textContent(), /% · Trampas/);
  assert.deepEqual(errors, []);
  assert.deepEqual(reopened.errors, []);
  await context.close();
});

test('FB2: índice anidado, notas al pie y portada', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const { page, errors } = await open(context, 'viaje.fb2');
  assert.equal(await page.locator('.uv-epub-meta-author').textContent(), 'Ana M. Pérez');
  assert.match(await page.locator('.uv-epub-cover').getAttribute('src'), /^blob:/);
  await page.locator('.uv-epub-toc-link', { hasText: 'Capítulo 1 La partida' }).click();
  await page.locator('.uv-epub-content .fb2-note a').click();
  assert.equal(await page.locator('.uv-epub-position').textContent(), '4 / 4');
  assert.match(await page.locator('.uv-epub-content').textContent(), /Nota sobre el amanecer/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('CBZ: páginas en orden natural, flechas, zoom y ajuste', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const { page, errors } = await open(context, 'comic.cbz');
  assert.equal(await page.locator('.uv-epub-position').textContent(), '1 / 4');
  assert.equal(await page.locator('.uv-epub-comic-page').getAttribute('alt'), 'Página 1');
  assert.equal(await page.locator('.uv-epub-text-controls').isHidden(), true);
  await page.locator('.uv-epub-scroller').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.uv-epub-position').textContent(), '4 / 4');
  assert.match(await page.locator('.uv-epub-progress-label').textContent(), /^100 %/);
  await page.locator('.uv-epub-comic-controls select').selectOption('height');
  assert.equal(await page.locator('.uv-epub').getAttribute('data-fit'), 'height');
  await page.evaluate(() => window.fixture.plugin.onCommand('zoom-in'));
  assert.equal(await page.locator('.uv-epub-font-reset').textContent(), '125 %');
  assert.equal(await page.locator('.uv-epub-toc > ul > li').count(), 4);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Comodidad: interlineado, alineación, marcadores, tiempo restante y modo sin distracciones', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1200, height: 520 } });
  const { page, errors } = await open(context, 'libro.epub');
  const content = page.locator('.uv-epub-content');

  // Interlineado y alineación.
  const fontSize = await content.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  await page.locator('.uv-epub-text-controls select[aria-label="Interlineado"]').selectOption('wide');
  const wide = await content.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  assert.ok(Math.abs(wide / fontSize - 1.95) < 0.01, `interlineado amplio (${wide / fontSize})`);
  await page.locator('.uv-epub-text-controls select[aria-label="Alineación del texto"]').selectOption('left');
  assert.equal(await content.evaluate((el) => getComputedStyle(el).textAlign), 'left');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('uv-epub:settings')));
  assert.equal(stored.lineHeight, 'wide');
  assert.equal(stored.align, 'left');

  // Tiempo restante estimado.
  assert.match(await page.locator('.uv-epub-progress-label').textContent(), /quedan (menos de 1 min|\d+ min)/);
  assert.match((await page.evaluate(() => window.fixture.status.at(-1))).right, /% leído · quedan/);

  // Marcadores: B añade, aparece en la barra lateral y se guarda por libro.
  await page.locator('.uv-epub-toc-link', { hasText: 'Trampas' }).click();
  await page.locator('.uv-epub-scroller').focus();
  await page.keyboard.press('b');
  assert.equal(await page.locator('.uv-epub-bookmark').count(), 1);
  assert.equal(await page.locator('.uv-epub-bookmark-btn').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('.uv-epub-bookmark-name').textContent(), /^Trampas/);
  assert.match(await page.locator('.uv-epub-bookmark-snippet').textContent(), /Capítulo con trampas/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('uv-epub:bm:C:/libros/libro.epub')));
  assert.equal(saved.items.length, 1);
  assert.equal(saved.items[0].chapter, 1);

  // Ir a otro capítulo y volver por el marcador.
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.uv-epub-position').textContent(), '1 / 3');
  assert.equal(await page.locator('.uv-epub-bookmark-btn').getAttribute('aria-pressed'), 'false');
  await page.locator('.uv-epub-bookmark-open').click();
  assert.equal(await page.locator('.uv-epub-position').textContent(), '2 / 3');

  // Modo sin distracciones con F; Esc sale.
  await page.keyboard.press('f');
  assert.equal(await page.locator('.uv-epub-toolbar').isHidden(), true);
  assert.equal(await page.locator('.uv-epub-sidebar').isHidden(), true);
  assert.equal(await page.locator('.uv-epub-progress').isHidden(), true);
  assert.equal(await page.locator('.uv-epub-focus-exit').count(), 1);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.uv-epub-toolbar').isVisible(), true);
  await page.locator('.uv-epub-focus-btn').click();
  assert.equal(await page.locator('.uv-epub-toolbar').isHidden(), true);
  await page.locator('.uv-epub-focus-exit').click();
  assert.equal(await page.locator('.uv-epub-toolbar').isVisible(), true);

  // Al reabrir, el marcador sigue ahí; se puede borrar.
  const reopened = await open(context, 'libro.epub');
  assert.equal(await reopened.page.locator('.uv-epub-bookmark').count(), 1);
  await reopened.page.locator('.uv-epub-bookmark').hover();
  await reopened.page.locator('.uv-epub-bookmark-remove').click();
  assert.equal(await reopened.page.locator('.uv-epub-bookmark').count(), 0);
  assert.match(await reopened.page.locator('.uv-epub-bookmarks-empty').textContent(), /Pulsa B/);

  // No interfiere al escribir en la búsqueda (F y B son texto ahí).
  await reopened.page.evaluate(() => window.fixture.plugin.onCommand('find'));
  await reopened.page.locator('.uv-epub-search-input').pressSequentially('fb');
  assert.equal(await reopened.page.locator('.uv-epub-search-input').inputValue(), 'fb');
  assert.equal(await reopened.page.locator('.uv-epub-toolbar').isVisible(), true);
  assert.equal(await reopened.page.locator('.uv-epub-bookmark').count(), 0);

  assert.deepEqual(errors, []);
  assert.deepEqual(reopened.errors, []);
  await context.close();
});

/** Espera a que termine un scroll (suave o no) del lector. */
async function settle(page) {
  // Deja arrancar el scroll suave y descarta la marca de una espera anterior.
  await page.evaluate(() => { delete document.querySelector('.uv-epub-scroller').__lastTop; });
  await page.waitForTimeout(150);
  await page.waitForFunction(() => {
    const scroller = document.querySelector('.uv-epub-scroller');
    const last = scroller.__lastTop;
    scroller.__lastTop = scroller.scrollTop;
    return last === scroller.scrollTop;
  }, null, { polling: 120 });
  await page.waitForTimeout(80);
}

const position = (page) => page.locator('.uv-epub-position').textContent();
const topOfSection = (page, index) =>
  page.evaluate((i) => {
    const scroller = document.querySelector('.uv-epub-scroller');
    const section = document.querySelectorAll('.uv-epub-content > .uv-epub-chapter')[i];
    return section.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  }, index);

test('Modo continuo (EPUB): flujo con separadores, detección por scroll, TOC/flechas/búsqueda/marcadores y persistencia', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1100, height: 360 } });
  const { page, errors } = await open(context, 'libro.epub');
  const scroller = page.locator('.uv-epub-scroller');

  await page.locator('.uv-epub-mode-continuous').click();
  assert.equal(await page.locator('.uv-epub').getAttribute('data-mode'), 'continuous');
  assert.equal(await page.locator('.uv-epub-content > .uv-epub-chapter').count(), 3);
  assert.equal(await page.locator('.uv-epub-chapter-sep').count(), 2);
  assert.deepEqual(await page.locator('.uv-epub-chapter-sep').allTextContents(), ['Trampas', 'Epílogo']);
  assert.equal(await page.locator('.uv-epub-page-footer').isHidden(), true);
  assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('uv-epub:settings')))).readingMode, 'continuous');
  assert.equal(await page.evaluate(() => window.__pwned), undefined);

  // Scroll manual → cambia el capítulo activo, el índice, el progreso y el estado.
  await scroller.evaluate((el) => {
    const section = el.querySelectorAll('.uv-epub-chapter')[1];
    el.scrollTop = section.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop + 5;
  });
  await settle(page);
  assert.equal(await position(page), '2 / 3');
  assert.equal(await page.locator('.uv-epub-toc-row.current .uv-epub-toc-link').textContent(), 'Trampas');
  assert.equal((await page.evaluate(() => window.fixture.status.at(-1))).center, 'Trampas');
  // Aunque el capítulo 1 sea más corto que la pantalla, el progreso ya lo cuenta como leído.
  assert.ok(parseInt(await page.locator('.uv-epub-progress-label').textContent(), 10) >= 30);
  await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await settle(page);
  assert.equal(await position(page), '3 / 3');
  assert.match(await page.locator('.uv-epub-progress-label').textContent(), /^100 % · Epílogo · libro terminado/);
  await page.waitForTimeout(500);
  assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('uv-epub:pos:C:/libros/libro.epub')))).chapter, 2);

  // Índice → scroll suave al capítulo 1 (sin cambiar de modo ni re-renderizar).
  await page.locator('.uv-epub-toc-link', { hasText: 'Llamadme Ismael' }).click();
  await settle(page);
  assert.equal(await position(page), '1 / 3');
  assert.equal(await scroller.evaluate((el) => el.scrollTop), 0);
  assert.equal(await page.locator('.uv-epub-content > .uv-epub-chapter').count(), 3);

  // Flecha derecha → inicio del capítulo 2; flecha izquierda a mitad → inicio del actual.
  await scroller.focus();
  await page.keyboard.press('ArrowRight');
  await settle(page);
  assert.equal(await position(page), '2 / 3');
  assert.ok(Math.abs(await topOfSection(page, 1)) < 3, 'capítulo 2 arriba');
  await scroller.evaluate((el) => { el.scrollTop += 60; });
  await settle(page);
  await page.keyboard.press('ArrowLeft');
  await settle(page);
  assert.equal(await position(page), '2 / 3');
  assert.ok(Math.abs(await topOfSection(page, 1)) < 3, 'vuelve al inicio del capítulo actual');
  await page.keyboard.press('ArrowLeft');
  await settle(page);
  assert.equal(await position(page), '1 / 3');

  // Búsqueda: resalta dentro de la sección correcta y desplaza hasta ella.
  await page.evaluate(() => window.fixture.plugin.onCommand('find'));
  await page.locator('.uv-epub-search-input').fill('ballena');
  await page.waitForFunction(() => document.querySelector('.uv-epub-search-count').textContent.includes('/'));
  assert.equal(await page.locator('.uv-epub-search-count').textContent(), '1/7');
  for (let i = 0; i < 5; i += 1) await page.locator('.uv-epub-search-input').press('Enter');
  await settle(page);
  assert.equal(await page.locator('.uv-epub-search-count').textContent(), '6/7');
  assert.equal(await position(page), '2 / 3');
  const hit = await page.evaluate(() => {
    const range = [...CSS.highlights.get('uv-epub-search-current')][0];
    const section = range.startContainer.parentElement.closest('.uv-epub-chapter');
    const rect = range.getBoundingClientRect();
    const box = document.querySelector('.uv-epub-scroller').getBoundingClientRect();
    return { text: range.toString(), index: section.dataset.index, visible: rect.top >= box.top && rect.bottom <= box.bottom };
  });
  assert.deepEqual(hit, { text: 'ballena', index: '1', visible: true });
  await page.locator('.uv-epub-search-input').press('Escape');

  // Marcador en el capítulo 2 → ir al principio → volver con el marcador.
  await page.keyboard.press('b');
  assert.equal(await page.locator('.uv-epub-bookmark').count(), 1);
  await scroller.evaluate((el) => { el.scrollTop = 0; });
  await settle(page);
  assert.equal(await position(page), '1 / 3');
  await page.locator('.uv-epub-bookmark-open').click();
  await settle(page);
  assert.equal(await position(page), '2 / 3');
  await page.waitForTimeout(500);

  // Reabrir: modo continuo persistido y posición restaurada.
  const reopened = await open(context, 'libro.epub');
  assert.equal(await reopened.page.locator('.uv-epub').getAttribute('data-mode'), 'continuous');
  await settle(reopened.page);
  assert.equal(await position(reopened.page), '2 / 3');

  // Volver a «Capítulos» conserva el capítulo y vuelve a un capítulo por vista.
  await reopened.page.locator('.uv-epub-mode-paged').click();
  assert.equal(await reopened.page.locator('.uv-epub-content > .uv-epub-chapter').count(), 0);
  assert.equal(await position(reopened.page), '2 / 3');
  assert.match(await reopened.page.locator('.uv-epub-content').textContent(), /Capítulo con trampas/);
  assert.doesNotMatch(await reopened.page.locator('.uv-epub-content').textContent(), /Llamadme Ismael/);
  assert.equal(await reopened.page.locator('.uv-epub-page-footer').isVisible(), true);

  assert.deepEqual(errors, []);
  assert.deepEqual(reopened.errors, []);
  await context.close();
});

test('Modo continuo (CBZ): carga diferida de páginas con liberación de memoria', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 900, height: 600 } });
  await context.addInitScript(() => {
    if (!localStorage.getItem('uv-epub:settings')) {
      localStorage.setItem('uv-epub:settings', JSON.stringify({ readingMode: 'continuous', tocOpen: false }));
    }
  });
  const { page, errors } = await open(context, 'largo.cbz');
  const loadedCount = () => page.locator('.uv-epub-cbz-image[src]').count();
  assert.equal(await page.locator('.uv-epub-cbz-slot').count(), 30);
  assert.equal(await page.locator('.uv-epub-mode-paged').textContent(), 'Páginas');
  await page.waitForFunction(() => document.querySelectorAll('.uv-epub-cbz-image[src]').length > 0);
  const initial = await loadedCount();
  assert.ok(initial >= 1 && initial <= 6, `solo páginas cercanas (${initial})`);
  assert.equal(await page.locator('.uv-epub-cbz-slot[data-index="0"] img').getAttribute('src') !== null, true);

  // Al final: la última página cargada, las primeras liberadas.
  const scroller = page.locator('.uv-epub-scroller');
  await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await settle(page);
  await page.waitForFunction(() => document.querySelector('.uv-epub-cbz-slot[data-index="29"] img').hasAttribute('src'));
  assert.equal(await page.locator('.uv-epub-cbz-slot[data-index="0"] img').getAttribute('src'), null);
  assert.ok((await loadedCount()) <= 6, `páginas decodificadas acotadas (${await loadedCount()})`);
  assert.equal(await position(page), '30 / 30');
  assert.match(await page.locator('.uv-epub-progress-label').textContent(), /^100 %/);

  // Flecha izquierda → página anterior con scroll suave.
  await scroller.focus();
  await page.keyboard.press('ArrowLeft');
  await settle(page);
  assert.equal(await position(page), '29 / 30');
  // Índice → página 10.
  await page.evaluate(() => window.fixture.plugin.onCommand('goto'));
  await page.locator('.uv-epub-toc-link', { hasText: /^Página 10$/ }).click();
  await settle(page);
  assert.equal(await position(page), '10 / 30');
  await page.waitForFunction(() => document.querySelector('.uv-epub-cbz-slot[data-index="9"] img').hasAttribute('src'));
  assert.deepEqual(errors, []);
  await context.close();
});
