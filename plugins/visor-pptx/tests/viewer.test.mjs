import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

const root = new URL('../',import.meta.url);
const fixturePath = new URL('../../../test-data/muestra-presentacion.pptx',import.meta.url);
const original = await JSZip.loadAsync(await readFile(fixturePath));
const fixture = await JSZip.loadAsync(await readFile(fixturePath));
const slide2 = fixture.file('ppt/slides/slide2.xml');
const agenda = (await slide2.async('string'))
  .replaceAll('<a:srgbClr val="0F172A"></a:srgbClr>','<a:schemeClr val="accent1"><a:lumMod val="50000"/><a:alpha val="75000"/></a:schemeClr>')
  .replace(/<a:buChar char="[^"]+"\/>/,'<a:buAutoNum type="arabicPeriod" startAt="3"/>');
fixture.file('ppt/slides/slide2.xml',agenda);
const fixtureBytes = await fixture.generateAsync({type:'nodebuffer'});
const typeXml = await fixture.file('[Content_Types].xml').async('string');
const mainXml = await fixture.file('ppt/presentation.xml').async('string');
async function variant(kind,size) {
  const zip = await JSZip.loadAsync(fixtureBytes);
  zip.file('[Content_Types].xml',typeXml.replace('presentation.main+xml',kind+'.main+xml'));
  zip.file('ppt/presentation.xml',mainXml.replace(/<p:sldSz [^>]+\/>/,'<p:sldSz cx="'+size[0]+'" cy="'+size[1]+'"/>'));
  return zip.generateAsync({type:'nodebuffer'});
}
/** Una sola diapositiva con lo que más se desviaba de PowerPoint: grupos escalados, flechas, fuentes ausentes y gráficos. */
async function fidelityDeck() {
  const zip = await JSZip.loadAsync(fixtureBytes);
  const box = (id,name,x,y,w,h,body,extra = '') => '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+name+'"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm>'+
    '<a:prstGeom prst="cloud"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="336699"/></a:solidFill>'+extra+'</p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="b"/><a:lstStyle/>'+body+'</p:txBody></p:sp>';
  const run = (text,font) => '<a:p><a:pPr><a:lnSpc><a:spcPct val="200000"/></a:lnSpc></a:pPr><a:r><a:rPr lang="es" sz="1800"><a:latin typeface="'+font+'"/></a:rPr><a:t>'+text+'</a:t></a:r></a:p>';
  const shapes = '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="90" name="Grupo"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="952500" y="952500"/><a:ext cx="3810000" cy="1905000"/><a:chOff x="0" y="0"/><a:chExt cx="1905000" cy="1905000"/></a:xfrm></p:grpSpPr>'+
      box(91,'Escalada',0,0,952500,952500,run('Grupo','Helvetica Neue'))+'</p:grpSp>'+
    '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="92" name="Flecha"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="952500" y="4762500"/><a:ext cx="1905000" cy="0"/></a:xfrm><a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln w="25400"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>'+
    '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="93" name="Grafico"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="5715000" y="952500"/><a:ext cx="4762500" cy="2857500"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId900"/></a:graphicData></a:graphic></p:graphicFrame>';
  const slide = 'ppt/slides/slide2.xml', rels = 'ppt/slides/_rels/slide2.xml.rels';
  zip.file(slide,(await zip.file(slide).async('string')).replace(/(<p:spTree>[\s\S]*?(?:<p:grpSpPr\/>|<\/p:grpSpPr>))[\s\S]*<\/p:spTree>/,(_,head) => head+shapes+'</p:spTree>'));
  zip.file(rels,(await zip.file(rels).async('string')).replace('</Relationships>','<Relationship Id="rId900" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart900.xml"/></Relationships>'));
  zip.file('[Content_Types].xml',typeXml.replace('</Types>','<Override PartName="/ppt/charts/chart900.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>'));
  const cache = (tag,values) => '<c:'+tag+'><c:ptCount val="'+values.length+'"/>'+values.map((v,i) => '<c:pt idx="'+i+'"><c:v>'+v+'</c:v></c:pt>').join('')+'</c:'+tag+'>';
  const serie = (i,name,values) => '<c:ser><c:idx val="'+i+'"/><c:order val="'+i+'"/><c:tx><c:strRef>'+cache('strCache',[name])+'</c:strRef></c:tx><c:cat><c:strRef>'+cache('strCache',['Norte','Sur'])+'</c:strRef></c:cat><c:val><c:numRef>'+cache('numCache',values)+'</c:numRef></c:val></c:ser>';
  zip.file('ppt/charts/chart900.xml','<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>'+
    serie(0,'Primera',[10.5,20])+serie(1,'Segunda',[5,28.6])+'<c:dLbls><c:showVal val="1"/></c:dLbls><c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:axPos val="b"/></c:catAx><c:valAx><c:axId val="2"/><c:axPos val="l"/><c:majorGridlines/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/></c:legend></c:chart></c:chartSpace>');
  return zip.generateAsync({type:'nodebuffer'});
}
/** Relieve, extrusión, reflejo, gráfico 3D y un SmartArt sin dibujo guardado, que debe componerse desde su definición. */
async function volumeDeck() {
  const zip = await JSZip.loadAsync(fixtureBytes), slide = 'ppt/slides/slide2.xml', rels = 'ppt/slides/_rels/slide2.xml.rels';
  const shape = (id,x,effects) => '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="V'+id+'"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="'+x+'" y="476250"/><a:ext cx="1905000" cy="952500"/></a:xfrm>'+
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="808080"/></a:solidFill><a:ln><a:noFill/></a:ln>'+effects+'</p:spPr></p:sp>';
  const scene = camera => '<a:scene3d><a:camera prst="'+camera+'"/><a:lightRig rig="threePt" dir="t"/></a:scene3d>';
  const frame = (id,y,uri,body) => '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="'+id+'" name="M'+id+'"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="476250" y="'+y+'"/><a:ext cx="3810000" cy="1905000"/></p:xfrm>'+
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/'+uri+'">'+body+'</a:graphicData></a:graphic></p:graphicFrame>';
  const shapes = shape(201,476250,scene('orthographicFront')+'<a:sp3d><a:bevelT w="190500" h="190500"/></a:sp3d>')+shape(202,3333750,scene('isometricOffAxis1Right')+'<a:sp3d extrusionH="381000"/>')+
    shape(203,6191250,'<a:effectLst><a:reflection blurRad="63500" stA="50000" endPos="50000" dist="0" dir="5400000" sy="-100000" algn="bl"/></a:effectLst>')+
    frame(204,1905000,'diagram','<dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="rId910" r:lo="rId911" r:qs="rId912" r:cs="rId913"/>')+
    frame(205,4286250,'chart','<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId914"/>');
  zip.file(slide,(await zip.file(slide).async('string')).replace(/(<p:spTree>[\s\S]*?(?:<p:grpSpPr\/>|<\/p:grpSpPr>))[\s\S]*<\/p:spTree>/,(_,head) => head+shapes+'</p:spTree>'));
  const parts = [['910','diagramData','diagrams/data9.xml'],['911','diagramLayout','diagrams/layout9.xml'],['914','chart','charts/chart901.xml']];
  zip.file(rels,(await zip.file(rels).async('string')).replace('</Relationships>',parts.map(([id,type,target]) => '<Relationship Id="rId'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+type+'" Target="../'+target+'"/>').join('')+'</Relationships>'));
  const dgm = 'xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  const point = (id,text) => '<dgm:pt modelId="'+id+'"><dgm:prSet/><dgm:spPr/><dgm:t><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="es"/><a:t>'+text+'</a:t></a:r></a:p></dgm:t></dgm:pt>';
  zip.file('ppt/diagrams/data9.xml','<dgm:dataModel '+dgm+'><dgm:ptLst><dgm:pt modelId="1" type="doc"><dgm:prSet/><dgm:spPr/><dgm:t><a:bodyPr/><a:lstStyle/><a:p/></dgm:t></dgm:pt>'+
    point(2,'Uno')+point(3,'Dos')+point(4,'Tres')+'</dgm:ptLst><dgm:cxnLst>'+[2,3,4].map((id,i) => '<dgm:cxn modelId="'+(10+i)+'" srcId="1" destId="'+id+'" srcOrd="'+i+'" destOrd="0"/>').join('')+'</dgm:cxnLst></dgm:dataModel>');
  zip.file('ppt/diagrams/layout9.xml','<dgm:layoutDef '+dgm+' uniqueId="prueba"><dgm:layoutNode name="raiz"><dgm:alg type="lin"/><dgm:shape/><dgm:presOf/><dgm:constrLst><dgm:constr type="w" for="ch" ptType="node" refType="w"/>'+
    '<dgm:constr type="h" for="ch" ptType="node" refType="w" refFor="ch" refPtType="node" fact="0.5"/><dgm:constr type="primFontSz" for="ch" ptType="node" op="equ" val="65"/></dgm:constrLst><dgm:forEach name="f" axis="ch" ptType="node">'+
    '<dgm:layoutNode name="caja" styleLbl="node1"><dgm:alg type="tx"/><dgm:shape type="rect"/><dgm:presOf axis="self"/><dgm:ruleLst><dgm:rule type="primFontSz" val="5" fact="NaN" max="NaN"/></dgm:ruleLst></dgm:layoutNode></dgm:forEach></dgm:layoutNode></dgm:layoutDef>');
  const cache = (tag,values) => '<c:'+tag+'><c:ptCount val="'+values.length+'"/>'+values.map((v,i) => '<c:pt idx="'+i+'"><c:v>'+v+'</c:v></c:pt>').join('')+'</c:'+tag+'>';
  zip.file('ppt/charts/chart901.xml','<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:autoTitleDeleted val="1"/><c:view3D><c:rotX val="15"/><c:rotY val="20"/><c:rAngAx val="1"/></c:view3D><c:plotArea>'+
    '<c:bar3DChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/><c:spPr><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill></c:spPr><c:cat><c:strRef>'+cache('strCache',['Norte','Sur'])+'</c:strRef></c:cat><c:val><c:numRef>'+cache('numCache',[10,28.6])+
    '</c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:bar3DChart><c:catAx><c:axId val="1"/><c:axPos val="b"/></c:catAx><c:valAx><c:axId val="2"/><c:axPos val="l"/><c:majorGridlines/></c:valAx></c:plotArea></c:chart></c:chartSpace>');
  zip.file('[Content_Types].xml',typeXml.replace('</Types>',parts.map(([,type,target]) => '<Override PartName="/ppt/'+target+'" ContentType="application/vnd.openxmlformats-officedocument.drawingml.'+type+'+xml"/>').join('')+'</Types>'));
  return zip.generateAsync({type:'nodebuffer'});
}
const variants = new Map([
  ['/volumen.pptx',await volumeDeck()],
  ['/fidelidad.pptx',await fidelityDeck()],
  ['/fixture.pptx',fixtureBytes],
  ['/fixture.ppsx',await variant('slideshow',[9144000,6858000])],
  ['/fixture.potx',await variant('template',[11430000,5715000])],
]);
const mediaPath = Object.keys(fixture.files).find(path => /^ppt\/media\/.*\.png$/i.test(path));
const png = await original.file(mediaPath).async('nodebuffer');

const strictCsp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; object-src 'none'";
const routes = new Map([
  ['/tests/harness.html','text/html'],['/tests/harness.css','text/css'],['/tests/harness.mjs','text/javascript'],
  ['/dist/viewer.js','text/javascript'],['/dist/viewer.css','text/css'],
]);
const server = createServer(async (req,res) => {
  const path = new URL(req.url,'http://127.0.0.1').pathname;
  res.setHeader('Content-Security-Policy',strictCsp);
  if (variants.has(path)) { res.end(variants.get(path)); return; }
  if (path === '/picture.png') { res.setHeader('Content-Type','image/png'); res.end(png); return; }
  if (path === '/favicon.ico') { res.writeHead(204).end(); return; }
  if (!routes.has(path)) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type',routes.get(path)+'; charset=utf-8');
  res.end(await readFile(new URL(path.slice(1),root)));
});
let browser;
let origin;
before(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  origin = 'http://127.0.0.1:'+server.address().port;
  const edge = process.env.UVPPT_EDGE_PATH ?? [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/microsoft-edge','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].find(existsSync);
  browser = await chromium.launch(edge ? { executablePath:edge,headless:true } : { channel: process.env.UV_TEST_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome'), headless:true });
});
after(async () => {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
});

async function session(t, path = '') {
  const page = await browser.newPage({viewport:{width:1250,height:800}});
  page.setDefaultTimeout(5500);
  const failures = [];
  const external = [];
  page.on('pageerror',error => failures.push(error.message));
  page.on('console',message => { if (message.type() === 'error') failures.push(message.text()); });
  page.on('request',request => { if (!request.url().startsWith(origin) && !request.url().startsWith('blob:'+origin)) external.push(request.url()); });
  t.after(async () => {
    await page.close();
    assert.deepEqual(failures,[]);
    assert.deepEqual(external,[]);
  });
  const response = await page.goto(origin+'/tests/harness.html'+path);
  assert.match(response.headers()['content-security-policy'],/script-src 'self';/);
  await page.waitForSelector('html[data-ready=true]');
  return page;
}
const loadedImage = node => { const probe = new Image(); probe.src = node.getAttribute('href'); return probe.decode().then(() => probe.naturalWidth > 0); };
const current = page => page.locator('.uvppt-stage .uvppt-canvas');
const thumbs = page => page.locator('.uvppt-thumbs');
const thumb = (page,index) => thumbs(page).locator('.uvppt-preview-item').nth(index-1);
const choose = (page,index) => thumb(page,index).locator('.uvppt-preview-button').click();
const click = (parent,name) => parent.getByRole('button',{name,exact:true}).click();
const presenter = page => page.getByRole('dialog',{name:'Modo presentación'});
const checkSlide = async (page,n) => presenter(page).locator('.uvppt-show-count').filter({hasText:new RegExp('^'+n+' /')}).waitFor();
const waitFiles = (page,name) => page.waitForFunction(path => window.fixture.files.has(path),name);
const getFile = (page,name) => page.evaluate(path => Array.from(window.fixture.files.get(path)),name).then(arr => Uint8Array.from(arr));

test('Renderiza 16:9, tema transformado, degradados, listas, tabla, imagen y notas bajo CSP',async t => {
  const page = await session(t);
  const canvas = current(page);
  assert.deepEqual(await canvas.evaluate(node => [node.offsetWidth,node.offsetHeight]),[1280,720]);
  assert.match(await canvas.evaluate(node => node.style.background),/linear-gradient/);
  await click(page,'Notas del orador');
  assert.match(await page.getByRole('textbox',{name:'Notas del orador'}).inputValue(),/\S/);
  await choose(page,2);
  assert.match(await canvas.innerText(),/Agenda de la sesión/);
  assert.match(await canvas.locator('.uvppt-bullet').first().textContent(),/3\./);
  assert.match(await canvas.getByText('Agenda de la sesión',{exact:true}).evaluate(node => getComputedStyle(node).color),/^rgba\(.+, 0.75\)$/);
  await choose(page,4);
  assert.ok(await canvas.getByRole('cell').count() >= 12);
  await choose(page,5);
  const image = canvas.locator('svg image').first();
  assert.ok(await image.evaluate(loadedImage));
  const thumbFrame = thumb(page,5).locator('.uvppt-preview .uvppt-canvas');
  assert.ok(await thumbFrame.isVisible());
});

test('Presentación manual, pantalla en blanco y negro, numeración y salida',async t => {
  const page = await session(t);
  await click(page,'Presentar');
  await checkSlide(page,1);
  const ratio = await presenter(page).locator('.uvppt-present-frame').evaluate(node => node.clientWidth/node.clientHeight);
  assert.ok(Math.abs(ratio-16/9)<.01);
  await page.keyboard.press('ArrowRight');
  await checkSlide(page,2);
  await page.keyboard.press('ArrowLeft');
  await checkSlide(page,1);
  await page.keyboard.press('Space');
  await checkSlide(page,2);
  await page.keyboard.press('4');
  await page.keyboard.press('Enter');
  await checkSlide(page,4);
  await page.keyboard.press('b');
  assert.equal(await presenter(page).getAttribute('data-blank'),'black');
  await page.keyboard.press('ArrowRight');
  assert.equal(await presenter(page).getAttribute('data-blank'),null);
  await checkSlide(page,4);
  await page.keyboard.press('w');
  assert.equal(await presenter(page).getAttribute('data-blank'),'white');
  await page.keyboard.press('Escape');
  await presenter(page).waitFor({state:'detached'});
  assert.equal(await page.evaluate(() => document.fullscreenElement),null);
  await page.keyboard.press('F5');
  await checkSlide(page,1);
  await click(presenter(page),'Salir (Esc)');
  await presenter(page).waitFor({state:'detached'});
  await choose(page,3);
  await page.keyboard.press('Shift+F5');
  await checkSlide(page,3);
});

test('Temporizador, pausa al editar, bucle, diapositivas ocultas y fallback sin fullscreen',async t => {
  const page = await session(t);
  await page.evaluate(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('deshabilitado')); });
  await click(thumb(page,2),'Ocultar en presentación');
  const toolbar = page.locator('.uvppt-toolbar');
  await toolbar.getByLabel('Intervalo automático',{exact:true}).selectOption('custom');
  const seconds = toolbar.getByLabel('Intervalo personalizado en segundos');
  await seconds.fill('1');
  await seconds.press('Enter');
  await toolbar.getByText('Bucle',{exact:true}).click();
  await click(toolbar,'Automático');
  await click(page,'Presentar');
  const screen = presenter(page);
  assert.equal(await page.evaluate(() => document.fullscreenElement),null);
  await checkSlide(page,1);
  await checkSlide(page,3);
  await page.keyboard.press('p');
  await new Promise(resolve => setTimeout(resolve,1150));
  await checkSlide(page,3);
  await page.keyboard.press('End');
  await checkSlide(page,6);
  await page.keyboard.press('a');
  await checkSlide(page,1);
  await page.mouse.move(110,110);
  const custom = screen.getByLabel('Intervalo personalizado en segundos');
  await custom.focus();
  await custom.fill('2');
  await new Promise(resolve => setTimeout(resolve,1150));
  await checkSlide(page,1);
  await custom.press('Enter');
  await page.keyboard.press('Escape');
  await screen.waitFor({state:'detached'});
});

test('Organiza, edita texto y celda, guarda notas, mueve una caja y reabre el PPTX',async t => {
  const page = await session(t);
  await click(thumb(page,1),'Duplicar');
  await click(thumb(page,2),'Bajar');
  await click(thumb(page,7),'Eliminar');
  await click(page,'Nueva diapositiva');
  assert.equal(await thumbs(page).locator('.uvppt-preview-item').count(),7);
  await click(page,'Editar');
  await click(page,'Cuadro de texto');
  const textbox = current(page).getByRole('textbox',{name:'Editar cuadro de texto'});
  await textbox.fill('Edición guardada');
  await click(page,'Negrita');
  assert.equal(await current(page).getByText('Edición guardada').evaluate(node => node.style.fontWeight),'bold');
  const handle = current(page).getByRole('button',{name:'Mover selección'});
  const geometry = () => handle.locator('..').evaluate(node => parseFloat(node.style.left));
  const before = await geometry();
  const bounds = await handle.boundingBox();
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
  await page.mouse.down();
  await page.mouse.move(bounds.x+bounds.width/2+40,bounds.y+bounds.height/2+20,{steps:5});
  await page.mouse.up();
  assert.ok(await geometry()>before);
  await click(page,'Imagen');
  await current(page).locator('svg image').waitFor();
  await click(page,'Notas del orador');
  const notes = page.getByRole('textbox',{name:'Notas del orador'});
  await notes.fill('Notas nuevas\nSegunda línea');
  await choose(page,6);
  assert.ok(await current(page).getByRole('cell').count() >= 12);
  await current(page).getByRole('textbox',{name:'Editar celda'}).first().fill('Celda nueva');
  await page.keyboard.press('Escape');
  assert.match(await current(page).innerText(),/Celda nueva/);
  await page.locator('.uvppt-stage').focus();
  await page.keyboard.press('Control+z');
  assert.doesNotMatch(await current(page).innerText(),/Celda nueva/);
  await page.keyboard.press('Control+y');
  assert.match(await current(page).innerText(),/Celda nueva/);
  await page.keyboard.press('Control+s');
  await waitFiles(page,'muestra.pptx');
  assert.equal(await page.evaluate(() => window.fixture.dirty),false);
  const saved = await JSZip.loadAsync(await getFile(page,'muestra.pptx'),{checkCRC32:true});
  for (const [path,entry] of Object.entries(original.files)) {
    if (!entry.dir && /^ppt\/(theme|slideMasters|slideLayouts|media)\//.test(path)) {
      assert.deepEqual(await saved.file(path).async('nodebuffer'),await entry.async('nodebuffer'),path);
    }
  }
  assert.ok(Object.keys(saved.files).some(key => /ppt\/media\/imagenVisor.+\.png/.test(key)));
  await page.evaluate(() => window.fixture.reopen('muestra.pptx'));
  await choose(page,2);
  assert.match(await current(page).innerText(),/Agenda de la sesión/);
  await choose(page,4);
  assert.match(await current(page).innerText(),/Edición guardada/);
  assert.equal(await current(page).locator('svg image').count(),1);
  await click(page,'Notas del orador');
  assert.equal(await page.getByRole('textbox',{name:'Notas del orador'}).inputValue(),'Notas nuevas\nSegunda línea');
  await choose(page,3);
  assert.match(await page.getByRole('textbox',{name:'Notas del orador'}).inputValue(),/\S/);
  await choose(page,6);
  assert.match(await current(page).innerText(),/Celda nueva/);
});

test('Buscar, reemplazar, clasificador, exportación HTML y PDF desde impresión horizontal',async t => {
  const page = await session(t);
  await page.keyboard.press('Control+h');
  await page.getByRole('searchbox',{name:'Buscar texto'}).fill('presentación');
  const count = await page.locator('.uvppt-search-count').innerText();
  assert.match(count,/^1 de [2-9][0-9]*$|^1 de 1[0-9]+$/);
  const first = await page.evaluate(() => window.fixture.status.left);
  await click(page,'Coincidencia siguiente');
  assert.match(await page.locator('.uvppt-search-count').innerText(),/^2 de /);
  await page.getByLabel('Reemplazar por').fill('ponencia');
  await click(page,'Reemplazar todo');
  assert.equal(await page.locator('.uvppt-search-count').innerText(),'0 de 0');
  await page.keyboard.press('Escape');
  await click(page,'Clasificador');
  assert.equal(await page.locator('.uvppt-sorter .uvppt-preview-item').count(),6);
  await click(page.locator('.uvppt-sorter'),'Diapositiva 2');
  assert.ok(!(await page.locator('.uvppt-sorter').isVisible()));
  assert.notEqual(await page.evaluate(() => window.fixture.status.left),first);
  await page.getByText('Archivo',{exact:true}).click();
  await click(page,'Exportar a HTML');
  await waitFiles(page,'muestra.html');
  const exported = new TextDecoder().decode(await getFile(page,'muestra.html'));
  assert.match(exported,/data:image\/png;base64,/);
  assert.doesNotMatch(exported,/blob:|<script[\s>]/);
  assert.match(exported,/ponencia/);
  assert.equal((exported.match(/<foreignObject/g) ?? []).length,6);
  assert.equal(await page.evaluate(() => window.fixture.dirty),true);
  await page.keyboard.press('Control+p');
  await page.waitForFunction(() => window.fixture.prints.length === 1);
  assert.equal(await page.evaluate(() => window.fixture.prints[0].length),6);
  const pdf = (await page.pdf({preferCSSPageSize:true,printBackground:true})).toString('latin1');
  assert.equal([...pdf.matchAll(/\/Type \/Page\b/g)].length,6);
  const size = pdf.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(size && Number(size[1])>Number(size[2]));
  await page.route(origin+'/exportado.html',route => route.fulfill({contentType:'text/html; charset=utf-8',body:exported}));
  await page.goto(origin+'/exportado.html');
  assert.equal(await page.locator('foreignObject .uvppt-canvas').count(),6);
  assert.ok(await page.locator('foreignObject svg image').first().evaluate(loadedImage));
});

test('Guardar como, zoom persistente y limpieza del escenario',async t => {
  const page = await session(t,'?file=ejemplo.ppsx');
  assert.deepEqual(await current(page).evaluate(node => [node.offsetWidth,node.offsetHeight]),[960,720]);
  await choose(page,3);
  await page.getByLabel('Zoom',{exact:true}).selectOption('150');
  await page.keyboard.press('Control+Shift+s');
  await waitFiles(page,'ejemplo.pptx');
  const zip = await JSZip.loadAsync(await getFile(page,'ejemplo.pptx'));
  assert.match(await zip.file('[Content_Types].xml').async('string'),/presentation\.main\+xml/);
  await page.reload();
  await page.waitForSelector('html[data-ready=true]');
  assert.equal(await page.getByLabel('Zoom',{exact:true}).inputValue(),'150');
  assert.match(await page.evaluate(() => window.fixture.status.left),/^Diapositiva 3 /);
  await click(page,'Presentar');
  await page.evaluate(() => window.fixture.destroy());
  assert.equal(await presenter(page).count(),0);
  assert.equal(await page.locator('.uvppt-viewer').count(),0);
});

test('Abre una plantilla POTX de tamaño personalizado y guarda conservando su tipo',async t => {
  const page = await session(t,'?file=plantilla.potx');
  assert.deepEqual(await current(page).evaluate(node => [node.offsetWidth,node.offsetHeight]),[1200,600]);
  await page.keyboard.press('Control+s');
  await waitFiles(page,'plantilla.potx');
  const zip = await JSZip.loadAsync(await getFile(page,'plantilla.potx'));
  assert.match(await zip.file('[Content_Types].xml').async('string'),/template\.main\+xml/);
});

async function selectWord(paragraph) {
  return paragraph.evaluate(node => {
    const text = [...node.children].reverse().find(item => !item.classList.contains('uvppt-bullet') && /\p{L}/u.test(item.textContent));
    const match = /\p{L}+/u.exec(text.textContent);
    const range = document.createRange();
    range.setStart(text.firstChild,match.index);
    range.setEnd(text.firstChild,match.index+match[0].length);
    document.getSelection().removeAllRanges();
    document.getSelection().addRange(range);
    return match[0];
  });
}

test('Edición WYSIWYG en agenda: conserva la composición y guarda formato selectivo por run',async t => {
  const page = await session(t);
  await choose(page,2);
  const list = current(page).locator('.uvppt-textbox').filter({has:page.locator('.uvppt-bullet')}).first();
  const paragraphs = list.locator('.uvppt-paragraph');
  const read = () => paragraphs.evaluateAll(nodes => nodes.map(p => {
    const style = getComputedStyle(p), rect = p.getBoundingClientRect(), box = p.parentElement.getBoundingClientRect();
    return {text:p.textContent,bounds:[rect.x-box.x,rect.y-box.y,rect.width,rect.height].map(n => Math.round(n*100)/100),
      spacing:[style.marginTop,style.marginBottom,style.lineHeight,style.textIndent],
      runs:[...p.querySelectorAll('span')].map(run => {
        const css = getComputedStyle(run);
        return [run.textContent,css.fontSize,css.color,css.fontWeight];
      })};
  }));
  const original = await read();
  assert.equal(await list.locator('.uvppt-bullet').count(),6);
  await click(page,'Editar');
  await paragraphs.nth(1).click();
  assert.equal(await list.getAttribute('contenteditable'),'true');
  assert.equal(await current(page).locator('textarea').count(),0);
  assert.deepEqual(await read(),original);
  const word = await selectWord(paragraphs.nth(1));
  await click(page,'Negrita');
  await page.getByLabel('Color de texto').fill('#ff0000');
  const changed = await read();
  for (const i of [0,2,3,4,5]) assert.deepEqual(changed[i].runs,original[i].runs);
  assert.deepEqual(changed[1].runs.find(([text]) => text === word)?.slice(2),['rgb(255, 0, 0)','700']);
  assert.deepEqual(changed[1].runs[1],original[1].runs[1]);
  assert.deepEqual(changed[1].runs.at(-1).slice(1),original[1].runs[2].slice(1));
  await paragraphs.nth(2).evaluate(node => {
    const start = node.querySelector('.uvppt-bullet').nextSibling;
    const end = node.lastChild.firstChild;
    document.getSelection().setBaseAndExtent(start.firstChild,0,end,end.length);
  });
  await page.getByLabel('Tamaño de fuente (pt)').fill('24');
  await page.getByLabel('Tamaño de fuente (pt)').press('Tab');
  const resized = await read();
  assert.ok(resized[2].runs.slice(1).every(run => run[1] === '32px'));
  for (const i of [0,1,3,4,5]) assert.deepEqual(resized[i].runs,changed[i].runs);
  await page.keyboard.press('Control+s');
  await waitFiles(page,'muestra.pptx');
  const zip = await JSZip.loadAsync(await getFile(page,'muestra.pptx'));
  const xml = await zip.file('ppt/slides/slide2.xml').async('string');
  assert.ok(xml.includes('val="ff0000"') || xml.includes('val="FF0000"'));
  assert.ok(xml.includes('>'+word+'</a:t>'));
  await page.evaluate(() => window.fixture.reopen('muestra.pptx'));
  assert.deepEqual(await read(),resized);
});

test('Enter hereda la lista, Mayús+Enter conserva el párrafo y los controles actúan en la línea activa',async t => {
  const page = await session(t);
  await choose(page,2);
  await click(page,'Editar');
  const list = current(page).locator('.uvppt-textbox').filter({has:page.getByText('Próximos pasos',{exact:true})});
  const paragraphs = list.locator('.uvppt-paragraph');
  const last = paragraphs.nth(5);
  const format = node => {
    const style = getComputedStyle(node);
    return [style.fontSize,style.color,style.fontWeight,style.fontStyle];
  };
  await last.click();
  const original = await last.locator('span').last().evaluate(format);
  const paragraphSpacing = await last.evaluate(node => [node.style.lineHeight,node.style.marginBottom,node.style.textIndent]);
  await last.evaluate(node => {
    const end = node.lastChild.firstChild;
    document.getSelection().setBaseAndExtent(end,end.length,end,end.length);
  });
  await page.keyboard.press('Enter');
  assert.equal(await paragraphs.count(),7);
  assert.equal(await paragraphs.nth(6).locator('.uvppt-bullet').count(),1);
  assert.deepEqual(await paragraphs.nth(6).evaluate(node => [node.style.lineHeight,node.style.marginBottom,node.style.textIndent]),paragraphSpacing);
  await page.keyboard.insertText('Continuación');
  const continuation = paragraphs.nth(6);
  assert.deepEqual(await continuation.getByText('Continuación',{exact:true}).evaluate(format),original);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('Salto suave');
  assert.equal(await paragraphs.count(),7);
  assert.equal(await continuation.locator('br:not([data-uvppt-empty])').count(),1);
  assert.deepEqual(await continuation.getByText('Salto suave',{exact:true}).evaluate(format),original);
  await page.getByLabel('Alineación',{exact:true}).selectOption('ctr');
  assert.equal(await continuation.evaluate(node => node.style.textAlign),'center');
  assert.equal(await last.evaluate(node => node.style.textAlign),'left');
  await click(page,'Viñeta');
  assert.equal(await continuation.locator('.uvppt-bullet').count(),0);
  assert.equal(await last.locator('.uvppt-bullet').count(),1);
  await page.keyboard.press('Control+z');
  assert.equal(await continuation.locator('.uvppt-bullet').count(),1);
  await page.keyboard.press('Control+y');
  assert.equal(await continuation.locator('.uvppt-bullet').count(),0);
  await thumb(page,2).locator('.uvppt-preview').getByText('Salto suave',{exact:true}).waitFor();
  await page.keyboard.press('Control+s');
  await waitFiles(page,'muestra.pptx');
  const zip = await JSZip.loadAsync(await getFile(page,'muestra.pptx'));
  const xml = await zip.file('ppt/slides/slide2.xml').async('string');
  assert.match(xml,/Continuación<\/a:t><\/a:r><a:br[\s/>]/);
  await page.evaluate(() => window.fixture.reopen('muestra.pptx'));
  assert.equal(await continuation.locator('br:not([data-uvppt-empty])').count(),1);
  assert.equal(await continuation.evaluate(node => node.style.textAlign),'center');
  assert.equal(await continuation.locator('.uvppt-bullet').count(),0);
});

test('Una celda conserva su estilo al enfocar y el formato se aplica al run del cursor',async t => {
  const page = await session(t);
  await choose(page,4);
  await click(page,'Editar');
  const table = current(page).getByRole('table');
  const rich = table.getByRole('textbox',{name:'Editar celda'}).first();
  const original = await rich.evaluate(node => node.innerHTML);
  await rich.click();
  assert.equal(await rich.getAttribute('contenteditable'),'true');
  assert.equal(await rich.evaluate(node => node.innerHTML),original);
  const text = await rich.textContent();
  await rich.evaluate(node => {
    const run = node.querySelector('.uvppt-paragraph span:not(.uvppt-bullet)').firstChild;
    const selection = document.getSelection();
    selection.setBaseAndExtent(run,0,run,1);
  });
  await click(page,'Cursiva');
  await rich.evaluate(node => {
    const run = node.querySelectorAll('.uvppt-paragraph span:not(.uvppt-bullet)')[1].firstChild;
    document.getSelection().setBaseAndExtent(run,0,run,0);
  });
  await click(page,'Subrayado');
  const read = () => rich.locator('.uvppt-paragraph span').evaluateAll(nodes =>
    nodes.map(run => [run.textContent,getComputedStyle(run).fontStyle,getComputedStyle(run).textDecorationLine]));
  const formatted = await read();
  assert.deepEqual(formatted,[[text.slice(0,1),'italic','none'],[text.slice(1),'normal','underline']]);
  await page.keyboard.press('Control+s');
  await waitFiles(page,'muestra.pptx');
  await page.evaluate(() => window.fixture.reopen('muestra.pptx'));
  await click(page,'Editar');
  assert.deepEqual(await read(),formatted);
  await rich.click();
  await page.keyboard.press('Escape');
  assert.equal(await current(page).locator('[contenteditable=true]').count(),0);
});

test('Fidelidad con PowerPoint: grupo escalado, flecha, fuente sustituida, última línea y gráfico',async t => {
  const page = await session(t,'?deck=fidelidad.pptx');
  await choose(page,2);
  const canvas = current(page);
  const geometry = await canvas.evaluate(root => {
    const frame = root.getBoundingClientRect(), zoom = frame.width/1280;
    const box = node => { const r = node.getBoundingClientRect(); return [r.left-frame.left,r.top-frame.top,r.width,r.height].map(v => Math.round(v/zoom)); };
    const span = [...root.querySelectorAll('span')].find(node => node.textContent === 'Grupo');
    const cloud = [...root.querySelectorAll('path')].find(node => node.getAttribute('fill') === '#336699' || node.getAttribute('fill') === 'rgb(51, 102, 153)' || node.getAttribute('fill') === 'rgba(51,102,153,1)');
    return {text:box(span),font:getComputedStyle(span).fontFamily,size:getComputedStyle(span).fontSize,cloud:cloud && box(cloud),
      red:[...root.querySelectorAll('path')].filter(node => [node.getAttribute('fill'),node.getAttribute('stroke')].some(v => /ff0000|255, ?0, ?0/i.test(v ?? ''))).length};
  });
  // El grupo se estira al doble en horizontal: la figura también, la letra no.
  assert.ok(geometry.cloud,'la nube se dibuja');
  assert.ok(Math.abs(geometry.cloud[2]-200) < 8 && Math.abs(geometry.cloud[3]-100) < 8,JSON.stringify(geometry.cloud));
  assert.equal(geometry.size,'24px');
  assert.ok(geometry.text[2] < 80,'el texto no se deforma');
  assert.match(geometry.font,/Arial/);
  // Anclado abajo con interlineado doble, bajo la última línea sólo queda el descendente; el área de texto de la nube acaba al 80,2 % de su altura.
  assert.ok(Math.abs(geometry.text[1]+geometry.text[3]-180.2) <= 3,JSON.stringify(geometry.text));
  assert.ok(geometry.red >= 2,'línea y punta de flecha');
  const labels = await canvas.locator('.uvppt-chart text').allTextContents();
  for (const text of ['Norte','Sur','Primera','Segunda','10,5','28,6','0','35']) assert.ok(labels.includes(text),text+' en '+labels.join('|'));
  assert.equal(await canvas.locator('.uvppt-chart rect').evaluateAll(list => list.filter(node => node.getAttribute('height') > 20 && node.getAttribute('fill') !== 'none').length),4);
});

test('Volumen: bisel sombreado, extrusión, reflejo, SmartArt compuesto y columnas 3D',async t => {
  const page = await session(t,'?deck=volumen.pptx');
  await choose(page,2);
  const canvas = current(page);
  const seen = await canvas.evaluate(async root => {
    const drawings = [...root.querySelectorAll('.uvppt-shape')].map(node => node.querySelector('svg.uvppt-drawing'));
    const picture = new Image(); picture.src = drawings[0].querySelector('image').getAttribute('href'); await picture.decode();
    const board = Object.assign(document.createElement('canvas'),{width:picture.width,height:picture.height}), context = board.getContext('2d');
    context.drawImage(picture,0,0);
    const tone = (x,y) => context.getImageData(Math.round(x*board.width),Math.round(y*board.height),1,1).data[0];
    const boxes = [...root.querySelectorAll('.uvppt-shape')].filter(node => ['Uno','Dos','Tres'].includes(node.textContent.trim())).map(node => { const r = node.getBoundingClientRect(); return [node.textContent.trim(),r.left,r.width,r.height]; });
    const green = [...root.querySelectorAll('.uvppt-chart path')].filter(node => /0, ?255, ?0|00ff00/i.test(node.getAttribute('fill') ?? ''));
    return {face:tone(.5,.5),top:tone(.5,.1),right:tone(.985,.5),walls:drawings[1].querySelectorAll('path').length,copy:drawings[2].querySelectorAll('use').length,boxes,
      green:green.length,dark:green.filter(node => /brightness/.test(node.getAttribute('style') ?? '')).length,labels:[...root.querySelectorAll('.uvppt-chart text')].map(node => node.textContent)};
  });
  // Con el foco de tres puntos la cara queda casi como su color, el borde superior se aclara y el derecho se oscurece.
  assert.ok(Math.abs(seen.face-137) <= 6 && seen.top > seen.face && seen.right < seen.face-40,JSON.stringify(seen));
  assert.ok(seen.walls >= 3,'cara y dos paredes');
  assert.equal(seen.copy,1,'reflejo desenfocado');
  assert.deepEqual([...new Set(seen.boxes.map(box => box[0]))],['Uno','Dos','Tres']);
  assert.ok(seen.boxes.every(box => Math.abs(box[2]-seen.boxes[0][2]) < 1 && Math.abs(box[3]/box[2]-.5) < .03),JSON.stringify(seen.boxes));
  // Dos columnas de tres caras; en 3D Office no deja margen sobre el máximo.
  assert.deepEqual([seen.green,seen.dark],[6,4]);
  assert.ok(seen.labels.includes('30') && !seen.labels.includes('35'),seen.labels.join('|'));
});

test('La rueda pasa de diapositiva: una por paso, sin dar la vuelta, y con zoom recorre antes la lámina',async t => {
  const page = await session(t), stage = page.locator('.uvppt-stage');
  const at = () => page.locator('.uvppt-thumbs .uvppt-preview-item').evaluateAll(nodes => nodes.findIndex(node => node.classList.contains('is-active') || node.querySelector('[aria-current]'))+1);
  const total = await page.locator('.uvppt-thumbs .uvppt-preview-item').count();
  await choose(page,1);
  await stage.hover();
  await page.mouse.wheel(0,-120);
  assert.equal(await at(),1);
  await page.mouse.wheel(0,120);
  await page.waitForTimeout(30);
  assert.equal(await at(),2);
  await page.mouse.wheel(0,120);
  await page.waitForTimeout(30);
  assert.equal(await at(),3);
  await page.mouse.wheel(0,-120);
  await page.waitForTimeout(30);
  assert.equal(await at(),2);
  // Un gesto de panel táctil llega troceado y con inercia: cuenta una sola vez.
  await page.waitForTimeout(250);
  await stage.evaluate(node => { for (const deltaY of [6,14,26,34,30,24,18,12,8,4,2,1]) node.dispatchEvent(new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true})); });
  assert.equal(await at(),3);
  await choose(page,total);
  await stage.hover();
  await page.mouse.wheel(0,120);
  await page.waitForTimeout(30);
  assert.equal(await at(),total);
  await choose(page,2);
  await page.getByLabel('Zoom',{exact:true}).selectOption('200');
  await stage.hover();
  await page.mouse.wheel(0,120);
  await page.waitForTimeout(150);
  assert.equal(await at(),2);
  assert.ok(await stage.evaluate(node => node.scrollTop) > 0);
  await stage.evaluate(node => { node.scrollTop = node.scrollHeight; });
  await page.waitForTimeout(400);
  await page.mouse.wheel(0,120);
  await page.waitForTimeout(50);
  assert.equal(await at(),3);
  assert.equal(await stage.evaluate(node => node.scrollTop),0);
});
