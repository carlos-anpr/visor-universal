#!/usr/bin/env node
/**
 * Genera `muestra-word.docx`, un documento OOXML válido en español.
 *
 * No usa librerías externas: construye el paquete ZIP (método deflate) y los
 * XML de WordprocessingML a mano. Ejecutar con:
 *
 *   node generate-docx.mjs
 */

import { deflateRawSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outputPath = path.join(__dirname, 'muestra-word.docx');

const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
const NS_CP = 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties';
const NS_DC = 'http://purl.org/dc/elements/1.1/';
const NS_DCTERMS = 'http://purl.org/dc/terms/';
const NS_DCMITYPE = 'http://purl.org/dc/dcmitype/';
const NS_XSI = 'http://www.w3.org/2001/XMLSchema-instance';
const NS_EP = 'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties';
const NS_VT = 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes';

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/* ------------------------------------------------------------------ */
/* Helpers de WordprocessingML                                         */
/* ------------------------------------------------------------------ */

function run(text, options = {}) {
  const rPr = [];
  if (options.font) {
    const font = esc(options.font);
    rPr.push(`<w:rFonts w:ascii="${font}" w:hAnsi="${font}"/>`);
  }
  if (options.bold) {
    rPr.push('<w:b/>');
  }
  if (options.italic) {
    rPr.push('<w:i/>');
  }
  if (options.color) {
    rPr.push(`<w:color w:val="${esc(options.color)}"/>`);
  }
  if (options.size) {
    rPr.push(`<w:sz w:val="${options.size}"/><w:szCs w:val="${options.size}"/>`);
  }
  if (options.underline) {
    rPr.push('<w:u w:val="single"/>');
  }

  const properties = rPr.length ? `<w:rPr>${rPr.join('')}</w:rPr>` : '';
  return `<w:r>${properties}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function runs(items) {
  return items.map((item) => run(item.text, item)).join('');
}

function field(instr, placeholder) {
  return (
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve"> ${esc(instr)} </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    `<w:r><w:t>${esc(placeholder)}</w:t></w:r>` +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
  );
}

function paragraph(content = '', options = {}) {
  const pPr = [];

  if (options.style) {
    pPr.push(`<w:pStyle w:val="${esc(options.style)}"/>`);
  }
  if (options.keepNext) {
    pPr.push('<w:keepNext/>');
  }
  if (options.keepLines) {
    pPr.push('<w:keepLines/>');
  }
  if (options.pageBreakBefore) {
    pPr.push('<w:pageBreakBefore/>');
  }
  if (options.numId !== undefined) {
    pPr.push(
      `<w:numPr><w:ilvl w:val="${options.ilvl ?? 0}"/><w:numId w:val="${options.numId}"/></w:numPr>`
    );
  }

  const borders = [];
  if (options.borderTop) {
    borders.push(
      `<w:top w:val="single" w:sz="6" w:space="2" w:color="${esc(options.borderTop)}"/>`
    );
  }
  if (options.borderBottom) {
    borders.push(
      `<w:bottom w:val="single" w:sz="8" w:space="2" w:color="${esc(options.borderBottom)}"/>`
    );
  }
  if (borders.length) {
    pPr.push(`<w:pBdr>${borders.join('')}</w:pBdr>`);
  }

  if (options.tabs) {
    pPr.push(options.tabs);
  }

  const spacing = [];
  if (options.before !== undefined) {
    spacing.push(`w:before="${options.before}"`);
  }
  if (options.after !== undefined) {
    spacing.push(`w:after="${options.after}"`);
  }
  if (options.line !== undefined) {
    spacing.push(`w:line="${options.line}"`, 'w:lineRule="auto"');
  }
  if (spacing.length) {
    pPr.push(`<w:spacing ${spacing.join(' ')}/>`);
  }

  if (options.indent) {
    pPr.push(`<w:ind ${options.indent}/>`);
  }
  if (options.align) {
    pPr.push(`<w:jc w:val="${esc(options.align)}"/>`);
  }

  const properties = pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';
  return `<w:p>${properties}${content}</w:p>`;
}

function heading(text, level) {
  return paragraph(run(text), {
    style: `Heading${level}`,
    keepNext: true,
    keepLines: true
  });
}

function bullet(content) {
  return paragraph(content, {
    style: 'ListParagraph',
    numId: 1,
    ilvl: 0,
    before: 0,
    after: 80,
    indent: 'w:left="720" w:hanging="360"'
  });
}

function tableCell(content, options = {}) {
  const width = options.width ?? 3000;
  const tcPr = [`<w:tcW w:w="${width}" w:type="dxa"/>`];
  if (options.fill) {
    tcPr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${esc(options.fill)}"/>`);
  }
  tcPr.push('<w:vAlign w:val="center"/>');

  return `<w:tc><w:tcPr>${tcPr.join('')}</w:tcPr>${paragraph(content, {
    before: 40,
    after: 40
  })}</w:tc>`;
}

function tableRow(cells, options = {}) {
  const trPr = options.header ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
  return `<w:tr>${trPr}${cells.join('')}</w:tr>`;
}

function table(rows) {
  return `<w:tbl>
    <w:tblPr>
      <w:tblStyle w:val="TableGrid"/>
      <w:tblW w:w="0" w:type="auto"/>
      <w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/>
    </w:tblPr>
    <w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>
    ${rows.join('\n    ')}
  </w:tbl>`;
}

/* ------------------------------------------------------------------ */
/* package parts                                                       */
/* ------------------------------------------------------------------ */

const contentTypes = `${XML_DECL}
<Types xmlns="${NS_CT}">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
  <Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

const rootRelationships = `${XML_DECL}
<Relationships xmlns="${NS_PKG_REL}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

const documentRelationships = `${XML_DECL}
<Relationships xmlns="${NS_PKG_REL}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
  <Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
</Relationships>`;

const styles = `${XML_DECL}
<w:styles xmlns:w="${NS_W}">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
        <w:lang w:val="es-ES" w:eastAsia="es-ES"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="120" w:line="276" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>

  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:spacing w:before="240" w:after="80"/>
      <w:jc w:val="center"/>
    </w:pPr>
    <w:rPr>
      <w:rFonts w:ascii="Calibri Light" w:hAnsi="Calibri Light"/>
      <w:b/>
      <w:color w:val="0067C0"/>
      <w:sz w:val="56"/>
      <w:szCs w:val="56"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:keepLines/>
      <w:pBdr>
        <w:bottom w:val="single" w:sz="6" w:space="4" w:color="D6E4F0"/>
      </w:pBdr>
      <w:spacing w:before="400" w:after="160"/>
      <w:outlineLvl w:val="0"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:color w:val="0067C0"/>
      <w:sz w:val="36"/>
      <w:szCs w:val="36"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:keepLines/>
      <w:spacing w:before="320" w:after="120"/>
      <w:outlineLvl w:val="1"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:color w:val="1F4E79"/>
      <w:sz w:val="30"/>
      <w:szCs w:val="30"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:keepNext/>
      <w:keepLines/>
      <w:spacing w:before="260" w:after="100"/>
      <w:outlineLvl w:val="2"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:color w:val="2E74B5"/>
      <w:sz w:val="26"/>
      <w:szCs w:val="26"/>
    </w:rPr>
  </w:style>

  <w:style w:type="paragraph" w:styleId="ListParagraph">
    <w:name w:val="List Paragraph"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:spacing w:after="80"/>
      <w:ind w:left="720" w:hanging="360"/>
    </w:pPr>
  </w:style>

  <w:style w:type="table" w:styleId="TableGrid">
    <w:name w:val="Table Grid"/>
    <w:qFormat/>
    <w:tblPr>
      <w:tblBorders>
        <w:top w:val="single" w:sz="4" w:space="0" w:color="A9C4E4"/>
        <w:left w:val="single" w:sz="4" w:space="0" w:color="A9C4E4"/>
        <w:bottom w:val="single" w:sz="4" w:space="0" w:color="A9C4E4"/>
        <w:right w:val="single" w:sz="4" w:space="0" w:color="A9C4E4"/>
        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="A9C4E4"/>
        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="A9C4E4"/>
      </w:tblBorders>
      <w:tblCellMar>
        <w:top w:w="80" w:type="dxa"/>
        <w:left w:w="120" w:type="dxa"/>
        <w:bottom w:w="80" w:type="dxa"/>
        <w:right w:w="120" w:type="dxa"/>
      </w:tblCellMar>
    </w:tblPr>
  </w:style>
</w:styles>`;

const settings = `${XML_DECL}
<w:settings xmlns:w="${NS_W}">
  <w:zoom w:percent="100"/>
  <w:defaultTabStop w:val="708"/>
  <w:characterSpacingControl w:val="doNotCompress"/>
  <w:compat>
    <w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>
  </w:compat>
</w:settings>`;

const numbering = `${XML_DECL}
<w:numbering xmlns:w="${NS_W}">
  <w:abstractNum w:abstractNumId="1">
    <w:multiLevelType w:val="hybridMultilevel"/>
    <w:lvl w:ilvl="0">
      <w:start w:val="1"/>
      <w:numFmt w:val="bullet"/>
      <w:lvlText w:val="•"/>
      <w:lvlJc w:val="left"/>
      <w:pPr>
        <w:ind w:left="720" w:hanging="360"/>
      </w:pPr>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>
        <w:color w:val="0067C0"/>
      </w:rPr>
    </w:lvl>
  </w:abstractNum>
  <w:num w:numId="1">
    <w:abstractNumId w:val="1"/>
  </w:num>
</w:numbering>`;

const header = `${XML_DECL}
<w:hdr xmlns:w="${NS_W}" xmlns:r="${NS_R}">
  ${paragraph(
    run('Visor Universal', { bold: true, color: '0067C0' }) +
      '<w:r><w:tab/></w:r>' +
      run('Documento de demostración Word', { color: '6B6B74' }),
    {
      tabs: '<w:tabs><w:tab w:val="right" w:pos="9026"/></w:tabs>',
      after: 0
    }
  )}
  ${paragraph('', { borderBottom: '0067C0', after: 0 })}
</w:hdr>`;

const footer = `${XML_DECL}
<w:ftr xmlns:w="${NS_W}" xmlns:r="${NS_R}">
  ${paragraph(
    run('Visor Universal · Página ', { color: '6B6B74' }) +
      field('PAGE', '1') +
      run(' de ', { color: '6B6B74' }) +
      field('NUMPAGES', '1'),
    { align: 'center', before: 80, after: 0, borderTop: 'D6E4F0' }
  )}
</w:ftr>`;

const coreProperties = `${XML_DECL}
<cp:coreProperties xmlns:cp="${NS_CP}" xmlns:dc="${NS_DC}" xmlns:dcterms="${NS_DCTERMS}" xmlns:dcmitype="${NS_DCMITYPE}" xmlns:xsi="${NS_XSI}">
  <dc:title>Visor Universal — Documento de demostración Word</dc:title>
  <dc:subject>Prueba de compatibilidad .docx</dc:subject>
  <dc:creator>Visor Universal</dc:creator>
  <cp:lastModifiedBy>Visor Universal</cp:lastModifiedBy>
  <dc:description>Documento en español con cabecera, pie de página, estilos Title, Heading1, Heading2 y Heading3, formato enriquecido, lista con viñetas y tabla 4x3.</dc:description>
  <dcterms:created xsi:type="dcterms:W3CDTF">2026-12-04T12:00:00Z</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-04T12:00:00Z</dcterms:modified>
</cp:coreProperties>`;

const appProperties = `${XML_DECL}
<Properties xmlns="${NS_EP}" xmlns:vt="${NS_VT}">
  <Application>Visor Universal</Application>
  <DocSecurity>0</DocSecurity>
  <ScaleCrop>false</ScaleCrop>
  <Company>Visor Universal</Company>
  <AppVersion>1.0</AppVersion>
</Properties>`;

/* ------------------------------------------------------------------ */
/* Documento                                                           */
/* ------------------------------------------------------------------ */

const tableRows = [
  tableRow(
    [
      tableCell(run('Componente de Visor Universal', { bold: true, color: 'FFFFFF' }), {
        fill: '0067C0'
      }),
      tableCell(run('Formato', { bold: true, color: 'FFFFFF' }), { fill: '0067C0' }),
      tableCell(run('Estado', { bold: true, color: 'FFFFFF' }), { fill: '0067C0' })
    ],
    { header: true }
  ),
  tableRow([
    tableCell(run('Visor Universal — PDF')),
    tableCell(run('.pdf')),
    tableCell(run('Compatible', { bold: true, color: '0F7B0F' }))
  ]),
  tableRow([
    tableCell(run('Visor Universal — Markdown')),
    tableCell(run('.md')),
    tableCell(run('Compatible', { bold: true, color: '0F7B0F' }))
  ]),
  tableRow([
    tableCell(run('Visor Universal — Word')),
    tableCell(run('.docx')),
    tableCell(run('Compatible', { bold: true, color: '0F7B0F' }))
  ])
];

const body = [
  paragraph(run('Visor Universal'), { style: 'Title', after: 80 }),
  paragraph(run('Documento de demostración en español', {
    italic: true,
    color: '6B6B74',
    size: 26
  }), { align: 'center', after: 360 }),

  paragraph(
    'Este documento .docx se ha generado automáticamente con un script reproducible. ' +
      'Su objetivo es validar la lectura de WordprocessingML, los estilos de párrafo, ' +
      'las listas con viñetas, las tablas con cabecera sombreada y el texto en español ' +
      'con tildes, diéresis y signos de apertura.',
    { after: 220 }
  ),
  paragraph(
    'El texto «Visor Universal» aparece repetido de forma intencionada en el título, ' +
      'el cuerpo, la cabecera, el pie de página y varias celdas de la tabla para probar ' +
      'la búsqueda global del visor.',
    { after: 220 }
  ),

  heading('1. Introducción', 1),
  paragraph(
    'Visor Universal es una aplicación de escritorio que abre documentos mediante ' +
      'plugins instalables en caliente. Cada plugin declara las extensiones que puede ' +
      'gestionar y aporta su propia interfaz de lectura o edición.',
    { after: 160 }
  ),

  heading('1.1. Párrafos con formato enriquecido', 2),
  paragraph(
    runs([
      { text: 'Este párrafo combina ' },
      { text: 'negrita', bold: true },
      { text: ', ' },
      { text: 'cursiva', italic: true },
      { text: ', ' },
      { text: 'subrayado', underline: true },
      { text: ' y ' },
      { text: 'texto en color azul', color: '0067C0', bold: true },
      { text: '. También incluye acentos españoles: áéíóú ÁÉÍÓÚ ñÑ üÜ ¿¡ y comillas «españolas».' }
    ]),
    { after: 160 }
  ),
  paragraph(
    runs([
      { text: 'Los colores institucionales son ' },
      { text: 'azul Visor', color: '0067C0', bold: true },
      { text: ', ' },
      { text: 'verde de éxito', color: '0F7B0F', bold: true },
      { text: ' y ' },
      { text: 'rojo de aviso', color: 'C42B1C', bold: true },
      { text: '. Palabras de prueba: España, pingüino, corazón, acción, señor, cigüeña.' }
    ]),
    { after: 160 }
  ),

  heading('1.1.1. Combinación de estilos', 3),
  paragraph(
    runs([
      { text: 'Combinación total: ' },
      {
        text: 'negrita, cursiva, subrayado y color',
        bold: true,
        italic: true,
        underline: true,
        color: '7A3EA8'
      },
      { text: ' en una misma secuencia de ejecuciones (runs) de WordprocessingML.' }
    ]),
    { after: 220 }
  ),

  heading('2. Lista con viñetas', 1),
  paragraph(
    'La siguiente lista utiliza una numeración de tipo bullet definida en numbering.xml:',
    { after: 120 }
  ),
  bullet(
    runs([
      { text: 'Documento Word con ' },
      { text: 'cabecera', bold: true },
      { text: ' y ' },
      { text: 'pie de página', bold: true },
      { text: '.' }
    ])
  ),
  bullet(
    runs([
      { text: 'Estilos ' },
      { text: 'Title', bold: true },
      { text: ', ' },
      { text: 'Heading1', bold: true },
      { text: ', ' },
      { text: 'Heading2', bold: true },
      { text: ' y ' },
      { text: 'Heading3', bold: true },
      { text: '.' }
    ])
  ),
  bullet(
    'Texto con negrita, cursiva, subrayado, color y acentos: áéíóúñü¿¡.'
  ),
  bullet(
    'Tabla de 4 filas por 3 columnas con la fila de encabezado sombreada.'
  ),
  bullet(
    runs([
      { text: 'Texto buscable repetido: ' },
      { text: 'Visor Universal', bold: true, color: '0067C0' },
      { text: '.' }
    ])
  ),

  heading('2.1. Lista con formato dentro de los elementos', 2),
  bullet(
    runs([
      { text: 'Elemento con ' },
      { text: 'cursiva', italic: true },
      { text: ' y ' },
      { text: 'subrayado', underline: true },
      { text: '.' }
    ])
  ),
  bullet(
    runs([
      { text: 'Elemento con ' },
      { text: 'color verde', color: '0F7B0F', bold: true },
      { text: ' y texto normal.' }
    ])
  ),

  heading('3. Tabla de ejemplo', 1),
  paragraph(
    'La tabla siguiente tiene exactamente cuatro filas y tres columnas. La primera fila ' +
      'es la cabecera y está sombreada en azul. El texto «Visor Universal» se repite en ' +
      'la cabecera y en las tres filas de datos.',
    { after: 200 }
  ),
  table(tableRows),
  paragraph(
    'Busca «Visor Universal» con Ctrl+F: debe aparecer en el título, en el cuerpo, en la ' +
      'cabecera, en el pie de página y en varias celdas de esta tabla.',
    { before: 200, after: 220 }
  ),

  heading('3.1. Cabecera y contenido', 2),
  paragraph(
    'La cabecera incluye el nombre del producto alineado a la izquierda y el tipo de ' +
      'documento alineado a la derecha. El pie muestra «Visor Universal · Página X de Y» ' +
      'con campos PAGE y NUMPAGES actualizables por Word.'
  ),

  heading('4. Cierre', 1),
  paragraph(
    'Si este texto se muestra con los estilos correctos, la cabecera y el pie son ' +
      'visibles y la tabla conserva su sombreado, el documento se puede considerar una ' +
      'muestra válida de WordprocessingML generada sin dependencias externas.'
  ),
  paragraph(
    runs([
      { text: 'Firma del documento: ' },
      { text: 'Visor Universal', bold: true, color: '0067C0' },
      { text: ' · Generado el 4 de diciembre de 2026.' }
    ]),
    { after: 0 }
  )
].join('\n');

const documentXml = `${XML_DECL}
<w:document xmlns:w="${NS_W}" xmlns:r="${NS_R}">
  <w:body>
    ${body}
    <w:sectPr>
      <w:headerReference w:type="default" r:id="rId4"/>
      <w:footerReference w:type="default" r:id="rId5"/>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>
      <w:cols w:space="708"/>
      <w:docGrid w:linePitch="360"/>
    </w:sectPr>
  </w:body>
</w:document>`;

/* ------------------------------------------------------------------ */
/* Escritor ZIP mínimo (deflate + CRC-32)                              */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Fecha DOS fija para que el archivo sea reproducible: 4 de diciembre de 2026, 12:00.
const DOS_TIME = (12 << 11) | (0 << 5) | 0;
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 4;

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const compressed = deflateRawSync(raw, { level: 9 });
    const checksum = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBytes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8); // UTF-8
    central.writeUInt16LE(8, 10); // deflate
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBytes);

    offset += local.length + nameBytes.length + compressed.length;
  }

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const centralOffset = offset;

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(centralOffset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, end]);
}

/* ------------------------------------------------------------------ */
/* Validación y escritura                                              */
/* ------------------------------------------------------------------ */

function assertBalancedXml(xml, label) {
  if (!xml.startsWith('<?xml ')) {
    throw new Error(`${label}: falta la declaración XML`);
  }

  const stack = [];
  const tagPattern = /<(\/?)([A-Za-z_][\w:.-]*)(?:\s[^<>]*?)?(\/?)>/g;
  let match;
  while ((match = tagPattern.exec(xml)) !== null) {
    const [, closing, name, selfClosing] = match;
    if (selfClosing) {
      continue;
    }
    if (closing) {
      const expected = stack.pop();
      if (expected !== name) {
        throw new Error(
          `${label}: cierre inesperado </${name}>; se esperaba </${expected ?? 'nada'}>`
        );
      }
    } else {
      stack.push(name);
    }
  }

  if (stack.length) {
    throw new Error(`${label}: etiquetas sin cerrar: ${stack.join(', ')}`);
  }
}

const files = {
  '[Content_Types].xml': contentTypes,
  '_rels/.rels': rootRelationships,
  'word/document.xml': documentXml,
  'word/_rels/document.xml.rels': documentRelationships,
  'word/styles.xml': styles,
  'word/settings.xml': settings,
  'word/numbering.xml': numbering,
  'word/header1.xml': header,
  'word/footer1.xml': footer,
  'docProps/core.xml': coreProperties,
  'docProps/app.xml': appProperties
};

for (const [name, xml] of Object.entries(files)) {
  assertBalancedXml(xml, name);
}

const repeated = (documentXml.match(/Visor Universal/g) || []).length;
const tableRowCount = (documentXml.match(/<w:tr>/g) || []).length;
const tableCellCount = (documentXml.match(/<w:tc>/g) || []).length;
const headerShading = (documentXml.match(/w:fill="0067C0"/g) || []).length;

const checks = [
  [tableRowCount === 4, `la tabla debe tener 4 filas (encontradas ${tableRowCount})`],
  [tableCellCount === 12, `la tabla debe tener 12 celdas (encontradas ${tableCellCount})`],
  [headerShading >= 3, 'la cabecera de la tabla debe estar sombreada'],
  [repeated >= 5, `«Visor Universal» debe repetirse (encontrado ${repeated} veces)`],
  [documentXml.includes('w:val="Title"'), 'falta el estilo Title'],
  [documentXml.includes('w:val="Heading1"'), 'falta el estilo Heading1'],
  [documentXml.includes('w:val="Heading2"'), 'falta el estilo Heading2'],
  [documentXml.includes('w:val="Heading3"'), 'falta el estilo Heading3'],
  [documentXml.includes('<w:headerReference'), 'falta la referencia a la cabecera'],
  [documentXml.includes('<w:footerReference'), 'falta la referencia al pie'],
  [documentXml.includes('<w:b/>'), 'falta texto en negrita'],
  [documentXml.includes('<w:i/>'), 'falta texto en cursiva'],
  [documentXml.includes('<w:u w:val="single"/>'), 'falta texto subrayado'],
  [documentXml.includes('<w:color w:val="0067C0"/>'), 'falta texto con color'],
  [documentXml.includes('áéíóú'), 'faltan acentos españoles'],
  [documentXml.includes('¿¡'), 'faltan signos de apertura españoles'],
  [(documentXml.match(/<w:numPr>/g) || []).length >= 5, 'faltan elementos de lista con viñetas']
];

for (const [ok, message] of checks) {
  if (!ok) {
    throw new Error(`Validación fallida: ${message}`);
  }
}

const zip = createZip(
  Object.entries(files).map(([name, content]) => ({ name, data: content }))
);
writeFileSync(outputPath, zip);

console.log(`DOCX generado: ${outputPath}`);
console.log(`Tamaño: ${zip.length} bytes · Entradas: ${Object.keys(files).length}`);
console.log(
  `Validación interna: ${tableRowCount} filas, ${tableCellCount} celdas, ` +
    `cabecera sombreada, estilos Title/Heading1/Heading2/Heading3, ` +
    `${repeated} apariciones de «Visor Universal».`
);
