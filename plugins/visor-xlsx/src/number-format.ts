import { SSF } from 'xlsx';

export interface NumberFormatOptions {
  date1904?: boolean;
}
export interface FormattedValue {
  text: string;
  color?: string;
  /** Relleno `*x` del formato: lo de antes va a la izquierda, lo de después a la derecha y `char` llena el hueco. */
  fill?: { before: string; char: string; after: string };
}
type Value = string | number | boolean | Date | null | undefined;

const DAY = 86_400_000;
const colorNames: Record<string, string> = {
  black: '#000000', blue: '#0000FF', cyan: '#00FFFF', green: '#00FF00',
  magenta: '#FF00FF', red: '#FF0000', white: '#FFFFFF', yellow: '#FFFF00',
};
const indexedColors = ['000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF',
  '000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF','800000','008000','000080','808000','800080','008080',
  'C0C0C0','808080','9999FF','993366','FFFFCC','CCFFFF','660066','FF8080','0066CC','CCCCFF','000080','FF00FF','FFFF00','00FFFF',
  '800080','800000','008080','0000FF','00CCFF','CCFFFF','CCFFCC','FFFF99','99CCFF','FF99CC','CC99FF','FFCC99','3366FF','33CCCC',
  '99CC00','FFCC00','FF9900','FF6600','666699','969696','003366','339966','003300','333300','993300','993366','333399','333333'];

/** Errores tal como los escribe Excel en español. */
const spanishErrors: Record<string, string> = {
  '#REF!': '#¡REF!', '#DIV/0!': '#¡DIV/0!', '#VALUE!': '#¡VALOR!', '#N/A': '#N/D', '#NAME?': '#¿NOMBRE?',
  '#NUM!': '#¡NUM!', '#NULL!': '#¡NULO!', '#SPILL!': '#¡DESBORDAMIENTO!', '#CALC!': '#¡CALC!',
};
const baseTable = SSF.get_table() as Record<string, string>;
// Códigos integrados con el formato de fecha español (14 = dd/mm/yyyy).
const spanishTable: Record<string, string> = {
  ...baseTable,
  14: 'dd/mm/yyyy', 15: 'dd-mmm-yy', 16: 'dd-mmm', 22: 'dd/mm/yyyy h:mm', 27: 'dd/mm/yyyy', 28: 'dd/mm/yyyy',
  29: 'dd/mm/yyyy', 30: 'dd/mm/yyyy', 31: 'dd/mm/yyyy', 50: 'dd/mm/yyyy',
  51: 'dd/mm/yyyy', 52: 'dd/mm/yyyy', 53: 'dd/mm/yyyy', 54: 'dd/mm/yyyy',
  55: 'dd/mm/yyyy', 56: 'dd/mm/yyyy', 57: 'dd/mm/yyyy', 58: 'dd/mm/yyyy',
  71: 'dd/mm/yyyy', 72: 'dd/mm/yyyy',
};
const builtinPattern = (code: number): string => {
  const mapped = (SSF._table as Record<number, string> | undefined)?.[code];
  return spanishTable[code] ?? mapped ?? 'General';
};

export function dateToSerial(date: Date, date1904 = false): number {
  const time = date.getTime();
  if (!Number.isFinite(time)) return NaN;
  const utc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(),
    date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds());
  if (date1904) return (utc - Date.UTC(1904, 0, 1)) / DAY;
  // Misma cuenta que ExcelJS al leer: así una duración de 1,5 días vuelve a ser 1,5.
  return (utc - Date.UTC(1899, 11, 30)) / DAY;
}

const spanishMonths = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const spanishMonthsShort = ['ene', 'feb', 'mar', 'abr', 'may', 'jun',
  'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const spanishDays = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const spanishDaysShort = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const englishNames: Record<string, string> = {
  January: spanishMonths[0], February: spanishMonths[1], March: spanishMonths[2],
  April: spanishMonths[3], May: spanishMonths[4], June: spanishMonths[5],
  July: spanishMonths[6], August: spanishMonths[7], September: spanishMonths[8],
  October: spanishMonths[9], November: spanishMonths[10], December: spanishMonths[11],
  Jan: spanishMonthsShort[0], Feb: spanishMonthsShort[1], Mar: spanishMonthsShort[2],
  Apr: spanishMonthsShort[3], Jun: spanishMonthsShort[5], Jul: spanishMonthsShort[6],
  Aug: spanishMonthsShort[7], Sep: spanishMonthsShort[8], Oct: spanishMonthsShort[9],
  Nov: spanishMonthsShort[10], Dec: spanishMonthsShort[11],
  Sunday: spanishDays[0], Monday: spanishDays[1], Tuesday: spanishDays[2],
  Wednesday: spanishDays[3], Thursday: spanishDays[4], Friday: spanishDays[5], Saturday: spanishDays[6],
  Sun: spanishDaysShort[0], Mon: spanishDaysShort[1], Tue: spanishDaysShort[2],
  Wed: spanishDaysShort[3], Thu: spanishDaysShort[4], Fri: spanishDaysShort[5], Sat: spanishDaysShort[6],
};
const englishNamePattern = new RegExp('\\b(' + Object.keys(englishNames).sort((a, b) => b.length - a.length).join('|') + ')\\b', 'g');

// Marca el punto de relleno `*x`; queda fuera del rango que usan los literales.
const FILL = '\uF8FF';
// Sustituye los literales por caracteres privados para poder localizar solo lo que genera SSF.
function protectLiterals(format: string) {
  const literals: string[] = [];
  let out = '';
  const hold = (ch: string) => {
    if (literals.length >= 6000) return ch;
    literals.push(ch);
    return String.fromCharCode(0xE000 + literals.length - 1);
  };
  for (let i = 0; i < format.length; i++) {
    const ch = format[i]!;
    if (ch === '"') {
      out += '"';
      let j = i + 1;
      while (j < format.length && format[j] !== '"') out += hold(format[j++]!);
      if (j < format.length) { out += '"'; i = j; }
      else { out += '"'; i = format.length; }
    } else if (ch === '\\') {
      const next = format[++i];
      if (next === undefined) out += '"\\"';
      else if (next === '(' || next === ')') out += '\\' + next;
      else out += '"' + hold(next) + '"';
    } else if (ch === '*' && i + 1 < format.length) {
      out += '"' + FILL + hold(format[++i]!) + '"';
    } else if (ch === '_' || ch === '*') {
      out += ch;
      if (i + 1 < format.length) out += format[++i];
    } else if (ch === '[') {
      const end = format.indexOf(']', i + 1);
      if (end < 0) { out += ch; continue; }
      const content = format.slice(i + 1, end);
      if (content.startsWith('$')) {
        const dash = content.indexOf('-');
        const symbol = dash < 0 ? content.slice(1) : content.slice(1, dash);
        const rest = dash < 0 ? '' : content.slice(dash);
        out += '[$' + [...symbol].map(hold).join('') + rest + ']';
      } else if (!/^\s*color\s*\d+\s*$/i.test(content)) out += format.slice(i, end + 1); // SheetJS no conoce [Color10]
      i = end;
    } else if (ch > '\x7f' && ch !== '€') out += '"' + hold(ch) + '"'; // ▲, º, · … sin comillas valen como texto
    else out += ch;
  }
  return { format: out, literals };
}
/** Separa el texto por el relleno; sin nada visible antes, equivale a alinear a la derecha. */
function finish(text: string, color?: string): FormattedValue {
  const at = text.indexOf(FILL), result: FormattedValue = { text: text.replace(/\uF8FF./gsu, '') };
  if (at >= 0) {
    const [char = ' '] = [...text.slice(at + 1)], before = text.slice(0, at), after = text.slice(at + 1 + char.length).replace(/\uF8FF./gsu, '');
    if (before.trim() || char !== ' ') Object.assign(result, { text: before + (char === ' ' ? ' ' : '') + after, fill: { before, char, after } });
  }
  if (color) result.color = color;
  return result;
}
function restoreLiterals(text: string, literals: string[]) {
  if (!literals.length) return text;
  return text.replace(/[\uE000-\uF8FF]/g, ch => literals[ch.charCodeAt(0) - 0xE000] ?? ch);
}

function splitSections(format: string) {
  const sections: string[] = [];
  let start = 0, quoted = false;
  for (let i = 0; i < format.length; i++) {
    const ch = format[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\\' || ch === '_' || ch === '*')) i++;
    else if (!quoted && ch === ';') { sections.push(format.slice(start, i)); start = i + 1; }
  }
  sections.push(format.slice(start));
  return sections.slice(0, 4);
}

type Condition = { op: string; value: number };
function conditionOf(section: string): Condition | undefined {
  const match = /\[\s*(<=|>=|<>|=|<|>)\s*(-?\d+(?:[.,]\d+)?)\s*\]/.exec(section);
  if (!match) return;
  return { op: match[1]!, value: Number(match[2]!.replace(',', '.')) };
}
function matchesCondition(condition: Condition, value: number) {
  switch (condition.op) {
    case '<': return value < condition.value;
    case '<=': return value <= condition.value;
    case '>': return value > condition.value;
    case '>=': return value >= condition.value;
    case '=': return value === condition.value;
    case '<>': return value !== condition.value;
    default: return false;
  }
}
function colorOf(section: string): string | undefined {
  for (const match of section.matchAll(/\[([^\]]*)\]/g)) {
    const token = match[1]!.trim().toLowerCase();
    if (colorNames[token]) return colorNames[token];
    const color = /^color([1-9]|[1-5]\d|56)$/.exec(token);
    if (color) {
      const raw = indexedColors[Number(color[1]) + 7];
      if (raw) return '#' + raw;
    }
  }
  return undefined;
}
function hasTextPlaceholder(section: string) {
  let quoted = false;
  for (let i = 0; i < section.length; i++) {
    const ch = section[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\\' || ch === '_' || ch === '*')) i++;
    else if (!quoted && ch === '@') return true;
  }
  return false;
}
function selectedSection(sections: string[], value: number | undefined, text: boolean) {
  if (!sections.length) return undefined;
  if (text) {
    if (sections.length >= 4) return sections[3];
    for (let i = sections.length - 1; i >= 0; i--) if (hasTextPlaceholder(sections[i]!)) return sections[i];
    return undefined;
  }
  const number = value ?? 0;
  const first = conditionOf(sections[0]!), second = sections[1] ? conditionOf(sections[1]!) : undefined;
  if (first || second) {
    if (first && matchesCondition(first, number)) return sections[0];
    if (second && matchesCondition(second, number)) return sections[1];
    if (first && second) return sections[2] ?? sections[1];
    return sections[1] ?? sections[0];
  }
  if (sections.length === 1) return sections[0];
  if (sections.length === 2) return number < 0 ? sections[1] : sections[0];
  return number > 0 ? sections[0] : number < 0 ? sections[1] : sections[2];
}

function isDateFormat(format: string) {
  if (/General/i.test(format)) return /^general$/i.test(format.trim()) ? false : SSF.is_date(format);
  if (/[0#?][0#?,]*[Ee][+-]/.test(format)) return false;
  return SSF.is_date(format);
}
function localizeNumber(text: string, date: boolean, longMay: boolean) {
  let out = text.replace(englishNamePattern, name => name === 'May' ? (longMay ? 'mayo' : 'may') : englishNames[name] ?? name);
  if (date) return out.replace(/\./g, ',');
  return out.replace(/[.,]/g, ch => ch === '.' ? ',' : '.');
}

export function formatCellValue(value: Value, format: string | number | undefined = 'General', options: NumberFormatOptions = {}): FormattedValue {
  if (value === null || value === undefined) return { text: '' };
  let pattern: string;
  if (typeof format === 'number') pattern = builtinPattern(format);
  else {
    const raw = format === undefined || format === null || format === '' ? 'General' : String(format);
    pattern = /^\d+$/.test(raw.trim()) ? builtinPattern(Number(raw.trim())) : raw;
  }
  // ExcelJS y SheetJS traducen el código integrado 14 a su texto en inglés.
  const trimmed = pattern.trim();
  if (/^(?:mm-dd-yy|m\/d\/yy)$/i.test(trimmed)) pattern = 'dd/mm/yyyy';
  else if (/^(?:m\/d\/yy "h":mm|m\/d\/yy h:mm)$/i.test(trimmed)) pattern = 'dd/mm/yyyy h:mm';
  // Los códigos integrados 15 y 16 llevan el día con dos cifras en español.
  else if (/^d\\?-mmm(?:\\?-yy)?$/i.test(trimmed)) pattern = 'd' + trimmed;
  const sections = splitSections(pattern);

  if (typeof value === 'string' || typeof value === 'boolean') {
    const text = typeof value === 'boolean' ? (value ? 'VERDADERO' : 'FALSO') : value;
    const selected = selectedSection(sections, undefined, true);
    if (text === '') return { text: '', ...(selected && colorOf(selected) ? { color: colorOf(selected) } : {}) };
    const protectedFormat = protectLiterals(pattern);
    let output: string;
    if (spanishErrors[text]) return { text: spanishErrors[text] };
    try {
      output = SSF.format(protectedFormat.format, text, { date1904: !!options.date1904, table: spanishTable });
    } catch {
      output = text;
    }
    output = restoreLiterals(output, protectedFormat.literals);
    const color = selected ? colorOf(selected) : undefined;
    return finish(output, color);
  }

  let numeric = typeof value === 'number' ? value : dateToSerial(value, !!options.date1904);
  if (!Number.isFinite(numeric)) return { text: spanishErrors['#NUM!']! };
  // Excel redondea sobre 15 cifras decimales, no sobre el binario: 7,635 se muestra 7,64.
  if (!Number.isInteger(numeric)) numeric *= 1 + 2 * Number.EPSILON;
  let effective = pattern;
  if (value instanceof Date && !isDateFormat(effective)) effective = 'dd/mm/yyyy';

  const effectiveSections = splitSections(effective);
  const selected = selectedSection(effectiveSections, numeric, false);
  const color = selected ? colorOf(selected) : undefined;
  const protectedFormat = protectLiterals(effective);
  let output: string;
  try {
    output = SSF.format(protectedFormat.format, numeric, { date1904: !!options.date1904, table: spanishTable });
  } catch {
    try {
      output = SSF.format('General', numeric, { date1904: !!options.date1904, table: spanishTable });
    } catch {
      output = String(numeric);
    }
  }
  const date = isDateFormat(effective);
  const longMay = /(?:^|[^m])m{4}(?!m)/i.test(effective);
  output = localizeNumber(output, date, longMay);
  output = restoreLiterals(output, protectedFormat.literals);
  return finish(output, color);
}
