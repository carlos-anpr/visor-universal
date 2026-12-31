import type { Worksheet } from 'exceljs';
import { MAX_COL, MAX_ROW, column, fromAddress } from './contract.ts';
import type { Position, Rect } from './contract.ts';
import { FormulaEngine, compareValues, dateSerial, serialDate, translateFormula } from './formula-engine.ts';
import type { Scalar } from './formula-engine.ts';
import { INDEXED_COLORS, childLocal, childrenLocal, mixHex, resolveColor } from './xml.ts';
import type { DxfBorder, DxfBorderSide, DxfFont, DxfStyle, XmlNode } from './xml.ts';
import { sourceTheme } from './xlsx-source.ts';
import type { SourceSheet, WorkbookSource } from './xlsx-source.ts';
import type { Spreadsheet } from './workbook.ts';

export interface DataBarStyle {
  inicio: number;
  fin: number;
  porcentaje: number;
  color: string;
  gradiente: boolean;
  borde: boolean;
  colorBorde?: string;
  eje?: number;
  colorEje?: string;
  esNegativo: boolean;
  mostrarValor: boolean;
  direccion: string;
}

export interface ConditionalIcon {
  conjunto: string;
  indice: number;
  total: number;
  svg: string;
  mostrarValor: boolean;
  invertido: boolean;
}

export interface ConditionalStyle extends DxfStyle {
  barra?: DataBarStyle;
  icono?: ConditionalIcon;
}

interface Cfvo { type: string; value?: number | string }

interface DataBarRule {
  cfvo: Cfvo[];
  color?: string;
  fillColor?: string;
  minLength?: number;
  maxLength?: number;
  border?: boolean;
  gradient?: boolean;
  borderColor?: string;
  negativeFillColor?: string;
  negativeBorderColor?: string;
  axisColor?: string;
  negativeBarColorSameAsPositive?: boolean;
  negativeBarBorderColorSameAsPositive?: boolean;
  axisPosition?: string;
  direction?: string;
  mostrarValor?: boolean;
}

interface IconSetRule {
  nombre: string;
  cfvo: Cfvo[];
  invertido: boolean;
  mostrarValor: boolean;
  iconos?: { iconSet: string; iconId: number }[];
}

interface NormalizedRule {
  priority: number;
  stopIfTrue: boolean;
  type: string;
  operator?: string;
  formulae: string[];
  text?: string;
  timePeriod?: string;
  rank: number;
  percent: boolean;
  bottom: boolean;
  aboveAverage: boolean;
  equalAverage: boolean;
  stdDev: number;
  style?: DxfStyle;
  cfvo?: Cfvo[];
  colors?: string[];
  dataBar?: DataBarRule;
  iconSet?: IconSetRule;
  ranges: Rect[];
  anchor: Position;
  x14Id?: string;
}

const officialErrors = new Set(['#REF!', '#DIV/0!', '#VALUE!', '#N/A', '#NAME?', '#NUM!', '#NULL!', '#CIRC!']);
const isErrorString = (value: unknown): value is string => typeof value === 'string' && officialErrors.has(value.toUpperCase());
const numberAttr = (value: string | undefined) => value === undefined || value === '' ? undefined : Number(value);
const finiteNumberAttr = (value: string | undefined) => {
  const n = numberAttr(value);
  return n !== undefined && Number.isFinite(n) ? n : undefined;
};
const flagAttr = (value: string | undefined, fallback: boolean) =>
  value === undefined ? fallback : /^(1|true|on)$/i.test(value);
const lowerName = (name: string) => name.toLocaleLowerCase('es');

const TEXT_KINDS = new Set([
  'containsText', 'notContainsText', 'beginsWith', 'endsWith',
  'containsBlanks', 'notContainsBlanks', 'containsErrors', 'notContainsErrors',
]);
type TextKind = 'containsText' | 'notContainsText' | 'beginsWith' | 'endsWith' |
  'containsBlanks' | 'notContainsBlanks' | 'containsErrors' | 'notContainsErrors';

function textKindOf(type: string, operator?: string): TextKind | undefined {
  if (operator && TEXT_KINDS.has(operator)) return operator as TextKind;
  if (operator === 'notContains') return 'notContainsText';
  if (operator === 'containsText') return 'containsText';
  if (operator === 'beginsWith') return 'beginsWith';
  if (operator === 'endsWith') return 'endsWith';
  if (TEXT_KINDS.has(type)) return type as TextKind;
  return undefined;
}

function parseSqref(value: string): Rect[] {
  const ranges: Rect[] = [];
  for (const token of value.trim().split(/\s+/)) {
    if (!token) continue;
    const colRange = /^\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})$/.exec(token);
    if (colRange) {
      const a = column(colRange[1]), b = column(colRange[2]);
      if (a >= 1 && b <= MAX_COL) ranges.push({ top: 1, left: Math.min(a, b), bottom: MAX_ROW, right: Math.max(a, b) });
      continue;
    }
    const rowRange = /^\$?(\d+):\$?(\d+)$/.exec(token);
    if (rowRange) {
      const a = Number(rowRange[1]), b = Number(rowRange[2]);
      if (a >= 1 && b <= MAX_ROW) ranges.push({ top: Math.min(a, b), left: 1, bottom: Math.max(a, b), right: MAX_COL });
      continue;
    }
    const [first, last] = token.split(':');
    const a = fromAddress(first?.replace(/\$/g, '') ?? '');
    const b = last === undefined ? a : fromAddress(last.replace(/\$/g, ''));
    if (!a || !b) continue;
    ranges.push({
      top: Math.min(a.row, b.row), left: Math.min(a.col, b.col),
      bottom: Math.max(a.row, b.row), right: Math.max(a.col, b.col),
    });
  }
  return ranges;
}

const inRanges = (ranges: Rect[], row: number, col: number) =>
  ranges.some(rect => row >= rect.top && row <= rect.bottom && col >= rect.left && col <= rect.right);

function extractTextFromFormula(formula: string | undefined): string | undefined {
  if (!formula) return undefined;
  const match = /SEARCH\(\s*"((?:[^"]|"")*)"/i.exec(formula);
  return match ? match[1].replaceAll('""', '"') : undefined;
}

function parseCfvo(node: XmlNode): Cfvo {
  const type = node.attrs.type ?? 'num';
  const formula = childLocal(node, 'f');
  let value: number | string | undefined;
  if (formula) {
    const raw = formula.text.trim();
    if (raw !== '') {
      const number = Number(raw);
      value = Number.isFinite(number) ? number : raw;
    }
  } else if (node.attrs.val !== undefined && node.attrs.val !== '') {
    const number = Number(node.attrs.val);
    value = Number.isFinite(number) ? number : node.attrs.val;
  }
  return { type, value };
}

function parseBaseDataBar(node: XmlNode, theme: string[], indexed: string[]): DataBarRule {
  const colorNode = childLocal(node, 'color');
  const rule: DataBarRule = {
    cfvo: childrenLocal(node, 'cfvo').map(parseCfvo),
    color: resolveColor({ rgb: colorNode?.attrs.rgb, theme: numberAttr(colorNode?.attrs.theme), indexed: numberAttr(colorNode?.attrs.indexed), tint: numberAttr(colorNode?.attrs.tint) }, theme, indexed),
    minLength: finiteNumberAttr(node.attrs.minLength),
    maxLength: finiteNumberAttr(node.attrs.maxLength),
    mostrarValor: flagAttr(node.attrs.showValue, true),
    gradient: true,
    border: false,
  };
  return rule;
}

function parseBaseIconSet(node: XmlNode): IconSetRule {
  return {
    nombre: node.attrs.iconSet ?? '3TrafficLights',
    cfvo: childrenLocal(node, 'cfvo').map(parseCfvo),
    invertido: flagAttr(node.attrs.reverse, false),
    mostrarValor: flagAttr(node.attrs.showValue, true),
  };
}

function parseColorScale(node: XmlNode, theme: string[], indexed: string[]): { cfvo: Cfvo[]; colors: string[] } {
  const colors: string[] = [];
  for (const color of childrenLocal(node, 'color')) {
    const resolved = resolveColor({ rgb: color.attrs.rgb, theme: numberAttr(color.attrs.theme), indexed: numberAttr(color.attrs.indexed), tint: numberAttr(color.attrs.tint) }, theme, indexed);
    if (resolved) colors.push(resolved);
  }
  return { cfvo: childrenLocal(node, 'cfvo').map(parseCfvo), colors };
}

function x14IdOf(node: XmlNode): string | undefined {
  const ext = childLocal(node, 'extLst');
  if (!ext) return undefined;
  const collect = (item: XmlNode): string | undefined => {
    if (item.local === 'id' && item.text.trim()) return item.text.trim();
    for (const child of item.children) { const found = collect(child); if (found) return found; }
    return undefined;
  };
  return collect(ext);
}

function parseBaseRule(node: XmlNode, ranges: Rect[], dxfs: DxfStyle[], theme: string[], indexed: string[]): NormalizedRule | undefined {
  const rawType = node.attrs.type ?? '';
  const operator = node.attrs.operator;
  let type = rawType;
  const textKind = textKindOf(rawType, operator);
  if (textKind) type = textKind;
  else if (rawType === 'cellIs' && operator && ['containsText', 'notContains', 'beginsWith', 'endsWith'].includes(operator)) {
    type = textKindOf('cellIs', operator) ?? 'containsText';
  }
  const formulae = childrenLocal(node, 'formula').map(item => item.text.trim()).filter(Boolean);
  const dxfId = numberAttr(node.attrs.dxfId);
  const rule: NormalizedRule = {
    priority: numberAttr(node.attrs.priority) ?? 1_000_000,
    stopIfTrue: flagAttr(node.attrs.stopIfTrue, false),
    type,
    operator,
    formulae,
    text: node.attrs.text ?? extractTextFromFormula(formulae[0]),
    timePeriod: node.attrs.timePeriod,
    rank: numberAttr(node.attrs.rank) ?? 10,
    percent: flagAttr(node.attrs.percent, false),
    bottom: flagAttr(node.attrs.bottom, false),
    aboveAverage: flagAttr(node.attrs.aboveAverage, true),
    equalAverage: flagAttr(node.attrs.equalAverage, false),
    stdDev: numberAttr(node.attrs.stdDev) ?? 0,
    style: dxfId !== undefined && dxfs[dxfId] ? dxfs[dxfId] : undefined,
    ranges,
    anchor: { row: ranges[0].top, col: ranges[0].left },
    x14Id: x14IdOf(node),
  };
  const dataBar = childLocal(node, 'dataBar');
  if (dataBar) rule.dataBar = { ...parseBaseDataBar(dataBar, theme, indexed), gradient: true, border: false };
  const colorScale = childLocal(node, 'colorScale');
  if (colorScale) Object.assign(rule, parseColorScale(colorScale, theme, indexed));
  const iconSet = childLocal(node, 'iconSet');
  if (iconSet) rule.iconSet = parseBaseIconSet(iconSet);
  return rule;
}

function parseX14DataBar(node: XmlNode, theme: string[], indexed: string[]): DataBarRule {
  const attrs = node.attrs;
  const rule: DataBarRule = { cfvo: childrenLocal(node, 'cfvo').map(parseCfvo) };
  if (attrs.minLength !== undefined) rule.minLength = finiteNumberAttr(attrs.minLength);
  if (attrs.maxLength !== undefined) rule.maxLength = finiteNumberAttr(attrs.maxLength);
  if (attrs.border !== undefined) rule.border = flagAttr(attrs.border, false);
  if (attrs.gradient !== undefined) rule.gradient = flagAttr(attrs.gradient, true);
  if (attrs.negativeBarColorSameAsPositive !== undefined) rule.negativeBarColorSameAsPositive = flagAttr(attrs.negativeBarColorSameAsPositive, true);
  if (attrs.negativeBarBorderColorSameAsPositive !== undefined) rule.negativeBarBorderColorSameAsPositive = flagAttr(attrs.negativeBarBorderColorSameAsPositive, true);
  if (attrs.axisPosition !== undefined) rule.axisPosition = attrs.axisPosition;
  if (attrs.direction !== undefined) rule.direction = attrs.direction;
  if (attrs.showValue !== undefined) rule.mostrarValor = flagAttr(attrs.showValue, true);
  const colorOf = (local: string) => {
    const item = childLocal(node, local);
    return item ? resolveColor({ rgb: item.attrs.rgb, theme: numberAttr(item.attrs.theme), indexed: numberAttr(item.attrs.indexed), tint: numberAttr(item.attrs.tint) }, theme, indexed) : undefined;
  };
  rule.fillColor = colorOf('fillColor') ?? colorOf('color');
  rule.borderColor = colorOf('borderColor');
  rule.negativeBorderColor = colorOf('negativeBorderColor');
  rule.negativeFillColor = colorOf('negativeFillColor');
  rule.axisColor = colorOf('axisColor');
  return rule;
}

function parseX14IconSet(node: XmlNode): IconSetRule {
  const icons = childrenLocal(node, 'cfIcon').map(icon => ({
    iconSet: icon.attrs.iconSet ?? node.attrs.iconSet ?? '3TrafficLights',
    iconId: numberAttr(icon.attrs.iconId) ?? 0,
  }));
  return {
    nombre: node.attrs.iconSet ?? '3TrafficLights',
    cfvo: childrenLocal(node, 'cfvo').map(parseCfvo),
    invertido: flagAttr(node.attrs.reverse, false),
    mostrarValor: flagAttr(node.attrs.showValue, true),
    iconos: icons.length ? icons : undefined,
  };
}

function parseX14Rule(node: XmlNode, ranges: Rect[], dxfs: DxfStyle[], theme: string[], indexed: string[]): NormalizedRule | undefined {
  const rawType = node.attrs.type ?? '';
  if (!rawType) return undefined;
  const dxfId = numberAttr(node.attrs.dxfId);
  const rule: NormalizedRule = {
    priority: numberAttr(node.attrs.priority) ?? 1_000_000,
    stopIfTrue: flagAttr(node.attrs.stopIfTrue, false),
    type: rawType,
    operator: node.attrs.operator,
    formulae: [],
    rank: 10, percent: false, bottom: false, aboveAverage: true, equalAverage: false, stdDev: 0,
    style: dxfId !== undefined && dxfs[dxfId] ? dxfs[dxfId] : undefined,
    ranges,
    anchor: { row: ranges[0].top, col: ranges[0].left },
    x14Id: node.attrs.id,
  };
  const dataBar = childLocal(node, 'dataBar');
  if (dataBar) rule.dataBar = parseX14DataBar(dataBar, theme, indexed);
  const iconSet = childLocal(node, 'iconSet');
  if (iconSet) rule.iconSet = parseX14IconSet(iconSet);
  return rule;
}

function mergeDataBar(base: DataBarRule | undefined, ext: DataBarRule): DataBarRule {
  if (!base) return ext;
  return {
    cfvo: ext.cfvo.length ? ext.cfvo : base.cfvo,
    color: ext.color ?? base.color ?? ext.fillColor ?? base.fillColor,
    fillColor: ext.fillColor ?? base.fillColor,
    minLength: ext.minLength ?? base.minLength,
    maxLength: ext.maxLength ?? base.maxLength,
    border: ext.border ?? base.border,
    gradient: ext.gradient ?? base.gradient,
    borderColor: ext.borderColor ?? base.borderColor,
    negativeFillColor: ext.negativeFillColor ?? base.negativeFillColor,
    negativeBorderColor: ext.negativeBorderColor ?? base.negativeBorderColor,
    axisColor: ext.axisColor ?? base.axisColor,
    negativeBarColorSameAsPositive: ext.negativeBarColorSameAsPositive ?? base.negativeBarColorSameAsPositive,
    negativeBarBorderColorSameAsPositive: ext.negativeBarBorderColorSameAsPositive ?? base.negativeBarBorderColorSameAsPositive,
    axisPosition: ext.axisPosition ?? base.axisPosition,
    direction: ext.direction ?? base.direction,
    mostrarValor: ext.mostrarValor ?? base.mostrarValor,
  };
}

function rulesFromSource(source: SourceSheet, theme: string[], indexed: string[], dxfs: DxfStyle[]): NormalizedRule[] {
  const base: NormalizedRule[] = [];
  for (const cf of source.conditionals) {
    const ranges = parseSqref(cf.attrs.sqref ?? '');
    if (!ranges.length) continue;
    for (const ruleNode of childrenLocal(cf, 'cfRule')) {
      const rule = parseBaseRule(ruleNode, ranges, dxfs, theme, indexed);
      if (rule) base.push(rule);
    }
  }
  const extended: NormalizedRule[] = [];
  for (const group of source.extensions) {
    for (const cf of childrenLocal(group, 'conditionalFormatting')) {
      const ranges = parseSqref(childLocal(cf, 'sqref')?.text ?? '');
      if (!ranges.length) continue;
      for (const ruleNode of childrenLocal(cf, 'cfRule')) {
        const rule = parseX14Rule(ruleNode, ranges, dxfs, theme, indexed);
        if (rule) extended.push(rule);
      }
    }
  }
  const byId = new Map<string, NormalizedRule>();
  for (const rule of base) if (rule.x14Id) byId.set(rule.x14Id, rule);
  for (const ext of extended) {
    const target = ext.x14Id ? byId.get(ext.x14Id) : undefined;
    if (!target) { base.push(ext); continue; }
    if (ext.dataBar) target.dataBar = mergeDataBar(target.dataBar, ext.dataBar);
    if (ext.iconSet) target.iconSet = ext.iconSet;
    if (ext.style && !target.style) target.style = ext.style;
    if (ext.stopIfTrue) target.stopIfTrue = true;
  }
  return base;
}

function borderSideFromModel(side: unknown, theme: string[], indexed: string[]): DxfBorderSide | undefined {
  const value = side as { style?: string; color?: { argb?: string; theme?: number; tint?: number; indexed?: number } } | undefined;
  if (!value?.style || value.style === 'none') return undefined;
  return {
    color: resolveColor(value.color, theme, indexed) ?? '#000000',
    estilo: String(value.style),
    ancho: /double|thick/i.test(value.style) ? 3 : /medium/i.test(value.style) ? 2 : 1,
  };
}

function styleFromModel(style: unknown, theme: string[], indexed: string[]): DxfStyle | undefined {
  if (!style || typeof style !== 'object') return undefined;
  const raw = style as {
    font?: { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; color?: { argb?: string; theme?: number; tint?: number; indexed?: number } };
    fill?: { type?: string; pattern?: string; bgColor?: { argb?: string; theme?: number; tint?: number; indexed?: number }; fgColor?: { argb?: string; theme?: number; tint?: number; indexed?: number }; stops?: { color?: { argb?: string; theme?: number; tint?: number; indexed?: number } }[] };
    border?: Record<string, unknown>;
  };
  const result: DxfStyle = {};
  if (raw.font) {
    const font: DxfFont = {};
    if (raw.font.bold) font.negrita = true;
    if (raw.font.italic) font.cursiva = true;
    if (raw.font.underline) font.subrayado = true;
    if (raw.font.strike) font.tachado = true;
    const color = resolveColor(raw.font.color, theme, indexed);
    if (color) font.color = color;
    if (Object.keys(font).length) result.fuente = font;
  }
  if (raw.fill) {
    const fill = raw.fill;
    let color: string | undefined;
    if (fill.type === 'gradient') color = resolveColor(fill.stops?.[0]?.color, theme, indexed);
    else if (fill.pattern !== 'none') color = resolveColor(fill.bgColor, theme, indexed) ?? resolveColor(fill.fgColor, theme, indexed);
    if (color) result.relleno = color;
  }
  if (raw.border) {
    const border: DxfBorder = {
      arriba: borderSideFromModel(raw.border.top, theme, indexed),
      abajo: borderSideFromModel(raw.border.bottom, theme, indexed),
      izquierda: borderSideFromModel(raw.border.left, theme, indexed),
      derecha: borderSideFromModel(raw.border.right, theme, indexed),
    };
    if (border.arriba || border.abajo || border.izquierda || border.derecha) result.borde = border;
  }
  return Object.keys(result).length ? result : undefined;
}

function cfvoFromModel(list: unknown): Cfvo[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const raw = item as { type?: string; value?: unknown };
    const value = typeof raw.value === 'number' && Number.isFinite(raw.value) ? raw.value
      : typeof raw.value === 'string' ? raw.value : undefined;
    return [{ type: raw.type ?? 'num', value }];
  });
}

function rulesFromModel(sheet: Worksheet, theme: string[], indexed: string[]): NormalizedRule[] {
  const list = (sheet as unknown as { conditionalFormattings?: unknown[] }).conditionalFormattings;
  if (!Array.isArray(list)) return [];
  const rules: NormalizedRule[] = [];
  for (const entry of list) {
    const cf = entry as { ref?: string; rules?: unknown[] };
    const ranges = parseSqref(cf?.ref ?? '');
    if (!ranges.length || !Array.isArray(cf.rules)) continue;
    for (const item of cf.rules) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as Record<string, unknown>;
      const rawType = String(raw.type ?? '');
      const operator = raw.operator ? String(raw.operator) : undefined;
      const textKind = textKindOf(rawType, operator);
      let type = textKind ?? rawType;
      if (rawType === 'cellIs' && operator && ['containsText', 'notContains', 'beginsWith', 'endsWith'].includes(operator)) {
        type = textKindOf('cellIs', operator) ?? 'containsText';
      }
      const formulae = Array.isArray(raw.formulae) ? raw.formulae.map(String) : [];
      const rule: NormalizedRule = {
        priority: Number.isFinite(Number(raw.priority)) ? Number(raw.priority) : 1_000_000,
        stopIfTrue: Boolean(raw.stopIfTrue),
        type,
        operator,
        formulae,
        text: typeof raw.text === 'string' ? raw.text : extractTextFromFormula(formulae[0]),
        timePeriod: typeof raw.timePeriod === 'string' ? raw.timePeriod : undefined,
        rank: Number.isFinite(Number(raw.rank)) && raw.rank !== undefined ? Number(raw.rank) : 10,
        percent: Boolean(raw.percent),
        bottom: Boolean(raw.bottom),
        aboveAverage: raw.aboveAverage === undefined ? true : Boolean(raw.aboveAverage),
        equalAverage: Boolean(raw.equalAverage),
        stdDev: Number.isFinite(Number(raw.stdDev)) ? Number(raw.stdDev) : 0,
        style: styleFromModel(raw.style, theme, indexed),
        ranges,
        anchor: { row: ranges[0].top, col: ranges[0].left },
        x14Id: typeof raw.x14Id === 'string' ? raw.x14Id : undefined,
      };
      if (type === 'colorScale') {
        rule.cfvo = cfvoFromModel(raw.cfvo);
        const colors = Array.isArray(raw.color) ? raw.color.map(color => resolveColor(color as { argb?: string; theme?: number; indexed?: number }, theme, indexed)).filter((color): color is string => !!color) : [];
        rule.colors = colors;
      } else if (type === 'dataBar') {
        const color = resolveColor(raw.color as { argb?: string }, theme, indexed);
        rule.dataBar = {
          cfvo: cfvoFromModel(raw.cfvo),
          color,
          minLength: typeof raw.minLength === 'number' ? raw.minLength : undefined,
          maxLength: typeof raw.maxLength === 'number' ? raw.maxLength : undefined,
          border: raw.border === undefined ? false : Boolean(raw.border),
          gradient: raw.gradient === undefined ? true : Boolean(raw.gradient),
          borderColor: resolveColor(raw.borderColor as { argb?: string }, theme, indexed),
          negativeFillColor: resolveColor(raw.negativeFillColor as { argb?: string }, theme, indexed),
          negativeBorderColor: resolveColor(raw.negativeBorderColor as { argb?: string }, theme, indexed),
          axisColor: resolveColor(raw.axisColor as { argb?: string }, theme, indexed),
          negativeBarColorSameAsPositive: raw.negativeBarColorSameAsPositive === undefined ? undefined : Boolean(raw.negativeBarColorSameAsPositive),
          negativeBarBorderColorSameAsPositive: raw.negativeBarBorderColorSameAsPositive === undefined ? undefined : Boolean(raw.negativeBarBorderColorSameAsPositive),
          axisPosition: typeof raw.axisPosition === 'string' ? raw.axisPosition : undefined,
          direction: typeof raw.direction === 'string' ? raw.direction : undefined,
          mostrarValor: raw.showValue === undefined ? true : Boolean(raw.showValue),
        };
      } else if (type === 'iconSet') {
        const icons = Array.isArray(raw.icons) ? raw.icons.flatMap(icon => {
          if (!icon || typeof icon !== 'object') return [];
          const entry = icon as { iconSet?: string; iconId?: number };
          return [{ iconSet: entry.iconSet ?? String(raw.iconSet ?? '3TrafficLights'), iconId: Number(entry.iconId ?? 0) }];
        }) : undefined;
        rule.iconSet = {
          nombre: typeof raw.iconSet === 'string' ? raw.iconSet : '3TrafficLights',
          cfvo: cfvoFromModel(raw.cfvo),
          invertido: Boolean(raw.reverse),
          mostrarValor: raw.showValue === undefined ? true : Boolean(raw.showValue),
          iconos: icons?.length ? icons : undefined,
        };
      }
      rules.push(rule);
    }
  }
  return rules;
}

function numericValue(value: Scalar): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) {
    const serial = dateSerial(value);
    return Number.isFinite(serial) ? serial : undefined;
  }
  return undefined;
}

const duplicateKey = (value: Scalar): string | undefined => {
  if (value === null || value === '') return undefined;
  if (typeof value === 'string') return isErrorString(value) ? 'e:' + value.toUpperCase() : 's:' + lowerName(value);
  if (typeof value === 'number') return Number.isFinite(value) ? 'n:' + value : undefined;
  if (value instanceof Date) return 'n:' + dateSerial(value);
  if (typeof value === 'boolean') return 'b:' + value;
  return undefined;
};

function eachRangeCell(sheet: Worksheet, ranges: Rect[], callback: (row: number, col: number) => void) {
  const maxRow = sheet.rowCount;
  const maxCol = sheet.columnCount;
  if (!maxRow || !maxCol) return;
  for (const rect of ranges) {
    const bottom = Math.min(rect.bottom, maxRow);
    const right = Math.min(rect.right, maxCol);
    if (rect.top > bottom || rect.left > right) continue;
    for (let row = rect.top; row <= bottom; row++) {
      const data = sheet.findRow(row);
      if (!data) continue;
      data.eachCell({ includeEmpty: false }, (cell, col) => {
        if (col >= rect.left && col <= right) callback(row, col);
      });
    }
  }
}

function collectNumeric(book: Spreadsheet, sheet: Worksheet, ranges: Rect[]): number[] {
  const values: number[] = [];
  eachRangeCell(sheet, ranges, (row, col) => {
    const numeric = numericValue(book.value(sheet, row, col));
    if (numeric !== undefined) values.push(numeric);
  });
  return values;
}

function percentileInc(sorted: number[], percent: number): number {
  if (!sorted.length) return 0;
  const rank = (sorted.length - 1) * Math.max(0, Math.min(100, percent)) / 100;
  const lower = Math.floor(rank), upper = Math.ceil(rank);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (rank - lower);
}

function evaluateFormula(book: Spreadsheet, sheet: Worksheet, row: number, col: number, formula: string): Scalar {
  const source = formula.replace(/^=/, '');
  const byName = new Map(book.book.worksheets.map(item => [lowerName(item.name), item]));
  const targetSheet = sheet.name;
  let pending = true;
  const engine = new FormulaEngine({
    sheet: name => byName.get(lowerName(name))?.name,
    cell: (name, r, c) => {
      if (pending && name === targetSheet && r === row && c === col) {
        pending = false;
        return { value: null, formula: source };
      }
      const target = byName.get(lowerName(name));
      if (!target) return { value: null };
      const value = book.value(target, r, c);
      return { value, error: isErrorString(value) ? value : undefined };
    },
  });
  return engine.value(targetSheet, row, col);
}

function resolveCfvo(cfvo: Cfvo, sorted: number[], book: Spreadsheet, sheet: Worksheet, anchor: Position): number {
  const min = sorted.length ? sorted[0] : 0;
  const max = sorted.length ? sorted[sorted.length - 1] : 0;
  switch (cfvo.type) {
    case 'min': case 'autoMin': case 'lowest': return min;
    case 'max': case 'autoMax': case 'highest': return max;
    case 'percent': return min + (Number(cfvo.value) || 0) / 100 * (max - min);
    case 'percentile': return percentileInc(sorted, Number(cfvo.value) || 0);
    case 'formula': {
      if (typeof cfvo.value === 'string') {
        const result = evaluateFormula(book, sheet, anchor.row, anchor.col, cfvo.value);
        const numeric = numericValue(result);
        return numeric ?? 0;
      }
      return Number(cfvo.value) || 0;
    }
    default: {
      const numeric = typeof cfvo.value === 'number' ? cfvo.value : Number(cfvo.value);
      if (Number.isFinite(numeric)) return numeric;
      return cfvo.type === 'num' ? 0 : min;
    }
  }
}

interface PreparedRule {
  rule: NormalizedRule;
  operands?: (Scalar | typeof INVALID)[];
  text?: { kind: TextKind; needle: string };
  duplicates?: Map<string, number>;
  threshold?: number;
  inclusive?: boolean;
  stops?: { value: number; color: string }[];
  barRange?: { lo: number; hi: number };
  iconThresholds?: number[];
  iconTotal?: number;
  period?: { today: number; start?: number; end?: number; month?: number; year?: number };
}

const INVALID = Symbol('invalid');

function prepareRule(book: Spreadsheet, sheet: Worksheet, rule: NormalizedRule): PreparedRule {
  const prepared: PreparedRule = { rule };
  const type = rule.type;
  if (type === 'cellIs') {
    prepared.operands = rule.formulae.map(formula => {
      const value = evaluateFormula(book, sheet, rule.anchor.row, rule.anchor.col, formula);
      return isErrorString(value) ? INVALID : value;
    });
  } else if (TEXT_KINDS.has(type)) {
    const kind = type as TextKind;
    prepared.text = { kind, needle: lowerName(rule.text ?? '') };
  } else if (type === 'duplicateValues' || type === 'uniqueValues') {
    const counts = new Map<string, number>();
    eachRangeCell(sheet, rule.ranges, (row, col) => {
      const key = duplicateKey(book.value(sheet, row, col));
      if (key !== undefined) counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    prepared.duplicates = counts;
  } else if (type === 'top10') {
    const values = collectNumeric(book, sheet, rule.ranges).sort((a, b) => a - b);
    const count = values.length;
    if (count) {
      const rank = rule.percent ? Math.max(1, Math.ceil(count * rule.rank / 100)) : Math.max(1, Math.floor(rule.rank));
      const k = Math.min(count, rank);
      prepared.threshold = rule.bottom ? values[k - 1] : values[count - k];
    }
  } else if (type === 'aboveAverage') {
    const values = collectNumeric(book, sheet, rule.ranges);
    if (values.length) {
      const average = values.reduce((sum, value) => sum + value, 0) / values.length;
      const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
      const deviation = Math.sqrt(variance);
      const shift = rule.stdDev * deviation;
      prepared.threshold = rule.aboveAverage ? average + shift : average - shift;
      prepared.inclusive = rule.equalAverage;
    }
  } else if (type === 'timePeriod') {
    const now = new Date();
    const today = dateSerial(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
    const date = serialDate(today);
    const weekday = date.getUTCDay();
    const weekStart = today - weekday;
    const period = rule.timePeriod ?? '';
    if (period === 'yesterday') prepared.period = { today, start: today - 1, end: today - 1 };
    else if (period === 'today') prepared.period = { today, start: today, end: today };
    else if (period === 'tomorrow') prepared.period = { today, start: today + 1, end: today + 1 };
    else if (period === 'last7Days') prepared.period = { today, start: today - 6, end: today };
    else if (period === 'thisWeek') prepared.period = { today, start: weekStart, end: weekStart + 6 };
    else if (period === 'lastWeek') prepared.period = { today, start: weekStart - 7, end: weekStart - 1 };
    else if (period === 'nextWeek') prepared.period = { today, start: weekStart + 7, end: weekStart + 13 };
    else if (period === 'lastMonth' || period === 'thisMonth' || period === 'nextMonth') {
      const index = date.getUTCFullYear() * 12 + date.getUTCMonth() + (period === 'lastMonth' ? -1 : period === 'nextMonth' ? 1 : 0);
      prepared.period = { today, month: ((index % 12) + 12) % 12, year: Math.floor(index / 12) };
    } else prepared.period = { today };
  } else if (type === 'colorScale') {
    const values = collectNumeric(book, sheet, rule.ranges).sort((a, b) => a - b);
    const cfvo = rule.cfvo ?? [];
    const colors = rule.colors ?? [];
    const total = Math.min(cfvo.length, colors.length);
    const stops: { value: number; color: string }[] = [];
    for (let i = 0; i < total; i++) stops.push({ value: resolveCfvo(cfvo[i], values, book, sheet, rule.anchor), color: colors[i] });
    if (stops.length >= 2) prepared.stops = stops;
  } else if (type === 'dataBar' && rule.dataBar) {
    const values = collectNumeric(book, sheet, rule.ranges).sort((a, b) => a - b);
    const cfvo = rule.dataBar.cfvo;
    const lo = cfvo[0] ? resolveCfvo(cfvo[0], values, book, sheet, rule.anchor) : (values[0] ?? 0);
    const hi = cfvo[1] ? resolveCfvo(cfvo[1], values, book, sheet, rule.anchor) : (values[values.length - 1] ?? 0);
    prepared.barRange = { lo, hi };
  } else if (type === 'iconSet' && rule.iconSet) {
    const values = collectNumeric(book, sheet, rule.ranges).sort((a, b) => a - b);
    const iconSet = rule.iconSet;
    prepared.iconThresholds = iconSet.cfvo.map(item => resolveCfvo(item, values, book, sheet, rule.anchor));
    prepared.iconTotal = iconSet.iconos?.length ?? Math.max(1, iconSet.cfvo.length || Number(/^(\d)/.exec(iconSet.nombre)?.[1] ?? 3));
  }
  return prepared;
}

function cellText(value: Scalar): string {
  if (value === null) return '';
  if (value instanceof Date) return String(dateSerial(value));
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return String(value);
}

function cellHasError(sheet: Worksheet, row: number, col: number, value: Scalar): boolean {
  const cell = sheet.findCell(row, col);
  if (!cell) return false;
  const raw = cell.value as unknown;
  if (raw && typeof raw === 'object' && !(raw instanceof Date)) {
    const record = raw as { error?: unknown; result?: unknown };
    if (typeof record.error === 'string') return true;
    if (record.result && typeof record.result === 'object' && typeof (record.result as { error?: unknown }).error === 'string') return true;
  }
  return !!cell.formula && isErrorString(value);
}

function matchText(text: { kind: TextKind; needle: string }, value: Scalar, isError: boolean): boolean {
  const raw = cellText(value);
  const lower = lowerName(raw);
  const blank = value === null || raw.trim() === '';
  switch (text.kind) {
    case 'containsText': return value !== null && lower.includes(text.needle);
    case 'notContainsText': return !(value !== null && lower.includes(text.needle));
    case 'beginsWith': return value !== null && lower.startsWith(text.needle);
    case 'endsWith': return value !== null && lower.endsWith(text.needle);
    case 'containsBlanks': return blank;
    case 'notContainsBlanks': return !blank;
    case 'containsErrors': return isError;
    case 'notContainsErrors': return !isError;
  }
}

function matchCellIs(rule: NormalizedRule, operands: (Scalar | typeof INVALID)[], value: Scalar): boolean {
  const operator = (rule.operator ?? 'equal').toLowerCase();
  const a = operands[0], b = operands[1];
  if (a === INVALID || a === undefined) return false;
  const compare = (x: Scalar, y: Scalar, op: string) => {
    const result = compareValues(x, y);
    switch (op) {
      case 'lessthan': return result < 0;
      case 'lessthanorequal': return result <= 0;
      case 'equal': return result === 0;
      case 'notequal': return result !== 0;
      case 'greaterthanorequal': return result >= 0;
      case 'greaterthan': return result > 0;
      default: return false;
    }
  };
  if (operator === 'between' || operator === 'notbetween') {
    if (b === INVALID || b === undefined) return false;
    const inside = compareValues(value, a) >= 0 && compareValues(value, b) <= 0;
    return operator === 'between' ? inside : !inside;
  }
  if (['containstext', 'notcontains', 'beginswith', 'endswith'].includes(operator)) {
    const kind = textKindOf('cellIs', rule.operator) ?? 'containsText';
    const needle = typeof a === 'string' ? lowerName(a) : lowerName(cellText(a));
    return matchText({ kind, needle }, value, isErrorString(value));
  }
  return compare(value, a, operator);
}

function colorAtStops(stops: { value: number; color: string }[], value: number): string {
  const first = stops[0], last = stops[stops.length - 1];
  if (value <= first.value) return first.color;
  if (value >= last.value) return last.color;
  for (let i = 1; i < stops.length; i++) {
    const left = stops[i - 1], right = stops[i];
    if (value <= right.value) {
      if (right.value === left.value) return right.color;
      return mixHex(left.color, right.color, (value - left.value) / (right.value - left.value));
    }
  }
  return last.color;
}

function barStyle(rule: DataBarRule, range: { lo: number; hi: number }, value: number): DataBarStyle {
  const lo = range.lo, hi = range.hi;
  const minLength = Math.max(0, Math.min(100, rule.minLength ?? 0)) / 100;
  const maxLength = Math.max(0, Math.min(100, rule.maxLength ?? 100)) / 100;
  const span = maxLength - minLength;
  const ratio = (x: number) => hi === lo ? 1 : Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  const mapped = (x: number) => minLength + ratio(x) * span;
  let zeroPos: number;
  if (lo >= 0) zeroPos = 0;
  else if (hi <= 0) zeroPos = 1;
  else zeroPos = Math.max(0, Math.min(1, minLength + ((0 - lo) / (hi - lo)) * span));
  const end = hi === lo ? (value >= 0 ? maxLength : minLength) : mapped(value);
  let startPct: number, endPct: number;
  if (value >= 0) { startPct = zeroPos * 100; endPct = Math.max(zeroPos, end) * 100; }
  else { startPct = Math.min(zeroPos, end) * 100; endPct = zeroPos * 100; }
  startPct = Math.max(0, Math.min(100, startPct));
  endPct = Math.max(startPct, Math.min(100, endPct));
  const base = rule.color ?? rule.fillColor ?? '#638ec6';
  const negative = value < 0;
  let color = base;
  if (negative) {
    if (rule.negativeBarColorSameAsPositive === false) color = rule.negativeFillColor ?? '#ff0000';
    else if (rule.negativeBarColorSameAsPositive === undefined) color = rule.negativeFillColor ?? base;
  }
  let colorBorde = rule.borderColor ?? base;
  if (negative && rule.negativeBarBorderColorSameAsPositive === false) colorBorde = rule.negativeBorderColor ?? colorBorde;
  const style: DataBarStyle = {
    inicio: startPct,
    fin: endPct,
    porcentaje: endPct - startPct,
    color,
    gradiente: rule.gradient !== false,
    borde: !!rule.border,
    colorBorde: rule.border ? colorBorde : undefined,
    esNegativo: negative,
    mostrarValor: rule.mostrarValor !== false,
    direccion: rule.direction ?? 'leftToRight',
  };
  if (lo < 0) {
    style.eje = zeroPos * 100;
    style.colorEje = rule.axisColor ?? '#000000';
  }
  return style;
}

function iconTotalOf(rule: IconSetRule): number {
  if (rule.iconos?.length) return rule.iconos.length;
  const prefix = /^(\d)/.exec(rule.nombre);
  if (prefix) return Number(prefix[1]);
  return Math.max(1, rule.cfvo.length || 3);
}

function matchIcon(prepared: PreparedRule, value: number): { raw: number; total: number } | undefined {
  const thresholds = prepared.iconThresholds;
  if (!thresholds?.length) return undefined;
  const total = prepared.iconTotal ?? iconTotalOf(prepared.rule.iconSet!);
  let level = 0;
  for (let i = 0; i < thresholds.length && i < total; i++) {
    if (value >= thresholds[i] - 1e-12) level = i;
  }
  return { raw: level, total };
}

function applyDxf(result: ConditionalStyle, style: DxfStyle | undefined) {
  if (!style) return;
  if (style.fuente) {
    const target = result.fuente ?? (result.fuente = {});
    for (const key of ['color', 'negrita', 'cursiva', 'subrayado', 'tachado'] as const) {
      if (target[key] === undefined && style.fuente[key] !== undefined) (target as Record<string, unknown>)[key] = style.fuente[key];
    }
  }
  if (style.relleno && result.relleno === undefined) result.relleno = style.relleno;
  if (style.borde) {
    const target = result.borde ?? (result.borde = {});
    for (const side of ['arriba', 'abajo', 'izquierda', 'derecha'] as const) {
      if (!target[side] && style.borde[side]) target[side] = style.borde[side];
    }
  }
}

export class ConditionalFormatting {
  private sheet?: Worksheet;
  private prepared: PreparedRule[] = [];
  private cache = new Map<string, ConditionalStyle | null>();
  private lastRevision = -1;
  private lastSheet = -1;
  private lastRules: unknown;
  private lastSignature = '';
  private lastBook: unknown;

  constructor(private book: Spreadsheet) {}

  select(sheet: Worksheet) {
    this.sheet = sheet;
    this.ensure(sheet);
  }

  private ruleSignature(sheet: Worksheet): string {
    const list = (sheet as unknown as { conditionalFormattings?: unknown }).conditionalFormattings;
    if (!Array.isArray(list)) return '0';
    return list.map(entry => {
      const cf = entry as { ref?: string; rules?: unknown[] };
      const rules = Array.isArray(cf?.rules) ? cf.rules : [];
      return (cf?.ref ?? '') + '[' + rules.map(item => {
        const rule = (item ?? {}) as Record<string, unknown>;
        return [rule.type, rule.operator, rule.priority, rule.text, rule.rank, rule.percent, rule.bottom,
          rule.aboveAverage, rule.stdDev, rule.formula, rule.style ? 's' : '', rule.refreshKey ?? ''].join('~');
      }).join(',') + ']';
    }).join('|');
  }

  private ensure(sheet: Worksheet) {
    const rules = (sheet as unknown as { conditionalFormattings?: unknown }).conditionalFormattings;
    const signature = this.ruleSignature(sheet);
    if (sheet.id !== this.lastSheet || this.book.revision !== this.lastRevision ||
      rules !== this.lastRules || signature !== this.lastSignature || this.book.book !== this.lastBook) {
      this.lastSignature = signature;
      this.rebuild(sheet);
    }
  }

  invalidate() {
    this.cache.clear();
    this.lastRevision = -1;
    this.lastSheet = -1;
  }

  private rebuild(sheet: Worksheet) {
    this.lastRevision = this.book.revision;
    this.lastSheet = sheet.id;
    this.lastRules = (sheet as unknown as { conditionalFormattings?: unknown }).conditionalFormattings;
    this.lastBook = this.book.book;
    this.cache.clear();
    const source: WorkbookSource | undefined = this.book.source;
    const sourceSheet = source?.sheets.get(sheet.id);
    const theme = source?.theme ?? sourceTheme((this.book.book as unknown as { _themes?: unknown })._themes);
    const indexed = source?.indexed ?? INDEXED_COLORS;
    let rawRules = sourceSheet ? rulesFromSource(sourceSheet, theme, indexed, source?.dxfs ?? []) : [];
    if (!rawRules.length) rawRules = rulesFromModel(sheet, theme, indexed);
    rawRules.sort((a, b) => a.priority - b.priority);
    this.prepared = [];
    for (const rule of rawRules) {
      try { this.prepared.push(prepareRule(this.book, sheet, rule)); }
      catch { /* regla no evaluable */ }
    }
  }

  get(row: number, col: number): ConditionalStyle | undefined {
    const sheet = this.sheet;
    if (!sheet) return undefined;
    this.ensure(sheet);
    if (!this.prepared.length) return undefined;
    const key = row + ':' + col;
    if (this.cache.has(key)) return this.cache.get(key) ?? undefined;
    const result = this.evaluate(sheet, row, col);
    this.cache.set(key, result ?? null);
    return result;
  }

  private evaluate(sheet: Worksheet, row: number, col: number): ConditionalStyle | undefined {
    let result: ConditionalStyle | undefined;
    let value: Scalar | undefined;
    const read = () => value === undefined ? (value = this.book.value(sheet, row, col)) : value;
    for (const prepared of this.prepared) {
      const rule = prepared.rule;
      if (!inRanges(rule.ranges, row, col)) continue;
      const type = rule.type;
      if (type === 'colorScale') {
        if (!prepared.stops) continue;
        const numeric = numericValue(read());
        if (numeric === undefined) continue;
        result ??= {};
        if (result.relleno === undefined) result.relleno = colorAtStops(prepared.stops, numeric);
        if (rule.stopIfTrue) break;
        continue;
      }
      if (type === 'dataBar') {
        if (!prepared.barRange || !rule.dataBar) continue;
        const numeric = numericValue(read());
        if (numeric === undefined) continue;
        result ??= {};
        if (!result.barra) result.barra = barStyle(rule.dataBar, prepared.barRange, numeric);
        if (rule.stopIfTrue) break;
        continue;
      }
      if (type === 'iconSet') {
        if (!rule.iconSet) continue;
        const numeric = numericValue(read());
        if (numeric === undefined) continue;
        const icon = matchIcon(prepared, numeric);
        if (!icon) continue;
        result ??= {};
        if (!result.icono) {
          const inverted = rule.iconSet.invertido;
          const display = inverted ? icon.total - 1 - icon.raw : icon.raw;
          const custom = rule.iconSet.iconos?.[inverted ? icon.total - 1 - icon.raw : icon.raw] ?? rule.iconSet.iconos?.[icon.raw];
          const conjunto = custom?.iconSet ?? rule.iconSet.nombre;
          const indice = custom?.iconId ?? display;
          result.icono = {
            conjunto, indice, total: icon.total, svg: iconSetSvg(conjunto, indice, icon.total),
            mostrarValor: rule.iconSet.mostrarValor, invertido: inverted,
          };
        }
        if (rule.stopIfTrue) break;
        continue;
      }
      let matched = false;
      if (type === 'expression') {
        const formula = rule.formulae[0];
        if (formula) {
          const shifted = translateFormula(formula, row - rule.anchor.row, col - rule.anchor.col);
          const output = evaluateFormula(this.book, sheet, row, col, shifted);
          matched = output === true || (typeof output === 'number' && Number.isFinite(output) && output !== 0);
        }
      } else if (type === 'cellIs') {
        matched = matchCellIs(rule, prepared.operands ?? [], read());
      } else if (prepared.text) {
        const current = read();
        matched = matchText(prepared.text, current, cellHasError(sheet, row, col, current));
      } else if (type === 'duplicateValues' || type === 'uniqueValues') {
        const key = duplicateKey(read());
        const count = key !== undefined ? prepared.duplicates?.get(key) ?? 0 : 0;
        matched = type === 'duplicateValues' ? count > 1 : count === 1;
      } else if (type === 'top10') {
        const numeric = numericValue(read());
        if (numeric !== undefined && prepared.threshold !== undefined) {
          matched = rule.bottom ? numeric <= prepared.threshold : numeric >= prepared.threshold;
        }
      } else if (type === 'aboveAverage') {
        const numeric = numericValue(read());
        if (numeric !== undefined && prepared.threshold !== undefined) {
          if (rule.aboveAverage) matched = prepared.inclusive ? numeric >= prepared.threshold : numeric > prepared.threshold;
          else matched = prepared.inclusive ? numeric <= prepared.threshold : numeric < prepared.threshold;
        }
      } else if (type === 'timePeriod') {
        const numeric = numericValue(read());
        const period = prepared.period;
        if (numeric !== undefined && period) {
          const day = Math.floor(numeric);
          if (period.start !== undefined && period.end !== undefined) matched = day >= period.start && day <= period.end;
          else if (period.month !== undefined && period.year !== undefined) {
            const date = serialDate(day);
            matched = date.getUTCMonth() === period.month && date.getUTCFullYear() === period.year;
          }
        }
      }
      if (!matched) continue;
      applyDxf(result ?? (result = {}), rule.style);
      if (rule.stopIfTrue) break;
    }
    return result && Object.keys(result).length ? result : undefined;
  }
}

function borderCss(side: DxfBorderSide): string {
  const stroke = /dash/i.test(side.estilo) ? 'dashed' : side.estilo === 'dotted' ? 'dotted' : side.estilo === 'double' ? 'double' : 'solid';
  return side.ancho + 'px ' + stroke + ' ' + side.color;
}

export function applyConditionalStyle(node: HTMLElement, style: ConditionalStyle): void {
  const { fuente, relleno, borde, barra, icono } = style;
  if (relleno) node.style.backgroundColor = relleno;
  if (fuente) {
    if (fuente.color) node.style.color = fuente.color;
    if (fuente.negrita) node.style.fontWeight = '700';
    if (fuente.cursiva) node.style.fontStyle = 'italic';
    if (fuente.subrayado || fuente.tachado) {
      const parts = new Set((node.style.textDecorationLine || '').split(/\s+/).filter(Boolean));
      if (fuente.subrayado) parts.add('underline');
      if (fuente.tachado) parts.add('line-through');
      node.style.textDecorationLine = [...parts].join(' ');
    }
  }
  if (borde) {
    if (borde.arriba) node.style.borderTop = borderCss(borde.arriba);
    if (borde.abajo) node.style.borderBottom = borderCss(borde.abajo);
    if (borde.izquierda) node.style.borderLeft = borderCss(borde.izquierda);
    if (borde.derecha) node.style.borderRight = borderCss(borde.derecha);
  }
  if (!barra && !icono) return;
  const doc = node.ownerDocument;
  const text = node.textContent ?? '';
  node.textContent = '';
  node.classList.add('uvxls-cf-graphic');
  const vertical = node.style.alignContent;
  node.style.alignItems = vertical === 'start' ? 'flex-start' : vertical === 'center' ? 'center' : 'flex-end';
  if (barra) {
    const track = doc.createElement('span');
    track.className = 'uvxls-cf-bar-track';
    track.setAttribute('aria-hidden', 'true');
    if (barra.eje !== undefined) {
      const axis = doc.createElement('span');
      axis.className = 'uvxls-cf-bar-axis';
      axis.style.left = barra.eje + '%';
      if (barra.colorEje) axis.style.backgroundImage = 'repeating-linear-gradient(180deg, ' + barra.colorEje + ' 0 3px, transparent 3px 5px)';
      track.append(axis);
    }
    const fill = doc.createElement('span');
    fill.className = 'uvxls-cf-bar-fill';
    fill.style.left = barra.inicio + '%';
    fill.style.width = Math.max(0, barra.fin - barra.inicio) + '%';
    if (barra.gradiente) {
      // El color pleno nace en el eje y se aclara hacia la punta.
      const pale = /^#[0-9a-f]{6}$/i.test(barra.color) ? mixHex(barra.color, '#ffffff', 0.88) : barra.color;
      const backwards = barra.esNegativo !== (barra.direccion === 'rightToLeft');
      fill.style.backgroundImage = 'linear-gradient(' + (backwards ? '270deg, ' : '90deg, ') + barra.color + ', ' + pale + ')';
    } else fill.style.backgroundColor = barra.color;
    if (barra.borde) fill.style.border = '1px solid ' + (barra.colorBorde ?? barra.color);
    track.append(fill);
    node.append(track);
  }
  let showValue = true;
  if (icono) {
    const holder = doc.createElement('span');
    holder.className = 'uvxls-cf-icon';
    holder.innerHTML = icono.svg;
    node.append(holder);
    if (!icono.mostrarValor) showValue = false;
  }
  if (barra && !barra.mostrarValor) showValue = false;
  if (showValue) {
    const value = doc.createElement('span');
    value.className = 'uvxls-cf-value';
    value.textContent = text;
    node.append(value);
  } else if (text) node.setAttribute('aria-label', text);
}

const svgWrap = (body: string) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" aria-hidden="true" stroke-width=".7" stroke-linejoin="round">' + body + '</svg>';
/** Colores de los iconos de Excel: relleno y contorno. */
const ink = {
  rojo: ['#D65532', '#A8402A'], ambar: ['#EAC282', '#B28F4B'], verde: ['#68A490', '#4A7F6C'], gris: ['#808080', '#676767'],
  negro: ['#4D4D4D', '#3A3A3A'], claro: ['#B1B1B1', '#7D7D7D'], rosa: ['#EDB1A3', '#C98A7B'], azul: ['#4A7EBB', '#335F92'], blanco: ['#FFFFFF', '#7F7F7F'],
} as const;
type Ink = keyof typeof ink;
const paint = (color: Ink) => ' fill="' + ink[color][0] + '" stroke="' + ink[color][1] + '"';
const disc = (color: Ink, radius = 7.3) => '<circle cx="8" cy="8" r="' + radius + '"' + paint(color) + '/>';
const star = Array.from({ length: 10 }, (_, i) => {
  const radius = i % 2 ? 3.1 : 7.6, angle = -Math.PI / 2 + i * Math.PI / 5;
  return (8 + Math.cos(angle) * radius).toFixed(2) + ',' + (8.6 + Math.sin(angle) * radius).toFixed(2);
}).join(' ');

/** Icono de un juego de Excel; `indice` va de peor (0) a mejor (total − 1). */
export function iconSetSvg(conjunto: string, indice: number, total: number): string {
  const name = conjunto || '3TrafficLights';
  const level = Math.max(0, Math.min(total - 1, Math.trunc(indice)));
  const best = level >= total - 1;
  const signal: Ink = level === 0 ? 'rojo' : best ? 'verde' : 'ambar';
  if (/Arrows/i.test(name)) {
    const angle = 180 - (total <= 1 ? 180 : level / (total - 1) * 180);
    return svgWrap('<path transform="rotate(' + angle.toFixed(1) + ' 8 8)" d="M8 .6L14.2 7.2V11.2L9.7 6.6V15.4H6.3V6.6L1.8 11.2V7.2Z"' + paint(/Gray/i.test(name) ? 'gris' : signal) + '/>');
  }
  if (/Flags/i.test(name)) return svgWrap('<path d="M3.9 .5V15.5" stroke="#7F7F7F" stroke-width="1.5"/><path d="M5.4 1L13.6 5.3L5.4 9.6Z"' + paint(signal) + '/>');
  if (/TrafficLights2/i.test(name)) return svgWrap('<rect x=".6" y=".6" width="14.8" height="14.8" rx="1.6"' + paint('negro') + '/>' + disc(signal, 5));
  if (/TrafficLights/i.test(name)) return svgWrap(disc(total >= 4 ? (['negro', 'rojo', 'ambar', 'verde'] as Ink[])[level] : signal));
  if (/RedToBlack/i.test(name)) return svgWrap(disc((['negro', 'claro', 'rosa', 'rojo'] as Ink[])[Math.min(3, level)]));
  if (/Signs/i.test(name)) {
    if (level === 0) return svgWrap('<path d="M8 .7L15.3 8L8 15.3L.7 8Z"' + paint('rojo') + '/>');
    return svgWrap(best ? disc('verde') : '<path d="M8 1.6L15.4 14.4H.6Z"' + paint('ambar') + '/>');
  }
  if (/Symbols2/i.test(name)) {
    if (level === 0) return svgWrap('<path d="M3.4 .9L8 5.5L12.6 .9L15.1 3.4L10.5 8L15.1 12.6L12.6 15.1L8 10.5L3.4 15.1L.9 12.6L5.5 8L.9 3.4Z"' + paint('rojo') + '/>');
    if (best) return svgWrap('<path d="M.8 8.9L3.4 6.7L6 9.7L12.7 1.6L15.3 3.3L6.4 14.5Z"' + paint('verde') + '/>');
    return svgWrap('<path d="M5.8 .8H10.2L9.4 10.4H6.6Z"' + paint('ambar') + '/><circle cx="8" cy="13.4" r="1.8"' + paint('ambar') + '/>');
  }
  if (/Symbols/i.test(name)) {
    const mark = level === 0 ? '<path d="M5 5L11 11M11 5L5 11" stroke="#fff" stroke-width="2"/>'
      : best ? '<path d="M3.9 8.4L6.8 11.1L12.2 5.1" fill="none" stroke="#fff" stroke-width="2.1" stroke-linejoin="miter"/>'
        : '<path d="M6.7 2.9H9.3L8.8 9.7H7.2Z" fill="#fff"/><circle cx="8" cy="12" r="1.25" fill="#fff"/>';
    return svgWrap(disc(signal) + mark);
  }
  if (/Stars/i.test(name)) {
    if (level === 0) return svgWrap('<polygon points="' + star + '"' + paint('blanco') + '/>');
    if (best) return svgWrap('<polygon points="' + star + '"' + paint('ambar') + '/>');
    const half = star.split(' ').slice(5).join(' ') + ' ' + star.split(' ')[0];
    return svgWrap('<polygon points="' + star + '"' + paint('blanco') + '/><polygon points="' + half + '"' + paint('ambar') + '/>');
  }
  if (/Triangles/i.test(name)) {
    if (level === 0) return svgWrap('<path d="M.7 4H15.3L8 12Z"' + paint('rojo') + '/>');
    return svgWrap(best ? '<path d="M.7 12H15.3L8 4Z"' + paint('verde') + '/>' : '<rect x=".7" y="5.6" width="14.6" height="4.8"' + paint('ambar') + '/>');
  }
  if (/Boxes/i.test(name)) {
    // Se llenan de abajo arriba y de izquierda a derecha.
    return svgWrap([[.4, 8.1], [8.1, 8.1], [.4, .4], [8.1, .4]].map(([x, y], i) =>
      '<rect x="' + x + '" y="' + y + '" width="7.5" height="7.5" rx=".9"' + paint(i < level ? 'azul' : 'claro') + '/>').join(''));
  }
  if (/Rating/i.test(name)) {
    const filled = total >= 5 ? level : level + 1;
    return svgWrap([6.2, 9.2, 12.2, 15].map((height, i) =>
      '<rect x="' + (.6 + i * 3.7).toFixed(1) + '" y="' + (15.5 - height).toFixed(1) + '" width="3.6" height="' + height + '"' + paint(i < filled ? 'azul' : 'claro') + '/>').join(''));
  }
  if (/Quarters/i.test(name)) {
    if (level === 0 || best) return svgWrap(disc(best ? 'negro' : 'blanco'));
    const end = -Math.PI / 2 + level * Math.PI / 2;
    return svgWrap(disc('blanco') + '<path d="M8 8V.7A7.3 7.3 0 ' + (level > 2 ? 1 : 0) + ' 1 ' + (8 + Math.cos(end) * 7.3).toFixed(2) + ' ' + (8 + Math.sin(end) * 7.3).toFixed(2) + 'Z"' + paint('negro') + '/>');
  }
  return svgWrap(disc(signal));
}
