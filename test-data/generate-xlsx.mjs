#!/usr/bin/env node
/**
 * Genera muestras de prueba para el plugin Visor Excel y CSV:
 *   - muestra-excel.xlsx  (3 hojas, estilos, fórmulas y referencias entre hojas)
 *   - muestra-datos.csv   (120 filas, delimitador ';', UTF-8 con BOM y acentos)
 *
 * Ejecutar con:
 *   node generate-xlsx.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const xlsxPath = path.join(__dirname, 'muestra-excel.xlsx');
const csvPath = path.join(__dirname, 'muestra-datos.csv');

const CURRENCY_FMT = '#,##0.00 "€"';
const PERCENT_FMT = '0.0%';
const DATE_FMT = 'dd/mm/yyyy';
const INTEGER_FMT = '#,##0';

const COLORS = {
  title: 'FF0B5394',
  header: 'FF1F4E79',
  section: 'FF2E75B6',
  band: 'FFF2F7FB',
  bandAlt: 'FFF7FAFD',
  summary: 'FFDDEBF7',
  total: 'FFB4C6E7',
  border: 'FFB4C6E7',
  white: 'FFFFFFFF',
  text: 'FF1F2937',
  muted: 'FF595959',
  green: 'FFE2F0D9',
  yellow: 'FFFFF2CC',
  red: 'FFFCE4D6',
  blueSoft: 'FFDDEBF7',
  graySoft: 'FFF2F2F2'
};

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: COLORS.border } },
  left: { style: 'thin', color: { argb: COLORS.border } },
  bottom: { style: 'thin', color: { argb: COLORS.border } },
  right: { style: 'thin', color: { argb: COLORS.border } }
};

function makeFont({ size = 11, bold = false, italic = false, color = COLORS.text } = {}) {
  return {
    name: 'Calibri',
    family: 2,
    size,
    bold,
    italic,
    color: { argb: color }
  };
}

function makeFill(argb) {
  return {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb }
  };
}

function styleCell(cell, options = {}) {
  if (options.fillColor) {
    cell.fill = makeFill(options.fillColor);
  }
  if (options.font) {
    cell.font = options.font;
  }
  if (options.alignment) {
    cell.alignment = options.alignment;
  }
  if (options.border) {
    cell.border = options.border;
  }
  if (options.numFmt) {
    cell.numFmt = options.numFmt;
  }
}

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function isoDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDateEs(date) {
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getUTCFullYear()}`;
}

function escapeCsv(value) {
  const text = String(value);
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatDecimalEs(value) {
  return round2(value).toFixed(2).replace('.', ',');
}

/* ================================================================== */
/* Datos                                                              */
/* ================================================================== */

const salesRows = [
  { dept: 'Comercial', category: 'Software', product: 'Licencia Visor Pro', channel: 'Online', units: 12, price: 199.0, margin: 0.32 },
  { dept: 'Marketing', category: 'Hardware', product: 'Monitor 27 pulgadas, IPS', channel: 'Tienda', units: 8, price: 249.9, margin: 0.28 },
  { dept: 'Tecnología', category: 'Hardware', product: 'Teclado mecánico', channel: 'Online', units: 25, price: 89.9, margin: 0.41 },
  { dept: 'Operaciones', category: 'Formación', product: 'Formación avanzada', channel: 'Partner', units: 40, price: 450.0, margin: 0.22 },
  { dept: 'Finanzas', category: 'Infraestructura', product: 'Servidor edge', channel: 'Distribuidor', units: 6, price: 1250.0, margin: 0.18 },
  { dept: 'Recursos Humanos', category: 'Soporte', product: 'Soporte premium', channel: 'Online', units: 18, price: 320.0, margin: 0.35 },
  { dept: 'Logística', category: 'Consultoría', product: 'Consultoría de migración', channel: 'Partner', units: 9, price: 780.0, margin: 0.3 },
  { dept: 'Atención al Cliente', category: 'Licencias', product: 'Licencia Markdown', channel: 'Online', units: 22, price: 149.0, margin: 0.38 },
  { dept: 'I+D', category: 'Hardware', product: 'Cámara web Full HD', channel: 'Tienda', units: 15, price: 79.9, margin: 0.26 },
  { dept: 'Dirección', category: 'Servicios', product: 'Silla ergonómica', channel: 'Distribuidor', units: 10, price: 189.0, margin: 0.33 },
  { dept: 'Comercial', category: 'Formación', product: 'Curso de accesibilidad', channel: 'Online', units: 30, price: 120.0, margin: 0.45 },
  { dept: 'Marketing', category: 'Hardware', product: 'Tablet creativa', channel: 'Tienda', units: 14, price: 399.0, margin: 0.29 },
  { dept: 'Tecnología', category: 'Servicios', product: 'Auditoría de seguridad', channel: 'Partner', units: 5, price: 650.0, margin: 0.24 },
  { dept: 'Operaciones', category: 'Hardware', product: 'Impresora láser', channel: 'Distribuidor', units: 7, price: 229.0, margin: 0.27 },
  { dept: 'Finanzas', category: 'Licencias', product: 'Suscripción anual', channel: 'Online', units: 20, price: 99.0, margin: 0.4 },
  { dept: 'Recursos Humanos', category: 'Formación', product: 'Taller de datos', channel: 'Online', units: 11, price: 180.0, margin: 0.31 },
  { dept: 'Logística', category: 'Infraestructura', product: 'Router WiFi 6', channel: 'Distribuidor', units: 16, price: 129.9, margin: 0.36 },
  { dept: 'Atención al Cliente', category: 'Soporte', product: 'Mantenimiento trimestral', channel: 'Partner', units: 13, price: 540.0, margin: 0.21 }
];

const salesUnits = salesRows.reduce((sum, row) => sum + row.units, 0);
const salesTotal = round2(salesRows.reduce((sum, row) => sum + row.units * row.price, 0));
const salesAverage = round2(salesTotal / salesRows.length);
const salesUnitsAverage = round2(salesUnits / salesRows.length);
const salesMarginAverage = salesRows.reduce((sum, row) => sum + row.margin, 0) / salesRows.length;
const objectiveMet = salesTotal >= 25000;

const employees = [
  { name: 'Ana García', dept: 'Comercial', city: 'Madrid', status: 'Activo', date: '2021-03-15', salary: 36000, performance: 0.92, project: 'Visor Universal' },
  { name: 'Luis Fernández', dept: 'Marketing', city: 'Barcelona', status: 'Teletrabajo', date: '2020-06-01', salary: 33500, performance: 0.81, project: 'Portal cliente' },
  { name: 'Marta Sánchez', dept: 'Tecnología', city: 'Valencia', status: 'Activo', date: '2019-11-20', salary: 47000, performance: 0.88, project: 'Migración cloud' },
  { name: 'Raúl Romero', dept: 'Operaciones', city: 'Sevilla', status: 'Vacaciones', date: '2022-01-10', salary: 39000, performance: 0.75, project: 'Automatización' },
  { name: 'Elena Navarro', dept: 'Finanzas', city: 'Bilbao', status: 'Activo', date: '2018-09-03', salary: 51000, performance: 0.95, project: 'Data lake' },
  { name: 'Javier Torres', dept: 'Recursos Humanos', city: 'Málaga', status: 'Teletrabajo', date: '2023-02-14', salary: 31500, performance: 0.79, project: 'Onboarding' },
  { name: 'Lucía Ramírez', dept: 'Logística', city: 'Zaragoza', status: 'Activo', date: '2021-07-19', salary: 37000, performance: 0.86, project: 'ERP' },
  { name: 'Pablo Molina', dept: 'Atención al Cliente', city: 'Granada', status: 'Baja temporal', date: '2022-10-05', salary: 29000, performance: 0.7, project: 'Soporte 24/7' },
  { name: 'Sara Ortega', dept: 'Comercial', city: 'Madrid', status: 'Activo', date: '2020-04-27', salary: 42000, performance: 0.9, project: 'Expansión' },
  { name: 'Diego Castro', dept: 'Marketing', city: 'Barcelona', status: 'Vacaciones', date: '2024-01-22', salary: 30000, performance: 0.83, project: 'Campaña 2026' },
  { name: 'Carmen Rubio', dept: 'Tecnología', city: 'Valencia', status: 'Activo', date: '2017-12-11', salary: 58000, performance: 0.97, project: 'Seguridad' },
  { name: 'Álvaro Serrano', dept: 'Operaciones', city: 'Sevilla', status: 'Teletrabajo', date: '2021-05-18', salary: 35000, performance: 0.74, project: 'Inventario' },
  { name: 'Inés Domínguez', dept: 'Finanzas', city: 'Bilbao', status: 'Activo', date: '2019-03-08', salary: 49000, performance: 0.89, project: 'Presupuestos' },
  { name: 'Raúl Gil', dept: 'Recursos Humanos', city: 'Málaga', status: 'Excedencia', date: '2022-08-30', salary: 32000, performance: 0.8, project: 'Talento' },
  { name: 'Paula Vidal', dept: 'Logística', city: 'Zaragoza', status: 'Activo', date: '2020-12-01', salary: 38000, performance: 0.87, project: 'Almacenes' },
  { name: 'Sergio León', dept: 'Atención al Cliente', city: 'Granada', status: 'Teletrabajo', date: '2023-06-12', salary: 29500, performance: 0.72, project: 'Calidad' },
  { name: 'Natalia Herrera', dept: 'Comercial', city: 'Madrid', status: 'Vacaciones', date: '2018-02-19', salary: 45000, performance: 0.94, project: 'Cuentas clave' },
  { name: 'Hugo Medina', dept: 'Marketing', city: 'Barcelona', status: 'Activo', date: '2021-09-06', salary: 34000, performance: 0.76, project: 'Contenidos' },
  { name: 'Irene Cortés', dept: 'Tecnología', city: 'Valencia', status: 'Activo', date: '2019-07-15', salary: 52000, performance: 0.91, project: 'Plataforma' },
  { name: 'Adrián Vargas', dept: 'Operaciones', city: 'Sevilla', status: 'Baja temporal', date: '2022-04-04', salary: 33000, performance: 0.68, project: 'Procesos' },
  { name: 'Clara Reyes', dept: 'Finanzas', city: 'Bilbao', status: 'Activo', date: '2017-10-23', salary: 61000, performance: 0.96, project: 'Tesorería' },
  { name: 'Óscar Campos', dept: 'Recursos Humanos', city: 'Málaga', status: 'Activo', date: '2020-01-13', salary: 40000, performance: 0.78, project: 'Cultura' },
  { name: 'Marina Iglesias', dept: 'Logística', city: 'Zaragoza', status: 'Teletrabajo', date: '2023-03-27', salary: 36000, performance: 0.85, project: 'Rutas' },
  { name: 'Víctor Pastor', dept: 'Atención al Cliente', city: 'Granada', status: 'Activo', date: '2021-11-08', salary: 31000, performance: 0.73, project: 'Satisfacción' },
  { name: 'Teresa Cano', dept: 'Comercial', city: 'Madrid', status: 'Activo', date: '2019-05-21', salary: 43000, performance: 0.82, project: 'Partners' }
];

const statusOrder = ['Activo', 'Teletrabajo', 'Vacaciones', 'Baja temporal', 'Excedencia'];
const statusCounts = Object.fromEntries(
  statusOrder.map((status) => [status, employees.filter((employee) => employee.status === status).length])
);
const activeEmployees = statusCounts.Activo;

/* ================================================================== */
/* Libro Excel                                                        */
/* ================================================================== */

const workbook = new ExcelJS.Workbook();
workbook.creator = 'Visor Universal';
workbook.lastModifiedBy = 'Visor Universal';
workbook.created = new Date('2026-12-05T09:00:00Z');
workbook.modified = new Date('2026-12-05T09:00:00Z');
workbook.title = 'Muestra Excel 2026';
workbook.subject = 'Datos de prueba para el plugin Visor Excel y CSV';
workbook.company = 'Visor Universal';

/* ------------------------- Ventas 2026 ---------------------------- */

const salesSheet = workbook.addWorksheet('Ventas 2026', {
  views: [{ state: 'frozen', xSplit: 0, ySplit: 4 }]
});
[22, 16, 30, 14, 12, 18, 16, 12, 15].forEach((width, index) => {
  salesSheet.getColumn(index + 1).width = width;
});

salesSheet.mergeCells('A1:I1');
salesSheet.getCell('A1').value = 'Ventas 2026 — Informe de departamentos';
styleCell(salesSheet.getCell('A1'), {
  fillColor: COLORS.title,
  font: makeFont({ size: 20, bold: true, color: COLORS.white }),
  alignment: { horizontal: 'center', vertical: 'middle' }
});
salesSheet.getRow(1).height = 34;

salesSheet.mergeCells('A2:I2');
salesSheet.getCell('A2').value = 'Datos de demostración · Moneda: EUR · Periodo: enero–diciembre 2026';
styleCell(salesSheet.getCell('A2'), {
  fillColor: COLORS.band,
  font: makeFont({ size: 10.5, italic: true, color: COLORS.muted }),
  alignment: { horizontal: 'center', vertical: 'middle' }
});
salesSheet.getRow(2).height = 22;
salesSheet.getRow(3).height = 8;

const salesHeaders = [
  'Departamento',
  'Categoría',
  'Producto',
  'Canal',
  'Unidades',
  'Precio unitario (EUR)',
  'Total (EUR)',
  'Margen (%)',
  'Clasificación'
];
salesHeaders.forEach((value, index) => {
  const cell = salesSheet.getCell(4, index + 1);
  cell.value = value;
  styleCell(cell, {
    fillColor: COLORS.header,
    font: makeFont({ size: 11, bold: true, color: COLORS.white }),
    alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    border: THIN_BORDER
  });
});
salesSheet.getRow(4).height = 30;

const classificationFill = (value) => (value === 'Alta' ? COLORS.green : COLORS.yellow);

salesRows.forEach((row, index) => {
  const rowNumber = 5 + index;
  const total = round2(row.units * row.price);
  const classification = row.margin >= 0.3 ? 'Alta' : 'Estándar';

  salesSheet.getCell(rowNumber, 1).value = row.dept;
  salesSheet.getCell(rowNumber, 2).value = row.category;
  salesSheet.getCell(rowNumber, 3).value = row.product;
  salesSheet.getCell(rowNumber, 4).value = row.channel;
  salesSheet.getCell(rowNumber, 5).value = row.units;
  salesSheet.getCell(rowNumber, 6).value = row.price;
  salesSheet.getCell(rowNumber, 7).value = { formula: `E${rowNumber}*F${rowNumber}`, result: total };
  salesSheet.getCell(rowNumber, 8).value = row.margin;
  salesSheet.getCell(rowNumber, 9).value = {
    formula: `IF(H${rowNumber}>=0.3,"Alta","Estándar")`,
    result: classification
  };

  for (let column = 1; column <= 9; column += 1) {
    const cell = salesSheet.getCell(rowNumber, column);
    styleCell(cell, {
      fillColor: index % 2 === 0 ? undefined : COLORS.band,
      font: makeFont({ size: 10.5 }),
      alignment: {
        vertical: 'middle',
        horizontal: column >= 5 && column <= 8 ? 'right' : column === 9 ? 'center' : 'left',
        wrapText: column === 3
      },
      border: THIN_BORDER
    });
  }
  salesSheet.getCell(rowNumber, 5).numFmt = INTEGER_FMT;
  salesSheet.getCell(rowNumber, 6).numFmt = CURRENCY_FMT;
  salesSheet.getCell(rowNumber, 7).numFmt = CURRENCY_FMT;
  salesSheet.getCell(rowNumber, 8).numFmt = PERCENT_FMT;
  styleCell(salesSheet.getCell(rowNumber, 9), {
    fillColor: classificationFill(classification),
    font: makeFont({ size: 10.5, bold: true }),
    alignment: { horizontal: 'center', vertical: 'middle' },
    border: THIN_BORDER
  });
  salesSheet.getRow(rowNumber).height = 21;
});

salesSheet.autoFilter = 'A4:I22';

salesSheet.mergeCells('A24:D24');
salesSheet.getCell('A24').value = 'Total general';
salesSheet.getCell('E24').value = { formula: 'SUM(E5:E22)', result: salesUnits };
salesSheet.getCell('G24').value = { formula: 'SUM(G5:G22)', result: salesTotal };
salesSheet.getCell('I24').value = {
  formula: 'IF(G24>=25000,"Conseguido","Pendiente")',
  result: objectiveMet ? 'Conseguido' : 'Pendiente'
};

salesSheet.mergeCells('A25:D25');
salesSheet.getCell('A25').value = 'Promedio por operación';
salesSheet.getCell('E25').value = { formula: 'AVERAGE(E5:E22)', result: salesUnitsAverage };
salesSheet.getCell('G25').value = { formula: 'AVERAGE(G5:G22)', result: salesAverage };
salesSheet.getCell('H25').value = { formula: 'AVERAGE(H5:H22)', result: salesMarginAverage };

for (const rowNumber of [24, 25]) {
  for (let column = 1; column <= 9; column += 1) {
    const cell = salesSheet.getCell(rowNumber, column);
    styleCell(cell, {
      fillColor: COLORS.summary,
      font: makeFont({ size: 11, bold: true }),
      alignment: { vertical: 'middle', horizontal: column >= 5 ? 'right' : 'left' },
      border: THIN_BORDER
    });
  }
  salesSheet.getRow(rowNumber).height = 24;
}
salesSheet.getCell('E24').numFmt = INTEGER_FMT;
salesSheet.getCell('G24').numFmt = CURRENCY_FMT;
salesSheet.getCell('G25').numFmt = CURRENCY_FMT;
salesSheet.getCell('H25').numFmt = PERCENT_FMT;
styleCell(salesSheet.getCell('I24'), {
  fillColor: objectiveMet ? COLORS.green : COLORS.yellow,
  font: makeFont({ size: 11, bold: true }),
  alignment: { horizontal: 'center', vertical: 'middle' },
  border: THIN_BORDER
});

salesSheet.mergeCells('A27:I27');
salesSheet.getCell('A27').value =
  'Documento de demostración generado para Visor Universal · Datos ficticios · Moneda EUR';
styleCell(salesSheet.getCell('A27'), {
  font: makeFont({ size: 10, italic: true, color: COLORS.muted }),
  alignment: { horizontal: 'left', vertical: 'middle' }
});
salesSheet.getRow(27).height = 20;

/* --------------------------- Personal ----------------------------- */

const personalSheet = workbook.addWorksheet('Personal', {
  views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }]
});
[24, 20, 16, 18, 15, 18, 16, 26].forEach((width, index) => {
  personalSheet.getColumn(index + 1).width = width;
});

const personalHeaders = [
  'Empleado',
  'Departamento',
  'Ciudad',
  'Estado',
  'Fecha de alta',
  'Salario (EUR)',
  'Rendimiento (%)',
  'Proyecto'
];
personalHeaders.forEach((value, index) => {
  const cell = personalSheet.getCell(1, index + 1);
  cell.value = value;
  styleCell(cell, {
    fillColor: COLORS.header,
    font: makeFont({ size: 11, bold: true, color: COLORS.white }),
    alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    border: THIN_BORDER
  });
});
personalSheet.getRow(1).height = 30;

const employeeStatusFill = {
  Activo: COLORS.green,
  Teletrabajo: COLORS.blueSoft,
  Vacaciones: COLORS.yellow,
  'Baja temporal': COLORS.red,
  Excedencia: COLORS.graySoft
};

employees.forEach((employee, index) => {
  const rowNumber = 2 + index;
  personalSheet.getCell(rowNumber, 1).value = employee.name;
  personalSheet.getCell(rowNumber, 2).value = employee.dept;
  personalSheet.getCell(rowNumber, 3).value = employee.city;
  personalSheet.getCell(rowNumber, 4).value = employee.status;
  personalSheet.getCell(rowNumber, 5).value = isoDate(employee.date);
  personalSheet.getCell(rowNumber, 6).value = employee.salary;
  personalSheet.getCell(rowNumber, 7).value = employee.performance;
  personalSheet.getCell(rowNumber, 8).value = employee.project;

  for (let column = 1; column <= 8; column += 1) {
    styleCell(personalSheet.getCell(rowNumber, column), {
      fillColor: index % 2 === 0 ? undefined : COLORS.bandAlt,
      font: makeFont({ size: 10.5 }),
      alignment: {
        vertical: 'middle',
        horizontal: column === 6 || column === 7 ? 'right' : 'left'
      },
      border: THIN_BORDER
    });
  }
  personalSheet.getCell(rowNumber, 5).numFmt = DATE_FMT;
  personalSheet.getCell(rowNumber, 6).numFmt = CURRENCY_FMT;
  personalSheet.getCell(rowNumber, 7).numFmt = PERCENT_FMT;
  styleCell(personalSheet.getCell(rowNumber, 4), {
    fillColor: employeeStatusFill[employee.status] ?? COLORS.graySoft,
    font: makeFont({ size: 10.5, bold: true }),
    alignment: { horizontal: 'center', vertical: 'middle' },
    border: THIN_BORDER
  });
  personalSheet.getRow(rowNumber).height = 20;
});

personalSheet.autoFilter = 'A1:H26';

/* ---------------------------- Resumen ----------------------------- */

const summarySheet = workbook.addWorksheet('Resumen', {
  views: [{ state: 'frozen', xSplit: 0, ySplit: 4 }]
});
[36, 20, 16, 54].forEach((width, index) => {
  summarySheet.getColumn(index + 1).width = width;
});

summarySheet.mergeCells('A1:D1');
summarySheet.getCell('A1').value = 'Resumen ejecutivo 2026';
styleCell(summarySheet.getCell('A1'), {
  fillColor: COLORS.title,
  font: makeFont({ size: 20, bold: true, color: COLORS.white }),
  alignment: { horizontal: 'center', vertical: 'middle' }
});
summarySheet.getRow(1).height = 34;

summarySheet.mergeCells('A2:D2');
summarySheet.getCell('A2').value =
  'Indicadores calculados en vivo desde las hojas «Ventas 2026» y «Personal».';
styleCell(summarySheet.getCell('A2'), {
  fillColor: COLORS.band,
  font: makeFont({ size: 10.5, italic: true, color: COLORS.muted }),
  alignment: { horizontal: 'center', vertical: 'middle' }
});
summarySheet.getRow(2).height = 22;
summarySheet.getRow(3).height = 8;

const summaryHeaders = ['Indicador', 'Valor', 'Formato', 'Observaciones'];
summaryHeaders.forEach((value, index) => {
  const cell = summarySheet.getCell(4, index + 1);
  cell.value = value;
  styleCell(cell, {
    fillColor: COLORS.header,
    font: makeFont({ size: 11, bold: true, color: COLORS.white }),
    alignment: { horizontal: 'center', vertical: 'middle' },
    border: THIN_BORDER
  });
});
summarySheet.getRow(4).height = 28;

const kpis = [
  {
    label: 'Total de ventas',
    formula: "'Ventas 2026'!G24",
    result: salesTotal,
    numFmt: CURRENCY_FMT,
    formatLabel: 'EUR',
    note: 'Suma de la hoja Ventas 2026'
  },
  {
    label: 'Unidades vendidas',
    formula: "'Ventas 2026'!E24",
    result: salesUnits,
    numFmt: INTEGER_FMT,
    formatLabel: 'unidades',
    note: 'Unidades acumuladas en la hoja de ventas'
  },
  {
    label: 'Ticket medio',
    formula: "'Ventas 2026'!G25",
    result: salesAverage,
    numFmt: CURRENCY_FMT,
    formatLabel: 'EUR',
    note: 'Promedio por operación'
  },
  {
    label: 'Margen medio',
    formula: "'Ventas 2026'!H25",
    result: salesMarginAverage,
    numFmt: PERCENT_FMT,
    formatLabel: '%',
    note: 'Promedio de márgenes de la hoja de ventas'
  },
  {
    label: 'Objetivo de 25.000 €',
    formula: 'IF(\'Ventas 2026\'!G24>=25000,"Conseguido","Pendiente")',
    result: objectiveMet ? 'Conseguido' : 'Pendiente',
    numFmt: null,
    formatLabel: 'estado',
    note: 'Fórmula IF con referencia entre hojas'
  },
  {
    label: 'Empleados',
    formula: "COUNTA('Personal'!A2:A26)",
    result: employees.length,
    numFmt: INTEGER_FMT,
    formatLabel: 'personas',
    note: 'Recuento de la hoja Personal'
  },
  {
    label: 'Personal activo',
    formula: 'COUNTIF(\'Personal\'!D2:D26,"Activo")',
    result: activeEmployees,
    numFmt: INTEGER_FMT,
    formatLabel: 'personas',
    note: 'Empleados con estado Activo'
  }
];

kpis.forEach((kpi, index) => {
  const rowNumber = 5 + index;
  summarySheet.getCell(rowNumber, 1).value = kpi.label;
  summarySheet.getCell(rowNumber, 2).value = { formula: kpi.formula, result: kpi.result };
  summarySheet.getCell(rowNumber, 3).value = kpi.formatLabel;
  summarySheet.getCell(rowNumber, 4).value = kpi.note;

  for (let column = 1; column <= 4; column += 1) {
    styleCell(summarySheet.getCell(rowNumber, column), {
      fillColor: index % 2 === 0 ? undefined : COLORS.bandAlt,
      font: makeFont({ size: 11, bold: column === 2 }),
      alignment: {
        vertical: 'middle',
        horizontal: column === 2 || column === 3 ? 'center' : 'left'
      },
      border: THIN_BORDER
    });
  }
  if (kpi.numFmt) {
    summarySheet.getCell(rowNumber, 2).numFmt = kpi.numFmt;
  }
  if (kpi.label === 'Objetivo de 25.000 €') {
    styleCell(summarySheet.getCell(rowNumber, 2), {
      fillColor: objectiveMet ? COLORS.green : COLORS.yellow,
      font: makeFont({ size: 11, bold: true }),
      alignment: { horizontal: 'center', vertical: 'middle' },
      border: THIN_BORDER
    });
  }
  summarySheet.getRow(rowNumber).height = 22;
});

summarySheet.mergeCells('A13:D13');
summarySheet.getCell('A13').value = 'Distribución del personal por estado';
styleCell(summarySheet.getCell('A13'), {
  fillColor: COLORS.section,
  font: makeFont({ size: 12, bold: true, color: COLORS.white }),
  alignment: { horizontal: 'left', vertical: 'middle' }
});
summarySheet.getRow(13).height = 26;

const statusHeaders = ['Estado', 'Empleados', '% del total', 'Comentario'];
statusHeaders.forEach((value, index) => {
  const cell = summarySheet.getCell(14, index + 1);
  cell.value = value;
  styleCell(cell, {
    fillColor: COLORS.blueSoft,
    font: makeFont({ size: 10.5, bold: true, color: COLORS.header }),
    alignment: { horizontal: 'center', vertical: 'middle' },
    border: THIN_BORDER
  });
});
summarySheet.getRow(14).height = 24;

const statusComments = {
  Activo: 'Fuerza laboral activa',
  Teletrabajo: 'Trabajo remoto',
  Vacaciones: 'Descanso anual',
  'Baja temporal': 'Incapacidad temporal',
  Excedencia: 'Permiso sin sueldo'
};

statusOrder.forEach((status, index) => {
  const rowNumber = 15 + index;
  summarySheet.getCell(rowNumber, 1).value = status;
  summarySheet.getCell(rowNumber, 2).value = {
    formula: `COUNTIF('Personal'!$D$2:$D$26,A${rowNumber})`,
    result: statusCounts[status]
  };
  summarySheet.getCell(rowNumber, 3).value = {
    formula: `IF($B$10=0,0,B${rowNumber}/$B$10)`,
    result: statusCounts[status] / employees.length
  };
  summarySheet.getCell(rowNumber, 4).value = statusComments[status];

  for (let column = 1; column <= 4; column += 1) {
    styleCell(summarySheet.getCell(rowNumber, column), {
      fillColor: index % 2 === 0 ? undefined : COLORS.bandAlt,
      font: makeFont({ size: 10.5 }),
      alignment: {
        vertical: 'middle',
        horizontal: column === 2 || column === 3 ? 'center' : 'left'
      },
      border: THIN_BORDER
    });
  }
  summarySheet.getCell(rowNumber, 2).numFmt = INTEGER_FMT;
  summarySheet.getCell(rowNumber, 3).numFmt = PERCENT_FMT;
  styleCell(summarySheet.getCell(rowNumber, 1), {
    fillColor: employeeStatusFill[status] ?? COLORS.graySoft,
    font: makeFont({ size: 10.5, bold: true }),
    alignment: { horizontal: 'left', vertical: 'middle' },
    border: THIN_BORDER
  });
  summarySheet.getRow(rowNumber).height = 21;
});

summarySheet.mergeCells('A21:D21');
summarySheet.getCell('A21').value =
  'Los indicadores se recalculan automáticamente al abrir el libro en Excel o al editar las hojas de origen.';
styleCell(summarySheet.getCell('A21'), {
  font: makeFont({ size: 10, italic: true, color: COLORS.muted }),
  alignment: { horizontal: 'left', vertical: 'middle' }
});
summarySheet.getRow(21).height = 20;

/* ================================================================== */
/* CSV español                                                        */
/* ================================================================== */

const csvDepartments = [
  'Comercial',
  'Marketing',
  'Tecnología',
  'Operaciones',
  'Finanzas',
  'Recursos Humanos',
  'Logística',
  'Atención al Cliente'
];
const csvCategories = [
  'Software',
  'Hardware',
  'Servicios',
  'Formación',
  'Infraestructura',
  'Licencias',
  'Consultoría',
  'Soporte'
];
const csvCities = [
  'Madrid',
  'Barcelona',
  'Valencia',
  'Sevilla',
  'Bilbao',
  'Málaga',
  'Zaragoza',
  'Granada'
];
const csvStatuses = ['Pagado', 'Pendiente', 'Enviado', 'Cancelado', 'Reembolsado'];
const csvProducts = [
  'Licencia Visor Pro',
  'Monitor 27 pulgadas, IPS',
  'Teclado mecánico',
  'Formación avanzada',
  'Servidor edge',
  'Soporte premium',
  'Consultoría de migración',
  'Auditoría integral; seguridad',
  'Cámara web Full HD',
  'Silla ergonómica',
  'Curso de accesibilidad',
  'Tablet creativa',
  'Impresora láser',
  'Suscripción anual',
  'Taller de datos',
  'Router WiFi 6',
  'Mantenimiento trimestral',
  'Licencia Markdown',
  'Micrófono USB',
  'Proyector portátil',
  'Disco SSD 2 TB',
  'Maletín de transporte',
  'Panel interactivo',
  'Servicio de backup',
  'Diseño web'
];

const csvHeader = [
  'ID',
  'Fecha',
  'Departamento',
  'Categoría',
  'Producto',
  'Ciudad',
  'Unidades',
  'Precio unitario (€)',
  'Total (€)',
  'Estado'
];
const csvRows = [csvHeader.map(escapeCsv).join(';')];

for (let index = 0; index < 120; index += 1) {
  const date = new Date(Date.UTC(2026, 0, 2 + index));
  const units = 1 + ((index * 13) % 48);
  const price = round2(19.9 + (index % 37) * 4.35 + (index % 3) * 0.15);
  const total = round2(units * price);
  const row = [
    `UV-${String(index + 1).padStart(3, '0')}`,
    formatDateEs(date),
    csvDepartments[(index * 3) % csvDepartments.length],
    csvCategories[(index * 5 + 1) % csvCategories.length],
    csvProducts[(index * 7 + 2) % csvProducts.length],
    csvCities[(index * 3) % csvCities.length],
    String(units),
    formatDecimalEs(price),
    formatDecimalEs(total),
    csvStatuses[(index * 3) % csvStatuses.length]
  ];
  csvRows.push(row.map(escapeCsv).join(';'));
}

const csvText = `\uFEFF${csvRows.join('\r\n')}\r\n`;

/* ================================================================== */
/* Escritura y validación                                             */
/* ================================================================== */

await workbook.xlsx.writeFile(xlsxPath);
fs.writeFileSync(csvPath, csvText, 'utf8');

const readBack = new ExcelJS.Workbook();
await readBack.xlsx.readFile(xlsxPath);
const sheetNames = readBack.worksheets.map((sheet) => sheet.name);
const salesCheck = readBack.getWorksheet('Ventas 2026');
const personalCheck = readBack.getWorksheet('Personal');
const summaryCheck = readBack.getWorksheet('Resumen');

const checks = [
  [sheetNames.join('|') === 'Ventas 2026|Personal|Resumen', `hojas: ${sheetNames.join(', ')}`],
  [salesCheck.getCell('G5').formula === 'E5*F5', 'fórmula =E*F en Ventas G5'],
  [salesCheck.getCell('G24').formula === 'SUM(G5:G22)', 'fórmula SUM en Ventas G24'],
  [salesCheck.getCell('G25').formula === 'AVERAGE(G5:G22)', 'fórmula AVERAGE en Ventas G25'],
  [String(salesCheck.getCell('I24').formula).includes('IF('), 'fórmula IF en Ventas I24'],
  [String(salesCheck.getCell('F5').numFmt).includes('€'), 'formato EUR en Ventas F5'],
  [String(salesCheck.getCell('H5').numFmt).includes('%'), 'formato % en Ventas H5'],
  [String(salesCheck.getCell('A4').fill?.fgColor?.argb).endsWith('1F4E79'), 'cabecera azul en Ventas'],
  [String(salesCheck.getCell('A4').font?.color?.argb).endsWith('FFFFFF'), 'texto blanco en cabecera'],
  [employees.length === 25, `Personal: ${employees.length} empleados`],
  [personalCheck.getCell('A2').value === employees[0].name, 'primer empleado en Personal'],
  [personalCheck.getCell('A26').value === employees[24].name, 'último empleado en Personal'],
  [String(summaryCheck.getCell('B5').formula).includes("'Ventas 2026'!G24"), 'referencia entre hojas G24'],
  [String(summaryCheck.getCell('B10').formula).includes('COUNTA'), 'COUNTA entre hojas'],
  [String(summaryCheck.getCell('B11').formula).includes('COUNTIF'), 'COUNTIF entre hojas']
];

const failed = checks.filter(([ok]) => !ok);
if (failed.length) {
  throw new Error(`Validación interna fallida: ${failed.map(([, label]) => label).join('; ')}`);
}

const csvBuffer = fs.readFileSync(csvPath);
const hasBom = csvBuffer[0] === 0xef && csvBuffer[1] === 0xbb && csvBuffer[2] === 0xbf;
const csvLines = csvBuffer
  .toString('utf8')
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/)
  .filter((line) => line.length > 0);

if (!hasBom) {
  throw new Error('El CSV no contiene BOM UTF-8');
}
if (csvLines.length !== 121) {
  throw new Error(`El CSV debe tener 121 líneas (cabecera + 120 filas), tiene ${csvLines.length}`);
}
if (!csvLines[0].includes('Categoría') || !csvLines[0].includes(';')) {
  throw new Error('La cabecera del CSV no es válida o no usa punto y coma');
}

const xlsxSize = fs.statSync(xlsxPath).size;
const csvSize = fs.statSync(csvPath).size;
console.log(`XLSX generado: ${xlsxPath}`);
console.log(`  ${xlsxSize} bytes · hojas: ${sheetNames.join(' / ')}`);
console.log(`  Ventas: ${salesRows.length} filas · Personal: ${employees.length} empleados · Resumen: ${kpis.length} indicadores`);
console.log(`  Fórmulas: =E*F, SUM, AVERAGE e IF con formatos EUR/% y estilos.`);
console.log(`CSV generado: ${csvPath}`);
console.log(`  ${csvSize} bytes · UTF-8 BOM · delimitador ';' · 120 filas + cabecera`);
console.log('Validación interna: OK');
