import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import { CFB } from 'xlsx';
import { Spreadsheet } from '../src/workbook.ts';

const PNG = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Construye en memoria un .xlsx sintético con gráfico de columnas, forma, AlternateContent, conector, grupo e imagen. */
async function buildSyntheticWorkbook() {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Resumen');
  sheet.getColumn(1).width = 18;
  sheet.getRow(1).height = 24;
  sheet.getCell('A1').value = 'Categoría';
  sheet.getCell('B1').value = 'Ventas';
  sheet.getCell('A2').value = 'Norte'; sheet.getCell('B2').value = 120;
  sheet.getCell('A3').value = 'Sur';   sheet.getCell('B3').value = 85;
  sheet.getCell('A4').value = 'Este';  sheet.getCell('B4').value = 150;
  const imgId = book.addImage({ buffer: PNG, extension: 'png' });
  sheet.addImage(imgId, { tl: { col: 0, row: 6 }, ext: { width: 48, height: 32 } });

  const zip = CFB.read(new Uint8Array(await book.xlsx.writeBuffer()), { type: 'array' });
  const readEntry = (path) => {
    const entry = CFB.find(zip, path);
    assert.ok(entry?.content, 'Falta la entrada ' + path);
    return decoder.decode(entry.content instanceof Uint8Array ? entry.content : new Uint8Array(entry.content));
  };
  const writeEntry = (path, text) => CFB.utils.cfb_add(zip, path, encoder.encode(text));

  const drawingPath = '/xl/drawings/drawing1.xml';
  const drawingRelsPath = '/xl/drawings/_rels/drawing1.xml.rels';
  const extraAnchors = `
    <xdr:twoCellAnchor editAs="twoCell">
      <xdr:from><xdr:col>3</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from>
      <xdr:to><xdr:col>7</xdr:col><xdr:colOff>190500</xdr:colOff><xdr:row>11</xdr:row><xdr:rowOff>95250</xdr:rowOff></xdr:to>
      <xdr:graphicFrame macro="">
        <xdr:nvGraphicFramePr>
          <xdr:cNvPr id="10" name="Gráfico 1"/>
          <xdr:cNvGraphicFramePr/>
        </xdr:nvGraphicFramePr>
        <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
        <a:graphic>
          <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
            <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
              xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdChart1"/>
          </a:graphicData>
        </a:graphic>
      </xdr:graphicFrame>
      <xdr:clientData/>
    </xdr:twoCellAnchor>
    <xdr:oneCellAnchor>
      <xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>13</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
      <xdr:ext cx="2095500" cy="666750"/>
      <xdr:sp macro="" textlink="">
        <xdr:nvSpPr><xdr:cNvPr id="11" name="Caja resumen"/><xdr:cNvSpPr/></xdr:nvSpPr>
        <xdr:spPr>
          <a:xfrm><a:off x="0" y="0"/><a:ext cx="2095500" cy="666750"/></a:xfrm>
          <a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom>
          <a:solidFill><a:srgbClr val="1F4E79"/></a:solidFill>
          <a:ln w="12700"><a:solidFill><a:srgbClr val="0F2C4C"/></a:solidFill></a:ln>
        </xdr:spPr>
        <xdr:txBody>
          <a:bodyPr vertOverflow="clip" horzOverflow="clip" anchor="ctr"/>
          <a:lstStyle/>
          <a:p>
            <a:pPr algn="ctr"/>
            <a:r>
              <a:rPr lang="es-ES" sz="1100" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr>
              <a:t>Nota destacada</a:t>
            </a:r>
          </a:p>
        </xdr:txBody>
      </xdr:sp>
      <xdr:clientData/>
    </xdr:oneCellAnchor>
    <xdr:absoluteAnchor>
      <xdr:pos x="381000" y="2857500"/>
      <xdr:ext cx="1333500" cy="342900"/>
      <mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
        <mc:Choice Requires="a14"><xdr:contentPart/></mc:Choice>
        <mc:Fallback>
          <xdr:sp>
            <xdr:nvSpPr><xdr:cNvPr id="12" name="Etiqueta fija"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr>
            <xdr:spPr>
              <a:xfrm><a:off x="0" y="0"/><a:ext cx="1333500" cy="342900"/></a:xfrm>
              <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
              <a:solidFill><a:srgbClr val="FFF2CC"/></a:solidFill>
            </xdr:spPr>
            <xdr:txBody>
              <a:bodyPr anchor="ctr"/><a:lstStyle/>
              <a:p><a:r><a:rPr sz="1000"/><a:t>Etiqueta fija</a:t></a:r></a:p>
            </xdr:txBody>
          </xdr:sp>
        </mc:Fallback>
      </mc:AlternateContent>
      <xdr:clientData/>
    </xdr:absoluteAnchor>
    <xdr:twoCellAnchor editAs="twoCell">
      <xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>16</xdr:row><xdr:rowOff>95250</xdr:rowOff></xdr:from>
      <xdr:to><xdr:col>5</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>16</xdr:row><xdr:rowOff>95250</xdr:rowOff></xdr:to>
      <xdr:cxnSp>
        <xdr:nvCxnSpPr><xdr:cNvPr id="13" name="Conector 1"/><xdr:cNvCxnSpPr/></xdr:nvCxnSpPr>
        <xdr:spPr>
          <a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="0"/></a:xfrm>
          <a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom>
          <a:ln w="19050"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln>
        </xdr:spPr>
      </xdr:cxnSp>
      <xdr:clientData/>
    </xdr:twoCellAnchor>
    <xdr:twoCellAnchor editAs="twoCell">
      <xdr:from><xdr:col>6</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>13</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
      <xdr:to><xdr:col>7</xdr:col><xdr:colOff>952500</xdr:colOff><xdr:row>15</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
      <xdr:grpSp>
        <xdr:nvGrpSpPr><xdr:cNvPr id="14" name="Grupo 1"/><xdr:cNvGrpSpPr/></xdr:nvGrpSpPr>
        <xdr:grpSpPr>
          <a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/><a:chOff x="0" y="0"/><a:chExt cx="1905000" cy="952500"/></a:xfrm>
        </xdr:grpSpPr>
        <xdr:sp>
          <xdr:nvSpPr><xdr:cNvPr id="15" name="Grupo A"/><xdr:cNvSpPr/></xdr:nvSpPr>
          <xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="952500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="70AD47"/></a:solidFill></xdr:spPr>
          <xdr:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:r><a:rPr sz="1000"/><a:t>Grupo A</a:t></a:r></a:p></xdr:txBody>
        </xdr:sp>
        <xdr:sp>
          <xdr:nvSpPr><xdr:cNvPr id="16" name="Grupo B"/><xdr:cNvSpPr/></xdr:nvSpPr>
          <xdr:spPr><a:xfrm><a:off x="1005000" y="0"/><a:ext cx="900000" cy="952500"/></a:xfrm><a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="5B9BD5"/></a:solidFill></xdr:spPr>
          <xdr:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:r><a:rPr sz="1000"/><a:t>Grupo B</a:t></a:r></a:p></xdr:txBody>
        </xdr:sp>
      </xdr:grpSp>
      <xdr:clientData/>
    </xdr:twoCellAnchor>`;

  const drawingXml = readEntry(drawingPath).replace('</xdr:wsDr>', extraAnchors + '\n</xdr:wsDr>');
  writeEntry(drawingPath, drawingXml);

  const drawingRels = readEntry(drawingRelsPath).replace(
    '</Relationships>',
    '<Relationship Id="rIdChart1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>',
  );
  writeEntry(drawingRelsPath, drawingRels);

  writeEntry('/xl/charts/chart1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:style val="2"/>
  <c:chart>
    <c:title>
      <c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="1400" b="1"/><a:t>Ventas por región</a:t></a:r></a:p></c:rich></c:tx>
      <c:overlay val="0"/>
    </c:title>
    <c:plotArea>
      <c:layout/>
      <c:barChart>
        <c:barDir val="col"/>
        <c:grouping val="clustered"/>
        <c:varyColors val="0"/>
        <c:ser>
          <c:idx val="0"/><c:order val="0"/>
          <c:tx><c:strRef><c:f>Resumen!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Ventas</c:v></c:pt></c:strCache></c:strRef></c:tx>
          <c:cat>
            <c:strRef><c:f>Resumen!$A$2:$A$4</c:f>
              <c:strCache><c:ptCount val="3"/><c:pt idx="0"><c:v>Norte</c:v></c:pt><c:pt idx="1"><c:v>Sur</c:v></c:pt><c:pt idx="2"><c:v>Este</c:v></c:pt></c:strCache>
            </c:strRef>
          </c:cat>
          <c:val>
            <c:numRef><c:f>Resumen!$B$2:$B$4</c:f>
              <c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="3"/><c:pt idx="0"><c:v>120</c:v></c:pt><c:pt idx="1"><c:v>85</c:v></c:pt><c:pt idx="2"><c:v>150</c:v></c:pt></c:numCache>
            </c:numRef>
          </c:val>
        </c:ser>
        <c:axId val="1001"/><c:axId val="1002"/>
      </c:barChart>
      <c:catAx><c:axId val="1001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:tickLblPos val="nextTo"/><c:crossAx val="1002"/></c:catAx>
      <c:valAx><c:axId val="1002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:tickLblPos val="nextTo"/><c:crossAx val="1001"/></c:valAx>
    </c:plotArea>
    <c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>
  </c:chart>
</c:chartSpace>`);

  writeEntry('/xl/charts/_rels/chart1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2011/relationships/chartColorStyle" Target="colors1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.microsoft.com/office/2011/relationships/chartStyle" Target="style1.xml"/>
</Relationships>`);

  writeEntry('/xl/charts/colors1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cs:colorStyle xmlns:cs="http://schemas.microsoft.com/office/drawing/2012/chartStyle"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" meth="cycle" id="10">
  <a:srgbClr val="2E75B6"/>
  <a:srgbClr val="ED7D31"/>
</cs:colorStyle>`);

  writeEntry('/xl/charts/style1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cs:chartStyle xmlns:cs="http://schemas.microsoft.com/office/drawing/2012/chartStyle"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" id="201">
  <cs:chartArea>
    <cs:spPr>
      <a:solidFill><a:schemeClr val="bg1"/></a:solidFill>
      <a:ln w="9525"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln>
    </cs:spPr>
  </cs:chartArea>
</cs:chartStyle>`);

  const contentTypes = readEntry('/[Content_Types].xml').replace(
    '</Types>',
    '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>' +
    '<Override PartName="/xl/charts/colors1.xml" ContentType="application/vnd.ms-office.chartcolorstyle+xml"/>' +
    '<Override PartName="/xl/charts/style1.xml" ContentType="application/vnd.ms-office.chartstyle+xml"/>' +
    '</Types>',
  );
  writeEntry('/[Content_Types].xml', contentTypes);

  return new Uint8Array(CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }));
}

async function launchBrowser() {
  const { chromium } = await import('playwright-core');
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try {
      return await chromium.launch(channel ? { headless: true, channel } : { headless: true });
    } catch { /* probar siguiente navegador instalado */ }
  }
  return undefined;
}

test('xlsx sintético con gráfico de columnas, formas e imagen conserva datos, edición, deshacer y CSP', async () => {
  const bytes = await buildSyntheticWorkbook();
  const model = await Spreadsheet.open(bytes, 'xlsx');
  const sheet = model.book.getWorksheet('Resumen');
  assert.ok(sheet);
  assert.ok(model.sourceBytes instanceof Uint8Array && model.sourceBytes.length === bytes.length);
  assert.equal(model.value(sheet, 1, 1), 'Categoría');
  assert.equal(model.value(sheet, 2, 2), 120);
  assert.equal(model.images(sheet).length, 1);

  model.edit(sheet, change => change(2, 2, cell => { cell.value = 240; }));
  assert.equal(model.value(sheet, 2, 2), 240);
  assert.ok(model.undo());
  assert.equal(model.value(sheet, 2, 2), 120);
  const saved = await model.toXlsx();
  assert.equal(String.fromCharCode(saved[0], saved[1]), 'PK');

  const distDir = new URL('../dist/', import.meta.url);
  const jsFiles = ['viewer.js'];
  const chunksDir = new URL('../dist/chunks/', import.meta.url);
  try {
    for (const name of await readdir(chunksDir)) if (name.endsWith('.js')) jsFiles.push('chunks/' + name);
  } catch { /* sin chunks */ }
  for (const file of jsFiles) {
    const source = await readFile(new URL(file, distDir), 'utf8');
    assert.ok(!/\beval\s*\(/.test(source), 'eval prohibido por CSP en ' + file);
    assert.ok(!/\bnew\s+Function\b/.test(source), 'new Function prohibido por CSP en ' + file);
  }
});

test('renderiza gráfico de columnas y formas en su posición exacta, sin duplicar imágenes ni bloquear celdas', async (t) => {
  const browser = await launchBrowser();
  if (!browser) {
    t.skip('No hay Chromium/Chrome/Edge disponible para la prueba en navegador.');
    return;
  }
  const bytes = await buildSyntheticWorkbook();
  const distDir = new URL('../dist/', import.meta.url);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
    await page.route('https://plugin.local/**', async route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/index.html') {
        await route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><html><head><link rel="stylesheet" href="/viewer.css"><style>html,body,#app{margin:0;width:100%;height:100%}</style></head><body><div id="app"></div></body></html>',
        });
        return;
      }
      try {
        const body = await readFile(new URL(pathname.slice(1), distDir));
        const ext = pathname.split('.').pop();
        const types = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json' };
        await route.fulfill({ status: 200, contentType: types[ext] ?? 'application/octet-stream', body });
      } catch {
        await route.fulfill({ status: 404, body: '' });
      }
    });
    await page.goto('https://plugin.local/index.html');

    const snapshot = await page.evaluate(async (raw) => {
      const { createPlugin } = await import('/viewer.js');
      const data = new Uint8Array(raw);
      const host = {
        apiVersion: '1.0', pluginId: 'visor.xlsx', assetBaseUrl: '/', filePath: 'sintetico.xlsx',
        fileName: 'sintetico.xlsx', theme: 'light',
        async readFile() { return data; },
        async saveFile(_b, p) { return p ?? 'sintetico.xlsx'; },
        async pickSavePath() { return null; },
        setDirty() {}, setStatus() {}, notify() {},
      };
      const plugin = await createPlugin(document.getElementById('app'), host);
      window.__plugin = plugin;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

      const items = [...document.querySelectorAll('.uvxls-drawing-item')];
      const box = (el) => ({
        left: parseFloat(el.style.left), top: parseFloat(el.style.top),
        width: parseFloat(el.style.width), height: parseFloat(el.style.height),
      });
      const cell = (addr) => box(document.querySelector(`[data-cell="${addr}"]`));
      const chart = items[0];
      const shape = items[1];
      const abs = items[2];
      const chartTexts = [...chart.querySelectorAll('svg text')].map(n => n.textContent);
      const barRects = [...chart.querySelectorAll('svg rect')].filter(r => r.getAttribute('fill') === 'rgba(46,117,182,1)');

      return {
        drawingCount: items.length,
        kinds: items.map(el => el.dataset.drawingKind),
        orders: items.map(el => Number(el.dataset.drawingOrder)),
        objectCount: document.querySelectorAll('.uvxls-object').length,
        d2: cell('D2'), h12: cell('H12'), d14: cell('D14'),
        chartBox: box(chart),
        shapeBox: box(shape),
        absBox: box(abs),
        chartTexts,
        barCount: barRects.length,
        shapeText: shape.textContent.trim(),
        shapePaths: shape.querySelectorAll('svg path').length,
        absText: abs.textContent.trim(),
        groupText: items[4].textContent.trim(),
        pointerEvents: getComputedStyle(chart).pointerEvents,
      };
    }, Array.from(bytes));

    assert.equal(snapshot.drawingCount, 5);
    assert.deepEqual(snapshot.kinds, ['chart', 'shape', 'shape', 'connector', 'group']);
    assert.deepEqual(snapshot.orders, [0, 1, 2, 3, 4]);
    assert.equal(snapshot.objectCount, 1);
    assert.equal(snapshot.pointerEvents, 'none');

    const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1, `${msg}: ${a} ≈ ${b}`);
    near(snapshot.chartBox.left, snapshot.d2.left + 10, 'chart left');
    near(snapshot.chartBox.top, snapshot.d2.top + 5, 'chart top');
    near(snapshot.chartBox.width, (snapshot.h12.left + 20) - (snapshot.d2.left + 10), 'chart width');
    near(snapshot.chartBox.height, (snapshot.h12.top + 10) - (snapshot.d2.top + 5), 'chart height');
    assert.ok(snapshot.chartTexts.includes('Ventas por región'));
    assert.ok(snapshot.chartTexts.includes('Norte') && snapshot.chartTexts.includes('Sur') && snapshot.chartTexts.includes('Este'));
    assert.ok(snapshot.barCount >= 3, 'debe pintar las 3 barras de columnas con el color de colors1.xml');

    near(snapshot.shapeBox.left, snapshot.d14.left, 'shape left');
    near(snapshot.shapeBox.top, snapshot.d14.top, 'shape top');
    near(snapshot.shapeBox.width, 220, 'shape width');
    near(snapshot.shapeBox.height, 70, 'shape height');
    assert.equal(snapshot.shapeText, 'Nota destacada');
    assert.ok(snapshot.shapePaths >= 1);

    near(snapshot.absBox.left, 50 + 40, 'absoluteAnchor left');
    near(snapshot.absBox.top, 29 + 300, 'absoluteAnchor top');
    near(snapshot.absBox.width, 140, 'absoluteAnchor width');
    near(snapshot.absBox.height, 36, 'absoluteAnchor height');
    assert.equal(snapshot.absText, 'Etiqueta fija');
    assert.match(snapshot.groupText, /Grupo A.*Grupo B/);

    // Desplazamiento y zoom
    const motion = await page.evaluate(async () => {
      const viewport = document.querySelector('.uvxls-viewport');
      const chart = document.querySelector('.uvxls-drawing-item');
      const beforeScroll = chart.getBoundingClientRect();
      viewport.scrollLeft = 40;
      viewport.scrollTop = 60;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const afterScroll = chart.getBoundingClientRect();

      viewport.scrollLeft = 0;
      viewport.scrollTop = 0;
      const beforeZoom = parseFloat(chart.style.width);
      window.__plugin.onCommand('zoom-in');
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const afterZoom = parseFloat(chart.style.width);
      window.__plugin.onCommand('zoom-reset');
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return {
        dx: beforeScroll.left - afterScroll.left,
        dy: beforeScroll.top - afterScroll.top,
        ratio: afterZoom / beforeZoom,
      };
    });
    near(motion.dx, 40, 'scroll horizontal');
    near(motion.dy, 60, 'scroll vertical');
    assert.ok(Math.abs(motion.ratio - 1.1) < 0.02, 'zoom 110 %: ' + motion.ratio);

    // Clic sobre una celda cubierta por el gráfico: debe seleccionarla y permitir editarla
    const e5Center = await page.evaluate(() => {
      const r = document.querySelector('[data-cell="E5"]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(e5Center.x, e5Center.y);
    await page.keyboard.type('777');
    await page.keyboard.press('Enter');
    const edited = await page.evaluate(async () => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return document.querySelector('[data-cell="E5"]')?.textContent;
    });
    assert.equal(edited, '777');

    await page.evaluate(() => window.__plugin.destroy());
  } finally {
    await browser.close();
  }
});
