import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { once } from 'node:events';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { chromium } from 'playwright-core';
import { Spreadsheet } from '../src/workbook.ts';
import { ConditionalFormatting, iconSetSvg } from '../src/conditional.ts';
import { Sparklines, sparklineSvg } from '../src/sparklines.ts';

async function mutateXlsx(book, edits) {
  const bytes = new Uint8Array(await book.xlsx.writeBuffer());
  const zip = XLSX.CFB.read(bytes, { type: 'array' });
  for (const [suffix, transform] of edits) {
    const index = zip.FullPaths.findIndex(path => path.endsWith(suffix));
    assert.ok(index >= 0, 'No se encontró ' + suffix);
    const entry = zip.FileIndex[index];
    const xml = new TextDecoder().decode(entry.content);
    const next = transform(xml);
    entry.content = new TextEncoder().encode(next);
    entry.size = entry.content.length;
  }
  return new Uint8Array(XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }));
}
const beforeEnd = extra => xml => xml.replace('</worksheet>', extra + '</worksheet>');
const replaceDxfs = (xml, dxfs) => xml.replace(/<dxfs count="\d+"\s*\/>|<dxfs count="\d+">[\s\S]*?<\/dxfs>/,
  '<dxfs count="' + dxfs.length + '">' + dxfs.join('') + '</dxfs>');
const fill = argb => ({ type: 'pattern', pattern: 'solid', bgColor: { argb } });
const font = (extra = {}) => ({ bold: true, ...extra });

test('cellIs: todos los operadores, prioridad, combinación y stopIfTrue', () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Hoja');
  const values = [1, 2, 3, 4, 5, 6, 7, 8];
  for (let row = 1; row <= values.length; row++) for (let col = 1; col <= 9; col++) sheet.getCell(row, col).value = values[row - 1];
  const defs = [
    ['lessThan', [3], [1, 2]],
    ['lessThanOrEqual', [3], [1, 2, 3]],
    ['equal', [3], [3]],
    ['notEqual', [3], [1, 2, 4, 5, 6, 7, 8]],
    ['greaterThanOrEqual', [6], [6, 7, 8]],
    ['greaterThan', [6], [7, 8]],
    ['between', [3, 5], [3, 4, 5]],
    ['notBetween', [3, 5], [1, 2, 6, 7, 8]],
    ['greaterThan', ['5'], [6, 7, 8]],
  ];
  defs.forEach(([operator, formulae, expected], index) => {
    const col = index + 1;
    sheet.addConditionalFormatting({ ref: sheet.getColumn(col).letter + '1:' + sheet.getColumn(col).letter + '8', rules: [
      { type: 'cellIs', operator, formulae, priority: 1, style: { fill: fill('FF00FF00') } },
    ] });
    const doc = new Spreadsheet(book), cf = new ConditionalFormatting(doc);
    cf.select(sheet);
    const matched = values.map((_, i) => i + 1).filter(row => cf.get(row, col)?.relleno === '#00ff00');
    assert.deepEqual(matched, expected, operator + ' ' + formulae.join(','));
  });
  const doc = new Spreadsheet(book), cf = new ConditionalFormatting(doc);
  const s2 = doc.book.getWorksheet('Hoja');
  s2.addConditionalFormatting({ ref: 'J1:J4', rules: [
    { type: 'cellIs', operator: 'greaterThan', formulae: [2], priority: 1, stopIfTrue: true, style: { font: font({ color: { argb: 'FFFF0000' } }) } },
    { type: 'cellIs', operator: 'greaterThan', formulae: [0], priority: 2, style: { font: { italic: true }, fill: fill('FFFFFF00') } },
  ] });
  [1, 2, 3, 4].forEach((value, i) => { s2.getCell(i + 1, 10).value = value; });
  cf.select(s2);
  assert.deepEqual(cf.get(1, 10), { fuente: { cursiva: true }, relleno: '#ffff00' });
  assert.deepEqual(cf.get(3, 10), { fuente: { color: '#ff0000', negrita: true } });
  s2.addConditionalFormatting({ ref: 'K1:K2', rules: [
    { type: 'cellIs', operator: 'greaterThan', formulae: [0], priority: 1, style: { fill: fill('FFFF0000'), font: font() } },
    { type: 'cellIs', operator: 'greaterThan', formulae: [0], priority: 2, style: { fill: fill('FF0000FF'), font: { italic: true } } },
  ] });
  s2.getCell('K1').value = 5;
  cf.select(s2);
  assert.deepEqual(cf.get(1, 11), { fuente: { negrita: true, cursiva: true }, relleno: '#ff0000' });
});

test('expression: referencias relativas desplazadas, absolutas y funciones', () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Hoja');
  [10, 20, 30, 40].forEach((value, i) => {
    sheet.getCell(i + 1, 1).value = value;
    sheet.getCell('F' + (i + 1)).value = i === 0 ? 1 : null;
  });
  ['abc', 'xbc', 'yyy', 'axc'].forEach((value, i) => { sheet.getCell('H' + (i + 1)).value = value; });
  const rule = (ref, formula, priority) => sheet.addConditionalFormatting({ ref, rules: [
    { type: 'expression', formulae: [formula], priority, style: { fill: fill('FF00AA00') } },
  ] });
  rule('B1:B4', 'A1>15', 1);
  rule('C1:C4', '$A$1=10', 2);
  rule('D1:D4', 'A1>AVERAGE($A$1:$A$4)', 3);
  rule('E1:E4', 'MOD(ROW(),2)=0', 4);
  rule('F1:F4', 'ISBLANK(F1)', 5);
  rule('G1:G4', 'AND(A1>=10,A1<=20)', 6);
  rule('H1:H4', '=NOT(ISERROR(SEARCH("x",H1)))', 7);
  const doc = new Spreadsheet(book), cf = new ConditionalFormatting(doc);
  cf.select(sheet);
  const hits = col => [1, 2, 3, 4].filter(row => cf.get(row, col)?.relleno === '#00aa00');
  assert.deepEqual(hits(2), [2, 3, 4]);
  assert.deepEqual(hits(3), [1, 2, 3, 4]);
  assert.deepEqual(hits(4), [3, 4]);
  assert.deepEqual(hits(5), [2, 4]);
  assert.deepEqual(hits(6), [2, 3, 4]);
  assert.deepEqual(hits(7), [1, 2]);
  assert.deepEqual(hits(8), [2, 4]);
});

test('texto, duplicados, top10 y aboveAverage con reglas del modelo y XML original', async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Hoja');
  const texts = ['Manzana', 'plátano', 'MANZANA', null];
  for (let row = 1; row <= 4; row++) {
    sheet.getCell(row, 1).value = texts[row - 1];
    sheet.getCell(row, 2).value = texts[row - 1];
    sheet.getCell(row, 3).value = texts[row - 1];
    sheet.getCell(row, 4).value = texts[row - 1];
    sheet.getCell(row, 5).value = row === 1 ? 'x' : row === 2 ? null : '   ';
    sheet.getCell(row, 6).value = row === 1 ? 'x' : row === 2 ? null : '   ';
    if (row === 1) { sheet.getCell(row, 7).value = { error: '#DIV/0!' }; sheet.getCell(row, 8).value = { error: '#DIV/0!' }; }
    if (row === 2) { sheet.getCell(row, 7).value = '#N/A'; sheet.getCell(row, 8).value = '#N/A'; }
    if (row === 3) { sheet.getCell(row, 7).value = 5; sheet.getCell(row, 8).value = 5; }
    if (row === 4) { sheet.getCell(row, 7).value = { formula: '1/0' }; sheet.getCell(row, 8).value = { formula: '1/0' }; }
  }
  const dxf = '<dxf><font><b/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf>';
  const rule = (ref, attrs, formula = '') => '<conditionalFormatting sqref="' + ref + '"><cfRule dxfId="0" priority="1" ' + attrs + '>' + formula + '</cfRule></conditionalFormatting>';
  const xml = rule('A1:A4', 'type="containsText" operator="containsText" text="manz"')
    + rule('B1:B4', 'type="notContainsText" operator="notContains" text="manz"')
    + rule('C1:C4', 'type="beginsWith" operator="beginsWith" text="man"')
    + rule('D1:D4', 'type="endsWith" operator="endsWith" text="ana"')
    + rule('E1:E4', 'type="containsBlanks" operator="containsBlanks"', '<formula>LEN(TRIM(E1))=0</formula>')
    + rule('F1:F4', 'type="notContainsBlanks" operator="notContainsBlanks"', '<formula>LEN(TRIM(F1))&gt;0</formula>')
    + rule('G1:G4', 'type="containsErrors" operator="containsErrors"', '<formula>ISERROR(G1)</formula>')
    + rule('H1:H4', 'type="notContainsErrors" operator="notContainsErrors"', '<formula>NOT(ISERROR(H1))</formula>');
  const bytes = await mutateXlsx(book, [
    ['xl/styles.xml', content => replaceDxfs(content, [dxf])],
    ['xl/worksheets/sheet1.xml', beforeEnd(xml)],
  ]);
  const doc = await Spreadsheet.open(bytes, 'xlsx');
  const s = doc.book.worksheets[0], cf = new ConditionalFormatting(doc);
  cf.select(s);
  const hits = col => [1, 2, 3, 4].filter(row => cf.get(row, col)?.fuente?.negrita);
  assert.deepEqual(hits(1), [1, 3]);
  assert.deepEqual(hits(2), [2, 4]);
  assert.deepEqual(hits(3), [1, 3]);
  assert.deepEqual(hits(4), [1, 3]);
  assert.deepEqual(hits(5), [2, 3, 4]);
  assert.deepEqual(hits(6), [1]);
  assert.deepEqual(hits(7), [1, 4]);
  assert.deepEqual(hits(8), [2, 3]);
  assert.equal(cf.get(1, 1).relleno, '#ffc7ce');

  const book2 = new ExcelJS.Workbook(), s2 = book2.addWorksheet('Hoja');
  const dup = ['a', 'b', 'a', 'A', 1, '1', null];
  dup.forEach((value, i) => { s2.getCell(i + 1, 1).value = value; s2.getCell(i + 1, 2).value = value; });
  s2.addConditionalFormatting({ ref: 'A1:A7', rules: [{ type: 'duplicateValues', priority: 1, style: { fill: fill('FFFFC7CE') } }] });
  s2.addConditionalFormatting({ ref: 'B1:B7', rules: [{ type: 'uniqueValues', priority: 2, style: { fill: fill('FFC6EFCE') } }] });
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].forEach((value, i) => {
    s2.getCell(i + 1, 3).value = value;
    s2.getCell(i + 1, 4).value = value;
    s2.getCell(i + 1, 5).value = value;
  });
  s2.addConditionalFormatting({ ref: 'C1:C10', rules: [{ type: 'top10', rank: 3, priority: 3, style: { font: font() } }] });
  s2.addConditionalFormatting({ ref: 'D1:D10', rules: [{ type: 'top10', rank: 2, bottom: true, priority: 4, style: { font: font() } }] });
  s2.addConditionalFormatting({ ref: 'E1:E10', rules: [{ type: 'top10', rank: 20, percent: true, priority: 5, style: { font: font() } }] });
  const doc2 = new Spreadsheet(book2), cf2 = new ConditionalFormatting(doc2);
  cf2.select(s2);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].filter(r => cf2.get(r, 1)?.relleno === '#ffc7ce'), [1, 3, 4]);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].filter(r => cf2.get(r, 2)?.relleno === '#c6efce'), [2, 5, 6]);
  assert.deepEqual(Array.from({ length: 10 }, (_, i) => i + 1).filter(r => cf2.get(r, 3)?.fuente?.negrita), [8, 9, 10]);
  assert.deepEqual(Array.from({ length: 10 }, (_, i) => i + 1).filter(r => cf2.get(r, 4)?.fuente?.negrita), [1, 2]);
  assert.deepEqual(Array.from({ length: 10 }, (_, i) => i + 1).filter(r => cf2.get(r, 5)?.fuente?.negrita), [9, 10]);
});

test('aboveAverage (stdDev/equalAverage) y timePeriod desde XML original', async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Hoja');
  for (let row = 1; row <= 10; row++) for (let col = 1; col <= 2; col++) sheet.getCell(row, col).value = row;
  for (let row = 1; row <= 5; row++) { sheet.getCell(row, 3).value = row; sheet.getCell(row, 4).value = row; }
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const day = offset => new Date(today + offset * 86400000);
  const dates = [day(-1), day(0), day(1), day(-8), day(-6)];
  for (let row = 1; row <= 5; row++) for (let col = 5; col <= 8; col++) sheet.getCell(row, col).value = dates[row - 1];
  const first = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
  const last = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0));
  const prevMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 15));
  const nextMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 15));
  [first, last, prevMonth, nextMonth].forEach((date, i) => {
    sheet.getCell(i + 1, 9).value = date; sheet.getCell(i + 1, 10).value = date; sheet.getCell(i + 1, 11).value = date;
  });
  const dxf = '<dxf><font><b/></font></dxf>';
  const cfRule = (ref, attrs) => '<conditionalFormatting sqref="' + ref + '"><cfRule dxfId="0" priority="1" ' + attrs + '/></conditionalFormatting>';
  const xml = cfRule('A1:A10', 'type="aboveAverage" aboveAverage="1" stdDev="1"')
    + cfRule('B1:B10', 'type="aboveAverage" aboveAverage="0"')
    + cfRule('C1:C5', 'type="aboveAverage" aboveAverage="1" equalAverage="1"')
    + cfRule('D1:D5', 'type="aboveAverage" aboveAverage="1" equalAverage="0"')
    + cfRule('E1:E5', 'type="timePeriod" timePeriod="yesterday"')
    + cfRule('F1:F5', 'type="timePeriod" timePeriod="today"')
    + cfRule('G1:G5', 'type="timePeriod" timePeriod="tomorrow"')
    + cfRule('H1:H5', 'type="timePeriod" timePeriod="last7Days"')
    + cfRule('I1:I4', 'type="timePeriod" timePeriod="thisMonth"')
    + cfRule('J1:J4', 'type="timePeriod" timePeriod="lastMonth"')
    + cfRule('K1:K4', 'type="timePeriod" timePeriod="nextMonth"');
  const bytes = await mutateXlsx(book, [
    ['xl/styles.xml', content => replaceDxfs(content, [dxf])],
    ['xl/worksheets/sheet1.xml', beforeEnd(xml)],
  ]);
  const doc = await Spreadsheet.open(bytes, 'xlsx');
  const s = doc.book.worksheets[0], cf = new ConditionalFormatting(doc);
  cf.select(s);
  const hits = (col, rows) => Array.from({ length: rows }, (_, i) => i + 1).filter(row => cf.get(row, col)?.fuente?.negrita);
  assert.deepEqual(hits(1, 10), [9, 10]);
  assert.deepEqual(hits(2, 10), [1, 2, 3, 4, 5]);
  assert.deepEqual(hits(3, 5), [3, 4, 5]);
  assert.deepEqual(hits(4, 5), [4, 5]);
  assert.deepEqual(hits(5, 5), [1]);
  assert.deepEqual(hits(6, 5), [2]);
  assert.deepEqual(hits(7, 5), [3]);
  assert.deepEqual(hits(8, 5), [1, 2, 5]);
  assert.deepEqual(Array.from({ length: 4 }, (_, i) => i + 1).filter(r => cf.get(r, 9)?.fuente?.negrita), [1, 2]);
  assert.deepEqual(Array.from({ length: 4 }, (_, i) => i + 1).filter(r => cf.get(r, 10)?.fuente?.negrita), [3]);
  assert.deepEqual(Array.from({ length: 4 }, (_, i) => i + 1).filter(r => cf.get(r, 11)?.fuente?.negrita), [4]);
});

test('escalas de color y barras de datos: cfvo, negativos, borde, degradado, sólido y solo barra', async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Hoja');
  [0, 50, 100].forEach((value, i) => { sheet.getCell(i + 1, 1).value = value; sheet.getCell(i + 1, 2).value = value; });
  [-10, 0, 10].forEach((value, i) => { sheet.getCell(i + 1, 3).value = value; });
  [0, 5, 10].forEach((value, i) => { sheet.getCell(i + 1, 4).value = value; });
  sheet.getCell('F1').value = 15;
  [0, 10, 20, 30].forEach((value, i) => { sheet.getCell(i + 1, 5).value = value; });
  sheet.addConditionalFormatting({ ref: 'A1:A3', rules: [
    { type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'max' }], color: [{ argb: 'FFFF0000' }, { argb: 'FF00FF00' }], priority: 1 },
  ] });
  sheet.addConditionalFormatting({ ref: 'B1:B3', rules: [
    { type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'percentile', value: 50 }, { type: 'max' }], color: [{ argb: 'FFF8696B' }, { argb: 'FFFFEB84' }, { argb: 'FF63BE7B' }], priority: 2 },
  ] });
  sheet.addConditionalFormatting({ ref: 'D1:D3', rules: [
    { type: 'dataBar', cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: 'FF638EC6' }, gradient: true, priority: 3 },
  ] });
  const raw = '<conditionalFormatting sqref="C1:C3"><cfRule type="dataBar" priority="4"><dataBar minLength="10" maxLength="90" showValue="0"><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id>{AAAA}</x14:id></ext></extLst></cfRule></conditionalFormatting>'
    + '<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:conditionalFormattings>'
    + '<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="dataBar" id="{AAAA}"><x14:dataBar minLength="10" maxLength="90" border="1" gradient="0" negativeBarColorSameAsPositive="0" negativeBarBorderColorSameAsPositive="0"><x14:cfvo type="num"><xm:f>-10</xm:f></x14:cfvo><x14:cfvo type="num"><xm:f>10</xm:f></x14:cfvo><x14:borderColor rgb="FF000000"/><x14:negativeFillColor rgb="FFFF0000"/><x14:negativeBorderColor rgb="FF00FF00"/><x14:axisColor rgb="FF0000FF"/></x14:dataBar></x14:cfRule><xm:sqref>C1:C3</xm:sqref></x14:conditionalFormatting>'
    + '<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="dataBar" priority="5" id="{BBBB}"><x14:dataBar gradient="1"><x14:cfvo type="min"/><x14:cfvo type="formula"><xm:f>F1</xm:f></x14:cfvo><x14:fillColor rgb="FF112233"/></x14:dataBar></x14:cfRule><xm:sqref>E1:E4</xm:sqref></x14:conditionalFormatting>'
    + '</x14:conditionalFormattings></ext></extLst>';
  const bytes = await mutateXlsx(book, [
    ['xl/styles.xml', content => replaceDxfs(content, [])],
    ['xl/worksheets/sheet1.xml', beforeEnd(raw)],
  ]);
  const doc = await Spreadsheet.open(bytes, 'xlsx');
  const s = doc.book.worksheets[0], cf = new ConditionalFormatting(doc);
  cf.select(s);
  assert.equal(cf.get(1, 1).relleno, '#ff0000');
  assert.equal(cf.get(2, 1).relleno, '#808000');
  assert.equal(cf.get(3, 1).relleno, '#00ff00');
  assert.equal(cf.get(1, 2).relleno, '#f8696b');
  assert.equal(cf.get(2, 2).relleno, '#ffeb84');
  assert.equal(cf.get(3, 2).relleno, '#63be7b');
  const negative = cf.get(1, 3).barra;
  assert.equal(negative.esNegativo, true);
  assert.equal(negative.color, '#ff0000');
  assert.equal(negative.colorBorde, '#00ff00');
  assert.equal(negative.gradiente, false);
  assert.equal(negative.borde, true);
  assert.equal(negative.mostrarValor, false);
  assert.equal(negative.inicio, 10);
  assert.ok(Math.abs(negative.fin - 50) < 1e-6);
  assert.equal(negative.eje, 50);
  assert.equal(negative.colorEje, '#0000ff');
  const positive = cf.get(3, 3).barra;
  assert.equal(positive.color, '#638ec6');
  assert.equal(positive.colorBorde, '#000000');
  assert.equal(positive.esNegativo, false);
  assert.equal(positive.mostrarValor, false);
  assert.equal(positive.inicio, 50);
  assert.ok(Math.abs(positive.fin - 90) < 1e-6);
  assert.equal(cf.get(2, 3).barra.porcentaje, 0);
  const automatic = cf.get(2, 4).barra;
  assert.equal(automatic.inicio, 0);
  assert.equal(automatic.fin, 50);
  assert.equal(automatic.gradiente, true);
  assert.equal(automatic.borde, false);
  assert.equal(automatic.mostrarValor, true);
  assert.equal(cf.get(3, 4).barra.fin, 100);
  assert.equal(cf.get(1, 5).barra.porcentaje, 0);
  assert.ok(cf.get(2, 5).barra.porcentaje > 60 && cf.get(2, 5).barra.porcentaje < 70);
  assert.equal(cf.get(3, 5).barra.porcentaje, 100);
  assert.equal(cf.get(4, 5).barra.porcentaje, 100);
  assert.equal(cf.get(2, 4).barra.color, '#638ec6');
  assert.equal(cf.get(2, 5).barra.color, '#112233');
});

test('iconSet: 3, 4 y 5 iconos, umbrales, invertido, solo icono, SVG propios y x14', async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Hoja');
  [1, 2, 3].forEach((value, i) => { sheet.getCell(i + 1, 1).value = value; });
  [1, 2, 3, 4].forEach((value, i) => { sheet.getCell(i + 1, 2).value = value; });
  [1, 2, 3, 4, 5].forEach((value, i) => { sheet.getCell(i + 1, 3).value = value; });
  [5, 10, 15, 20, 25].forEach((value, i) => { sheet.getCell(i + 1, 4).value = value; });
  [1, 2, 3].forEach((value, i) => { sheet.getCell(i + 1, 5).value = value; sheet.getCell(i + 1, 6).value = value; });
  sheet.addConditionalFormatting({ ref: 'A1:A3', rules: [
    { type: 'iconSet', iconSet: '3TrafficLights', cfvo: [{ type: 'percent', value: 0 }, { type: 'percent', value: 33 }, { type: 'percent', value: 67 }], priority: 1 },
  ] });
  sheet.addConditionalFormatting({ ref: 'B1:B4', rules: [
    { type: 'iconSet', iconSet: '4Arrows', cfvo: [{ type: 'percent', value: 0 }, { type: 'percent', value: 25 }, { type: 'percent', value: 50 }, { type: 'percent', value: 75 }], priority: 2 },
  ] });
  sheet.addConditionalFormatting({ ref: 'C1:C5', rules: [
    { type: 'iconSet', iconSet: '5Quarters', cfvo: [{ type: 'percent', value: 0 }, { type: 'percent', value: 20 }, { type: 'percent', value: 40 }, { type: 'percent', value: 60 }, { type: 'percent', value: 80 }], priority: 3 },
  ] });
  sheet.addConditionalFormatting({ ref: 'D1:D5', rules: [
    { type: 'iconSet', iconSet: '3Symbols', showValue: false, cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 10 }, { type: 'num', value: 20 }], priority: 4 },
  ] });
  const raw = '<conditionalFormatting sqref="E1:E3"><cfRule type="iconSet" priority="5"><iconSet iconSet="3TrafficLights1" showValue="0"><cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="67"/></iconSet></cfRule></conditionalFormatting>'
    + '<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:conditionalFormattings>'
    + '<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="iconSet" priority="6" id="{CCCC}"><x14:iconSet iconSet="3Stars" reverse="1" showValue="0"><x14:cfvo type="percent"><xm:f>0</xm:f></x14:cfvo><x14:cfvo type="percent"><xm:f>33</xm:f></x14:cfvo><x14:cfvo type="percent"><xm:f>67</xm:f></x14:cfvo></x14:iconSet></x14:cfRule><xm:sqref>F1:F3</xm:sqref></x14:conditionalFormatting>'
    + '</x14:conditionalFormattings></ext></extLst>';
  const bytes = await mutateXlsx(book, [
    ['xl/styles.xml', content => replaceDxfs(content, [])],
    ['xl/worksheets/sheet1.xml', beforeEnd(raw)],
  ]);
  const doc = await Spreadsheet.open(bytes, 'xlsx');
  const s = doc.book.worksheets[0], cf = new ConditionalFormatting(doc);
  cf.select(s);
  assert.deepEqual([1, 2, 3].map(r => cf.get(r, 1).icono.indice), [0, 1, 2]);
  assert.equal(cf.get(1, 1).icono.total, 3);
  assert.equal(cf.get(1, 1).icono.mostrarValor, true);
  assert.match(cf.get(1, 1).icono.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.deepEqual([1, 2, 3, 4].map(r => cf.get(r, 2).icono.indice), [0, 1, 2, 3]);
  assert.equal(cf.get(1, 2).icono.total, 4);
  assert.deepEqual([1, 2, 3, 4, 5].map(r => cf.get(r, 3).icono.indice), [0, 1, 2, 3, 4]);
  assert.equal(cf.get(1, 3).icono.total, 5);
  assert.deepEqual([5, 10, 15, 20, 25].map((_, i) => cf.get(i + 1, 4).icono.indice), [0, 1, 1, 2, 2]);
  assert.equal(cf.get(1, 4).icono.mostrarValor, false);
  assert.equal(cf.get(1, 4).icono.conjunto, '3Symbols');
  assert.equal(cf.get(1, 5).icono.mostrarValor, false);
  assert.match(cf.get(1, 5).icono.svg, /<circle/);
  assert.equal(cf.get(1, 6).icono.invertido, true);
  assert.equal(cf.get(1, 6).icono.mostrarValor, false);
  assert.deepEqual([1, 2, 3].map(r => cf.get(r, 6).icono.indice), [2, 1, 0]);
  assert.equal(cf.get(1, 6).icono.conjunto, '3Stars');
  const sets = ['3Arrows', '3ArrowsGray', '3Flags', '3TrafficLights1', '3TrafficLights2', '3Signs', '3Symbols', '3Symbols2',
    '3Stars', '3Triangles', '4Arrows', '4ArrowsGray', '4RedToBlack', '4Rating', '4TrafficLights', '5Arrows', '5ArrowsGray', '5Quarters', '5Rating', '5Boxes'];
  for (const name of sets) {
    const total = Number(name[0]);
    for (let i = 0; i < total; i++) {
      const svg = iconSetSvg(name, i, total);
      assert.match(svg, /^<svg /, name);
      assert.match(svg, /<(circle|rect|polygon|path|g)/, name + ' ' + i);
    }
  }
});

test('caché por regla para 50000 filas e invalidación al editar', async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Grande');
  const rows = [];
  for (let i = 1; i <= 50000; i++) rows.push([i, i === 1 ? 'único' : i % 7 === 0 ? 'x' : 'y']);
  sheet.addRows(rows);
  sheet.addConditionalFormatting({ ref: 'A1:A50000', rules: [
    { type: 'colorScale', cfvo: [{ type: 'min' }, { type: 'percentile', value: 50 }, { type: 'max' }], color: [{ argb: 'FFF8696B' }, { argb: 'FFFFEB84' }, { argb: 'FF63BE7B' }], priority: 1 },
    { type: 'dataBar', cfvo: [{ type: 'min' }, { type: 'max' }], color: { argb: 'FF638EC6' }, priority: 2 },
    { type: 'top10', rank: 10, priority: 3, style: { font: { bold: true } } },
  ] });
  sheet.addConditionalFormatting({ ref: 'B1:B50000', rules: [
    { type: 'duplicateValues', priority: 4, style: { fill: fill('FFFFC7CE') } },
  ] });
  const doc = new Spreadsheet(book), cf = new ConditionalFormatting(doc);
  const started = performance.now();
  cf.select(sheet);
  const prepared = performance.now() - started;
  assert.ok(prepared < 5000, 'preparación demasiado lenta: ' + prepared);
  assert.equal(cf.get(1, 1).relleno, '#f8696b');
  assert.equal(cf.get(50000, 1).relleno, '#63be7b');
  assert.equal(cf.get(50000, 1).icono, undefined);
  assert.equal(cf.get(1, 2), undefined);
  assert.equal(cf.get(7, 2).relleno, '#ffc7ce');
  assert.equal(cf.get(8, 2).relleno, '#ffc7ce');
  const cachedStart = performance.now();
  for (let row = 1; row <= 50000; row += 31) cf.get(row, 1);
  assert.ok(performance.now() - cachedStart < 2000);
  doc.edit(sheet, change => change(1, 1, cell => { cell.value = 999999; }));
  const updated = cf.get(1, 1);
  assert.notEqual(updated.relleno, '#f8696b');
  assert.equal(updated.relleno, '#63be7b');
  assert.equal(updated.icono, undefined);
  const row = doc.book.getWorksheet('Grande').getRow(1);
  assert.equal(row.getCell(1).value, 999999);
  doc.undo();
  assert.equal(cf.get(1, 1).relleno, '#f8696b');
});

test('minigráficos x14: línea, columna, ganancia y colores/marcadores/eje', async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Hoja');
  const other = book.addWorksheet('Otra');
  [1, 2, -3, null, 5].forEach((value, i) => { sheet.getCell(i + 1, 1).value = value; });
  [10, 20, null, 40].forEach((value, i) => { other.getCell(i + 1, 2).value = value; });
  const ext = '<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">'
    + '<x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">'
    + '<x14:sparklineGroup displayEmptyCellsAs="gap" markers="1" high="1" low="1" first="1" last="1" negative="1" axis="1" type="line">'
    + '<x14:colorSeries rgb="FF00AA00"/><x14:colorNegative rgb="FFFF0000"/><x14:colorAxis rgb="FF111111"/><x14:colorMarkers rgb="FF0000FF"/><x14:colorFirst rgb="FFAABBCC"/><x14:colorLast rgb="FFDDEEFF"/><x14:colorHigh rgb="FF123456"/><x14:colorLow rgb="FF654321"/>'
    + '<x14:sparklines><x14:sparkline><xm:f>Hoja!A1:A5</xm:f><xm:sqref>D1</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>'
    + '<x14:sparklineGroup displayEmptyCellsAs="gap" negative="1" axis="1" type="column">'
    + '<x14:colorSeries rgb="FF336699"/><x14:colorNegative rgb="FFCC0000"/><x14:colorAxis rgb="FF222222"/>'
    + '<x14:sparklines><x14:sparkline><xm:f>Hoja!A1:A5</xm:f><xm:sqref>D2</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>'
    + '<x14:sparklineGroup type="stacked" negative="1">'
    + '<x14:colorSeries rgb="FF009900"/><x14:colorNegative rgb="FF990000"/><x14:colorAxis rgb="FF333333"/>'
    + '<x14:sparklines><x14:sparkline><xm:f>Hoja!A1:A5</xm:f><xm:sqref>D3</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>'
    + '<x14:sparklineGroup displayEmptyCellsAs="zero" type="line">'
    + '<x14:colorSeries rgb="FF112233"/>'
    + '<x14:sparklines><x14:sparkline><xm:f>\'Otra\'!B1:B4</xm:f><xm:sqref>D4</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup>'
    + '</x14:sparklineGroups></ext></extLst>';
  const bytes = await mutateXlsx(book, [['xl/worksheets/sheet1.xml', beforeEnd(ext)]]);
  const doc = await Spreadsheet.open(bytes, 'xlsx');
  const s = doc.book.worksheets[0], sp = new Sparklines(doc);
  sp.select(s);
  const line = sp.get(1, 4);
  assert.equal(line.tipo, 'linea');
  assert.deepEqual(line.valores, [1, 2, -3, null, 5]);
  assert.equal(line.fila, 1);
  assert.equal(line.columna, 4);
  assert.ok(line.svg.includes('stroke="#00aa00"'));
  assert.ok(line.svg.includes('stroke="#111111"'));
  assert.ok(line.svg.includes('fill="#0000ff"'));
  assert.ok(line.svg.includes('fill="#aabbcc"'));
  // Como en Excel, máximo y mínimo mandan sobre último y negativo: cada punto lleva un solo marcador.
  assert.ok(!line.svg.includes('#ddeeff') && !line.svg.includes('#ff0000'));
  assert.ok(line.svg.includes('fill="#123456"'));
  assert.ok(line.svg.includes('fill="#654321"'));
  assert.equal((line.svg.match(/<line /g) ?? []).length, 3);
  assert.equal((line.svg.match(/<path /g) ?? []).length, 4);
  const column = sp.get(2, 4);
  assert.equal(column.tipo, 'columna');
  assert.equal((column.svg.match(/<rect /g) ?? []).length, 4);
  assert.ok(column.svg.includes('fill="#336699"'));
  assert.ok(column.svg.includes('fill="#cc0000"'));
  assert.ok(column.svg.includes('stroke="#222222"'));
  const winLoss = sp.get(3, 4);
  assert.equal(winLoss.tipo, 'ganancia');
  assert.equal((winLoss.svg.match(/<rect /g) ?? []).length, 4);
  assert.ok(winLoss.svg.includes('fill="#009900"'));
  assert.ok(winLoss.svg.includes('fill="#990000"'));
  const cross = sp.get(4, 4);
  assert.deepEqual(cross.valores, [10, 20, null, 40]);
  assert.ok(cross.svg.includes('stroke="#112233"'));
  assert.ok(cross.svg.includes('y2="17.00"'));
  doc.edit(s, change => change(1, 1, cell => { cell.value = 99; }));
  const edited = sp.get(1, 4);
  assert.equal(edited.valores[0], 99);
  assert.notEqual(edited.svg, line.svg);
  const direct = sparklineSvg([2, 4, 6], { tipo: 'columna', colorSeries: '#123456' });
  assert.ok(direct.includes('fill="#123456"'));
  assert.equal(sp.get(9, 9), undefined);
});

test('interfaz: formato condicional y minigráficos se dibujan en la cuadrícula bajo CSP', { timeout: 90_000 }, async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Hoja');
  [0, 50, 100].forEach((value, i) => { sheet.getCell(i + 1, 1).value = value; });
  sheet.getCell('B1').value = 'Manzana'; sheet.getCell('B2').value = 'Plátano';
  [1, 2, 3].forEach((value, i) => { sheet.getCell(i + 1, 3).value = value; });
  sheet.getCell('D1').value = 1; sheet.getCell('D2').value = 2; sheet.getCell('D3').value = 3;
  sheet.getCell('F1').value = 1; sheet.getCell('F2').value = -2; sheet.getCell('F3').value = 3;
  const dxf = '<dxf><font><b/></font><fill><patternFill><bgColor rgb="FFFFFF00"/></patternFill></fill></dxf>';
  const raw = '<conditionalFormatting sqref="A1:A3"><cfRule type="colorScale" priority="1"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFFF0000"/><color rgb="FF00FF00"/></colorScale></cfRule></conditionalFormatting>'
    + '<conditionalFormatting sqref="B1:B2"><cfRule type="containsText" dxfId="0" priority="2" operator="containsText" text="manz"><formula>NOT(ISERROR(SEARCH("manz",B1)))</formula></cfRule></conditionalFormatting>'
    + '<conditionalFormatting sqref="C1:C3"><cfRule type="iconSet" priority="3"><iconSet iconSet="3TrafficLights1" showValue="0"><cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="67"/></iconSet></cfRule></conditionalFormatting>'
    + '<conditionalFormatting sqref="D1:D3"><cfRule type="dataBar" priority="4"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id>{DDDD}</x14:id></ext></extLst></cfRule></conditionalFormatting>'
    + '<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:conditionalFormattings>'
    + '<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="dataBar" id="{DDDD}"><x14:dataBar minLength="0" maxLength="100" border="1" gradient="0"><x14:cfvo type="min"/><x14:cfvo type="max"/><x14:borderColor rgb="FF000000"/></x14:dataBar></x14:cfRule><xm:sqref>D1:D3</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext>'
    + '<ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:sparklineGroups xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:sparklineGroup type="column" negative="1" high="1"><x14:colorSeries rgb="FF00AA00"/><x14:colorNegative rgb="FFCC0000"/><x14:sparklines><x14:sparkline><xm:f>Hoja!F1:F3</xm:f><xm:sqref>E1</xm:sqref></x14:sparkline></x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext></extLst>';
  const bytes = await mutateXlsx(book, [
    ['xl/styles.xml', content => replaceDxfs(content, [dxf])],
    ['xl/worksheets/sheet1.xml', beforeEnd(raw)],
  ]);
  const html = '<!doctype html><html lang="es"><meta charset="UTF-8"><link rel="stylesheet" href="/viewer.css"><style>html,body,#mount{margin:0;width:100%;height:100%}body{overflow:hidden}</style><main id="mount"></main><script type="module" src="/boot.js"></script></html>';
  const boot = [
    'window.violations = []; window.output = []; window.notices = [];',
    'document.addEventListener("securitypolicyviolation", event => violations.push([event.violatedDirective, event.blockedURI]));',
    'const module = await import("/viewer.js");',
    'const mount = document.querySelector("#mount");',
    'const host = { apiVersion: "1.0", pluginId: "visor.xlsx", assetBaseUrl: location.origin, filePath: "/cond.xlsx",',
    '  fileName: "cond.xlsx", theme: "light", setDirty: () => {}, setStatus: () => {}, notify: (...m) => notices.push(m),',
    '  readFile: async () => new Uint8Array(await (await fetch("/cond.xlsx")).arrayBuffer()),',
    '  pickSavePath: async name => "/" + name, saveFile: async () => "/x", };',
    'window.plugin = await module.createPlugin(mount, host);',
  ].join('\n');
  const files = new Map([
    ['/', ['text/html', html]], ['/boot.js', ['text/javascript', boot]],
    ['/cond.xlsx', ['application/octet-stream', Buffer.from(bytes)]],
    ['/viewer.js', ['text/javascript', await readFile(new URL('../dist/viewer.js', import.meta.url))]],
    ['/viewer.css', ['text/css', await readFile(new URL('../dist/viewer.css', import.meta.url))]],
  ]);
  for (const name of await readdir(new URL('../dist/chunks/', import.meta.url))) {
    files.set('/chunks/' + name, ['text/javascript', await readFile(new URL('../dist/chunks/' + name, import.meta.url))]);
  }
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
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
    const page = await browser.newPage({ viewport: { width: 1000, height: 650 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => document.querySelector('[data-cell="A1"]'));
    const state = await page.evaluate(() => {
      const cell = address => document.querySelector('[data-cell="' + address + '"]');
      const a1 = cell('A1'), a2 = cell('A2'), a3 = cell('A3');
      const b1 = cell('B1'), b2 = cell('B2');
      const c2 = cell('C2'), d2 = cell('D2'), d3 = cell('D3'), e1 = cell('E1');
      return {
        a1: a1.style.backgroundColor, a2: a2.style.backgroundColor, a3: a3.style.backgroundColor,
        b1: b1.style.backgroundColor, b1Weight: b1.style.fontWeight, b2: b2.style.backgroundColor,
        c2Text: c2.textContent, c2Svg: !!c2.querySelector('.uvxls-cf-icon svg'),
        c1HasValue: !!cell('C1').querySelector('.uvxls-cf-value'),
        d2Fill: d2.querySelector('.uvxls-cf-bar-fill')?.style.width,
        d3Fill: d3.querySelector('.uvxls-cf-bar-fill')?.style.width,
        d3Bg: d3.querySelector('.uvxls-cf-bar-fill')?.style.backgroundColor,
        d3Border: d3.querySelector('.uvxls-cf-bar-fill')?.style.borderTopStyle,
        e1Svg: !!e1.querySelector('.uvxls-sparkline-graphic svg'),
        e1Rects: e1.querySelectorAll('.uvxls-sparkline-graphic svg rect').length,
        e1Fill: e1.querySelector('.uvxls-sparkline-graphic svg rect')?.getAttribute('fill'),
        e1Negative: Array.from(e1.querySelectorAll('.uvxls-sparkline-graphic svg rect')).map(rect => rect.getAttribute('fill')),
      };
    });
    assert.equal(state.a1, 'rgb(255, 0, 0)');
    assert.equal(state.a2, 'rgb(128, 128, 0)');
    assert.equal(state.a3, 'rgb(0, 255, 0)');
    assert.equal(state.b1, 'rgb(255, 255, 0)');
    assert.equal(state.b1Weight, '700');
    assert.notEqual(state.b2, 'rgb(255, 255, 0)');
    assert.equal(state.c2Text, '');
    assert.equal(state.c2Svg, true);
    assert.equal(state.c1HasValue, false);
    assert.equal(state.d2Fill, '50%');
    assert.equal(state.d3Fill, '100%');
    assert.equal(state.d3Bg, 'rgb(99, 142, 198)');
    assert.equal(state.d3Border, 'solid');
    assert.equal(state.e1Svg, true);
    assert.equal(state.e1Rects, 3);
    assert.deepEqual(state.e1Negative, ['#00aa00', '#cc0000', '#00aa00']);
    assert.deepEqual(await page.evaluate(() => violations), []);
    assert.deepEqual(errors, []);
    await page.evaluate(() => window.plugin.destroy());
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
