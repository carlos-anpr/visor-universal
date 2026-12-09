import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const dist = new URL('../dist/', import.meta.url);
const fixture = await readFile(new URL('../../../test-data/muestra-markdown.md', import.meta.url), 'utf8');
const boot = `
  window.output = []; window.violations = [];
  document.addEventListener('securitypolicyviolation', event => violations.push([event.violatedDirective, event.blockedURI]));
  const { createPlugin } = await import(ASSET + '/viewer.js?v=1.1.0');
  window.openMd = async (name, source) => {
    window.plugin?.destroy();
    window.plugin = await createPlugin(document.querySelector('main'), {
      apiVersion:'1.0', pluginId:'visor.md', assetBaseUrl:ASSET + '/',
      filePath:'/' + name + '.md', fileName:name + '.md', theme:'light',
      async readFile() { return new TextEncoder().encode(source); },
      async pickSavePath(defaultName) { return '/' + defaultName; },
      async saveFile(bytes, path) { window.output.push(new TextDecoder().decode(bytes)); return path; },
      notify() {}, setStatus() {}, setDirty() {},
    });
  };
`;
const listen = async server => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
};

test('Markdown sin bloques pesados, Mermaid y Chart.js sirven solo los módulos solicitados con CSP', { timeout:45_000 }, async () => {
  const files = new Map(), requests = [];
  files.set('/viewer.js', ['text/javascript', await readFile(new URL('viewer.js', dist))]);
  files.set('/viewer.css', ['text/css', await readFile(new URL('viewer.css', dist))]);
  for (const [dir, mime] of [['fonts', 'font/woff2'], ['chunks', 'text/javascript']]) {
    for (const name of await readdir(new URL(dir + '/', dist))) {
      files.set('/' + dir + '/' + name, [mime, await readFile(new URL(dir + '/' + name, dist))]);
    }
  }
  assert.ok(files.get('/viewer.js')[1].length < 650_000);
  for (const [, [type, bytes]] of files) {
    if (type === 'text/javascript') assert.doesNotMatch(bytes.toString('utf8'), /\bnew Function\b|\beval\s*\(/);
  }
  const assets = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    requests.push(path);
    const file = files.get(path);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type':file[0], 'Access-Control-Allow-Origin':'*', 'X-Content-Type-Options':'nosniff',
    }).end(file[1]);
  });
  const assetOrigin = await listen(assets);
  const csp = "default-src 'none'; script-src 'self' " + assetOrigin + "; style-src 'self' 'unsafe-inline' " + assetOrigin +
    "; img-src blob: data:; font-src data: " + assetOrigin + "; base-uri 'none'; object-src 'none'";
  const shell = createServer((req, res) => {
    if (req.url === '/boot.js') return res.writeHead(200, { 'Content-Type':'text/javascript' })
      .end('const ASSET = ' + JSON.stringify(assetOrigin) + ';\n' + boot);
    if (req.url !== '/') return res.writeHead(204).end();
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':csp})
      .end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="' + assetOrigin +
        '/viewer.css"><style>html,body,main{height:100%;margin:0}</style><main></main><script type="module" src="/boot.js"></script>');
  });
  const origin = await listen(shell);
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.UV_TEST_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome'), headless:true });
    const page = await browser.newPage({ viewport:{ width:1280, height:800 } });
    page.setDefaultTimeout(7500);
    const errors = [], external = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('request', request => {
      if (![origin, assetOrigin].some(host => request.url().startsWith(host + '/'))) external.push(request.url());
    });
    await page.goto(origin);
    await page.waitForFunction(() => window.openMd);
    const open = (name, markdown) => page.evaluate(([file, source]) => window.openMd(file, source), [name, markdown]);
    const preview = page.locator('.uvmd-markdown-body').first();
    const optional = key => requests.filter(path => key.test(path));
    await open('texto', '# Markdown ligero\n\nTexto **normal** y un comentario con la palabra mermaid.');
    await preview.getByRole('heading', { name:'Markdown ligero' }).waitFor();
    assert.deepEqual(optional(/\/chunks\/(?:diagrams|mermaid|chart|common|virtual_export-css)/), []);
    const chart = JSON.stringify({ type:'bar', data:{ labels:['A','B'],datasets:[{data:[1,3]}] } });
    await open('grafico', '\x60\x60\x60chart\n'+chart+'\n\x60\x60\x60');
    await preview.locator('.uvmd-chart-block.uvmd-rendered canvas').waitFor();
    assert.ok(optional(/\/chunks\/chart-/).length);
    assert.deepEqual(optional(/\/chunks\/mermaid/), []);
    await open('muestra-markdown', fixture);
    await preview.locator('.uvmd-mermaid-block.uvmd-rendered svg').waitFor();
    const canvas = preview.locator('.uvmd-chart-block.uvmd-rendered canvas');
    await canvas.waitFor();
    assert.ok(await canvas.evaluate(node => node.width > 100 && node.height > 100));
    assert.ok(optional(/\/chunks\/mermaid/).length);
    assert.ok(await preview.locator('.katex').count());
    assert.ok(await preview.locator('.uvmd-code-block .hljs span').count());
    assert.equal(await preview.locator('.uvmd-diagram-error').count(), 0);
    assert.deepEqual(optional(/\/chunks\/virtual_export-css/), []);
    await page.getByRole('button', { name:'Exportar HTML', exact:true }).click();
    await page.waitForFunction(() => window.output.length === 1);
    const exported = await page.evaluate(() => window.output[0]);
    assert.match(exported, /data:image\/png;base64,/);
    assert.match(exported, /data:font\/woff2;base64,/);
    assert.match(exported, /<svg/);
    assert.ok(optional(/\/chunks\/virtual_export-css/).length);
    assert.deepEqual(await page.evaluate(() => window.violations), []);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
  } finally {
    await browser?.close();
    await Promise.all([assets, shell].map(server => new Promise(resolve => server.close(resolve))));
  }
});
