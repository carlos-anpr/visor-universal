import * as CFB from 'cfb';

export function binaryFixture({ encrypted = false, tableStream = '1Table' } = {}) {
  const section1 = 'Título café \x80\rCampo ';
  const section2 = 'mañana y 漢字\rNombre\x07Valor\x07\x07Niño\x07Año\x07\x07' +
    '\x13HYPERLINK "https://example.test/nota"\x14Vínculo visible\x15\rFin\x0bLínea\tTabulador\r';
  const word = Buffer.alloc(3072);
  word.writeUInt16LE(0xa5ec, 0);
  word.writeUInt16LE(0x00c1, 2);
  word.writeUInt16LE((tableStream === '1Table' ? 0x0200 : 0) | (encrypted ? 0x0100 : 0), 10);
  word.writeUInt16LE(14, 32);
  word.writeUInt16LE(22, 62);
  word.writeUInt32LE(word.length, 64);
  word.writeUInt32LE(section1.length + section2.length, 76);
  word.writeUInt16LE(93, 152);
  const pairs = 154;
  const table = Buffer.alloc(112);
  // Clx starts with a Prc, then contains two PCDs with different encodings and file offsets.
  const clx = 16;
  table[clx] = 1;
  table.writeUInt16LE(3, clx + 1);
  table.set([0x35, 0x08, 1], clx + 3);
  table[clx + 6] = 2;
  table.writeUInt32LE(28, clx + 7);
  const plc = clx + 11;
  table.writeUInt32LE(section1.length, plc + 4);
  table.writeUInt32LE(section1.length + section2.length, plc + 8);
  table.writeUInt32LE(0x40000000 | (1024 * 2), plc + 14);
  table.writeUInt32LE(1536, plc + 22);
  word.writeUInt32LE(clx, pairs + 33 * 8);
  word.writeUInt32LE(39, pairs + 33 * 8 + 4);
  word.write(section1, 1024, 'latin1');
  word.write(section2, 1536, 'utf16le');

  // PlcBtePapx points to a 512-byte FKP. The paragraph properties mark the
  // imported heading and distinguish cell ends from actual TTP row ends.
  const titleEnd = 1024 + section1.indexOf('\r') + 1;
  const tableStart = 1536 + 2 * section2.indexOf('Nombre');
  const marks = [...section2.matchAll(/\x07/g)].map(match => 1536 + 2 * (match.index + 1));
  const bounds = [1024, titleEnd, tableStart, ...marks, 1536 + 2 * section2.length];
  const papx = word.subarray(2048, 2560);
  const count = bounds.length - 1;
  papx[511] = count;
  bounds.forEach((value, i) => papx.writeUInt32LE(value, 4 * i));
  const addPapx = (index, address, sprms) => {
    papx[(count + 1) * 4 + 13 * index] = address / 2;
    const data = Buffer.from([0, 0, ...sprms]);
    const aligned = data.length + data.length % 2;
    papx[address] = 0;
    papx[address + 1] = aligned / 2;
    papx.set(data, address + 2);
  };
  addPapx(0, 300, [0x40, 0x26, 0]);
  for (let i = 0; i < marks.length; i++) {
    addPapx(i + 2, 312 + 18 * i, [0x16, 0x24, 1, 0x17, 0x24, (i + 1) % 3 === 0 ? 1 : 0]);
  }
  table.writeUInt32LE(bounds[0], 64);
  table.writeUInt32LE(bounds.at(-1), 68);
  table.writeUInt32LE(4, 72);
  word.writeUInt32LE(64, pairs + 13 * 8);
  word.writeUInt32LE(12, pairs + 13 * 8 + 4);

  const chpx = word.subarray(2560, 3072);
  chpx.writeUInt32LE(1024, 0);
  chpx.writeUInt32LE(titleEnd, 4);
  chpx[8] = 100;
  chpx[200] = 3;
  chpx.set([0x35, 0x08, 1], 201);
  chpx[511] = 1;
  table.writeUInt32LE(1024, 80);
  table.writeUInt32LE(titleEnd, 84);
  table.writeUInt32LE(5, 88);
  word.writeUInt32LE(80, pairs + 12 * 8);
  word.writeUInt32LE(12, pairs + 12 * 8 + 4);

  const cfb = CFB.utils.cfb_new();
  CFB.utils.cfb_add(cfb, 'WordDocument', word);
  CFB.utils.cfb_add(cfb, tableStream, table);
  return Buffer.from(CFB.write(cfb, { type: 'buffer', fileType: 'cfb' }));
}

export const rtf = Buffer.from(String.raw`{\rtf1\ansi\ansicpg1252\uc1
{\fonttbl{\f0 Arial;}}{\info{\title No mostrar}}{\*\other Secreto del grupo}\pard\qc\outlinelevel0\b P\'e1gina ni\'f1o \u8364?\b0\par
\pard {\b Negrita} y {\i cursiva}, {\ul subrayado\ulnone} y {\strike tachado}.\line Segunda l\'ednea\tab tabulaci\'f3n.\par
\trowd\cellx2000\cellx4000\intbl Ana\cell A\'f1o\cell\row
\trowd\cellx2000\cellx4000\intbl Su\'e1rez\cell \u20320?\u22909?\cell\row
\pard Final.\par}`, 'latin1');

export const html = Buffer.from(`<!DOCTYPE html><html><head><meta charset="windows-1252">
<script>window.legacyScriptRan=true</script></head><body><h1>Informe español</h1>
<p>País y <strong>negrita</strong> con <em>cursiva</em>.</p>
<p style="mso-outline-level:2;text-align:right">Título alternativo</p>
<table><tr><th>Concepto</th><th>Precio</th></tr><tr><td>Año</td><td>12</td></tr></table>
<ol><li>Primera</li><li>Segunda</li></ol><img src="/external-must-not-load" alt="Imagen"><iframe src="/external-must-not-load"></iframe>
</body></html>`, 'latin1');

export const wordml = Buffer.concat([Buffer.from([255, 254]), Buffer.from(`<?xml version="1.0" encoding="UTF-16"?>
<?mso-application progid="Word.Document"?>
<w:wordDocument xmlns:w="http://schemas.microsoft.com/office/word/2003/wordml"><w:body><w:sect>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Documento WordML — canción</w:t></w:r></w:p>
<w:p><w:r><w:rPr><w:b/><w:i/></w:rPr><w:t>Texto auténtico</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Celda antigua</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
</w:sect></w:body></w:wordDocument>`, 'utf16le')]);

export const mhtml = Buffer.from([
  'MIME-Version: 1.0',
  'Content-Type: multipart/related; boundary="Word.Test+1";',
  '  type="text/html"; start="<document@example.test>"',
  '', 'MIME document', '--Word.Test+1',
  'Content-Type: image/png', 'Content-Transfer-Encoding: base64', '', 'bm90IGxvYWRlZA==',
  '--Word.Test+1', 'Content-ID: <document@example.test>', 'Content-Type: text/html; charset=UTF-8',
  'Content-Transfer-Encoding: quoted-printable', '', '<html><body><h1>Correo =C3=A1gil</h1><p>Texto =',
  'agrupado.</p></body></html>', '--Word.Test+1--', '',
].join('\r\n'), 'ascii');
