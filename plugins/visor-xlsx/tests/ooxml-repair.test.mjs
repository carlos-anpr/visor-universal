import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import { CFB } from 'xlsx';
import { prefixDrawingXml } from '../src/ooxml-repair.ts';
import { Spreadsheet } from '../src/workbook.ts';

const PNG = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

/** Libro con una imagen cuyo dibujo usa el espacio de nombres predeterminado (sin `xdr:`). */
async function unprefixedDrawingBook() {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('2026');
  sheet.getCell('A1').value = 'Desglose';
  const id = book.addImage({ buffer: PNG, extension: 'png' });
  sheet.addImage(id, { tl: { col: 5, row: 3 }, ext: { width: 100, height: 40 } });
  const zip = CFB.read(new Uint8Array(await book.xlsx.writeBuffer()), { type: 'array' });
  const index = zip.FullPaths.findIndex(p => /\/xl\/drawings\/[^/]+\.xml$/.test(p));
  const entry = zip.FileIndex[index];
  const xml = new TextDecoder().decode(entry.content);
  const unprefixed = xml.replace(/<(\/?)xdr:/g, '<$1').replace('xmlns:xdr=', 'xmlns=');
  assert.notEqual(unprefixed, xml);
  entry.content = new TextEncoder().encode(unprefixed);
  entry.size = entry.content.length;
  return new Uint8Array(CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }));
}

test('abre libros con dibujos sin prefijo xdr: (exceljs fallaba con «anchors»)', async () => {
  const bytes = await unprefixedDrawingBook();
  await assert.rejects(new ExcelJS.Workbook().xlsx.load(bytes), /anchors/);
  const model = await Spreadsheet.open(bytes, 'xlsx');
  const sheet = model.book.worksheets[0];
  assert.equal(sheet.getCell('A1').value, 'Desglose');
  assert.equal(sheet.getImages().length, 1);
});

test('prefixDrawingXml solo reescribe dibujos con el espacio de nombres predeterminado', () => {
  const ns = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
  const fixed = prefixDrawingXml(`<?xml version="1.0"?><wsDr xmlns="${ns}"><pic><a:blip xmlns:a="x" r:embed="rId1"/></pic></wsDr>`);
  assert.equal(fixed, `<?xml version="1.0"?><xdr:wsDr xmlns:xdr="${ns}"><xdr:pic><a:blip xmlns:a="x" r:embed="rId1"/></xdr:pic></xdr:wsDr>`);
  assert.equal(prefixDrawingXml(`<xdr:wsDr xmlns:xdr="${ns}"/>`), undefined);
  assert.equal(prefixDrawingXml(`<wsDr xmlns="${ns}"><x xmlns="otro"/></wsDr>`), undefined);
});
