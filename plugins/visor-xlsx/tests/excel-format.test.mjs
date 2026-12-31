import assert from 'node:assert/strict';
import test from 'node:test';
import { displayValue } from '../src/workbook.ts';
import { dateToSerial, formatCellValue } from '../src/number-format.ts';
import { tableStyleForCell } from '../src/table-styles.ts';
import { tintColor } from '../src/theme.ts';

test('formatos numéricos con SSF, separadores y nombres en español', () => {
  assert.deepEqual(formatCellValue(1234.5, '#,##0.00'), { text: '1.234,50' });
  assert.deepEqual(formatCellValue(1234.5, '#,##0.00 "€"'), { text: '1.234,50 €' });
  assert.deepEqual(formatCellValue(0.125, '0.00%'), { text: '12,50%' });
  assert.deepEqual(formatCellValue(12345, '0.00E+00'), { text: '1,23E+04' });
  assert.deepEqual(formatCellValue(2.25, '# ?/?'), { text: '2 1/4' });
  assert.deepEqual(formatCellValue(1.5, '[h]:mm'), { text: '36:00' });
  assert.deepEqual(formatCellValue(1.5, '[h]:mm:ss'), { text: '36:00:00' });
  assert.deepEqual(formatCellValue(12, '"1,234.56 literal" 0.00'), { text: '1,234.56 literal 12,00' });
  assert.deepEqual(formatCellValue(1234, '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)'), { text: ' 1.234 ' });
  assert.deepEqual(formatCellValue(-1234, '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)'), { text: ' (1.234)' });
  assert.deepEqual(formatCellValue('hola', '@'), { text: 'hola' });
  assert.deepEqual(formatCellValue('hola', '"Total: "@'), { text: 'Total: hola' });
  assert.deepEqual(formatCellValue('hola', '0.00'), { text: 'hola' });
});

test('secciones, condiciones y colores de formato', () => {
  assert.deepEqual(formatCellValue(0, '0.00;-0.00;"cero"'), { text: 'cero' });
  assert.deepEqual(formatCellValue(0, '0.00;-0.00'), { text: '0,00' });
  assert.deepEqual(formatCellValue(-1234.5, '#,##0.00;[Red]-#,##0.00'), { text: '-1.234,50', color: '#FF0000' });
  assert.deepEqual(formatCellValue(1234.5, '[Blue]#,##0.00'), { text: '1.234,50', color: '#0000FF' });
  assert.deepEqual(formatCellValue(1234.5, '[Color10]0.00'), { text: '1234,50', color: '#008000' });
  assert.deepEqual(formatCellValue(150, '[>100][Red]0.00;[Blue]0.00'), { text: '150,00', color: '#FF0000' });
  assert.deepEqual(formatCellValue(50, '[>100][Red]0.00;[Blue]0.00'), { text: '50,00', color: '#0000FF' });
  assert.deepEqual(formatCellValue(-5, '[Red][<0]-0.00;0.00'), { text: '-5,00', color: '#FF0000' });
  assert.deepEqual(formatCellValue('nota', '[Red][<=0]0.00;[Blue]@'), { text: 'nota', color: '#0000FF' });
});

test('fechas integradas, Date con serie 1900/1904 y General de 11 caracteres', () => {
  assert.equal(formatCellValue(45000, 'dd/mm/yyyy').text, '15/03/2023');
  assert.equal(formatCellValue(45000, 14).text, '15/03/2023');
  assert.equal(formatCellValue(45000, '14').text, '15/03/2023');
  assert.equal(formatCellValue(45000, 'mm-dd-yy').text, '15/03/2023');
  assert.equal(formatCellValue(45000, 'dddd, d "de" mmmm "de" yyyy').text, 'miércoles, 15 de marzo de 2023');
  assert.equal(formatCellValue(45061, 'mmm').text, 'may');
  assert.equal(formatCellValue(45061, 'mmmm').text, 'mayo');
  const date = new Date('2023-03-15T00:00:00Z');
  assert.equal(dateToSerial(date), 45000);
  assert.equal(dateToSerial(date, true), 43538);
  assert.equal(formatCellValue(date, 'dd/mm/yyyy').text, '15/03/2023');
  assert.equal(formatCellValue(date, 'dd/mm/yyyy', { date1904: true }).text, '15/03/2023');
  assert.equal(formatCellValue(43538, 'dd/mm/yyyy', { date1904: true }).text, '15/03/2023');
  assert.equal(formatCellValue(date, 'General').text, '15/03/2023');
  // ExcelJS entrega el número de serie 1 como 31/12/1899; el visor debe devolver el mismo número.
  assert.equal(dateToSerial(new Date('1899-12-31T00:00:00Z')), 1);
  assert.equal(formatCellValue(dateToSerial(new Date('1899-12-31T00:00:00Z')), 'dd/mm/yyyy').text, '01/01/1900');
  assert.equal(formatCellValue(new Date(Date.UTC(1899, 11, 30) + 37.6152 * 3_600_000), '[h]:mm:ss').text, '37:36:55');
  assert.equal(formatCellValue(45000, 'd-mmm').text, '15-mar');
  assert.equal(formatCellValue(45000 - 10, 'd-mmm-yy').text, '05-mar-23');
  assert.deepEqual(formatCellValue(-0.051, '[Color10]▲ 0.0%;[Red]▼ 0.0%'), { text: '▼ 5,1%', color: '#FF0000' });
  assert.equal(formatCellValue(12345.6789, 'General').text, '12345,6789');
  assert.equal(formatCellValue(12345678901, 'General').text, '12345678901');
  assert.equal(formatCellValue(0.0000123456789, 'General').text, '1,23457E-05');
  assert.ok(formatCellValue(123456789012, 'General').text.length <= 11);
  assert.deepEqual(formatCellValue(true), { text: 'VERDADERO' });
  assert.deepEqual(formatCellValue(false), { text: 'FALSO' });
  assert.equal(displayValue(1234.5, '#,##0.00 "€"'), '1.234,50 €');
  assert.equal(displayValue(date), '15/03/2023');
});

test('tinte HSL de tema y estilos de tabla integrados', () => {
  // Colores leídos de Excel (DisplayFormat / TableStyles).
  for (const [color, tint, expected] of [['#4F81BD', -0.25, '#366092'], ['#4F81BD', 0.8, '#DCE6F1'], ['#F79646', 0.8, '#FDE9D9'],
    ['#F79646', -0.5, '#974706'], ['#5B9BD5', 0.8, '#DDEBF7'], ['#FFFFFF', -0.05, '#F2F2F2'], ['#000000', 0.5, '#808080']]) {
    assert.equal(tintColor(color, tint), expected);
  }
  const table = {
    tableRef: 'A1:C5', headerRow: true, totalsRow: true,
    style: { theme: 'TableStyleMedium2', showRowStripes: true, showFirstColumn: true, showLastColumn: true, showColumnStripes: false },
  };
  const header = tableStyleForCell(table, 1, 2);
  assert.equal(header.fill, '#4F81BD');
  assert.equal(header.color, '#FFFFFF');
  assert.equal(header.bold, true);
  assert.equal(tableStyleForCell(table, 2, 2).fill, '#DCE6F1');
  assert.equal(tableStyleForCell(table, 3, 2).fill, undefined);
  assert.equal(tableStyleForCell(table, 2, 1).bold, true);
  assert.deepEqual(tableStyleForCell(table, 5, 2).border.top, { style: 'double', color: '#4F81BD' });
  const dark = tableStyleForCell({ tableRef: 'A1:B3', headerRow: true, style: { theme: 'TableStyleDark2', showRowStripes: true } }, 2, 2);
  assert.equal(dark.fill, '#366092');
  assert.equal(dark.color, '#FFFFFF');
  assert.equal(tableStyleForCell({ tableRef: 'A1:B3', style: { theme: 'NoExiste' } }, 1, 1), undefined);
  for (const [family, count] of [['Light', 21], ['Medium', 28], ['Dark', 11]]) {
    for (let n = 1; n <= count; n++) {
      const name = 'TableStyle' + family + n;
      const style = tableStyleForCell({ tableRef: 'A1:B3', headerRow: true, style: { theme: name } }, 1, 1);
      assert.ok(style?.border || style?.fill || style?.color, name);
    }
  }
});

test('tabla dinámica: cabecera, subtítulos, detalle y total general', () => {
  const pivot = { tableRef: 'A6:C10', style: { theme: 'PivotStyleDark7' }, pivot: {
    headerRows: 1, labelColumns: 1, rowHeaders: true, columnHeaders: true, grandColumn: false, pages: [4],
    rows: [{ kind: 'heading', level: 1 }, { kind: 'item', level: 0 }, { kind: 'item', level: 0 }, { kind: 'grand', level: 0 }],
  } };
  const at = (row, col) => tableStyleForCell(pivot, row, col);
  assert.deepEqual([at(6, 1).fill, at(6, 1).color, at(6, 1).bold], ['#974706', '#FFFFFF', true]);
  assert.deepEqual([at(7, 2).fill, at(7, 2).bold], ['#FDE9D9', true]);
  assert.deepEqual([at(8, 2).fill, at(8, 2).bold], ['#FCD5B4', undefined]);
  assert.deepEqual([at(10, 3).fill, at(10, 3).color], ['#974706', '#FFFFFF']);
  assert.equal(at(4, 1).fill, '#974706');
  assert.equal(at(5, 1), undefined);
});

test('formato contable, redondeo decimal y errores en español', () => {
  assert.deepEqual(formatCellValue(1234.5, '_("$"* #,##0.00_)'), { text: ' $ 1.234,50 ', fill: { before: ' $', char: ' ', after: '1.234,50 ' } });
  assert.equal(formatCellValue(7.635, '0.00').text, '7,64');
  assert.equal(formatCellValue(-1.005, '0.00').text, '-1,01');
  assert.equal(formatCellValue('#REF!').text, '#¡REF!');
  assert.equal(formatCellValue('#N/A', '0.00').text, '#N/D');
});
