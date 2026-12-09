import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { binaryFixture, html, mhtml, rtf, wordml } from './legacy-fixtures.mjs';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const drawing = `<w:drawing><wp:inline><wp:extent cx="952500" cy="381000"/><wp:docPr id="1" name="Figura" descr="Imagen de prueba"/>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="imagen.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImage"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="381000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>
</a:graphicData></a:graphic></wp:inline></w:drawing>`;
const text = value => '<w:r><w:t>' + value + '</w:t></w:r>';
const paragraph = value => '<w:p>' + text(value) + '</w:p>';
const content = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${text('Informe de prueba')}</w:p>
<w:p><w:r><w:t>A</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">rchivo original</w:t></w:r><w:r>${drawing}</w:r></w:p>
${paragraph('Texto independiente y final.')}
<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>
<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${paragraph('Celda original')}</w:tc>
<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${paragraph('Otra celda')}</w:tc>
</w:tr></w:tbl>
<w:p><w:r><w:br w:type="page"/></w:r></w:p>
<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>${text('Segunda página')}</w:p>
<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:footerReference w:type="default" r:id="rIdFooter"/>
<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1100" w:right="1100" w:bottom="1100" w:left="1100" w:header="450" w:footer="450" w:gutter="0"/></w:sectPr>
</w:body></w:document>`;
const zip = new JSZip();
zip.file('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>`);
zip.file('_rels/.rels', `<Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`);
zip.file('word/_rels/document.xml.rels', `<Relationships xmlns="${PR}"><Relationship Id="rIdImage" Type="${R}/image" Target="media/image1.png"/><Relationship Id="rIdHeader" Type="${R}/header" Target="header1.xml"/><Relationship Id="rIdFooter" Type="${R}/footer" Target="footer1.xml"/><Relationship Id="rIdStyles" Type="${R}/styles" Target="styles.xml"/></Relationships>`);
zip.file('word/document.xml', content);
zip.file('word/styles.xml', `<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>` +
  [1, 2, 3].map(level => `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${44 - 4 * level}"/></w:rPr></w:style>`).join('') + '</w:styles>');
zip.file('word/header1.xml', `<w:hdr xmlns:w="${W}">${paragraph('Cabecera original')}</w:hdr>`);
zip.file('word/footer1.xml', `<w:ftr xmlns:w="${W}">${paragraph('Pie original')}</w:ftr>`);
zip.file('word/media/image1.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLxQAAAAASUVORK5CYII=', 'base64'));
const fixture = await zip.generateAsync({ type: 'nodebuffer' });
const shortZip=await JSZip.loadAsync(fixture);
const shortXml=content.replace(/(<w:body>)[\s\S]*?(<w:sectPr>)/,'$1'+paragraph('Documento de una hoja')+'$2');
shortZip.file('word/document.xml',shortXml);
const shortDoc=await shortZip.generateAsync({type:'nodebuffer'});
const longZip=await JSZip.loadAsync(fixture);
const tableRows=Array.from({length:84},(_,i)=>
  '<w:tr>'+(i===0?'<w:trPr><w:tblHeader w:val="1"/></w:trPr>':'')+
  '<w:tc>'+paragraph(i===0?'Cabecera de tabla':'Fila de control '+i)+'</w:tc>'+
  '<w:tc>'+paragraph(i===83?'Última celda para búsqueda':'Contenido de prueba')+'</w:tc></w:tr>').join('');
const longBody='<w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/></w:tblPr>'+
  '<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="4000"/></w:tblGrid>'+tableRows+'</w:tbl>'+
  '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>'+text('Fin de tabla y documento')+'</w:p>';
longZip.file('word/document.xml',content.replace(/(<w:body>)[\s\S]*?(<w:sectPr>)/,'$1'+longBody+'$2'));
const longDoc=await longZip.generateAsync({type:'nodebuffer'});

const entry = '<!doctype html><meta charset=utf-8><link href=/viewer.css rel=stylesheet>' +
  '<style>body{margin:0}#app{height:100vh}</style><div id=app></div><script src=/host.mjs type=module></script>';
const hostScript = `
import createPlugin from '/viewer.js';
globalThis.errors=[];
window.addEventListener('error', event=>errors.push(event.message));
window.addEventListener('unhandledrejection', event=>errors.push(String(event.reason)));
const fixtureName=new URLSearchParams(location.search).get('file') || 'prueba.docx';
let filename='C:/notas/'+fixtureName;
globalThis.plugin = await createPlugin(app, { theme:'light', assetBaseUrl: location.origin+'/',
get fileName(){return filename.split('/').pop()}, get filePath(){return filename},
readFile:async()=>new Uint8Array(await (await fetch('/fixture?file='+encodeURIComponent(fixtureName))).arrayBuffer()),
saveFile:async (bytes,path) => {const result=await fetch('/save',{method:'POST',headers:{'test-path':path},body:bytes});if(!result.ok)throw Error();if(path.endsWith('.docx'))filename=path;globalThis.target=filename;return path;},
pickSavePath:async (name, filters)=>{
  globalThis.lastSaveDialog={name,filters};
  globalThis.saveDialogCount=(globalThis.saveDialogCount||0)+1;
  if (globalThis.testSaveDestination) return globalThis.testSaveDestination;
  return filters[0].extensions[0]==='html'?'C:/notas/prueba.html':'C:/notas/'+(fixtureName==='prueba.docx'?'copia.docx':name);
},
setStatus:value=>globalThis.report=value,setDirty:value=>globalThis.dirty=value,
notify:(message,level)=>{globalThis.notice=message;(globalThis.notices??=[]).push(message);if(level==='error')errors.push(message)}
}).catch(error=>{globalThis.openError=error.message;return null});
`;
const writes = new Map();
const available = new Map([
  ['corto.docx',shortDoc], ['largo.docx',longDoc],
  ['binario.doc', binaryFixture()], ['tabla0.doc', binaryFixture({ tableStream: '0Table' })],
  ['protegido.doc', binaryFixture({ encrypted: true })], ['formato.rtf', rtf], ['disfrazado.doc', rtf],
  ['pagina.doc', html], ['wordml.doc', wordml], ['correo.doc', mhtml], ['cabecera-enganosa.rtf', fixture], ['mismo.docx', rtf],
]);
if (process.env.UVDOCX_EXTERNAL_DOC) available.set('independiente.doc', await readFile(process.env.UVDOCX_EXTERNAL_DOC));
if (process.env.UVDOCX_FIDELITY_DOC) available.set('privado.doc',await readFile(process.env.UVDOCX_FIDELITY_DOC));
let externalRequests = 0;
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/favicon.ico') { res.statusCode = 204; return res.end(); }
    if (req.url === '/' || req.url.startsWith('/?file=')) {
      res.setHeader('content-type', 'text/html');
      res.setHeader('content-security-policy', "default-src 'self' blob: data:; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self';");
      return res.end(entry);
    }
    if (req.url === '/host.mjs') { res.setHeader('content-type', 'text/javascript'); return res.end(hostScript); }
    if (req.url.startsWith('/fixture?')) {
      const file = new URL(req.url, 'http://localhost').searchParams.get('file');
      const value = writes.get('C:/notas/' + file) ?? available.get(file) ?? (file === 'prueba.docx' ? fixture : null);
      if (value) return res.end(value);
      res.statusCode = 404;
      return res.end();
    }
    if (req.url === '/external-must-not-load') {
      externalRequests++;
      res.statusCode = 204;
      return res.end();
    }
    if (req.url === '/save') {
      const chunks = [];
      for await (const data of req) chunks.push(data);
      writes.set(req.headers['test-path'], Buffer.concat(chunks));
      return res.end();
    }
    res.setHeader('content-type', req.url.endsWith('.css') ? 'text/css' : 'text/javascript');
    res.end(await readFile(new URL('../dist' + req.url, import.meta.url)));
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const profile = await mkdtemp(join(tmpdir(), 'uvdocx-edge-'));
const edge = spawn(process.env.UVDOCX_EDGE ?? (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : 'google-chrome'), [
  '--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { stdio: 'ignore', windowsHide: true });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function wait(check, label) {
  for (let i = 0; i < 100; i++) {
    const value = await check();
    if (value) return value;
    await pause(75);
  }
  throw new Error('Tiempo agotado: ' + label);
}
let ws;
try {
  const port = await wait(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0], 'Edge');
  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
  let id = 0;
  const pending = new Map();
  const exceptions = [];
  ws.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    pending.get(data.id)?.(data);
    if (data.method === 'Runtime.exceptionThrown') exceptions.push(data.params.exceptionDetails.exception?.description);
    if (data.method === 'Log.entryAdded' && data.params.entry.level === 'error') exceptions.push(data.params.entry.text);
  });
  function send(method, params = {}) {
    const message = { id: ++id, method, params };
    return new Promise((resolve, reject) => {
      pending.set(id, response => { pending.delete(response.id); response.error ? reject(response.error) : resolve(response.result); });
      ws.send(JSON.stringify(message));
    });
  }
  async function run(expression) {
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? JSON.stringify(reply.exceptionDetails));
    return reply.result.value;
  }
  const dom = (selector, code) => run(`(() => {const e=document.querySelector(${JSON.stringify(selector)});return e && (${code});})()`);
  const read = (selector, code) => run(`(() => {const e=document.querySelector('.uvdocx-reader')?.shadowRoot?.querySelector(${JSON.stringify(selector)});return e && (${code});})()`);
  const click = (label, within = '') => dom(within + 'button[aria-label=' + JSON.stringify(label) + ']', 'e.click()');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 840, deviceScaleFactor: 1, mobile: false });
  const url = 'http://127.0.0.1:' + server.address().port;
  await send('Page.navigate', { url });
  await wait(() => read('section.uvdocx-doc', 'e.textContent.includes("Informe de prueba")'), 'render DOCX')
    .catch(async error => { console.log(exceptions, await run('window.errors')); throw error; });
  assert.equal(await read('header', 'e.textContent'), 'Cabecera original');
  assert.equal(await read('footer', 'e.textContent'), 'Pie original');
  await wait(() => read('article img', 'e.complete && e.naturalWidth > 0'), 'imagen embebida');
  assert.equal(await dom('.uvdocx-editbar', 'e.hidden'), true);
  await click('Mostrar u ocultar índice');
  await click('Ir a Segunda página');
  await wait(() => dom('.uvdocx-scroll', 'e.scrollTop > 300'), 'navegación por índice');
  assert.equal(await run('window.scrollY'), 0);
  await click('Buscar y reemplazar (Ctrl+F / Ctrl+H)');
  await dom('.uvdocx-find input[type=search]', "(e.value='Archivo',e.dispatchEvent(new Event('input')))");
  assert.equal(await dom('.uvdocx-counter', 'e.textContent'), '1 de 1');
  assert.equal(await run("[...CSS.highlights].some(([name,ranges])=>name.endsWith('-active') && ranges.size===1)"), true);
  await dom('.uvdocx-find input[placeholder="Reemplazar por…"]', "(e.value='Informe',true)");
  await click('Reemplazar coincidencia');
  await wait(() => read('article', 'e.textContent.includes("Informe original")'), 'reemplazo entre runs');
  await click('Cerrar búsqueda (Esc)');
  await click('Editar');
  await wait(() => dom('.uvdocx-edit-paper img', 'e.complete && e.naturalWidth > 0'), 'imagen en edición');
  await run(`
    const p = document.querySelector('.uvdocx-paragraph[data-paragraph="1"]');
    p.focus();
    const range=document.createRange(), first=p.querySelector('span').firstChild;
    range.setStart(first,0); range.setEnd(first,7);
    document.getSelection().removeAllRanges();document.getSelection().addRange(range);
  `);
  await click('Negrita (Ctrl+B)');
  await click('Color azul');
  assert.equal(await dom('.uvdocx-paragraph[data-paragraph="1"] span', 'e.style.color'), 'rgb(23, 78, 180)');
  await dom('.uvdocx-field[aria-label="Estilo de párrafo"]', '(e.value="2",e.dispatchEvent(new Event("change")))');
  assert.equal(await dom('.uvdocx-paragraph[data-paragraph="1"]', 'e.dataset.heading'), '2');
  await dom('.uvdocx-edit-table td p', '(e.focus(),document.getSelection().selectAllChildren(e))');
  await send('Input.insertText', { text: 'Celda corregida' });
  assert.equal(await dom('.uvdocx-edit-table td p', 'e.textContent'), 'Celda corregida');
  await click('Añadir fila a tabla');
  assert.equal(await run("document.querySelectorAll('.uvdocx-edit-table tr').length"), 2);
  await click('Deshacer (Ctrl+Z)');
  assert.equal(await run("document.querySelectorAll('.uvdocx-edit-table tr').length"), 1);
  await click('Rehacer (Ctrl+Y)');
  await run(`
    const splitTarget = document.querySelector('.uvdocx-paragraph[data-paragraph="2"]');
    splitTarget.focus();
    const cut = document.createRange();
    cut.setStart(splitTarget.querySelector('span').firstChild, 6);
    cut.collapse();
    document.getSelection().removeAllRanges();
    document.getSelection().addRange(cut);
    splitTarget.dispatchEvent(new InputEvent('beforeinput', {inputType:'insertParagraph',bubbles:true,cancelable:true}));
  `);
  assert.equal(await dom('.uvdocx-paragraph[data-paragraph="3"]', 'e.textContent'), 'independiente y final.');
  await click('Deshacer (Ctrl+Z)');
  await run(`document.querySelector('.uvdocx-root').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  assert.equal(await dom('.uvdocx-editbar', 'e.hidden'), true);
  await wait(() => read('table', 'e.textContent.includes("Celda corregida")'), 'regreso a lectura');
  assert.equal(await run('plugin.save()'), true);
  assert.equal(await run('dirty'), false);
  const updated = await JSZip.loadAsync(writes.get('C:/notas/prueba.docx'));
  const xml = await updated.file('word/document.xml').async('string');
  assert.match(xml, /<w:pStyle w:val="Heading2"/);
  assert.match(xml, /<w:b w:val="1"/);
  assert.match(xml, /<w:color w:val="174EB4"/);
  assert.match(xml, /Celda corregida/);
  assert.match(xml, /<w:drawing>/);
  assert.match(xml, /<w:sectPr>/);
  for (const part of ['word/header1.xml', 'word/footer1.xml', 'word/styles.xml', 'word/_rels/document.xml.rels', 'word/media/image1.png']) {
    assert.deepEqual(await updated.file(part).async('nodebuffer'), await zip.file(part).async('nodebuffer'), part);
  }
  assert.equal(await run(`new DOMParser().parseFromString(${JSON.stringify(xml)},'application/xml').querySelector('parsererror')===null`), true);
  await click('Exportar HTML');
  await wait(() => writes.has('C:/notas/prueba.html'), 'exportación HTML');
  const html = writes.get('C:/notas/prueba.html').toString('utf8');
  assert.match(html, /Celda corregida/);
  assert.match(html, /data:[^"]*;base64,/);
  assert.equal(await run('target'), 'C:/notas/prueba.docx');
  await run(`
    globalThis.printed=false;
    new MutationObserver(() => {
      const frame=document.querySelector('.uvdocx-print-frame');
      if(!frame || frame.dataset.stub) return;
      frame.dataset.stub='1';
      frame.addEventListener('load',()=>{
        frame.contentWindow.print=()=>{
          globalThis.printed=frame.contentDocument.querySelector('header')?.textContent==='Cabecera original';
          frame.contentWindow.dispatchEvent(new Event('afterprint'));
        };
      },{once:true});
    }).observe(document.querySelector('.uvdocx-root'),{childList:true});
    plugin.onCommand('print');
  `);
  await wait(() => run('printed'), 'preparación de la impresión');
  await send('Page.navigate', { url });
  await wait(() => read('table', 'e.textContent.includes("Celda corregida")'), 'recarga del DOCX guardado');
  assert.equal(await read('header', 'e.textContent'), 'Cabecera original');
  assert.equal(await read('footer', 'e.textContent'), 'Pie original');
  await wait(() => read('article img', 'e.naturalWidth > 0'), 'imagen conservada tras la recarga');
  await run("plugin.onThemeChange('dark')");
  assert.equal(await dom('.uvdocx-root', 'e.dataset.theme'), 'dark');
  assert.deepEqual(await run('errors'), []);
  assert.deepEqual(exceptions, []);
  await run('plugin.destroy()');
  assert.equal(await dom('.uvdocx-root', '!!e'), null);
  console.log('Edge OK: regresión DOCX, exportación, impresión y conservación de las partes originales.');

  async function openFixture(name, content) {
    await send('Page.navigate', { url: url + '/?file=' + encodeURIComponent(name) });
    await wait(async () => {
      const error = await run('window.openError');
      if (error) throw new Error(name + ': ' + error);
      return run(`!!window.plugin && document.querySelector('.uvdocx-reader')?.shadowRoot?.textContent.includes(${JSON.stringify(content)})`);
    }, name).catch(async error => {
      console.log(name, await run("({path:location.search,openError:window.openError,errors:window.errors,text:document.querySelector('.uvdocx-reader')?.shadowRoot?.querySelector('article')?.textContent})"), exceptions);
      throw error;
    });
  }

  await openFixture('binario.doc', 'mañana y 漢字');
  assert.match(await read('article', 'e.textContent'), /Título café €/);
  assert.ok(await read('article', '[...e.querySelectorAll("span")].some(s=>s.textContent.includes("Título café") && s.style.fontWeight==="bold")'));
  assert.equal(await read('a', 'e.getAttribute("href")'), 'https://example.test/nota');
  assert.doesNotMatch(await read('article', 'e.textContent'), /HYPERLINK/);
  assert.equal(await read('table', 'e.rows.length'), 2);
  assert.equal(await read('table', 'e.rows[1].cells[0].textContent'), 'Niño');
  await click('Mostrar u ocultar índice');
  assert.equal(await dom('.uvdocx-outline button', 'e.textContent'), 'Título café €');
  await click('Buscar y reemplazar (Ctrl+F / Ctrl+H)');
  await dom('.uvdocx-find input[type=search]', "(e.value='mañana',e.dispatchEvent(new Event('input')))");
  assert.equal(await dom('.uvdocx-counter', 'e.textContent'), '1 de 1');
  await dom('.uvdocx-find input[placeholder="Reemplazar por…"]', "(e.value='pasado',true)");
  await click('Reemplazar coincidencia');
  await wait(() => read('article', 'e.textContent.includes("pasado y 漢字")'), 'reemplazo en DOC');
  await click('Cerrar búsqueda (Esc)');
  await click('Editar');
  await dom('.uvdocx-edit-table td p', '(e.focus(),document.getSelection().selectAllChildren(e))');
  await send('Input.insertText', { text: 'Nombre actualizado' });
  assert.equal(await run('plugin.save()'), true);
  assert.equal(await run('lastSaveDialog.name'), 'binario.docx');
  assert.deepEqual(await run('lastSaveDialog.filters'), [{ name: 'Documento Word (.docx)', extensions: ['docx'] }]);
  assert.match((await run('notices')).join(' '), /Los archivos .doc antiguos se guardan como .docx moderno/);
  assert.equal(writes.has('C:/notas/binario.doc'), false);
  assert.equal(await run('plugin.save()'), true);
  assert.equal(await run('saveDialogCount'), 1);
  const converted = await JSZip.loadAsync(writes.get('C:/notas/binario.docx'));
  const word = await converted.file('word/document.xml').async('string');
  assert.match(word, /Nombre actualizado/);
  assert.match(word, /pasado/);
  assert.match(word, /<w:tbl>/);
  assert.equal(await run(`new DOMParser().parseFromString(${JSON.stringify(word)},'application/xml').querySelector('parsererror')===null`), true);
  await openFixture('binario.docx', 'Nombre actualizado');
  assert.match(await read('article', 'e.textContent'), /pasado y 漢字/);
  assert.equal(await read('table', 'e.rows.length'), 2);

  await openFixture('tabla0.doc', 'Título café €');
  await openFixture('formato.rtf', 'Página niño €');
  assert.equal(await read('table', 'e.rows.length'), 2);
  assert.equal(await read('table', 'e.rows[1].cells[1].textContent'), '你好');
  const rtfRuns = await read('article', '[...e.querySelectorAll("span")].map(s=>[s.textContent,s.style.fontWeight,s.style.fontStyle])');
  assert.ok(rtfRuns.some(([t,bold])=>t==='Negrita' && bold==='bold'));
  assert.ok(rtfRuns.some(([t,,italic])=>t==='cursiva' && italic==='italic'));
  assert.doesNotMatch(await read('article', 'e.textContent'), /No mostrar|Secreto del grupo/);
  assert.equal(await run('plugin.save()'), true);
  assert.equal(writes.has('C:/notas/formato.docx'), true);
  await openFixture('disfrazado.doc', 'Página niño €');
  await openFixture('mismo.docx', 'Página niño €');
  await run("globalThis.testSaveDestination='C:/notas/mismo.docx'");
  assert.equal(await run('plugin.save()'), false);
  assert.equal(writes.has('C:/notas/mismo.docx'), false);

  await openFixture('pagina.doc', 'Informe español');
  assert.equal(await read('table', 'e.rows[1].cells[0].textContent'), 'Año');
  assert.equal(await run('window.legacyScriptRan'), undefined);
  assert.equal(externalRequests, 0);
  await openFixture('wordml.doc', 'Documento WordML — canción');
  assert.equal(await read('table td', 'e.textContent'), 'Celda antigua');
  await openFixture('correo.doc', 'Correo ágil');
  assert.match(await read('article', 'e.textContent'), /Texto agrupado/);
  await openFixture('cabecera-enganosa.rtf', 'Informe de prueba');

  if (process.env.UVDOCX_EXTERNAL_DOC) {
    await openFixture('independiente.doc', '');
    assert.ok(await read('table', 'e.rows.length > 1'), 'tabla de un DOC independiente');
    console.log('Edge OK: muestra DOC independiente.');
  }
  await openFixture('corto.docx','Documento de una hoja');
  assert.equal(await read('.uvdocx-doc-wrapper','e.querySelectorAll("section").length'),1);
  assert.match(await dom('.uvdocx-page-info','e.textContent'),/^1 página/);

  await openFixture('largo.docx','Fin de tabla y documento');
  const paged=await read('.uvdocx-doc-wrapper',`({
    sheets:e.querySelectorAll('section').length,
    headers:e.querySelectorAll('thead').length,
    rows:[...e.querySelectorAll('tr')].filter(row=>!row.closest('thead')).length,
    dims:[...e.querySelectorAll('section')].map(sheet=>[sheet.scrollHeight,sheet.clientHeight,sheet.dataset.uvdocxPage,sheet.querySelector('article').offsetHeight]),
    overflow:[...e.querySelectorAll('section')].some(sheet=>sheet.dataset.uvdocxPage!=='fixed'||sheet.scrollHeight>sheet.clientHeight+1),
  })`);
  assert.ok(paged.sheets>=2);
  assert.equal(paged.headers,paged.sheets);
  assert.equal(paged.rows,83);
  assert.equal(paged.overflow,false,JSON.stringify(paged.dims));
  await click('Mostrar u ocultar índice');
  await click('Ir a Fin de tabla y documento');
  await wait(()=>run(`report.center==='Página ${paged.sheets} de ${paged.sheets}'`),'indicador de última página');
  await click('Buscar y reemplazar (Ctrl+F / Ctrl+H)');
  await dom('.uvdocx-find input[type=search]',"(e.value='Última celda para búsqueda',e.dispatchEvent(new Event('input')))");
  assert.equal(await dom('.uvdocx-counter','e.textContent'),'1 de 1');
  assert.equal(await run("[...CSS.highlights].some(([name,ranges])=>name.endsWith('-active') && ranges.size===1)"),true);
  await click('Cerrar búsqueda (Esc)');
  await click('Exportar HTML');
  await wait(()=>writes.get('C:/notas/prueba.html')?.toString('utf8').includes('Fin de tabla y documento'),'exportación paginada');
  const exportedSheets=[...writes.get('C:/notas/prueba.html').toString('utf8').matchAll(/data-uvdocx-page="fixed"/g)].length;
  assert.equal(exportedSheets,paged.sheets);
  assert.match(writes.get('C:/notas/prueba.html').toString('utf8'),/@page uvdocx-sheet-0\{size:/);

  if(process.env.UVDOCX_FIDELITY_DOC){
    await send('Page.navigate',{url:url+'/?file=privado.doc'});
    await wait(()=>run("!!window.plugin && location.search==='?file=privado.doc'"),'montaje confidencial');
    await wait(()=>read('img','e.complete && e.naturalWidth>0'),'imagen real decodificada');
    const metrics=await run(`(() => {
      const shadow=document.querySelector('.uvdocx-reader').shadowRoot;
      const spans=[...shadow.querySelectorAll('span')];
      const cells=[...shadow.querySelectorAll('td')];
      return {
        sheets:[...shadow.querySelectorAll('section.uvdocx-doc')].map(e=>({height:e.offsetHeight,min:getComputedStyle(e).minHeight,padding:[getComputedStyle(e).paddingTop,getComputedStyle(e).paddingBottom],article:e.querySelector('article')?.offsetHeight,rows:e.querySelectorAll('tr').length,blocks:e.querySelector('article')?.children.length,footer:e.querySelector('footer')?.offsetHeight,kind:e.dataset.uvdocxPage})),
        headers:shadow.querySelectorAll('header').length,
        bulletLabels:shadow.querySelectorAll('.uvdocx-bullet-label').length,
        bulletIndents:[...shadow.querySelectorAll('.uvdocx-bullet')].every(p=>Number.parseFloat(p.style.textIndent)<0),
        iconAlignment:[...shadow.querySelectorAll('p img')].every(img=>Number.parseFloat(getComputedStyle(img).verticalAlign)<0),
        overflow:[...shadow.querySelectorAll('section')].some(sheet=>sheet.scrollHeight>sheet.clientHeight+1),
        images:[...shadow.querySelectorAll('img')].filter(e=>e.naturalWidth>0).length,
        aligned:[...shadow.querySelectorAll('p')].filter(e=>e.style.textAlign==='right').length,
        colored:spans.filter(e=>e.style.color && e.style.color!=='rgb(0, 0, 0)').length,
        gridlines:cells.filter(e=>Object.values([e.style.borderTopColor,e.style.borderLeftColor,e.style.borderBottomColor,e.style.borderRightColor]).includes('rgb(203, 213, 225)')).length,
      };
    })()`);
    assert.ok(metrics.headers&&metrics.images&&metrics.aligned&&metrics.colored);
    assert.equal(metrics.gridlines,0);
    assert.equal(metrics.sheets.length,2);
    assert.equal(metrics.headers,2);
    assert.equal(metrics.overflow,false);
    assert.ok(metrics.bulletLabels>0 && metrics.bulletIndents && metrics.iconAlignment);
    assert.match(await dom('.uvdocx-page-info','e.textContent'),/^2 páginas/);
    await run(`
      globalThis.printedPrivatePages=0;
      const observer=new MutationObserver(()=>{
        const frame=document.querySelector('.uvdocx-print-frame');
        if(!frame)return;
        observer.disconnect();
        frame.addEventListener('load',()=>{
          frame.contentWindow.print=()=>{
            globalThis.printedPrivatePages=frame.contentDocument.querySelectorAll('section.uvdocx-doc').length;
            frame.contentWindow.dispatchEvent(new Event('afterprint'));
          };
        },{once:true});
      });
      observer.observe(document.querySelector('.uvdocx-root'),{childList:true});
      plugin.onCommand('print');
    `);
    await wait(()=>run('printedPrivatePages===2'),'dos páginas en el iframe de impresión');
    console.log('Edge: validación confidencial (solo métricas):',JSON.stringify(metrics));
    await run('plugin.destroy()');
  }
  await send('Page.navigate', { url: url + '/?file=protegido.doc' });
  await wait(() => run("window.openError === 'Este archivo .doc está protegido con contraseña y no se puede abrir'"), 'DOC protegido');
  assert.deepEqual(exceptions, []);
  console.log('Edge OK: DOC con CP1252/UTF-16LE y tablas, DOC protegido, RTF, HTML sin recursos remotos, WordML, MHTML, conversión y recarga.');
} finally {
  ws?.close();
  edge.kill();
  server.closeAllConnections();
  server.close();
  await pause(450);
  await rm(profile, { recursive: true, force: true }).catch(() => undefined);
}





