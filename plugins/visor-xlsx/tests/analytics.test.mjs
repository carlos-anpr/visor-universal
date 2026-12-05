// Pruebas unitarias (Node) del motor de tablas dinámicas, series y analizador de dashboards.
// Ejecutar: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Spreadsheet } from '../src/workbook.ts';
import { extractTable, keyOf, distinctValues, formatNumber } from '../src/table.ts';
import { computePivot, insertPivotSheet } from '../src/pivot.ts';
import { analyzeTable, chartSeries, computeDashboard } from '../src/analysis.ts';

const data = new URL('../../../test-data/', import.meta.url);
const open = async (name) => Spreadsheet.open(new Uint8Array(readFileSync(new URL(name, data))), name.split('.').pop());
const byName = (table, name) => table.columns.findIndex(c => c.name === name);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ≈ ' + b);

test('extractTable: xlsx salta títulos combinados y bloque de totales', async () => {
  const model = await open('muestra-excel.xlsx');
  const t = extractTable(model, model.book.getWorksheet('Ventas 2026'));
  assert.equal(t.headerRow, 4);
  assert.equal(t.rows.length, 18);
  assert.deepEqual(t.sourceRows.at(-1), 22);
  assert.deepEqual(t.columns.map(c => c.kind), ['texto', 'texto', 'texto', 'texto', 'número', 'número', 'número', 'número', 'texto']);
  assert.equal(t.columns[6].style, 'moneda');
  assert.equal(t.columns[7].style, 'porcentaje');
  assert.equal(t.columns[4].style, 'entero');
  const personal = extractTable(model, model.book.getWorksheet('Personal'));
  assert.equal(personal.headerRow, 1);
  assert.equal(personal.rows.length, 25);
  assert.equal(personal.columns[4].kind, 'fecha');
});

test('extractTable: csv con fechas dd/mm/aaaa y decimales con coma', async () => {
  const model = await open('muestra-datos.csv');
  const t = extractTable(model, model.book.worksheets[0]);
  assert.equal(t.headerRow, 1);
  assert.equal(t.rows.length, 120);
  assert.equal(t.columns[byName(t, 'Fecha')].kind, 'fecha');
  assert.equal(t.columns[byName(t, 'Total (€)')].style, 'moneda');
  assert.equal(t.columns[byName(t, 'Unidades')].style, 'entero');
});

test('extractTable: rango seleccionado de 2+ filas y columnas', async () => {
  const model = await open('muestra-excel.xlsx');
  const t = extractTable(model, model.book.getWorksheet('Personal'), { top: 1, left: 2, bottom: 6, right: 4 });
  assert.deepEqual(t.columns.map(c => c.name), ['Departamento', 'Ciudad', 'Estado']);
  assert.equal(t.rows.length, 5);
});

test('pivot: suma y recuento por Departamento × Estado (csv) cuadran con los datos', async () => {
  const model = await open('muestra-datos.csv');
  const t = extractTable(model, model.book.worksheets[0]);
  const dep = byName(t, 'Departamento'), est = byName(t, 'Estado'), tot = byName(t, 'Total (€)');
  const sum = computePivot(t, { rows: dep, columns: est, values: tot, aggregate: 'Suma' });
  const expected = t.rows.reduce((a, r) => a + r[tot], 0);
  near(sum.total, expected);
  near(sum.rowTotals.reduce((a, b) => a + (b ?? 0), 0), expected);
  near(sum.columnTotals.reduce((a, b) => a + (b ?? 0), 0), expected);
  assert.equal(sum.rowLabels.length, 8);
  assert.deepEqual(sum.columnLabels, ['Cancelado', 'Enviado', 'Pagado', 'Pendiente', 'Reembolsado']);
  const r = sum.rowLabels.indexOf('Comercial'), c = sum.columnLabels.indexOf('Pagado');
  const manual = t.rows.filter(x => x[dep] === 'Comercial' && x[est] === 'Pagado').reduce((a, x) => a + x[tot], 0);
  near(sum.cells[r][c] ?? 0, manual);
  assert.equal(sum.style, 'moneda');

  const count = computePivot(t, { rows: dep, columns: est, aggregate: 'Recuento' });
  assert.equal(count.total, 120);
  assert.equal(count.rowTotals.reduce((a, b) => a + b, 0), 120);
  assert.equal(count.valueName, 'Recuento de registros');
});

test('pivot: promedio total no es promedio de promedios; mín/máx; filtro y orden', async () => {
  const model = await open('muestra-excel.xlsx');
  const t = extractTable(model, model.book.getWorksheet('Personal'));
  const dep = byName(t, 'Departamento'), est = byName(t, 'Estado'), sal = byName(t, 'Salario (EUR)');
  const avg = computePivot(t, { rows: dep, values: sal, aggregate: 'Promedio' });
  near(avg.total, t.rows.reduce((a, r) => a + r[sal], 0) / 25);
  const max = computePivot(t, { rows: dep, values: sal, aggregate: 'Máximo', sort: 'valor-desc' });
  assert.equal(max.total, 61000);
  assert.equal(max.rowLabels[0], 'Finanzas');
  const min = computePivot(t, { rows: dep, values: sal, aggregate: 'Mínimo', sort: 'valor-asc' });
  assert.equal(min.total, 29000);
  const activo = distinctValues(t, est).find(v => v.label === 'Activo');
  assert.equal(activo.count, 14);
  const filtered = computePivot(t, { rows: dep, values: sal, aggregate: 'Recuento', filter: { column: est, key: activo.key } });
  assert.equal(filtered.total, 14);
  assert.throws(() => computePivot(t, { rows: dep, values: dep, aggregate: 'Suma' }), /numérica/);
});

test('pivot: insertar en nueva hoja, deshacer y guardar .xlsx válido que se reabre', async () => {
  const model = await open('muestra-excel.xlsx');
  const t = extractTable(model, model.book.getWorksheet('Personal'));
  const result = computePivot(t, { rows: byName(t, 'Departamento'), columns: byName(t, 'Estado'), values: byName(t, 'Salario (EUR)'), aggregate: 'Suma' });
  const id = insertPivotSheet(model, result, t.sheetName);
  const sheet = model.book.getWorksheet(id);
  assert.equal(sheet.name, 'Dinámica - Departamento');
  assert.ok(model.dirty);
  assert.equal(sheet.getCell(4, 1).fill.fgColor.argb, 'FF2563EB');
  const totalRow = 5 + result.rowLabels.length;
  assert.equal(sheet.getCell(totalRow, 1).value, 'Total general');
  assert.equal(sheet.getCell(totalRow, 1).font.bold, true);
  near(sheet.getCell(totalRow, result.columnLabels.length + 2).value, result.total);
  // segundo inserto → nombre único
  const id2 = insertPivotSheet(model, result, t.sheetName);
  assert.equal(model.book.getWorksheet(id2).name, 'Dinámica - Departamento 2');
  assert.ok(model.undo());
  assert.equal(model.book.worksheets.length, 4);
  const bytes = await model.toXlsx();
  assert.equal(String.fromCharCode(bytes[0], bytes[1]), 'PK');
  const reopened = await Spreadsheet.open(bytes, 'xlsx');
  const back = reopened.book.getWorksheet('Dinámica - Departamento');
  assert.ok(back);
  near(reopened.value(back, totalRow, result.columnLabels.length + 2), result.total);
  assert.equal(back.getCell(5, 2).numFmt, '#,##0.00 "€"');
});

test('chartSeries: suma por etiqueta, top N con Otros, promedio, recuento, sin agrupar y fechas por mes', async () => {
  const model = await open('muestra-datos.csv');
  const t = extractTable(model, model.book.worksheets[0]);
  const dep = byName(t, 'Departamento'), tot = byName(t, 'Total (€)'), uds = byName(t, 'Unidades'), fecha = byName(t, 'Fecha');
  const s = chartSeries(t, { labels: dep, values: [tot, uds], aggregate: 'Suma' });
  assert.equal(s.labels.length, 8);
  assert.equal(s.datasets.length, 2);
  near(s.datasets[0].data.reduce((a, b) => a + b, 0), t.rows.reduce((a, r) => a + r[tot], 0));
  const top = chartSeries(t, { labels: byName(t, 'Producto'), values: [tot], aggregate: 'Suma', limit: 5 });
  assert.equal(top.labels.length, 5);
  assert.match(top.labels[4], /^Otros \(\d+\)$/);
  assert.ok(top.datasets[0].data[0] >= top.datasets[0].data[1]);
  const cnt = chartSeries(t, { labels: dep, values: [], aggregate: 'Recuento' });
  assert.equal(cnt.datasets[0].data.reduce((a, b) => a + b, 0), 120);
  const raw = chartSeries(t, { labels: byName(t, 'ID'), values: [tot], aggregate: 'Sin agrupar' });
  assert.equal(raw.labels.length, 120);
  const months = chartSeries(t, { labels: fecha, values: [tot], aggregate: 'Suma', dateBucket: 'mes' });
  assert.deepEqual(months.labels, ['ene 2026', 'feb 2026', 'mar 2026', 'abr 2026', 'may 2026']);
  const avg = chartSeries(t, { labels: dep, values: [uds], aggregate: 'Promedio' });
  assert.equal(avg.datasets[0].style, 'decimal');
});

test('dashboard: analizador automático en muestra-datos.csv', async () => {
  const model = await open('muestra-datos.csv');
  const t = extractTable(model, model.book.worksheets[0]);
  const plan = analyzeTable(t);
  const name = i => t.columns[i]?.name;
  assert.equal(name(plan.primaryMetric), 'Total (€)');
  assert.equal(name(plan.primaryCategory), 'Departamento');
  assert.equal(name(plan.secondaryCategory), 'Estado');
  assert.equal(name(plan.date), 'Fecha');
  assert.ok(!plan.categories.map(name).includes('Producto') || t.columns[byName(t, 'Producto')].distinct <= 20);
  assert.ok(!plan.metrics.map(name).includes('ID'));
  assert.deepEqual(plan.filters.map(name).slice(0, 1), ['Departamento']);
  const d = computeDashboard(t, plan);
  assert.ok(d.kpis.length >= 3 && d.kpis.length <= 5);
  assert.deepEqual(d.kpis.map(k => k.id), ['registros', 'suma', 'promedio', 'rango', 'lider']);
  assert.equal(d.kpis[0].value, '120');
  assert.deepEqual(d.charts.map(c => c.kind), ['barras', 'anillo', 'area']);
  assert.ok(d.top.groups.length > 0 && d.top.groups.length <= 8);
  near(d.top.groups.reduce((a, g) => a + g.share, 0) <= 1 + 1e-9 ? 1 : 0, 1);
  // filtro interactivo recalcula todo
  const estado = plan.secondaryCategory;
  const pagado = distinctValues(t, estado).find(v => v.label === 'Pagado');
  const f = computeDashboard(t, plan, new Map([[estado, pagado.key]]));
  assert.equal(f.records, pagado.count);
  assert.equal(f.kpis[0].value, String(pagado.count));
  assert.match(f.kpis[0].hint, /de 120/);
  assert.notEqual(f.kpis[1].raw, d.kpis[1].raw);
  assert.equal(f.charts[1].data.labels.length, 1);
  near(f.charts[0].data.datasets[0].data.reduce((a, b) => a + b, 0), f.kpis[1].raw);
});

test('dashboard: analizador en las tres hojas de muestra-excel.xlsx', async () => {
  const model = await open('muestra-excel.xlsx');
  const ventas = extractTable(model, model.book.getWorksheet('Ventas 2026'));
  const p1 = analyzeTable(ventas), n1 = i => ventas.columns[i]?.name;
  assert.equal(n1(p1.primaryMetric), 'Total (EUR)');
  assert.equal(n1(p1.primaryCategory), 'Departamento');
  assert.ok(!p1.categories.map(n1).includes('Producto'));
  const d1 = computeDashboard(ventas, p1);
  near(d1.kpis.find(k => k.id === 'suma').raw, 78378.6);
  assert.equal(d1.charts.length, 3);
  assert.equal(d1.charts[2].kind, 'barras-h');

  const personal = extractTable(model, model.book.getWorksheet('Personal'));
  const p2 = analyzeTable(personal), n2 = i => personal.columns[i]?.name;
  assert.equal(n2(p2.primaryMetric), 'Salario (EUR)');
  assert.equal(n2(p2.primaryCategory), 'Departamento');
  assert.equal(n2(p2.secondaryCategory), 'Estado');
  assert.ok(!p2.categories.map(n2).includes('Empleado'));
  const d2 = computeDashboard(personal, p2);
  assert.equal(d2.charts[2].kind, 'area');
  assert.ok(d2.charts[2].data.labels.every(l => /^\d{4}$/.test(l)));
  const activo = distinctValues(personal, p2.secondaryCategory).find(v => v.label === 'Activo');
  assert.equal(computeDashboard(personal, p2, new Map([[p2.secondaryCategory, activo.key]])).records, 14);

  const resumen = extractTable(model, model.book.getWorksheet('Resumen'));
  const d3 = computeDashboard(resumen, analyzeTable(resumen));
  assert.ok(d3.kpis.length >= 1);
});

test('formato numérico español', () => {
  assert.equal(formatNumber(1234.5, 'moneda').replace(/\s/g, ' '), '1.234,50 €');
  assert.equal(formatNumber(0.925, 'porcentaje').replace(/\s/g, ' '), '92,5 %');
  assert.equal(formatNumber(1234, 'entero'), '1.234');
  assert.equal(formatNumber(null), '—');
  assert.equal(keyOf(''), keyOf(null));
});

test('insertImage: incrusta PNG en la hoja, se puede deshacer y sobrevive a guardar .xlsx', async () => {
  const { chartConfig } = await import('../src/charts.ts');
  const chartData = { labels: ['A', 'B', 'C'], datasets: [{ name: 'Suma', data: [3, 5, 7], style: 'entero' }] };
  const colors = chartConfig('barras', chartData, 'light').data.datasets[0].backgroundColor;
  assert.equal(new Set(colors).size, 3);
  assert.notDeepEqual(chartConfig('barras', chartData, 'light', { palette: 'Pastel' }).data.datasets[0].backgroundColor, colors);
  assert.equal(typeof chartConfig('barras-h', chartData, 'dark', { varied: false }).data.datasets[0].backgroundColor, 'string');
  const manyLabels = Array.from({ length: 30 }, (_, i) => String(i + 1));
  const many = { labels: manyLabels, datasets: [{ ...chartData.datasets[0], data: manyLabels.map(Number) }] };
  assert.equal(new Set(chartConfig('barras-h', many, 'dark', { palette: 'Océano' }).data.datasets[0].backgroundColor).size, 30);
  const { deflateSync } = await import('node:zlib');
  // PNG 2×2 mínimo válido generado a mano
  const crc = (buf) => { let c, crcTable = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    let x = 0xFFFFFFFF; for (const b of buf) x = crcTable[(x ^ b) & 0xFF] ^ (x >>> 8); return (x ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
  const png = new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
  const model = await open('muestra-excel.xlsx');
  const sheet = model.book.getWorksheet('Personal');
  const frame = { col: 10, row: 1, offsetX: 9.5, offsetY: 3, width: 640, height: 360 };
  assert.throws(() => model.insertImage(sheet, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), frame), /PNG/);
  const id = model.insertImage(sheet, png, frame);
  assert.equal(id, 0);
  assert.equal(model.book.getWorksheet('Personal').getImages().length, 1);
  const second = model.insertImage(sheet, png, { ...frame, row: 19 });
  assert.equal(second, 1);
  assert.ok(model.undo());
  assert.equal(model.book.getWorksheet('Personal').getImages().length, 1);
  const bytes = await model.toXlsx();
  const reopened = await Spreadsheet.open(bytes, 'xlsx');
  const images = reopened.book.getWorksheet('Personal').getImages();
  assert.equal(images.length, 1);
  const media = reopened.book.getImage(Number(images[0].imageId));
  assert.equal(media.extension, 'png');
  assert.deepEqual([...media.buffer.subarray(0, 4)], [0x89, 0x50, 0x4E, 0x47]);
  const [visible] = reopened.images(reopened.book.getWorksheet('Personal'));
  assert.ok(Math.abs(visible.offsetX - frame.offsetX) < 0.001);
  assert.equal(visible.offsetY, 3);
  assert.equal(visible.width, 640);
  // los datos siguen intactos
  assert.equal(reopened.value(reopened.book.getWorksheet('Personal'), 2, 1), 'Ana García');
  const nativeSheet = reopened.book.getWorksheet('Personal');
  const nativeId = reopened.book.addImage({ extension: 'png', buffer: Buffer.from(png) });
  nativeSheet.addImage(nativeId, 'B4:D6');
  reopened.updateImage(nativeSheet, 0);
  const nativeCopy = await Spreadsheet.open(await reopened.toXlsx(), 'xlsx');
  const [twoCell] = nativeCopy.images(nativeCopy.book.getWorksheet('Personal'));
  assert.equal(twoCell.col, 2);
  assert.equal(twoCell.row, 4);
  assert.ok(twoCell.width > 100 && twoCell.height > 25);
  assert.equal(nativeCopy.book.getWorksheet('Personal').getImages().length, 1);
  assert.equal(nativeCopy.book.model.media.length, 1);
});
