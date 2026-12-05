#!/usr/bin/env node
/**
 * Genera `muestra-presentacion.pptx`, una presentación OOXML válida en español.
 *
 * No usa librerías externas: construye el paquete ZIP (método deflate), los XML
 * de PresentationML y un PNG real codificado a mano. Ejecutar con:
 *
 *   node generate-pptx.mjs
 *
 * Contenido:
 *   1. Portada con fondo degradado azul, título y subtítulo.
 *   2. Agenda con lista de viñetas y acentos españoles.
 *   3. Comparativa en dos columnas con tarjetas redondeadas.
 *   4. Tabla 4×3 con cabecera coloreada.
 *   5. Imagen PNG embebida generada programáticamente + texto explicativo.
 *   6. Cierre con resumen.
 *   Notas del orador en las diapositivas 1, 3, 5 y 6.
 */

import { deflateRawSync, deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outputPath = path.join(__dirname, 'muestra-presentacion.pptx');

const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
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
const EMU_PER_INCH = 914400;
const SLIDE_W = 12192000; // 13,333 in — 16:9
const SLIDE_H = 6858000; // 7,5 in — 16:9

const RT_BASE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RT = {
  officeDocument: `${RT_BASE}/officeDocument`,
  core: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  app: `${RT_BASE}/extended-properties`,
  slideMaster: `${RT_BASE}/slideMaster`,
  slideLayout: `${RT_BASE}/slideLayout`,
  slide: `${RT_BASE}/slide`,
  notesMaster: `${RT_BASE}/notesMaster`,
  notesSlide: `${RT_BASE}/notesSlide`,
  theme: `${RT_BASE}/theme`,
  image: `${RT_BASE}/image`,
  presProps: `${RT_BASE}/presProps`,
  viewProps: `${RT_BASE}/viewProps`,
  tableStyles: `${RT_BASE}/tableStyles`
};

const GROUP_TREE = `
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>`;

const CLR_MAP =
  '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" ' +
  'accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" ' +
  'accent6="accent6" hlink="hlink" folHlink="folHlink"/>';

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/* ------------------------------------------------------------------ */
/* Helpers de DrawingML                                                */
/* ------------------------------------------------------------------ */

function emu(inches) {
  return Math.round(inches * EMU_PER_INCH);
}

function solid(color, alpha) {
  if (!color) {
    return '<a:noFill/>';
  }
  const transparency = alpha ? `<a:alpha val="${Math.round(alpha * 1000)}"/>` : '';
  return `<a:solidFill><a:srgbClr val="${color}">${transparency}</a:srgbClr></a:solidFill>`;
}

function outline(color, widthPt = 1, alpha) {
  if (!color) {
    return '<a:ln><a:noFill/></a:ln>';
  }
  const transparency = alpha ? `<a:alpha val="${Math.round(alpha * 1000)}"/>` : '';
  return (
    `<a:ln w="${Math.round(widthPt * 12700)}" cap="rnd">` +
    `<a:solidFill><a:srgbClr val="${color}">${transparency}</a:srgbClr></a:solidFill>` +
    '<a:prstDash val="solid"/></a:ln>'
  );
}

function shadow(color = '0B1B4B', alpha = 16, blurPt = 22, distPt = 5) {
  return (
    '<a:effectLst><a:outerShdw ' +
    `blurRad="${Math.round(blurPt * 12700)}" dist="${Math.round(distPt * 12700)}" ` +
    'dir="5400000" algn="ctr" rotWithShape="0">' +
    `<a:srgbClr val="${color}"><a:alpha val="${Math.round(alpha * 1000)}"/></a:srgbClr>` +
    '</a:outerShdw></a:effectLst>'
  );
}

function xfrm(o) {
  const rot = o.rot ? ` rot="${o.rot}"` : '';
  return (
    `<a:xfrm${rot}>` +
    `<a:off x="${emu(o.x || 0)}" y="${emu(o.y || 0)}"/>` +
    `<a:ext cx="${emu(o.w || 0)}" cy="${emu(o.h || 0)}"/>` +
    '</a:xfrm>'
  );
}

function geom(o) {
  const preset = o.geom || 'rect';
  const adjust =
    o.adj !== undefined
      ? `<a:avLst><a:gd name="adj" fmla="val ${o.adj}"/></a:avLst>`
      : '<a:avLst/>';
  return `<a:prstGeom prst="${preset}">${adjust}</a:prstGeom>`;
}

function runXml(text, o = {}) {
  const attrs = ['lang="es-ES"'];
  if (o.size) attrs.push(`sz="${o.size}"`);
  if (o.bold) attrs.push('b="1"');
  if (o.italic) attrs.push('i="1"');
  if (o.spc) attrs.push(`spc="${o.spc}"`);
  attrs.push('dirty="0"');

  const fill = o.color ? solid(o.color, o.colorAlpha) : '';
  const font = o.font || 'Segoe UI';
  const fonts =
    `<a:latin typeface="${esc(font)}"/>` +
    `<a:ea typeface="${esc(font)}"/>` +
    `<a:cs typeface="${esc(font)}"/>`;

  return (
    `<a:r><a:rPr ${attrs.join(' ')}>${fill}${fonts}</a:rPr>` +
    `<a:t>${esc(text)}</a:t></a:r>`
  );
}

/**
 * Construye un párrafo. `content` puede ser una cadena o una lista de runs
 * ({ text, size, bold, color... }) para mezclar estilos en la misma línea.
 */
function para(content, o = {}) {
  const runs = Array.isArray(content) ? content : [{ text: content }];
  const pAttrs = [];
  if (o.align) pAttrs.push(`algn="${o.align}"`);
  if (o.marL !== undefined) pAttrs.push(`marL="${o.marL}"`);
  if (o.indent !== undefined) pAttrs.push(`indent="${o.indent}"`);

  let children = '';
  if (o.lineSpacing) children += `<a:lnSpc><a:spcPct val="${o.lineSpacing}"/></a:lnSpc>`;
  if (o.spaceBefore) {
    children += `<a:spcBef><a:spcPts val="${o.spaceBefore}"/></a:spcBef>`;
  }
  if (o.spaceAfter) {
    children += `<a:spcAft><a:spcPts val="${o.spaceAfter}"/></a:spcAft>`;
  }
  if (o.bullet) {
    if (o.bulletColor) {
      children += `<a:buClr><a:srgbClr val="${o.bulletColor}"/></a:buClr>`;
    }
    children +=
      '<a:buSzPct val="100000"/>' +
      '<a:buFont typeface="Arial"/>' +
      `<a:buChar char="${esc(o.bullet)}"/>`;
  } else {
    children += '<a:buNone/>';
  }

  const pPr = `<a:pPr ${pAttrs.join(' ')}>${children}</a:pPr>`;
  const runsXml = runs.map((item) => runXml(item.text, { ...o, ...item })).join('');
  return `<a:p>${pPr}${runsXml || '<a:endParaRPr lang="es-ES" dirty="0"/>'}</a:p>`;
}

function textBox(o) {
  const anchor = o.anchor || 't';
  const inset = o.inset !== undefined ? emu(o.inset) : 0;
  const bodyPr =
    `<a:bodyPr wrap="square" lIns="${inset}" tIns="${inset}" ` +
    `rIns="${inset}" bIns="${inset}" anchor="${anchor}"><a:noAutofit/></a:bodyPr>`;
  const cNvSpPr =
    o.textBox === false ? '<p:cNvSpPr/>' : '<p:cNvSpPr txBox="1"/>';
  const effect = o.shadow ? shadow(o.shadow.color, o.shadow.alpha) : '';

  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${o.id}" name="${esc(o.name || `Texto ${o.id}`)}"/>
    ${cNvSpPr}
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    ${xfrm(o)}
    ${geom(o)}
    ${solid(o.fill, o.fillAlpha)}
    ${outline(o.line, o.lineWidth, o.lineAlpha)}
    ${effect}
  </p:spPr>
  <p:txBody>
    ${bodyPr}
    <a:lstStyle/>
    ${(o.paragraphs || [para(' ')])
      .join('')}
  </p:txBody>
</p:sp>`;
}

/** Forma decorativa sin texto (rectángulo, elipse, etc.). */
function deco(o) {
  return `<p:sp>
  <p:nvSpPr>
    <p:cNvPr id="${o.id}" name="${esc(o.name || `Forma ${o.id}`)}"/>
    <p:cNvSpPr/>
    <p:nvPr/>
  </p:nvSpPr>
  <p:spPr>
    ${xfrm(o)}
    ${geom(o)}
    ${solid(o.fill, o.fillAlpha)}
    ${outline(o.line, o.lineWidth, o.lineAlpha)}
    ${o.shadow ? shadow(o.shadow.color, o.shadow.alpha) : ''}
  </p:spPr>
</p:sp>`;
}

function picture(o) {
  return `<p:pic>
  <p:nvPicPr>
    <p:cNvPr id="${o.id}" name="${esc(o.name || 'Imagen')}" descr="${esc(o.descr || '')}"/>
    <p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>
    <p:nvPr/>
  </p:nvPicPr>
  <p:blipFill>
    <a:blip r:embed="${o.rid}"/>
    <a:stretch><a:fillRect/></a:stretch>
  </p:blipFill>
  <p:spPr>
    ${xfrm(o)}
    ${geom(o)}
    ${outline(o.line, o.lineWidth, o.lineAlpha)}
    ${o.shadow ? shadow(o.shadow.color, o.shadow.alpha, 26, 7) : ''}
  </p:spPr>
</p:pic>`;
}

function gradientBg(colors, angle = 2700000) {
  const stops = colors
    .map((color, index) => {
      const pos = Math.round((index / (colors.length - 1)) * 100000);
      return `<a:gs pos="${pos}"><a:srgbClr val="${color}"/></a:gs>`;
    })
    .join('');
  return `<p:bg>
    <p:bgPr>
      <a:gradFill rotWithShape="1">
        <a:gsLst>${stops}</a:gsLst>
        <a:lin ang="${angle}" scaled="1"/>
      </a:gradFill>
      <a:effectLst/>
    </p:bgPr>
  </p:bg>`;
}

function table(o) {
  const totalWidth = o.colWidths.reduce((sum, width) => sum + width, 0);
  const totalHeight = o.rowHeights.reduce((sum, height) => sum + height, 0);

  const border = (side) =>
    `<a:ln${side} w="9525" cap="flat" cmpd="sng" algn="ctr">` +
    '<a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill>' +
    '<a:prstDash val="solid"/></a:ln' +
    side + '>';

  const cellXml = (cell) => `<a:tc>
      <a:txBody>
        <a:bodyPr/>
        <a:lstStyle/>
        ${para(cell.text, {
          size: cell.size || 1250,
          bold: cell.bold,
          color: cell.color || '334155',
          align: cell.align || 'l'
        })}
      </a:txBody>
      <a:tcPr marL="91440" marR="91440" marT="45720" marB="45720" anchor="ctr">
        ${border('L')}${border('R')}${border('T')}${border('B')}
        ${solid(cell.fill)}
      </a:tcPr>
    </a:tc>`;

  const rowsXml = o.rows
    .map(
      (row, rowIndex) =>
        `<a:tr h="${emu(o.rowHeights[rowIndex])}">` +
        row.map(cellXml).join('') +
        '</a:tr>'
    )
    .join('');

  return `<p:graphicFrame>
  <p:nvGraphicFramePr>
    <p:cNvPr id="${o.id}" name="${esc(o.name || 'Tabla')}"/>
    <p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>
    <p:nvPr/>
  </p:nvGraphicFramePr>
  <p:xfrm>
    <a:off x="${emu(o.x)}" y="${emu(o.y)}"/>
    <a:ext cx="${emu(totalWidth)}" cy="${emu(totalHeight)}"/>
  </p:xfrm>
  <a:graphic>
    <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
      <a:tbl>
        <a:tblPr firstRow="1" bandRow="1">
          <a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId>
        </a:tblPr>
        <a:tblGrid>
          ${o.colWidths.map((width) => `<a:gridCol w="${emu(width)}"/>`).join('')}
        </a:tblGrid>
        ${rowsXml}
      </a:tbl>
    </a:graphicData>
  </a:graphic>
</p:graphicFrame>`;
}

function slideXml(o) {
  return `${XML_DECL}
<p:sld xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">
  <p:cSld>
    ${o.bg || ''}
    <p:spTree>
      ${GROUP_TREE}
      ${o.shapes.join('\n')}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`;
}

/* ------------------------------------------------------------------ */
/* PNG real generado píxel a píxel                                     */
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

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, checksum]);
}

function buildDashboardPng() {
  const width = 1200;
  const height = 675;
  const pixels = new Uint8Array(width * height * 3);

  const hex = (value) => [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16)
  ];
  const clamp01 = (value) => Math.max(0, Math.min(1, value));
  const mix = (a, b, t) => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t
  ];

  function blend(x, y, color, alpha) {
    if (x < 0 || y < 0 || x >= width || y >= height || alpha <= 0) {
      return;
    }
    const index = (y * width + x) * 3;
    const a = Math.min(1, alpha);
    pixels[index] = Math.round(color[0] * a + pixels[index] * (1 - a));
    pixels[index + 1] = Math.round(color[1] * a + pixels[index + 1] * (1 - a));
    pixels[index + 2] = Math.round(color[2] * a + pixels[index + 2] * (1 - a));
  }

  const stops = [
    [0, hex('050B2E')],
    [0.42, hex('0A1F52')],
    [0.74, hex('153E9E')],
    [1, hex('2563EB')]
  ];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const t = clamp01((x / (width - 1)) * 0.58 + (y / (height - 1)) * 0.42);
      let index = 0;
      while (index < stops.length - 2 && t > stops[index + 1][0]) {
        index += 1;
      }
      const [start, startColor] = stops[index];
      const [end, endColor] = stops[index + 1];
      const local = (t - start) / (end - start);
      const color = mix(startColor, endColor, local);
      const offset = (y * width + x) * 3;
      pixels[offset] = Math.round(color[0]);
      pixels[offset + 1] = Math.round(color[1]);
      pixels[offset + 2] = Math.round(color[2]);
    }
  }

  function glow(cx, cy, radius, color, strength) {
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(height - 1, Math.ceil(cy + radius));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const distance = Math.hypot(x - cx, y - cy);
        if (distance < radius) {
          const falloff = 1 - distance / radius;
          blend(x, y, color, strength * falloff * falloff);
        }
      }
    }
  }

  function roundedRectSdf(px, py, x, y, w, h, r) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const qx = Math.abs(px - cx) - (w / 2 - r);
    const qy = Math.abs(py - cy) - (h / 2 - r);
    const ax = Math.max(qx, 0);
    const ay = Math.max(qy, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
  }

  function roundedRect(x, y, w, h, r, color, alpha, strokeColor, strokeAlpha, strokeWidth = 0) {
    const pad = Math.ceil(strokeWidth + 2);
    const x0 = Math.max(0, Math.floor(x - pad));
    const x1 = Math.min(width - 1, Math.ceil(x + w + pad));
    const y0 = Math.max(0, Math.floor(y - pad));
    const y1 = Math.min(height - 1, Math.ceil(y + h + pad));
    for (let py = y0; py <= y1; py += 1) {
      for (let px = x0; px <= x1; px += 1) {
        const distance = roundedRectSdf(px, py, x, y, w, h, r);
        if (distance <= 0) {
          blend(px, py, color, alpha * clamp01(0.5 - distance));
        }
        if (strokeColor && strokeWidth > 0) {
          const strokeDistance = Math.abs(distance) - strokeWidth / 2;
          const coverage = clamp01(0.5 - strokeDistance);
          if (coverage > 0) {
            blend(px, py, strokeColor, strokeAlpha * coverage);
          }
        }
      }
    }
  }

  function circle(cx, cy, radius, color, alpha) {
    const x0 = Math.max(0, Math.floor(cx - radius - 1));
    const x1 = Math.min(width - 1, Math.ceil(cx + radius + 1));
    const y0 = Math.max(0, Math.floor(cy - radius - 1));
    const y1 = Math.min(height - 1, Math.ceil(cy + radius + 1));
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const coverage = clamp01(radius + 0.5 - Math.hypot(x - cx, y - cy));
        if (coverage > 0) {
          blend(x, y, color, alpha * coverage);
        }
      }
    }
  }

  function line(x1, y1, x2, y2, thickness, color, alpha) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 1.5));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      circle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, thickness / 2, color, alpha);
    }
  }

  function donut(cx, cy, outer, inner, segments, gap = 0.075) {
    for (let y = Math.floor(cy - outer - 1); y <= Math.ceil(cy + outer + 1); y += 1) {
      for (let x = Math.floor(cx - outer - 1); x <= Math.ceil(cx + outer + 1); x += 1) {
        const distance = Math.hypot(x - cx, y - cy);
        if (distance < inner - 1 || distance > outer + 1) {
          continue;
        }
        let angle = Math.atan2(y - cy, x - cx) + Math.PI / 2;
        if (angle < 0) {
          angle += Math.PI * 2;
        }
        const segment = segments.find(
          (item) => angle >= item.start + gap / 2 && angle <= item.end - gap / 2
        );
        if (!segment) {
          continue;
        }
        const coverage =
          clamp01(outer - distance + 0.5) * clamp01(distance - inner + 0.5);
        blend(x, y, segment.color, segment.alpha * coverage);
      }
    }
  }

  /* Fondo y halos */
  glow(1080, 80, 330, hex('60A5FA'), 0.30);
  glow(120, 640, 260, hex('A78BFA'), 0.26);
  glow(620, 340, 260, hex('22D3EE'), 0.08);

  /* Tarjeta principal: panel de barras */
  roundedRect(70, 96, 560, 500, 38, hex('FFFFFF'), 0.09, hex('FFFFFF'), 0.26, 1.6);
  roundedRect(108, 136, 128, 12, 6, hex('FFFFFF'), 0.55);
  roundedRect(108, 160, 210, 8, 4, hex('FFFFFF'), 0.22);

  for (let index = 0; index < 4; index += 1) {
    const y = 300 + index * 55;
    roundedRect(112, y, 478, 1, 0.5, hex('FFFFFF'), 0.09);
  }

  const bars = [
    { height: 128, color: '60A5FA' },
    { height: 194, color: '34D399' },
    { height: 152, color: 'FBBF24' },
    { height: 238, color: 'F472B6' },
    { height: 176, color: 'A78BFA' },
    { height: 214, color: '22D3EE' }
  ];
  const baseline = 512;
  bars.forEach((bar, index) => {
    const x = 126 + index * 76;
    roundedRect(x, baseline - bar.height, 46, bar.height, 12, hex(bar.color), 0.94);
    roundedRect(x, baseline - bar.height + 8, 46, 10, 5, hex('FFFFFF'), 0.16);
  });
  roundedRect(112, baseline + 2, 478, 2, 1, hex('FFFFFF'), 0.18);

  /* Tarjeta superior derecha: línea de tendencia */
  roundedRect(670, 96, 460, 242, 36, hex('FFFFFF'), 0.09, hex('FFFFFF'), 0.24, 1.4);
  roundedRect(704, 132, 116, 12, 6, hex('FFFFFF'), 0.52);
  roundedRect(704, 156, 178, 8, 4, hex('FFFFFF'), 0.20);
  for (let index = 0; index < 3; index += 1) {
    roundedRect(704, 210 + index * 40, 392, 1, 0.5, hex('FFFFFF'), 0.08);
  }

  const points = [
    [712, 300, '60A5FA'],
    [786, 272, '22D3EE'],
    [860, 288, '34D399'],
    [934, 244, 'FBBF24'],
    [1008, 260, 'F472B6'],
    [1082, 214, 'A78BFA']
  ];
  for (let index = 0; index < points.length - 1; index += 1) {
    line(
      points[index][0],
      points[index][1],
      points[index + 1][0],
      points[index + 1][1],
      5,
      hex('FFFFFF'),
      0.82
    );
  }
  points.forEach(([x, y, color]) => {
    circle(x, y, 9, hex('FFFFFF'), 0.9);
    circle(x, y, 5.5, hex(color), 1);
  });

  /* Tarjeta inferior derecha: dona + barras de progreso */
  roundedRect(670, 366, 460, 230, 36, hex('FFFFFF'), 0.09, hex('FFFFFF'), 0.24, 1.4);
  roundedRect(704, 396, 96, 10, 5, hex('FFFFFF'), 0.48);
  donut(772, 494, 62, 38, [
    { start: 0, end: Math.PI / 2, color: hex('60A5FA'), alpha: 1 },
    { start: Math.PI / 2, end: Math.PI, color: hex('34D399'), alpha: 1 },
    { start: Math.PI, end: (Math.PI * 3) / 2, color: hex('FBBF24'), alpha: 1 },
    { start: (Math.PI * 3) / 2, end: Math.PI * 2, color: hex('F472B6'), alpha: 1 }
  ]);
  circle(772, 494, 26, hex('FFFFFF'), 0.10);

  const progress = [
    { y: 450, fraction: 0.82, color: '60A5FA' },
    { y: 486, fraction: 0.64, color: '34D399' },
    { y: 522, fraction: 0.46, color: 'FBBF24' }
  ];
  progress.forEach((item) => {
    roundedRect(860, item.y, 220, 12, 6, hex('FFFFFF'), 0.14);
    roundedRect(860, item.y, 220 * item.fraction, 12, 6, hex(item.color), 0.92);
  });

  /* Detalles */
  roundedRect(70, 42, 132, 26, 13, hex('FFFFFF'), 0.10);
  circle(88, 55, 5, hex('34D399'), 1);
  roundedRect(100, 51, 84, 8, 4, hex('FFFFFF'), 0.35);

  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 5; column += 1) {
      circle(1116 + column * 13, 392 + row * 13, 2.2, hex('FFFFFF'), 0.20);
    }
  }

  /* Scanlines con filtro 0 y compresión deflate */
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(pixels.buffer, y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1
    );
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8); // profundidad de bits
  ihdr.writeUInt8(2, 9); // color RGB
  ihdr.writeUInt8(0, 10);
  ihdr.writeUInt8(0, 11);
  ihdr.writeUInt8(0, 12);

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

/* ------------------------------------------------------------------ */
/* Diapositivas                                                        */
/* ------------------------------------------------------------------ */

const notes = new Map();

/* --- Diapositiva 1: portada --------------------------------------- */
const slide1 = slideXml({
  bg: gradientBg(['050B24', '0A1F52', '153E9E', '2563EB'], 2700000),
  shapes: [
    deco({
      id: 2,
      name: 'Halo azul',
      x: 8.35,
      y: -1.65,
      w: 6.3,
      h: 6.3,
      geom: 'ellipse',
      fill: '60A5FA',
      fillAlpha: 14,
      line: '93C5FD',
      lineAlpha: 22,
      lineWidth: 1.25
    }),
    deco({
      id: 3,
      name: 'Halo violeta',
      x: 9.5,
      y: 0.55,
      w: 3.3,
      h: 3.3,
      geom: 'ellipse',
      fill: 'A78BFA',
      fillAlpha: 10
    }),
    deco({
      id: 4,
      name: 'Anillo decorativo',
      x: 10.55,
      y: 3.95,
      w: 1.15,
      h: 1.15,
      geom: 'ellipse',
      line: '93C5FD',
      lineAlpha: 35,
      lineWidth: 1.5
    }),
    deco({
      id: 5,
      name: 'Marca',
      x: 0.92,
      y: 0.62,
      w: 0.52,
      h: 0.52,
      geom: 'roundRect',
      adj: 24000,
      fill: 'FFFFFF',
      fillAlpha: 12,
      line: 'FFFFFF',
      lineAlpha: 30,
      lineWidth: 1
    }),
    textBox({
      id: 6,
      name: 'Marca textual',
      x: 1.62,
      y: 0.68,
      w: 4.6,
      h: 0.42,
      paragraphs: [
        para('VISOR UNIVERSAL', {
          size: 1050,
          bold: true,
          color: 'BFDBFE',
          spc: 320
        })
      ]
    }),
    textBox({
      id: 7,
      name: 'Antetítulo',
      x: 0.95,
      y: 1.72,
      w: 8,
      h: 0.35,
      paragraphs: [
        para('PRESENTACIÓN CORPORATIVA · 2026', {
          size: 1200,
          bold: true,
          color: '93C5FD',
          spc: 280
        })
      ]
    }),
    textBox({
      id: 8,
      name: 'Título',
      x: 0.9,
      y: 2.02,
      w: 9.7,
      h: 1.45,
      paragraphs: [
        para('Visor Universal', { size: 6600, bold: true, color: 'FFFFFF' })
      ]
    }),
    textBox({
      id: 9,
      name: 'Subtítulo',
      x: 0.95,
      y: 3.62,
      w: 8.4,
      h: 1.2,
      paragraphs: [
        para(
          'Una plataforma para leer, convertir y presentar tus documentos sin fricción.',
          { size: 2400, color: 'DBEAFE', lineSpacing: 105000 }
        )
      ]
    }),
    deco({
      id: 10,
      name: 'Línea de acento',
      x: 0.98,
      y: 5.16,
      w: 1.15,
      h: 0.09,
      geom: 'roundRect',
      adj: 50000,
      fill: '60A5FA'
    }),
    deco({
      id: 11,
      name: 'Separador de pie',
      x: 0.95,
      y: 6.18,
      w: 11.43,
      h: 0.012,
      fill: 'FFFFFF',
      fillAlpha: 18
    }),
    textBox({
      id: 12,
      name: 'Pie izquierdo',
      x: 0.95,
      y: 6.32,
      w: 6.4,
      h: 0.32,
      paragraphs: [
        para('Generado con Node.js · Diciembre de 2026', {
          size: 1100,
          color: 'BFDBFE'
        })
      ]
    }),
    textBox({
      id: 13,
      name: 'Pie derecho',
      x: 8.6,
      y: 6.32,
      w: 3.78,
      h: 0.32,
      paragraphs: [
        para('6 diapositivas · 16:9', {
          size: 1050,
          color: '93C5FD',
          align: 'r'
        })
      ]
    }),
    textBox({
      id: 14,
      name: 'Iniciales de la marca',
      x: 0.92,
      y: 0.64,
      w: 0.52,
      h: 0.48,
      anchor: 'ctr',
      paragraphs: [
        para('VU', {
          size: 1100,
          bold: true,
          color: 'FFFFFF',
          align: 'ctr',
          spc: 100
        })
      ]
    })
  ]
});

notes.set(1, [
  'Bienvenida. Presentar el objetivo de la sesión: mostrar cómo Visor Universal abre documentos OOXML sin depender de suites externas.',
  'Mencionar que esta misma presentación se generó de forma programática, con un escritor ZIP y XML construidos desde cero.'
]);

/* --- Diapositiva 2: agenda ---------------------------------------- */
const agendaItems = [
  [{ text: 'Quiénes somos', bold: true }, { text: ' y qué problema resolvemos' }],
  [{ text: 'Arquitectura', bold: true }, { text: ' de la solución' }],
  [{ text: 'Comparativa', bold: true }, { text: ' de enfoques: escritorio y navegador' }],
  [{ text: 'Resultados', bold: true }, { text: ' por formato' }],
  [{ text: 'Galería', bold: true }, { text: ' generada en tiempo de ejecución' }],
  [{ text: 'Próximos pasos', bold: true }, { text: ' y preguntas' }]
];

const slide2 = slideXml({
  shapes: [
    deco({
      id: 2,
      name: 'Barra de sección',
      x: 0.85,
      y: 0.55,
      w: 0.5,
      h: 0.07,
      geom: 'roundRect',
      adj: 50000,
      fill: '2563EB'
    }),
    textBox({
      id: 3,
      name: 'Antetítulo',
      x: 0.85,
      y: 0.68,
      w: 5,
      h: 0.3,
      paragraphs: [
        para('AGENDA', { size: 1100, bold: true, color: '2563EB', spc: 300 })
      ]
    }),
    textBox({
      id: 4,
      name: 'Título',
      x: 0.82,
      y: 0.98,
      w: 9.4,
      h: 0.72,
      paragraphs: [
        para('Agenda de la sesión', { size: 3600, bold: true, color: '0F172A' })
      ]
    }),
    textBox({
      id: 5,
      name: 'Subtítulo',
      x: 0.85,
      y: 1.68,
      w: 9.6,
      h: 0.5,
      paragraphs: [
        para('Seis paradas para entender el visor de punta a punta.', {
          size: 1500,
          color: '64748B'
        })
      ]
    }),
    textBox({
      id: 6,
      name: 'Lista de agenda',
      x: 0.85,
      y: 2.42,
      w: 7.7,
      h: 3.9,
      paragraphs: agendaItems.map((item) =>
        para(item, {
          size: 1700,
          color: '1E293B',
          bullet: '•',
          bulletColor: '2563EB',
          marL: 342900,
          indent: -342900,
          spaceAfter: 1200,
          lineSpacing: 100000
        })
      )
    }),
    deco({
      id: 7,
      name: 'Tarjeta 1',
      x: 8.95,
      y: 2.42,
      w: 3.5,
      h: 1.08,
      geom: 'roundRect',
      adj: 9000,
      fill: 'EFF6FF',
      line: 'DBEAFE',
      lineWidth: 1,
      shadow: { color: '1D4ED8', alpha: 6 }
    }),
    textBox({
      id: 8,
      name: 'Cifra 1',
      x: 9.18,
      y: 2.55,
      w: 1.1,
      h: 0.75,
      anchor: 'ctr',
      paragraphs: [
        para('6', { size: 3000, bold: true, color: '1D4ED8', align: 'ctr' })
      ]
    }),
    textBox({
      id: 9,
      name: 'Etiqueta 1',
      x: 10.32,
      y: 2.62,
      w: 1.9,
      h: 0.7,
      anchor: 'ctr',
      paragraphs: [
        para('Formatos de documento', {
          size: 1100,
          color: '475569',
          lineSpacing: 105000
        })
      ]
    }),
    deco({
      id: 10,
      name: 'Tarjeta 2',
      x: 8.95,
      y: 3.7,
      w: 3.5,
      h: 1.08,
      geom: 'roundRect',
      adj: 9000,
      fill: 'F5F3FF',
      line: 'EDE9FE',
      lineWidth: 1,
      shadow: { color: '6D28D9', alpha: 6 }
    }),
    textBox({
      id: 11,
      name: 'Cifra 2',
      x: 9.18,
      y: 3.83,
      w: 1.1,
      h: 0.75,
      anchor: 'ctr',
      paragraphs: [
        para('50', { size: 3000, bold: true, color: '6D28D9', align: 'ctr' })
      ]
    }),
    textBox({
      id: 12,
      name: 'Etiqueta 2',
      x: 10.32,
      y: 3.9,
      w: 1.9,
      h: 0.7,
      anchor: 'ctr',
      paragraphs: [
        para('Archivos de prueba', {
          size: 1100,
          color: '475569',
          lineSpacing: 105000
        })
      ]
    }),
    deco({
      id: 13,
      name: 'Tarjeta 3',
      x: 8.95,
      y: 4.98,
      w: 3.5,
      h: 1.08,
      geom: 'roundRect',
      adj: 9000,
      fill: 'ECFDF5',
      line: 'D1FAE5',
      lineWidth: 1,
      shadow: { color: '047857', alpha: 6 }
    }),
    textBox({
      id: 14,
      name: 'Cifra 3',
      x: 9.18,
      y: 5.11,
      w: 1.1,
      h: 0.75,
      anchor: 'ctr',
      paragraphs: [
        para('4', { size: 3000, bold: true, color: '047857', align: 'ctr' })
      ]
    }),
    textBox({
      id: 15,
      name: 'Etiqueta 3',
      x: 10.32,
      y: 5.18,
      w: 1.9,
      h: 0.7,
      anchor: 'ctr',
      paragraphs: [
        para('Capas de validación', {
          size: 1100,
          color: '475569',
          lineSpacing: 105000
        })
      ]
    }),
    deco({
      id: 16,
      name: 'Separador de pie',
      x: 0.85,
      y: 6.48,
      w: 11.6,
      h: 0.01,
      fill: 'E2E8F0'
    }),
    textBox({
      id: 17,
      name: 'Pie',
      x: 0.85,
      y: 6.62,
      w: 6,
      h: 0.3,
      paragraphs: [
        para('Visor Universal · Documentos sin fronteras', {
          size: 950,
          color: '94A3B8'
        })
      ]
    }),
    textBox({
      id: 18,
      name: 'Número de página',
      x: 11.55,
      y: 6.62,
      w: 0.9,
      h: 0.3,
      paragraphs: [para('02', { size: 950, bold: true, color: '94A3B8', align: 'r' })]
    })
  ]
});

/* --- Diapositiva 3: comparativa ----------------------------------- */
const leftBullets = [
  'Apertura local sin conexión',
  'Render fiel de PDF, DOCX y PPTX',
  'Integración con el explorador de archivos',
  'Mayor consumo de recursos'
];
const rightBullets = [
  'Acceso inmediato desde cualquier equipo',
  'Actualizaciones sin instalación',
  'Colaboración y enlaces compartidos',
  'Depende del ancho de banda'
];

const slide3 = slideXml({
  shapes: [
    deco({
      id: 2,
      name: 'Barra de sección',
      x: 0.85,
      y: 0.55,
      w: 0.5,
      h: 0.07,
      geom: 'roundRect',
      adj: 50000,
      fill: '2563EB'
    }),
    textBox({
      id: 3,
      name: 'Antetítulo',
      x: 0.85,
      y: 0.68,
      w: 5,
      h: 0.3,
      paragraphs: [
        para('COMPARATIVA', {
          size: 1100,
          bold: true,
          color: '2563EB',
          spc: 300
        })
      ]
    }),
    textBox({
      id: 4,
      name: 'Título',
      x: 0.82,
      y: 0.98,
      w: 10.5,
      h: 0.72,
      paragraphs: [
        para('Dos caminos, una misma meta', {
          size: 3600,
          bold: true,
          color: '0F172A'
        })
      ]
    }),
    textBox({
      id: 5,
      name: 'Subtítulo',
      x: 0.85,
      y: 1.68,
      w: 10.6,
      h: 0.5,
      paragraphs: [
        para('Evaluamos el visor de escritorio frente al visor web en cinco criterios.', {
          size: 1500,
          color: '64748B'
        })
      ]
    }),
    deco({
      id: 6,
      name: 'Tarjeta escritorio',
      x: 0.85,
      y: 2.12,
      w: 5.65,
      h: 3.62,
      geom: 'roundRect',
      adj: 5000,
      fill: 'EFF6FF',
      line: 'BFDBFE',
      lineWidth: 1,
      shadow: { color: '1D4ED8', alpha: 8 }
    }),
    deco({
      id: 7,
      name: 'Distintivo escritorio',
      x: 1.2,
      y: 2.43,
      w: 1.45,
      h: 0.34,
      geom: 'roundRect',
      adj: 50000,
      fill: '2563EB'
    }),
    textBox({
      id: 8,
      name: 'Texto distintivo escritorio',
      x: 1.2,
      y: 2.46,
      w: 1.45,
      h: 0.28,
      anchor: 'ctr',
      paragraphs: [
        para('ESCRITORIO', {
          size: 900,
          bold: true,
          color: 'FFFFFF',
          align: 'ctr',
          spc: 120
        })
      ]
    }),
    textBox({
      id: 9,
      name: 'Título tarjeta escritorio',
      x: 1.18,
      y: 2.92,
      w: 4.9,
      h: 0.5,
      paragraphs: [
        para('Visor nativo', { size: 2300, bold: true, color: '1E3A8A' })
      ]
    }),
    textBox({
      id: 10,
      name: 'Viñetas escritorio',
      x: 1.2,
      y: 3.55,
      w: 4.85,
      h: 1.5,
      paragraphs: leftBullets.map((text) =>
        para(text, {
          size: 1250,
          color: '334155',
          bullet: '•',
          bulletColor: '2563EB',
          marL: 228600,
          indent: -228600,
          spaceAfter: 650,
          lineSpacing: 100000
        })
      )
    }),
    deco({
      id: 11,
      name: 'Separador escritorio',
      x: 1.2,
      y: 5.1,
      w: 4.95,
      h: 0.012,
      fill: 'BFDBFE'
    }),
    textBox({
      id: 12,
      name: 'Nota escritorio',
      x: 1.2,
      y: 5.2,
      w: 4.9,
      h: 0.32,
      paragraphs: [
        para('Ideal para flujos intensivos y archivos complejos.', {
          size: 1000,
          bold: true,
          color: '1D4ED8'
        })
      ]
    }),
    deco({
      id: 13,
      name: 'Tarjeta navegador',
      x: 6.83,
      y: 2.12,
      w: 5.65,
      h: 3.62,
      geom: 'roundRect',
      adj: 5000,
      fill: 'F5F3FF',
      line: 'DDD6FE',
      lineWidth: 1,
      shadow: { color: '6D28D9', alpha: 8 }
    }),
    deco({
      id: 14,
      name: 'Distintivo navegador',
      x: 7.18,
      y: 2.43,
      w: 1.45,
      h: 0.34,
      geom: 'roundRect',
      adj: 50000,
      fill: '7C3AED'
    }),
    textBox({
      id: 15,
      name: 'Texto distintivo navegador',
      x: 7.18,
      y: 2.46,
      w: 1.45,
      h: 0.28,
      anchor: 'ctr',
      paragraphs: [
        para('NAVEGADOR', {
          size: 900,
          bold: true,
          color: 'FFFFFF',
          align: 'ctr',
          spc: 120
        })
      ]
    }),
    textBox({
      id: 16,
      name: 'Título tarjeta navegador',
      x: 7.16,
      y: 2.92,
      w: 4.9,
      h: 0.5,
      paragraphs: [
        para('Visor web', { size: 2300, bold: true, color: '5B21B6' })
      ]
    }),
    textBox({
      id: 17,
      name: 'Viñetas navegador',
      x: 7.18,
      y: 3.55,
      w: 4.85,
      h: 1.5,
      paragraphs: rightBullets.map((text) =>
        para(text, {
          size: 1250,
          color: '334155',
          bullet: '•',
          bulletColor: '7C3AED',
          marL: 228600,
          indent: -228600,
          spaceAfter: 650,
          lineSpacing: 100000
        })
      )
    }),
    deco({
      id: 18,
      name: 'Separador navegador',
      x: 7.18,
      y: 5.1,
      w: 4.95,
      h: 0.012,
      fill: 'DDD6FE'
    }),
    textBox({
      id: 19,
      name: 'Nota navegador',
      x: 7.18,
      y: 5.2,
      w: 4.9,
      h: 0.32,
      paragraphs: [
        para('Ideal para equipos distribuidos y acceso rápido.', {
          size: 1000,
          bold: true,
          color: '6D28D9'
        })
      ]
    }),
    textBox({
      id: 20,
      name: 'Nota al pie',
      x: 0.85,
      y: 6.02,
      w: 11.6,
      h: 0.35,
      paragraphs: [
        para(
          'Ambos comparten el mismo motor de conversión, la capa de accesibilidad y el modelo de plugins.',
          { size: 1100, color: '64748B', align: 'ctr' }
        )
      ]
    }),
    textBox({
      id: 21,
      name: 'Número de página',
      x: 11.55,
      y: 6.62,
      w: 0.9,
      h: 0.3,
      paragraphs: [para('03', { size: 950, bold: true, color: '94A3B8', align: 'r' })]
    })
  ]
});

notes.set(3, [
  'Explicar que la comparativa no busca un ganador absoluto: escritorio y navegador cubren necesidades distintas.',
  'Destacar que ambos comparten el mismo motor de conversión, la capa de accesibilidad y el modelo de plugins.'
]);

/* --- Diapositiva 4: tabla 4×3 ------------------------------------- */
const slide4 = slideXml({
  shapes: [
    deco({
      id: 2,
      name: 'Barra de sección',
      x: 0.85,
      y: 0.55,
      w: 0.5,
      h: 0.07,
      geom: 'roundRect',
      adj: 50000,
      fill: '2563EB'
    }),
    textBox({
      id: 3,
      name: 'Antetítulo',
      x: 0.85,
      y: 0.68,
      w: 5,
      h: 0.3,
      paragraphs: [
        para('RENDIMIENTO', {
          size: 1100,
          bold: true,
          color: '2563EB',
          spc: 300
        })
      ]
    }),
    textBox({
      id: 4,
      name: 'Título',
      x: 0.82,
      y: 0.98,
      w: 10.5,
      h: 0.72,
      paragraphs: [
        para('Resultados por formato', {
          size: 3600,
          bold: true,
          color: '0F172A'
        })
      ]
    }),
    textBox({
      id: 5,
      name: 'Subtítulo',
      x: 0.85,
      y: 1.68,
      w: 10.6,
      h: 0.5,
      paragraphs: [
        para('Tiempo medio de apertura sobre 50 archivos de prueba.', {
          size: 1500,
          color: '64748B'
        })
      ]
    }),
    table({
      id: 6,
      name: 'Tabla de resultados',
      x: 0.85,
      y: 2.12,
      colWidths: [3.05, 4.3, 4.28],
      rowHeights: [0.7, 0.82, 0.82, 0.82],
      rows: [
        [
          { text: 'Formato', fill: '1E3A8A', color: 'FFFFFF', bold: true, size: 1250 },
          {
            text: 'Compatibilidad',
            fill: '1E3A8A',
            color: 'FFFFFF',
            bold: true,
            size: 1250
          },
          {
            text: 'Tiempo de apertura',
            fill: '1E3A8A',
            color: 'FFFFFF',
            bold: true,
            size: 1250
          }
        ],
        [
          { text: 'PDF', fill: 'FFFFFF', color: '0F172A', bold: true },
          { text: 'Excelente', fill: 'FFFFFF', color: '047857', bold: true },
          { text: '0,42 s', fill: 'FFFFFF', color: '0F172A', bold: true }
        ],
        [
          { text: 'DOCX', fill: 'F8FAFC', color: '0F172A', bold: true },
          { text: 'Excelente', fill: 'F8FAFC', color: '047857', bold: true },
          { text: '0,58 s', fill: 'F8FAFC', color: '0F172A', bold: true }
        ],
        [
          { text: 'PPTX', fill: 'FFFFFF', color: '0F172A', bold: true },
          { text: 'Alta', fill: 'FFFFFF', color: 'B45309', bold: true },
          { text: '1,35 s', fill: 'FFFFFF', color: '0F172A', bold: true }
        ]
      ]
    }),
    deco({
      id: 7,
      name: 'Tarjeta de conclusión',
      x: 0.85,
      y: 5.5,
      w: 7.55,
      h: 0.8,
      geom: 'roundRect',
      adj: 16000,
      fill: 'ECFDF5',
      line: 'A7F3D0',
      lineWidth: 1
    }),
    deco({
      id: 8,
      name: 'Icono de conclusión',
      x: 1.05,
      y: 5.64,
      w: 0.52,
      h: 0.52,
      geom: 'ellipse',
      fill: '10B981'
    }),
    textBox({
      id: 9,
      name: 'Marca de conclusión',
      x: 1.05,
      y: 5.7,
      w: 0.52,
      h: 0.4,
      anchor: 'ctr',
      paragraphs: [
        para('✓', { size: 1300, bold: true, color: 'FFFFFF', align: 'ctr' })
      ]
    }),
    textBox({
      id: 10,
      name: 'Texto de conclusión',
      x: 1.74,
      y: 5.64,
      w: 6.5,
      h: 0.52,
      anchor: 'ctr',
      paragraphs: [
        para('El 92 % de los archivos se abrió en menos de un segundo.', {
          size: 1200,
          bold: true,
          color: '047857'
        })
      ]
    }),
    textBox({
      id: 11,
      name: 'Nota metodológica',
      x: 8.72,
      y: 5.54,
      w: 3.72,
      h: 0.72,
      anchor: 'ctr',
      paragraphs: [
        para('Medición con 16 GB de RAM y SSD, sin caché previa.', {
          size: 1000,
          color: '64748B',
          lineSpacing: 105000
        })
      ]
    }),
    textBox({
      id: 12,
      name: 'Número de página',
      x: 11.55,
      y: 6.62,
      w: 0.9,
      h: 0.3,
      paragraphs: [para('04', { size: 950, bold: true, color: '94A3B8', align: 'r' })]
    })
  ]
});

/* --- Diapositiva 5: imagen PNG embebida --------------------------- */
const slide5 = slideXml({
  shapes: [
    deco({
      id: 2,
      name: 'Barra de sección',
      x: 0.85,
      y: 0.55,
      w: 0.5,
      h: 0.07,
      geom: 'roundRect',
      adj: 50000,
      fill: '2563EB'
    }),
    textBox({
      id: 3,
      name: 'Antetítulo',
      x: 0.85,
      y: 0.68,
      w: 5,
      h: 0.3,
      paragraphs: [
        para('GALERÍA', { size: 1100, bold: true, color: '2563EB', spc: 300 })
      ]
    }),
    textBox({
      id: 4,
      name: 'Título',
      x: 0.82,
      y: 0.98,
      w: 10.5,
      h: 0.72,
      paragraphs: [
        para('Una imagen que nace del código', {
          size: 3600,
          bold: true,
          color: '0F172A'
        })
      ]
    }),
    textBox({
      id: 5,
      name: 'Subtítulo',
      x: 0.85,
      y: 1.68,
      w: 11.4,
      h: 0.4,
      paragraphs: [
        para(
          'El paquete incluye un PNG real, dibujado píxel a píxel durante la generación.',
          { size: 1500, color: '64748B' }
        )
      ]
    }),
    picture({
      id: 6,
      name: 'Panel de métricas',
      descr: 'Panel de métricas generado programáticamente con un codificador PNG propio.',
      rid: 'rId2',
      x: 0.85,
      y: 2.02,
      w: 6.55,
      h: 3.684,
      geom: 'roundRect',
      adj: 6000,
      line: 'FFFFFF',
      lineWidth: 2.5,
      shadow: { color: '0B1B4B', alpha: 22 }
    }),
    textBox({
      id: 7,
      name: 'Pie de figura',
      x: 0.85,
      y: 5.82,
      w: 6.55,
      h: 0.35,
      paragraphs: [
        para(
          'Figura 1. Panel de métricas generado con un codificador PNG propio.',
          { size: 1050, italic: true, color: '64748B' }
        )
      ]
    }),
    textBox({
      id: 8,
      name: 'Título lateral',
      x: 7.82,
      y: 2.02,
      w: 4.6,
      h: 0.45,
      paragraphs: [
        para('Dentro del paquete', { size: 1800, bold: true, color: '0F172A' })
      ]
    }),
    textBox({
      id: 9,
      name: 'Descripción',
      x: 7.82,
      y: 2.55,
      w: 4.65,
      h: 0.95,
      paragraphs: [
        para(
          'La imagen se codifica en memoria con zlib y se referencia mediante una relación r:embed en la diapositiva.',
          { size: 1200, color: '475569', lineSpacing: 108000 }
        )
      ]
    }),
    textBox({
      id: 10,
      name: 'Lista técnica',
      x: 7.82,
      y: 3.55,
      w: 4.65,
      h: 1.5,
      paragraphs: [
        para('Fondo degradado y tarjetas translúcidas', {
          size: 1150,
          color: '334155',
          bullet: '•',
          bulletColor: '2563EB',
          marL: 228600,
          indent: -228600,
          spaceAfter: 650,
          lineSpacing: 100000
        }),
        para('Barras, línea de tendencia y dona dibujadas a mano', {
          size: 1150,
          color: '334155',
          bullet: '•',
          bulletColor: '2563EB',
          marL: 228600,
          indent: -228600,
          spaceAfter: 650,
          lineSpacing: 100000
        }),
        para('1200 × 675 px, sin dependencias externas', {
          size: 1150,
          color: '334155',
          bullet: '•',
          bulletColor: '2563EB',
          marL: 228600,
          indent: -228600,
          spaceAfter: 650,
          lineSpacing: 100000
        })
      ]
    }),
    deco({
      id: 11,
      name: 'Pastilla técnica',
      x: 7.82,
      y: 5.16,
      w: 2.55,
      h: 0.4,
      geom: 'roundRect',
      adj: 50000,
      fill: 'EFF6FF',
      line: 'DBEAFE',
      lineWidth: 1
    }),
    textBox({
      id: 12,
      name: 'Ruta de la imagen',
      x: 7.82,
      y: 5.2,
      w: 2.55,
      h: 0.32,
      anchor: 'ctr',
      paragraphs: [
        para('ppt/media/image1.png', {
          size: 950,
          color: '1D4ED8',
          align: 'ctr',
          font: 'Consolas'
        })
      ]
    }),
    textBox({
      id: 13,
      name: 'Metadatos de la imagen',
      x: 10.5,
      y: 5.2,
      w: 1.97,
      h: 0.32,
      anchor: 'ctr',
      paragraphs: [
        para('1200 × 675 px · RGB · 8 bits', {
          size: 900,
          color: '94A3B8',
          align: 'r'
        })
      ]
    }),
    textBox({
      id: 14,
      name: 'Número de página',
      x: 11.55,
      y: 6.62,
      w: 0.9,
      h: 0.3,
      paragraphs: [para('05', { size: 950, bold: true, color: '94A3B8', align: 'r' })]
    })
  ]
});

notes.set(5, [
  'Detallar el proceso de la imagen: búfer RGB, codificador PNG con deflate y CRC-32, y relación r:embed dentro del paquete.',
  'Es una demostración de que el formato es completamente abierto: la imagen es un archivo real, no un marcador de posición.'
]);

/* --- Diapositiva 6: cierre ---------------------------------------- */
const slide6 = slideXml({
  bg: gradientBg(['050B24', '0B2A6B', '3B1D8F'], 2700000),
  shapes: [
    deco({
      id: 2,
      name: 'Halo superior',
      x: 9.2,
      y: -2.2,
      w: 5.8,
      h: 5.8,
      geom: 'ellipse',
      fill: '60A5FA',
      fillAlpha: 12,
      line: '93C5FD',
      lineAlpha: 18,
      lineWidth: 1.2
    }),
    deco({
      id: 3,
      name: 'Halo inferior',
      x: -1.8,
      y: 4.5,
      w: 4.9,
      h: 4.9,
      geom: 'ellipse',
      fill: 'A78BFA',
      fillAlpha: 14
    }),
    textBox({
      id: 4,
      name: 'Antetítulo',
      x: 0.92,
      y: 0.88,
      w: 5,
      h: 0.32,
      paragraphs: [
        para('CIERRE', { size: 1200, bold: true, color: '93C5FD', spc: 320 })
      ]
    }),
    textBox({
      id: 5,
      name: 'Título',
      x: 0.88,
      y: 1.2,
      w: 9.5,
      h: 0.95,
      paragraphs: [
        para('En resumen', { size: 4800, bold: true, color: 'FFFFFF' })
      ]
    }),
    textBox({
      id: 6,
      name: 'Subtítulo',
      x: 0.92,
      y: 2.2,
      w: 9,
      h: 0.5,
      paragraphs: [
        para('Tres ideas para llevarse.', { size: 2000, color: 'DBEAFE' })
      ]
    }),
    deco({
      id: 7,
      name: 'Tarjeta 1',
      x: 0.89,
      y: 3.1,
      w: 3.65,
      h: 1.72,
      geom: 'roundRect',
      adj: 9000,
      fill: 'FFFFFF',
      fillAlpha: 8,
      line: 'FFFFFF',
      lineAlpha: 18,
      lineWidth: 1
    }),
    textBox({
      id: 8,
      name: 'Número 1',
      x: 1.14,
      y: 3.28,
      w: 1,
      h: 0.28,
      paragraphs: [
        para('01', { size: 1000, bold: true, color: '93C5FD', spc: 200 })
      ]
    }),
    textBox({
      id: 9,
      name: 'Título 1',
      x: 1.14,
      y: 3.55,
      w: 3.15,
      h: 0.35,
      paragraphs: [
        para('Estándar abierto', { size: 1500, bold: true, color: 'FFFFFF' })
      ]
    }),
    textBox({
      id: 10,
      name: 'Texto 1',
      x: 1.14,
      y: 3.95,
      w: 3.15,
      h: 0.65,
      paragraphs: [
        para('OOXML legible, auditable y sin formatos propietarios.', {
          size: 1050,
          color: 'DBEAFE',
          lineSpacing: 105000
        })
      ]
    }),
    deco({
      id: 11,
      name: 'Tarjeta 2',
      x: 4.84,
      y: 3.1,
      w: 3.65,
      h: 1.72,
      geom: 'roundRect',
      adj: 9000,
      fill: 'FFFFFF',
      fillAlpha: 8,
      line: 'FFFFFF',
      lineAlpha: 18,
      lineWidth: 1
    }),
    textBox({
      id: 12,
      name: 'Número 2',
      x: 5.09,
      y: 3.28,
      w: 1,
      h: 0.28,
      paragraphs: [
        para('02', { size: 1000, bold: true, color: '93C5FD', spc: 200 })
      ]
    }),
    textBox({
      id: 13,
      name: 'Título 2',
      x: 5.09,
      y: 3.55,
      w: 3.15,
      h: 0.35,
      paragraphs: [
        para('Rendimiento medido', { size: 1500, bold: true, color: 'FFFFFF' })
      ]
    }),
    textBox({
      id: 14,
      name: 'Texto 2',
      x: 5.09,
      y: 3.95,
      w: 3.15,
      h: 0.65,
      paragraphs: [
        para('Aperturas por debajo de 1,4 s en los formatos principales.', {
          size: 1050,
          color: 'DBEAFE',
          lineSpacing: 105000
        })
      ]
    }),
    deco({
      id: 15,
      name: 'Tarjeta 3',
      x: 8.79,
      y: 3.1,
      w: 3.65,
      h: 1.72,
      geom: 'roundRect',
      adj: 9000,
      fill: 'FFFFFF',
      fillAlpha: 8,
      line: 'FFFFFF',
      lineAlpha: 18,
      lineWidth: 1
    }),
    textBox({
      id: 16,
      name: 'Número 3',
      x: 9.04,
      y: 3.28,
      w: 1,
      h: 0.28,
      paragraphs: [
        para('03', { size: 1000, bold: true, color: '93C5FD', spc: 200 })
      ]
    }),
    textBox({
      id: 17,
      name: 'Título 3',
      x: 9.04,
      y: 3.55,
      w: 3.15,
      h: 0.35,
      paragraphs: [
        para('Experiencia unificada', { size: 1500, bold: true, color: 'FFFFFF' })
      ]
    }),
    textBox({
      id: 18,
      name: 'Texto 3',
      x: 9.04,
      y: 3.95,
      w: 3.15,
      h: 0.65,
      paragraphs: [
        para('Un solo motor, dos superficies y la misma accesibilidad.', {
          size: 1050,
          color: 'DBEAFE',
          lineSpacing: 105000
        })
      ]
    }),
    textBox({
      id: 19,
      name: 'Despedida',
      x: 0.9,
      y: 5.32,
      w: 8.5,
      h: 0.6,
      paragraphs: [
        para('Gracias por acompañarnos.', {
          size: 2400,
          bold: true,
          color: 'FFFFFF'
        })
      ]
    }),
    textBox({
      id: 20,
      name: 'Contacto',
      x: 0.92,
      y: 5.95,
      w: 9,
      h: 0.35,
      paragraphs: [
        para('Preguntas y próximos pasos · visor-universal.dev', {
          size: 1200,
          color: 'BFDBFE'
        })
      ]
    }),
    deco({
      id: 21,
      name: 'Separador de pie',
      x: 0.92,
      y: 6.55,
      w: 11.5,
      h: 0.012,
      fill: 'FFFFFF',
      fillAlpha: 15
    }),
    textBox({
      id: 22,
      name: 'Pie',
      x: 0.92,
      y: 6.66,
      w: 7,
      h: 0.28,
      paragraphs: [
        para('Visor Universal · Presentación generada con Node.js', {
          size: 900,
          color: '93C5FD'
        })
      ]
    }),
    textBox({
      id: 23,
      name: 'Número de página',
      x: 11.55,
      y: 6.66,
      w: 0.9,
      h: 0.28,
      paragraphs: [para('06', { size: 900, bold: true, color: '93C5FD', align: 'r' })]
    })
  ]
});

notes.set(6, [
  'Cierre y preguntas. Recordar los tres mensajes clave: estándar abierto, rendimiento medido y experiencia unificada.',
  'Compartir el repositorio de ejemplos e invitar al equipo a probar la galería de documentos.'
]);

/* ------------------------------------------------------------------ */
/* Notas del orador                                                    */
/* ------------------------------------------------------------------ */

function notesSlideXml(number, lines) {
  const body = lines
    .map((line, index) =>
      para(line, {
        size: 1200,
        color: '1E293B',
        spaceAfter: index === lines.length - 1 ? 0 : 800,
        lineSpacing: 110000
      })
    )
    .join('');

  return `${XML_DECL}
<p:notes xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">
  <p:cSld>
    <p:spTree>
      ${GROUP_TREE}
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Marcador de imagen de diapositiva"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr/>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="3" name="Marcador de notas"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr/>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          ${body}
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="4" name="Marcador de número de diapositiva"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="sldNum" sz="quarter" idx="5"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr/>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:fld id="{B4C2E5A1-7F3D-4A9B-9C1E-2D6F8A0B3C57}" type="slidenum">
              <a:rPr lang="es-ES"/>
              <a:t>${number}</a:t>
            </a:fld>
            <a:endParaRPr lang="es-ES"/>
          </a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:notes>`;
}

/* ------------------------------------------------------------------ */
/* Patrones, tema y propiedades                                        */
/* ------------------------------------------------------------------ */

const themeXml = `${XML_DECL}
<a:theme xmlns:a="${NS_A}" name="Visor Universal">
  <a:themeElements>
    <a:clrScheme name="Visor Universal">
      <a:dk1><a:srgbClr val="0F172A"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1E293B"/></a:dk2>
      <a:lt2><a:srgbClr val="F1F5F9"/></a:lt2>
      <a:accent1><a:srgbClr val="2563EB"/></a:accent1>
      <a:accent2><a:srgbClr val="7C3AED"/></a:accent2>
      <a:accent3><a:srgbClr val="059669"/></a:accent3>
      <a:accent4><a:srgbClr val="D97706"/></a:accent4>
      <a:accent5><a:srgbClr val="DC2626"/></a:accent5>
      <a:accent6><a:srgbClr val="0891B2"/></a:accent6>
      <a:hlink><a:srgbClr val="2563EB"/></a:hlink>
      <a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Visor Universal">
      <a:majorFont>
        <a:latin typeface="Segoe UI"/>
        <a:ea typeface=""/>
        <a:cs typeface=""/>
      </a:majorFont>
      <a:minorFont>
        <a:latin typeface="Segoe UI"/>
        <a:ea typeface=""/>
        <a:cs typeface=""/>
      </a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Visor Universal">
      <a:fillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:gradFill rotWithShape="1">
          <a:gsLst>
            <a:gs pos="0"><a:schemeClr val="phClr"><a:tint val="72000"/><a:satMod val="110000"/></a:schemeClr></a:gs>
            <a:gs pos="100000"><a:schemeClr val="phClr"><a:shade val="85000"/></a:schemeClr></a:gs>
          </a:gsLst>
          <a:lin ang="5400000" scaled="0"/>
        </a:gradFill>
        <a:gradFill rotWithShape="1">
          <a:gsLst>
            <a:gs pos="0"><a:schemeClr val="phClr"><a:tint val="81000"/></a:schemeClr></a:gs>
            <a:gs pos="50000"><a:schemeClr val="phClr"><a:tint val="92000"/><a:satMod val="105000"/></a:schemeClr></a:gs>
            <a:gs pos="100000"><a:schemeClr val="phClr"><a:shade val="90000"/></a:schemeClr></a:gs>
          </a:gsLst>
          <a:lin ang="5400000" scaled="0"/>
        </a:gradFill>
      </a:fillStyleLst>
      <a:lnStyleLst>
        <a:ln w="6350" cap="flat" cmpd="sng" algn="ctr">
          <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
          <a:prstDash val="solid"/><a:miter lim="800000"/>
        </a:ln>
        <a:ln w="12700" cap="flat" cmpd="sng" algn="ctr">
          <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
          <a:prstDash val="solid"/><a:miter lim="800000"/>
        </a:ln>
        <a:ln w="19050" cap="flat" cmpd="sng" algn="ctr">
          <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
          <a:prstDash val="solid"/><a:miter lim="800000"/>
        </a:ln>
      </a:lnStyleLst>
      <a:effectStyleLst>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle>
          <a:effectLst>
            <a:outerShdw blurRad="57150" dist="19050" dir="5400000" algn="ctr" rotWithShape="0">
              <a:srgbClr val="000000"><a:alpha val="63000"/></a:srgbClr>
            </a:outerShdw>
          </a:effectLst>
        </a:effectStyle>
      </a:effectStyleLst>
      <a:bgFillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"><a:tint val="95000"/><a:satMod val="170000"/></a:schemeClr></a:solidFill>
        <a:gradFill rotWithShape="1">
          <a:gsLst>
            <a:gs pos="0"><a:schemeClr val="phClr"><a:tint val="93000"/><a:satMod val="150000"/></a:schemeClr></a:gs>
            <a:gs pos="100000"><a:schemeClr val="phClr"><a:shade val="98000"/><a:satMod val="130000"/></a:schemeClr></a:gs>
          </a:gsLst>
          <a:lin ang="5400000" scaled="0"/>
        </a:gradFill>
      </a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
  <a:objectDefaults/>
  <a:extraClrSchemeLst/>
</a:theme>`;

const notesThemeXml = themeXml.replace(
  'name="Visor Universal">',
  'name="Visor Universal Notas">'
);

const slideMasterXml = `${XML_DECL}
<p:sldMaster xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">
  <p:cSld>
    <p:bg>
      <p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef>
    </p:bg>
    <p:spTree>
      ${GROUP_TREE}
    </p:spTree>
  </p:cSld>
  ${CLR_MAP}
  <p:sldLayoutIdLst>
    <p:sldLayoutId id="2147483649" r:id="rId1"/>
  </p:sldLayoutIdLst>
</p:sldMaster>`;

const slideLayoutXml = `${XML_DECL}
<p:sldLayout xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}" type="blank" preserve="1">
  <p:cSld name="En blanco">
    <p:spTree>
      ${GROUP_TREE}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`;

const notesMasterXml = `${XML_DECL}
<p:notesMaster xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">
  <p:cSld>
    <p:bg>
      <p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef>
    </p:bg>
    <p:spTree>
      ${GROUP_TREE}
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Marcador de encabezado"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="hdr" sz="quarter"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="0" y="0"/><a:ext cx="2971800" cy="457200"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
        <p:txBody>
          <a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"/>
          <a:lstStyle><a:lvl1pPr algn="l"><a:defRPr sz="1200"/></a:lvl1pPr></a:lstStyle>
          <a:p><a:endParaRPr lang="es-ES"/></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="3" name="Marcador de fecha"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="dt" idx="1"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="3884613" y="0"/><a:ext cx="2971800" cy="457200"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
        <p:txBody>
          <a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"/>
          <a:lstStyle><a:lvl1pPr algn="r"><a:defRPr sz="1200"/></a:lvl1pPr></a:lstStyle>
          <a:p><a:endParaRPr lang="es-ES"/></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="4" name="Marcador de imagen de diapositiva"/>
          <p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="685800" y="685800"/><a:ext cx="5486400" cy="3086100"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          <a:noFill/>
          <a:ln w="12700"><a:solidFill><a:prstClr val="black"/></a:solidFill></a:ln>
        </p:spPr>
        <p:txBody>
          <a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"/>
          <a:lstStyle/>
          <a:p><a:endParaRPr lang="es-ES"/></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="5" name="Marcador de notas"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="685800" y="4343400"/><a:ext cx="5486400" cy="4114800"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
        <p:txBody>
          <a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"/>
          <a:lstStyle/>
          <a:p><a:endParaRPr lang="es-ES"/></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="6" name="Marcador de pie"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="ftr" sz="quarter" idx="4"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="0" y="8685213"/><a:ext cx="2971800" cy="457200"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
        <p:txBody>
          <a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="b"/>
          <a:lstStyle><a:lvl1pPr algn="l"><a:defRPr sz="1200"/></a:lvl1pPr></a:lstStyle>
          <a:p><a:endParaRPr lang="es-ES"/></a:p>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="7" name="Marcador de número de diapositiva"/>
          <p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>
          <p:nvPr><p:ph type="sldNum" sz="quarter" idx="5"/></p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm><a:off x="3884613" y="8685213"/><a:ext cx="2971800" cy="457200"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
        <p:txBody>
          <a:bodyPr vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="b"/>
          <a:lstStyle><a:lvl1pPr algn="r"><a:defRPr sz="1200"/></a:lvl1pPr></a:lstStyle>
          <a:p><a:endParaRPr lang="es-ES"/></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
  ${CLR_MAP}
  <p:notesStyle>
    <a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1">
      <a:defRPr sz="1200" kern="1200">
        <a:solidFill><a:schemeClr val="tx1"/></a:solidFill>
        <a:latin typeface="+mn-lt"/>
        <a:ea typeface="+mn-ea"/>
        <a:cs typeface="+mn-cs"/>
      </a:defRPr>
    </a:lvl1pPr>
  </p:notesStyle>
</p:notesMaster>`;

const presentationXml = `${XML_DECL}
<p:presentation xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}" saveSubsetFonts="1">
  <p:sldMasterIdLst>
    <p:sldMasterId id="2147483648" r:id="rId1"/>
  </p:sldMasterIdLst>
  <p:notesMasterIdLst>
    <p:notesMasterId r:id="rId8"/>
  </p:notesMasterIdLst>
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId2"/>
    <p:sldId id="257" r:id="rId3"/>
    <p:sldId id="258" r:id="rId4"/>
    <p:sldId id="259" r:id="rId5"/>
    <p:sldId id="260" r:id="rId6"/>
    <p:sldId id="261" r:id="rId7"/>
  </p:sldIdLst>
  <p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`;

const presPropsXml = `${XML_DECL}
<p:presentationPr xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"/>`;

const viewPropsXml = `${XML_DECL}
<p:viewPr xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}" lastView="sldView">
  <p:normalViewPr horzBarState="maximized">
    <p:restoredLeft sz="20000" autoAdjust="0"/>
    <p:restoredTop sz="80000" autoAdjust="0"/>
  </p:normalViewPr>
</p:viewPr>`;

const tableStylesXml = `${XML_DECL}
<a:tblStyleLst xmlns:a="${NS_A}" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`;

const corePropertiesXml = `${XML_DECL}
<cp:coreProperties xmlns:cp="${NS_CP}" xmlns:dc="${NS_DC}" xmlns:dcterms="${NS_DCTERMS}" xmlns:dcmitype="${NS_DCMITYPE}" xmlns:xsi="${NS_XSI}">
  <dc:title>Visor Universal · Presentación de muestra</dc:title>
  <dc:creator>Visor Universal</dc:creator>
  <cp:lastModifiedBy>Visor Universal</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">2026-12-05T12:00:00Z</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-05T12:00:00Z</dcterms:modified>
  <dc:language>es-ES</dc:language>
  <cp:keywords>OOXML, PPTX, Visor Universal, presentación</cp:keywords>
  <dc:description>Presentación de 6 diapositivas generada programáticamente, con imagen PNG embebida y notas del orador.</dc:description>
</cp:coreProperties>`;

const appPropertiesXml = `${XML_DECL}
<Properties xmlns="${NS_EP}" xmlns:vt="${NS_VT}">
  <TotalTime>0</TotalTime>
  <Words>260</Words>
  <Application>Visor Universal</Application>
  <PresentationFormat>Widescreen</PresentationFormat>
  <Paragraphs>64</Paragraphs>
  <Slides>6</Slides>
  <Notes>4</Notes>
  <HiddenSlides>0</HiddenSlides>
  <MMClips>0</MMClips>
  <ScaleCrop>false</ScaleCrop>
  <HeadingPairs>
    <vt:vector size="2" baseType="variant">
      <vt:variant><vt:lpstr>Tema</vt:lpstr></vt:variant>
      <vt:variant><vt:i4>1</vt:i4></vt:variant>
    </vt:vector>
  </HeadingPairs>
  <TitlesOfParts>
    <vt:vector size="1" baseType="lpstr">
      <vt:lpstr>Visor Universal</vt:lpstr>
    </vt:vector>
  </TitlesOfParts>
  <Company>Visor Universal</Company>
  <LinksUpToDate>false</LinksUpToDate>
  <SharedDoc>false</SharedDoc>
  <HyperlinksChanged>false</HyperlinksChanged>
  <AppVersion>16.0000</AppVersion>
</Properties>`;

function rels(items) {
  return `${XML_DECL}
<Relationships xmlns="${NS_PKG_REL}">
  ${items
    .map(
      (item) =>
        `<Relationship Id="${item.id}" Type="${item.type}" Target="${esc(item.target)}"/>`
    )
    .join('\n  ')}
</Relationships>`;
}

const rootRels = rels([
  { id: 'rId1', type: RT.officeDocument, target: 'ppt/presentation.xml' },
  { id: 'rId2', type: RT.core, target: 'docProps/core.xml' },
  { id: 'rId3', type: RT.app, target: 'docProps/app.xml' }
]);

const presentationRels = rels([
  { id: 'rId1', type: RT.slideMaster, target: 'slideMasters/slideMaster1.xml' },
  { id: 'rId2', type: RT.slide, target: 'slides/slide1.xml' },
  { id: 'rId3', type: RT.slide, target: 'slides/slide2.xml' },
  { id: 'rId4', type: RT.slide, target: 'slides/slide3.xml' },
  { id: 'rId5', type: RT.slide, target: 'slides/slide4.xml' },
  { id: 'rId6', type: RT.slide, target: 'slides/slide5.xml' },
  { id: 'rId7', type: RT.slide, target: 'slides/slide6.xml' },
  { id: 'rId8', type: RT.notesMaster, target: 'notesMasters/notesMaster1.xml' },
  { id: 'rId9', type: RT.presProps, target: 'presProps.xml' },
  { id: 'rId10', type: RT.viewProps, target: 'viewProps.xml' },
  { id: 'rId11', type: RT.tableStyles, target: 'tableStyles.xml' },
  { id: 'rId12', type: RT.theme, target: 'theme/theme1.xml' }
]);

const slideMasterRels = rels([
  { id: 'rId1', type: RT.slideLayout, target: '../slideLayouts/slideLayout1.xml' },
  { id: 'rId2', type: RT.theme, target: '../theme/theme1.xml' }
]);

const slideLayoutRels = rels([
  { id: 'rId1', type: RT.slideMaster, target: '../slideMasters/slideMaster1.xml' }
]);

const notesMasterRels = rels([
  { id: 'rId1', type: RT.theme, target: '../theme/theme2.xml' }
]);

const slideXmls = [slide1, slide2, slide3, slide4, slide5, slide6];

// Relaciones por diapositiva: patrón + notas y, en la 5, la imagen.
const slideNotesMap = new Map([
  [1, 1],
  [3, 2],
  [5, 3],
  [6, 4]
]);

const slideRels = slideXmls.map((_, index) => {
  const slideNumber = index + 1;
  const items = [
    {
      id: 'rId1',
      type: RT.slideLayout,
      target: '../slideLayouts/slideLayout1.xml'
    }
  ];
  if (slideNumber === 5) {
    items.push({ id: 'rId2', type: RT.image, target: '../media/image1.png' });
  }
  const notesIndex = slideNotesMap.get(slideNumber);
  if (notesIndex) {
    items.push({
      id: slideNumber === 5 ? 'rId3' : 'rId2',
      type: RT.notesSlide,
      target: `../notesSlides/notesSlide${notesIndex}.xml`
    });
  }
  return rels(items);
});

const notesSlides = [...slideNotesMap.entries()].map(([slideNumber, notesIndex]) =>
  notesSlideXml(slideNumber, notes.get(slideNumber))
);

const notesIndexToSlide = new Map(
  [...slideNotesMap.entries()].map(([slideNumber, notesIndex]) => [
    notesIndex,
    slideNumber
  ])
);

const notesSlideRels = notesSlides.map((_, index) => {
  const slideNumber = notesIndexToSlide.get(index + 1);
  return rels([
    {
      id: 'rId1',
      type: RT.notesMaster,
      target: '../notesMasters/notesMaster1.xml'
    },
    { id: 'rId2', type: RT.slide, target: `../slides/slide${slideNumber}.xml` }
  ]);
});

/* ------------------------------------------------------------------ */
/* Tipos de contenido                                                  */
/* ------------------------------------------------------------------ */

const contentTypesXml = `${XML_DECL}
<Types xmlns="${NS_CT}">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  <Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  <Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>
  <Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>
  <Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>
  ${slideXmls
    .map(
      (_, index) =>
        `<Override PartName="/ppt/slides/slide${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    )
    .join('\n  ')}
  ${notesSlides
    .map(
      (_, index) =>
        `<Override PartName="/ppt/notesSlides/notesSlide${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`
    )
    .join('\n  ')}
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

/* ------------------------------------------------------------------ */
/* Escritor ZIP mínimo (deflate + CRC-32)                              */
/* ------------------------------------------------------------------ */

// Fecha DOS fija para que el archivo sea reproducible: 5 de diciembre de 2026, 12:00.
const DOS_TIME = (12 << 11) | (0 << 5) | 0;
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 5;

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
/* Validación interna y escritura                                      */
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

const png = buildDashboardPng();
if (png.readUInt32BE(0) !== 0x89504e47 || png.readUInt32BE(4) !== 0x0d0a1a0a) {
  throw new Error('El PNG generado no tiene la firma correcta');
}

const files = {
  '[Content_Types].xml': contentTypesXml,
  '_rels/.rels': rootRels,
  'docProps/core.xml': corePropertiesXml,
  'docProps/app.xml': appPropertiesXml,
  'ppt/presentation.xml': presentationXml,
  'ppt/_rels/presentation.xml.rels': presentationRels,
  'ppt/presProps.xml': presPropsXml,
  'ppt/viewProps.xml': viewPropsXml,
  'ppt/tableStyles.xml': tableStylesXml,
  'ppt/theme/theme1.xml': themeXml,
  'ppt/theme/theme2.xml': notesThemeXml,
  'ppt/slideMasters/slideMaster1.xml': slideMasterXml,
  'ppt/slideMasters/_rels/slideMaster1.xml.rels': slideMasterRels,
  'ppt/slideLayouts/slideLayout1.xml': slideLayoutXml,
  'ppt/slideLayouts/_rels/slideLayout1.xml.rels': slideLayoutRels,
  'ppt/notesMasters/notesMaster1.xml': notesMasterXml,
  'ppt/notesMasters/_rels/notesMaster1.xml.rels': notesMasterRels,
  'ppt/media/image1.png': png
};

slideXmls.forEach((xml, index) => {
  files[`ppt/slides/slide${index + 1}.xml`] = xml;
  files[`ppt/slides/_rels/slide${index + 1}.xml.rels`] = slideRels[index];
});

notesSlides.forEach((xml, index) => {
  files[`ppt/notesSlides/notesSlide${index + 1}.xml`] = xml;
  files[`ppt/notesSlides/_rels/notesSlide${index + 1}.xml.rels`] =
    notesSlideRels[index];
});

for (const [name, xml] of Object.entries(files)) {
  if (Buffer.isBuffer(xml)) {
    continue;
  }
  assertBalancedXml(xml, name);
}

const allSlideXml = slideXmls.join('\n');
const tableRows = (slide4.match(/<a:tr /g) || []).length;
const tableCells = (slide4.match(/<a:tc>/g) || []).length;
const notesCount = notesSlides.length;

const checks = [
  [slideXmls.length === 6, `deben existir 6 diapositivas (hay ${slideXmls.length})`],
  [notesCount >= 3, `deben existir al menos 3 notas del orador (hay ${notesCount})`],
  [
    presentationXml.includes(`cx="${SLIDE_W}" cy="${SLIDE_H}"`),
    'la presentación debe ser 16:9'
  ],
  [slide1.includes('<a:gradFill rotWithShape="1">'), 'la portada debe tener degradado'],
  [slide1.includes('Visor Universal'), 'falta el título de la portada'],
  [slide1.includes('sin fricción'), 'falta el subtítulo de la portada'],
  [slide2.includes('Agenda de la sesión'), 'falta el título de la agenda'],
  [(slide2.match(/<a:buChar/g) || []).length >= 6, 'la agenda debe tener 6 viñetas'],
  [slide3.includes('Visor nativo') && slide3.includes('Visor web'), 'falta la comparativa'],
  [
    (slide3.match(/<a:prstGeom prst="roundRect"/g) || []).length >= 2,
    'faltan las tarjetas redondeadas'
  ],
  [tableRows === 4, `la tabla debe tener 4 filas (hay ${tableRows})`],
  [tableCells === 12, `la tabla debe tener 12 celdas (hay ${tableCells})`],
  [slide4.includes('val="1E3A8A"'), 'la cabecera de la tabla debe estar coloreada'],
  [slide5.includes('r:embed="rId2"'), 'la imagen debe estar enlazada con r:embed'],
  [slide6.includes('En resumen'), 'falta el título del cierre'],
  [slide6.includes('Gracias por acompañarnos'), 'falta la despedida'],
  [
    notesSlides.every((xml) => xml.includes('Notas') === false && xml.includes('a:t>')),
    'las notas deben contener texto'
  ],
  [
    notesSlides.some((xml) => xml.includes('Bienvenida')),
    'faltan las notas de la portada'
  ],
  [allSlideXml.includes('á') && allSlideXml.includes('é'), 'faltan acentos españoles'],
  [allSlideXml.includes('×'), 'falta el signo de multiplicación'],
  [!Object.values(files).some((value) => !Buffer.isBuffer(value) && value.includes('undefined')), 'hay texto undefined en el paquete']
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

console.log(`PPTX generado: ${outputPath}`);
console.log(
  `Tamaño: ${zip.length} bytes · Entradas: ${Object.keys(files).length} · ` +
    `Diapositivas: 6 · Notas: ${notesCount}`
);
console.log(
  `Validación interna: 16:9, degradado en portada, ${tableRows}×3 en tabla, ` +
    `tarjetas redondeadas, PNG ${png.length} bytes, acentos y notas del orador.`
);
