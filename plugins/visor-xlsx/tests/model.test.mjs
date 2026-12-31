import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import * as legacy from 'xlsx';
import { readCsv } from '../src/csv.ts';
import { translateFormula } from '../src/formula-engine.ts';
import { colorGroups, fill, pastels, zebra } from '../src/group-coloring.ts';
import { fillRange, filterRows } from '../src/operations.ts';
import { Spreadsheet, valueKey } from '../src/workbook.ts';

const range = (top, left, bottom, right) => ({ top, left, bottom, right });
const encoded = text => new TextEncoder().encode(text);

test('fórmulas bilingües, referencias, errores, relleno y recálculo', async () => {
  const x = new ExcelJS.Workbook(), s = x.addWorksheet('Ventas 2026'), calc = x.addWorksheet('Cálculo');
  s.addRows([['A', 1], ['B', 2], ['A', 3]]);
  const formulas = [
    ["SUMA('Ventas 2026'!B1:B3)", 6], ["SUM('Ventas 2026'!B1:B3)", 6],
    ["PROMEDIO('Ventas 2026'!B1:B3)", 2], ["AVERAGE('Ventas 2026'!B1:B3)", 2],
    ['SI(A1=6;"sí";1/0)', 'sí'], ['IF(A2<>6,1/0,TRUE)', true],
    ["SUMAR.SI('Ventas 2026'!A1:A3;\"A\";'Ventas 2026'!B1:B3)", 4],
    ["SUMIF('Ventas 2026'!A1:A3,\"B\",'Ventas 2026'!B1:B3)", 2],
    ["CONTAR.SI('Ventas 2026'!A1:A3;\"A\")", 2],
    ["BUSCARV(\"B\";'Ventas 2026'!A1:B3;2;FALSO)", 2],
    ["VLOOKUP(\"B\",'Ventas 2026'!A1:B3,2,FALSE)", 2],
    ['A1+A7', 10], ['A13+1', '#CIRC!'], ['SinHoja!A1', '#REF!'],
    ['SI.ERROR(4/0;"error")', 'error'], ['EXTRAE(MAYUSC(" azul ");2;2)&"!"', 'AZ!'],
    ['ÍNDICE(A1:A2;1)', 6], ['COINCIDIR(6;A1:A2;0)', 1], ['CONCAT(A1;A5)', '6sí'],
    ['AÑO(HOY())', new Date().getFullYear()], ['(1+2)*3^2/9+25%', 3.25],
    ['SUMA(1,5;2,25)', 3.75], ['1,5*2', 3],
  ];
  formulas.forEach(([formula], index) => { calc.getCell(index + 1, 1).value = { formula }; });
  const doc = new Spreadsheet(x);
  formulas.forEach(([formula, expected], index) => assert.equal(doc.value(calc, index + 1, 1), expected, formula));
  doc.edit(s, change => change(1, 2, cell => { cell.value = 10; }));
  assert.equal(doc.value(calc, 12, 1), 28);
  assert.equal(doc.undo(), true);
  assert.equal(doc.value(calc, 12, 1), 10);
  assert.equal(doc.redo(), true);
  assert.equal(doc.value(calc, 12, 1), 28);
  assert.equal(translateFormula('A1+$B$2+C$3+$D4+"A1"+SUM(F1:F2)', 2, 1), 'B3+$B$2+D$3+$D6+"A1"+SUM(G3:G4)');
  s.getCell('C1').value = 1; s.getCell('C2').value = 2;
  s.getCell('D1').value = { formula: 'C1+$B$1' }; s.getCell('D2').value = { formula: 'C2+$B$1' };
  fillRange(doc, s, range(1, 3, 2, 4), { row: 5, col: 4 });
  assert.equal(s.getCell('C5').value, 5);
  assert.equal(s.getCell('D5').formula, 'C5+$B$1');
  const output = await doc.toXlsx();
  const reopened = await Spreadsheet.open(output, 'xlsx');
  assert.equal(reopened.book.getWorksheet('Cálculo').getCell('A5').formula, 'IF(A1=6,"sí",1/0)');
  assert.equal(reopened.value(reopened.book.getWorksheet('Ventas 2026'), 5, 4), 15);
});

test('categorías, bandas, escala y duplicados con estilos reales en XLSX', async () => {
  const x = new ExcelJS.Workbook(), s = x.addWorksheet('Ventas');
  s.addRows([['Grupo', 'Importe', 'Texto', 'Escala', 'Duplicados'], ['Este', 3, 'a', 1, 'sí'],
    ['Oeste', 2, 'b', 5, 'no'], ['Este', 1, 'c', 10, 'sí']]);
  s.getCell('B2').font = { bold: true, italic: true, underline: true, color: { argb: 'FF542AA3' } };
  s.getCell('B2').border = { bottom: { style: 'thick', color: { argb: 'FF112233' } } };
  s.getCell('B2').alignment = { horizontal: 'center', wrapText: true };
  s.getCell('B2').numFmt = '#,##0.000 "€"';
  s.getColumn(2).width = 28;
  s.getRow(2).height = 30;
  s.mergeCells('G1:H2');
  s.getCell('G1').value = 'Combinada';
  const extra = x.addWorksheet('Totales');
  extra.getCell('A1').value = { formula: 'SUMA(Ventas!B2:B4)' };
  const doc = new Spreadsheet(x);
  colorGroups(doc, s, range(2, 1, 4, 2), 1, { kind: 'category', wholeRow: true });
  assert.equal(s.getCell('B2').fill.fgColor.argb, 'FFCFE6FE');
  assert.equal(s.getCell('B3').fill.fgColor.argb, 'FFCEEEDD');
  assert.equal(s.getCell('B4').fill.fgColor.argb, 'FFCFE6FE');
  assert.equal(doc.undo(), true);
  assert.equal(s.getCell('B2').fill, undefined);
  assert.equal(doc.redo(), true);
  colorGroups(doc, s, range(2, 1, 4, 3), 1, { kind: 'category', wholeRow: false });
  assert.equal(s.getCell('C2').fill, undefined);
  colorGroups(doc, s, range(2, 3, 4, 3), 3, { kind: 'zebra', color: zebra.Verde });
  colorGroups(doc, s, range(2, 4, 4, 4), 4, { kind: 'scale' });
  colorGroups(doc, s, range(2, 5, 4, 5), 5, { kind: 'duplicate', color: pastels[3] });
  colorGroups(doc, s, range(3, 3, 3, 3), 3, { kind: 'rule', operator: 'Contiene texto', compare: 'B', color: pastels[4] });
  const data = await doc.toXlsx();
  const result = await Spreadsheet.open(data, 'xlsx');
  const ws = result.book.getWorksheet('Ventas');
  const b2 = ws.getCell('B2');
  assert.equal(b2.fill.fgColor.argb, 'FFCFE6FE');
  assert.equal(b2.font.color.argb, 'FF542AA3');
  assert.equal(b2.font.bold, true);
  assert.equal(b2.font.italic, true);
  assert.equal(b2.font.underline, true);
  assert.equal(b2.border.bottom.style, 'thick');
  assert.equal(b2.border.bottom.color.argb, 'FF112233');
  assert.equal(b2.alignment.horizontal, 'center');
  assert.equal(b2.alignment.wrapText, true);
  assert.equal(b2.numFmt, '#,##0.000 "€"');
  assert.equal(ws.getColumn(2).width, 28);
  assert.equal(ws.getRow(2).height, 30);
  assert.equal(ws.getCell('H2').master.address, 'G1');
  assert.equal(ws.getCell('C2').fill.fgColor.argb, 'FFDBF3E4');
  assert.equal(ws.getCell('C3').fill.fgColor.argb, 'FFFBD8E7');
  assert.equal(ws.getCell('D2').fill.fgColor.argb, 'FFFFCACD');
  assert.equal(ws.getCell('D4').fill.fgColor.argb, 'FFB7EACA');
  assert.equal(ws.getCell('E2').fill.fgColor.argb, 'FFE6D8FF');
  assert.equal(ws.getCell('E4').fill.fgColor.argb, 'FFE6D8FF');
  assert.equal(ws.getCell('E3').fill, undefined);
  assert.deepEqual(result.book.worksheets.map(s => s.name), ['Ventas', 'Totales']);
  assert.equal(result.book.getWorksheet('Totales').getCell('A1').formula, 'SUM(Ventas!B2:B4)');
  assert.equal(result.book.getWorksheet('Totales').getCell('A1').result, 6);
});

test('CSV español, TSV, Windows-1252, filtros, ordenación y exportación', async () => {
  const text = '\uFEFFGrupo;Importe;Texto\r\nNorte;42,5;"áéíóúñ€; ""sí""\r\nsegunda línea"\r\nSur;4;sur\r\nNorte;3;norte';
  const parsed = readCsv(encoded(text), 'csv');
  assert.equal(parsed.format.delimiter, ';');
  assert.equal(parsed.format.bom, true);
  assert.equal(parsed.rows[1][2], 'áéíóúñ€; "sí"\r\nsegunda línea');
  const old = readCsv(Uint8Array.from([0xe1, 59, 0x80]), 'csv');
  assert.deepEqual(old.rows, [['á', '€']]);
  assert.equal(old.format.encoding, 'windows-1252');
  assert.equal(readCsv(encoded('a\tb\n"c\td"\t"x"'), 'tsv').rows[1][0], 'c\td');
  const doc = await Spreadsheet.open(encoded(text), 'csv');
  const sheet = doc.book.worksheets[0];
  assert.equal(sheet.getCell('B2').value, 42.5);
  doc.edit(sheet, change => change(2, 2, cell => { cell.value = 12; fill(cell, '#CFE6FE'); }));
  assert.deepEqual(filterRows(doc, sheet, new Map([[1, new Set([valueKey('Norte')])]])), [1, 2, 4]);
  doc.sort(sheet, 2, true, true);
  const sorted = doc.book.worksheets[0];
  assert.deepEqual([2, 3, 4].map(r => sorted.getCell(r, 2).value), [3, 4, 12]);
  assert.equal(sorted.getCell('B4').fill.fgColor.argb, 'FFCFE6FE');
  assert.equal(readCsv(doc.toCsv(sorted, 'csv', true), 'csv').rows[3][2], parsed.rows[1][2]);
  const result = await Spreadsheet.open(await doc.toXlsx(), 'xlsx');
  assert.equal(result.book.worksheets[0].getCell('B4').fill.fgColor.argb, 'FFCFE6FE');
  assert.equal(result.book.worksheets[0].getCell('C4').value, parsed.rows[1][2].replaceAll('\r\n', '\n'));
});

test('inserción, combinación, hojas y transacciones del historial', () => {
  const x = new ExcelJS.Workbook(), s = x.addWorksheet('Lista'), totals = x.addWorksheet('Totales');
  totals.getCell('B2').value = { formula: 'SUM(Lista!A1:A3)' };
  const doc = new Spreadsheet(x);
  doc.batch(() => {
    doc.edit(s, change => change(1, 1, cell => { cell.value = 8; }));
    doc.edit(totals, change => change(1, 1, cell => { cell.value = { formula: 'Lista!A1*2' }; }));
  });
  assert.equal(doc.value(totals, 1, 1), 16);
  doc.undo();
  assert.equal(s.getCell('A1').value, null);
  assert.equal(totals.getCell('A1').value, null);
  doc.redo();
  doc.splice(s, 'row', 1, true);
  assert.equal(doc.book.getWorksheet('Lista').getCell('A2').value, 8);
  assert.equal(doc.book.getWorksheet('Totales').getCell('A1').formula, 'Lista!A2*2');
  assert.equal(doc.book.getWorksheet('Totales').getCell('B2').formula, 'SUM(Lista!A2:A4)');
  doc.splice(doc.book.getWorksheet('Lista'), 'col', 1, true);
  assert.equal(doc.book.getWorksheet('Lista').getCell('B2').value, 8);
  doc.updateSheet(doc.book.getWorksheet('Lista'), 'Lista nueva');
  assert.equal(doc.book.getWorksheet('Totales').getCell('A1').formula, "'Lista nueva'!B2*2");
  assert.equal(doc.book.getWorksheet('Totales').getCell('B2').formula, "SUM('Lista nueva'!B2:B4)");
  const source = doc.book.getWorksheet('Lista nueva');
  doc.merge(source, range(2, 2, 3, 3));
  assert.equal(doc.book.getWorksheet('Lista nueva').getCell('C3').master.address, 'B2');
  const id = doc.addSheet('Copia', doc.book.getWorksheet('Lista nueva'));
  assert.equal(doc.book.getWorksheet(id).getCell('C3').master.address, 'B2');
  doc.updateSheet(doc.book.getWorksheet('Lista nueva'));
  assert.equal(doc.value(doc.book.getWorksheet('Totales'), 1, 1), '#REF!');
  doc.undo();
  assert.equal(doc.value(doc.book.getWorksheet('Totales'), 1, 1), 16);
});

test('editar la celda raíz de un grupo de fórmulas compartidas conserva las demás', async () => {
  const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('Series');
  sheet.getCell('A1').value = 4;
  sheet.getCell('A2').value = 6;
  sheet.fillFormula('B1:B2', 'A1*2', [8, 12]);
  const input = new Uint8Array(await book.xlsx.writeBuffer());
  const doc = await Spreadsheet.open(input, 'xlsx');
  const data = doc.book.worksheets[0];
  doc.edit(data, change => change(1, 2, cell => { cell.value = 20; }));
  assert.equal(data.getCell('B2').formula, 'A2*2');
  assert.equal(doc.value(data, 2, 2), 12);
  const reloaded = await Spreadsheet.open(await doc.toXlsx(), 'xlsx');
  assert.equal(reloaded.book.worksheets[0].getCell('B2').formula, 'A2*2');
});

test('lectura local de XLS y ODS', async () => {
  const source = legacy.utils.book_new();
  legacy.utils.book_append_sheet(source, legacy.utils.aoa_to_sheet([['Nombre', 'Importe'], ['Niñez', 12]]), 'Prueba');
  for (const bookType of ['xls', 'ods']) {
    const bytes = legacy.write(source, { bookType, type: 'array' });
    const doc = await Spreadsheet.open(new Uint8Array(bytes), bookType);
    const sheet = doc.book.worksheets[0];
    assert.equal(sheet.getCell('A2').value, 'Niñez');
    assert.equal(sheet.getCell('B2').value, 12);
    const reopened = await Spreadsheet.open(await doc.toXlsx(), 'xlsx');
    assert.equal(reopened.book.worksheets[0].getCell('A2').value, 'Niñez');
  }
});

test('sin editar se muestra lo que guardó Excel, también el cero; al editar se recalcula', async () => {
  const x = new ExcelJS.Workbook(), s = x.addWorksheet('Hoja');
  s.addRows([[1], [2]]);
  s.getCell('B1').value = { formula: 'FUNCION.RARA(A1)', result: 0 };
  s.getCell('B2').value = { formula: 'SUM(A1:A2)', result: 77 };
  s.getCell('B3').value = { formula: 'FUNCION.RARA(A2)', result: false };
  const doc = await Spreadsheet.open(new Uint8Array(await x.xlsx.writeBuffer()), 'xlsx'), sheet = doc.book.worksheets[0];
  assert.equal(doc.value(sheet, 1, 2), 0);
  assert.equal(doc.value(sheet, 2, 2), 77);
  assert.equal(doc.value(sheet, 3, 2), false);
  doc.edit(sheet, change => change(1, 1, cell => { cell.value = 5; }));
  assert.equal(doc.value(sheet, 2, 2), 7);
  assert.equal(doc.value(sheet, 1, 2), 0);
});

test('funciones de fecha, redondeo y criterios múltiples', () => {
  const x = new ExcelJS.Workbook(), s = x.addWorksheet('Hoja');
  s.addRows([['A', 1, 10], ['B', 2, 20], ['A', 3, 30]]);
  const formulas = [
    ['WEEKDAY(DATE(2026,12,30),2)', 3], ['DIASEM(FECHA(2026;12;30);2)', 3], ['DAY(EOMONTH(DATE(2026,2,3),0))', 28],
    ['MONTH(EDATE(DATE(2026,1,31),1))', 2], ['HOUR(0.5)', 12], ['ISEVEN(4)', true], ['ISODD(4)', false],
    ['ROW(C7)', 7], ['ROWS(A1:B3)', 3], ['COLUMNS(A1:B3)', 2], ['IFNA(3,1)', 3], ['ROUNDUP(1.21,1)', 1.3], ['ROUNDDOWN(1.29,1)', 1.2],
    ['COUNTIFS(A1:A3,"A",B1:B3,">1")', 1], ['SUMIFS(C1:C3,A1:A3,"A",B1:B3,">0")', 40], ['AVERAGEIFS(C1:C3,A1:A3,"A")', 20],
    ['LARGE(B1:B3,2)', 2], ['SMALL(B1:B3,1)', 1], ['MEDIAN(B1:B3)', 2],
  ];
  formulas.forEach(([formula], i) => { s.getCell(i + 1, 5).value = { formula }; });
  const doc = new Spreadsheet(x);
  formulas.forEach(([formula, expected], i) => assert.equal(doc.value(s, i + 1, 5), expected, formula));
});
