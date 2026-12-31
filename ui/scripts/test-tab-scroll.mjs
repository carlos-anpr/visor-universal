// Barra de pestañas en Edge sin ventana: rueda de extremo a extremo y sesión completa.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import test from 'node:test';

const { chromium } = createRequire(new URL('../../plugins/visor-xlsx/package.json', import.meta.url))('playwright-core');
const dist = new URL('../dist/', import.meta.url);
const files = Array.from({ length: 30 }, (_, i) => `C:\\docs\\documento ${i + 1}.txt`);

test('la rueda recorre todas las pestañas y redibujar no las mueve', { timeout: 60_000 }, async () => {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
    try {
      const body = await readFile(new URL(path, dist));
      res.writeHead(200, { 'Content-Type': path.endsWith('.css') ? 'text/css' : path.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: process.env.UV_TEST_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome') });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript((saved) => {
      window.release = [];
      window.__TAURI__ = { event: { listen: async () => () => {} }, core: { invoke: async (command, args) => {
        if (command === 'get_app_state') return { theme: 'light', last_tabs: saved };
        if (command === 'get_launch_args' || command === 'list_plugins') return [];
        if (command === 'save_app_state') window.saved = args.state.last_tabs;
        // La carga queda pendiente hasta que la prueba la suelta: al terminar redibuja la barra.
        if (command === 'resolve_plugin_for_path') return new Promise((resolve) => window.release.push(() => resolve(null)));
        return null;
      } } };
    }, files);
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => document.querySelectorAll('.uv-tab').length > 0);
    assert.equal(await page.locator('.uv-tab').count(), files.length, 'se restauran todas las pestañas');

    const tabs = page.locator('#uv-tabs');
    const place = () => tabs.evaluate((el) => ({ left: el.scrollLeft, max: el.scrollWidth - el.clientWidth }));
    /** Gira lo justo para llegar al extremo desde donde esté: hacia arriba (positivo aquí), al último. */
    const wheel = async (target, delta) => {
      const box = await page.locator(target).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const { left, max } = await place(), turns = Math.ceil((delta > 0 ? max - left : left) / Math.abs(delta));
      for (let i = 0; i < turns; i += 1) await page.mouse.wheel(0, -delta);
      await page.waitForTimeout(200);
    };
    for (const target of ['#uv-tabs', '#uv-tabs-prev', '#uv-btn-newtab']) {
      await wheel(target, 100);
      let now = await place();
      assert.ok(now.max > 1000 && now.left >= now.max - 1, `${target}: llega a la última`);
      await wheel(target, -100);
      now = await place();
      assert.equal(now.left, 0, `${target}: llega a la primera`);
    }

    // En los extremos se detiene por mucho que se siga girando, y al invertir el giro vuelve al momento.
    for (const [delta, end] of [[-100, 'primera'], [100, 'última']]) {
      await wheel('#uv-tabs', delta);
      const edge = await place();
      for (let i = 0; i < 12; i += 1) { await page.mouse.wheel(0, -delta); await page.waitForTimeout(i % 4 ? 15 : 200); }
      assert.deepEqual(await place(), edge, `se queda en la ${end}`);
      await page.mouse.wheel(0, delta);
      await page.waitForTimeout(60);
      assert.notEqual((await place()).left, edge.left, 'al invertir el giro vuelve');
    }

    // La rueda horizontal conserva su sentido.
    await wheel('#uv-tabs', -100);
    await page.mouse.wheel(300, 0);
    await page.waitForTimeout(60);
    assert.equal((await place()).left, 300);

    // Abre la primera, se va a la última y entonces termina la carga.
    await page.locator('.uv-tab').first().click();
    await wheel('#uv-tabs', 100);
    const before = await place();
    await page.evaluate(() => {
      window.redraws = 0;
      new MutationObserver(() => { window.redraws += 1; }).observe(document.querySelector('#uv-tabs'), { childList: true });
      window.release.forEach((done) => done());
    });
    await page.waitForFunction(() => window.redraws > 0);
    assert.deepEqual(await place(), before, 'redibujar no devuelve la barra a la pestaña activa');
    await page.waitForFunction((count) => window.saved?.length === count, files.length);
  } finally {
    await browser.close();
    server.close();
  }
});
