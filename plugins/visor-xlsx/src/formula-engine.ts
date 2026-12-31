import { address, fromAddress, letters, MAX_COL, MAX_ROW } from './contract.ts';
import type { Position } from './contract.ts';

export type Scalar = string | number | boolean | Date | null;
class Fault extends Error {}
class Unsupported extends Fault {}
type Reference = Position & { sheet?: string; absRow: boolean; absCol: boolean };
type Expr =
  | { kind: 'value'; value: Scalar | Fault }
  | { kind: 'ref'; first: Reference; last?: Reference }
  | { kind: 'unary'; op: string; value: Expr }
  | { kind: 'binary'; op: string; left: Expr; right: Expr }
  | { kind: 'call'; name: string; args: Expr[] };
interface Token { kind: 'number' | 'string' | 'ref' | 'word' | 'op' | 'error' | 'end'; text: string; start: number }
const lexeme = /\s+|"(?:[^"]|"")*"|(?:(?:'(?:[^']|'')+'|[\p{L}_][\p{L}\d_.]*)!)?\$?[A-Za-z]{1,3}\$?[1-9]\d*(?![\p{L}\d_.]|\s*\()|(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?|[\p{L}_][\p{L}\d_.]*|#(?:REF!|CIRC!|DIV\/0!|VALUE!|N\/A|NAME\?|NUM!|NULL!)|<>|<=|>=|[()+*/^&=<>%:,;-]/iuy;
const aliases: Record<string, string> = {
  SUMA: 'SUM', PROMEDIO: 'AVERAGE', CONTAR: 'COUNT', CONTARA: 'COUNTA', 'CONTAR.BLANCO': 'COUNTBLANK',
  SI: 'IF', 'SI.ERROR': 'IFERROR', Y: 'AND', O: 'OR', NO: 'NOT', 'SUMAR.SI': 'SUMIF',
  'CONTAR.SI': 'COUNTIF', 'PROMEDIO.SI': 'AVERAGEIF', BUSCARV: 'VLOOKUP', INDICE: 'INDEX',
  COINCIDIR: 'MATCH', REDONDEAR: 'ROUND', ENTERO: 'INT', RESIDUO: 'MOD', POTENCIA: 'POWER',
  RAIZ: 'SQRT', CONCATENAR: 'CONCATENATE', LARGO: 'LEN', MAYUSC: 'UPPER', MINUSC: 'LOWER',
  ESPACIOS: 'TRIM', IZQUIERDA: 'LEFT', DERECHA: 'RIGHT', EXTRAE: 'MID', HOY: 'TODAY',
  AHORA: 'NOW', AÑO: 'YEAR', MES: 'MONTH', DIA: 'DAY', DIASEM: 'WEEKDAY', FECHA: 'DATE', 'FECHA.MES': 'EDATE', 'FIN.MES': 'EOMONTH',
  HORA: 'HOUR', MINUTO: 'MINUTE', SEGUNDO: 'SECOND', 'ES.PAR': 'ISEVEN', 'ES.IMPAR': 'ISODD', FILA: 'ROW', COLUMNA: 'COLUMN', FILAS: 'ROWS', COLUMNAS: 'COLUMNS',
  'SI.ND': 'IFNA', XO: 'XOR', IGUAL: 'EXACT', ENCONTRAR: 'FIND', SIGNO: 'SIGN', 'REDONDEAR.MAS': 'ROUNDUP', 'REDONDEAR.MENOS': 'ROUNDDOWN',
  'CONTAR.SI.CONJUNTO': 'COUNTIFS', 'SUMAR.SI.CONJUNTO': 'SUMIFS', 'PROMEDIO.SI.CONJUNTO': 'AVERAGEIFS', 'K.ESIMO.MAYOR': 'LARGE', 'K.ESIMO.MENOR': 'SMALL', MEDIANA: 'MEDIAN',
};
const canonical = (name: string) => {
  const upper = name.toUpperCase().replace(/^_XLFN\./, '').normalize('NFD')
    .replace(/[\u0300\u0301\u0302\u0308]/g, '').normalize('NFC');
  return Object.hasOwn(aliases, upper) ? aliases[upper] : upper;
};
const quotedPart = /"(?:[^"]|"")*"|'(?:[^']|'')*'/g;
function localizedNumbers(formula: string): string {
  const unquoted = formula.replace(quotedPart, ' ');
  if (!unquoted.includes(';') && (/[\p{L}_]\s*\(/u.test(unquoted) || !unquoted.includes(','))) return formula;
  return formula.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|\d+,\d+/g, token =>
    /^\d/.test(token) ? token.replace(',', '.') : token);
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let start = 0;
  while (start < text.length) {
    lexeme.lastIndex = start;
    const match = lexeme.exec(text);
    if (!match) throw new Fault('#VALUE!');
    const value = match[0];
    if (!/^\s/.test(value)) {
      let kind: Token['kind'] = 'op';
      if (value.startsWith('"')) kind = 'string';
      else if (value.startsWith('#')) kind = 'error';
      else if (/^(?:\d|\.\d)/.test(value)) kind = 'number';
      else if (/\$?[A-Z]{1,3}\$?[1-9]\d*$/i.test(value) &&
        (/!|\$/.test(value) || /^[A-Z]{1,3}\d+$/i.test(value)) && !/^\s*\(/.test(text.slice(start + value.length))) kind = 'ref';
      else if (/^[\p{L}_]/u.test(value)) kind = 'word';
      tokens.push({ kind, text: value, start });
    }
    start += value.length;
  }
  tokens.push({ kind: 'end', text: '', start });
  return tokens;
}

function readReference(text: string): Reference {
  const split = text.lastIndexOf('!');
  const raw = text.slice(split + 1);
  const position = fromAddress(raw);
  if (!position) throw new Fault('#REF!');
  return {
    ...position, sheet: split < 0 ? undefined : text.slice(0, split).replace(/^'(.*)'$/s, '$1').replaceAll("''", "'"),
    absCol: raw.startsWith('$'), absRow: /\$\d/.test(raw),
  };
}
const precedence: Record<string, number> = {
  '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5,
};

function parse(text: string): Expr {
  const tokens = tokenize(localizedNumbers(text));
  let index = 0;
  let depth = 0;
  const take = () => tokens[index++];
  const peek = () => tokens[index].text;
  const expect = (part: string) => { if (take().text !== part) throw new Fault('#VALUE!'); };
  function atom(): Expr {
    const token = take();
    if (token.kind === 'number') return { kind: 'value', value: Number(token.text) };
    if (token.kind === 'string') return { kind: 'value', value: token.text.slice(1, -1).replaceAll('""', '"') };
    if (token.kind === 'error') return { kind: 'value', value: new Fault(token.text.toUpperCase()) };
    if (token.kind === 'ref') {
      const first = readReference(token.text);
      if (peek() !== ':') return { kind: 'ref', first };
      take();
      return { kind: 'ref', first, last: readReference(take().text) };
    }
    if (token.text === '+' || token.text === '-') return { kind: 'unary', op: token.text, value: expression(6) };
    if (token.text === '(') {
      const value = expression();
      expect(')');
      return value;
    }
    if (token.kind === 'word') {
      const upper = token.text.toUpperCase();
      if (peek() !== '(') {
        if (['TRUE', 'FALSE', 'VERDADERO', 'FALSO'].includes(upper)) {
          return { kind: 'value', value: upper === 'TRUE' || upper === 'VERDADERO' };
        }
        throw new Unsupported('#NAME?');
      }
      take();
      const args: Expr[] = [];
      if (peek() !== ')') {
        do {
          args.push([',', ';', ')'].includes(peek()) ? { kind: 'value', value: null } : expression());
          if (peek() !== ',' && peek() !== ';') break;
          take();
        } while (true);
      }
      expect(')');
      return { kind: 'call', name: canonical(upper), args };
    }
    throw new Fault('#VALUE!');
  }
  function expression(min = 1): Expr {
    if (++depth > 256) throw new Fault('#NUM!');
    let left = atom();
    while (peek() === '%') { take(); left = { kind: 'unary', op: '%', value: left }; }
    while ((precedence[peek()] ?? 0) >= min) {
      const op = take().text;
      left = { kind: 'binary', op, left, right: expression(precedence[op] + 1) };
    }
    depth--;
    return left;
  }
  const result = expression();
  if (tokens[index].kind !== 'end') throw new Fault('#VALUE!');
  return result;
}

const dayMs = 86_400_000;
const epoch = Date.UTC(1899, 11, 30);
export function serialDate(value: number): Date { return new Date(epoch + (value < 60 ? value + 1 : value) * dayMs); }
export function dateSerial(value: Date): number {
  return (value.getTime() - epoch) / dayMs;
}
const scalarText = (value: Scalar): string => value instanceof Date ? String(dateSerial(value))
  : typeof value === 'boolean' ? value ? 'TRUE' : 'FALSE' : String(value ?? '');
const isNumeric = (value: Scalar) => typeof value === 'number' || value instanceof Date;
const isErrorString = (value: Scalar) => typeof value === 'string' && /^#(?:REF!|CIRC!|DIV\/0!|VALUE!|N\/A|NAME\?|NUM!|NULL!)$/i.test(value);
function number(value: Scalar): number {
  if (value instanceof Date) return dateSerial(value);
  const result = Number(value);
  if (!Number.isFinite(result)) throw new Fault('#VALUE!');
  return result;
}
const numericResult = (n: number) => {
  if (!Number.isFinite(n)) throw new Fault('#NUM!');
  return n;
};
const compareText = new Intl.Collator('es', { sensitivity: 'accent' });
export function compareValues(a: Scalar, b: Scalar): number {
  if (a === b) return 0;
  if (a === null) return b === '' || b === 0 || b === false ? 0 : compareValues(typeof b === 'string' ? '' : 0, b);
  if (b === null) return -compareValues(b, a);
  if (isNumeric(a) && isNumeric(b)) return number(a) - number(b);
  if (typeof a === typeof b) return compareText.compare(scalarText(a), scalarText(b));
  const order = (v: Scalar) => isNumeric(v) ? 0 : typeof v === 'string' ? 1 : 2;
  return order(a) - order(b);
}
function relation(a: Scalar, op: string, b: Scalar): boolean {
  const n = compareValues(a, b);
  switch (op) {
    case '<': return n < 0;
    case '>': return n > 0;
    case '<=': return n <= 0;
    case '>=': return n >= 0;
    case '<>': return n !== 0;
    default: return n === 0;
  }
}
function truth(value: Scalar): boolean {
  if (typeof value !== 'string') return !!value;
  if (/^(true|verdadero)$/i.test(value)) return true;
  if (/^(false|falso)$/i.test(value)) return false;
  throw new Fault('#VALUE!');
}
function criterion(value: Scalar): (cell: Scalar) => boolean {
  if (typeof value !== 'string') return cell => relation(cell, '=', value);
  const match = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(value)!;
  const [, op = '=', text] = match;
  const expected = text.trim() && Number.isFinite(Number(text)) ? Number(text) : text;
  if (typeof expected === 'string' && /[?*~]/.test(expected) && (op === '=' || op === '<>')) {
    const literal = (ch: string) => ch.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&');
    let pattern = '^';
    for (let i = 0; i < expected.length; i++) {
      const ch = expected[i];
      if (ch === '~' && i + 1 < expected.length) pattern += literal(expected[++i]);
      else pattern += ch === '*' ? '.*' : ch === '?' ? '.' : literal(ch);
    }
    const regex = new RegExp(pattern + '$', 'isu');
    return cell => (typeof cell === 'string' && regex.test(cell)) === (op === '=');
  }
  return cell => relation(cell, op, expected);
}

type Matrix = { width: number; height: number; at(row: number, col: number): Scalar };
type Value = Scalar | Matrix;
const matrix = (v: Value): v is Matrix => typeof v === 'object' && v !== null && !(v instanceof Date);
const single = (value: Value) => matrix(value) ? value.at(0, 0) : value;
const asMatrix = (value: Value): Matrix => matrix(value) ? value : { width: 1, height: 1, at: () => value };
function* cells(value: Value): Generator<Scalar> {
  const range = asMatrix(value);
  for (let row = 0; row < range.height; row++) {
    for (let col = 0; col < range.width; col++) yield range.at(row, col);
  }
}
type SourceCell = { value: Scalar; formula?: string; error?: string; fallback?: boolean; cached?: boolean };
export interface FormulaSource {
  sheet(name: string): string | undefined;
  cell(sheet: string, row: number, col: number): SourceCell;
}

export class FormulaEngine {
  private cache = new Map<string, Scalar | Fault>();
  private visiting = new Set<string>();
  private parsed = new Map<string, Expr | Fault>();
  private budget = 0;
  constructor(private source: FormulaSource) {}
  invalidate() { this.cache.clear(); this.parsed.clear(); }

  value(sheet: string, row: number, col: number): Scalar {
    this.budget = 2_500_000;
    try { return this.read(sheet, row, col); }
    catch (error) { return error instanceof Fault ? error.message : '#VALUE!'; }
  }
  private read(sheet: string, row: number, col: number): Scalar {
    if (--this.budget < 0 || this.visiting.size >= 256) throw new Fault('#NUM!');
    const source = this.source.cell(sheet, row, col);
    if (!source.formula) {
      if (source.error) throw new Fault(source.error);
      return source.value;
    }
    // Libro sin tocar: vale lo que calculó Excel al guardarlo.
    if (source.cached) {
      if (isErrorString(source.value)) throw new Fault(String(source.value).toUpperCase());
      return source.value;
    }
    const key = sheet + '!' + address({ row, col });
    if (this.cache.has(key)) {
      const cached = this.cache.get(key)!;
      if (cached instanceof Fault) throw cached;
      return cached;
    }
    if (this.visiting.has(key)) throw new Fault('#CIRC!');
    this.visiting.add(key);
    try {
      if (!this.parsed.has(source.formula)) {
        try { this.parsed.set(source.formula, parse(source.formula)); }
        catch (error) {
          this.parsed.set(source.formula, error instanceof Unsupported ? error : new Unsupported(error instanceof Fault ? error.message : '#VALUE!'));
        }
      }
      const expression = this.parsed.get(source.formula)!;
      if (expression instanceof Fault) throw expression;
      const result = single(this.evaluate(expression, sheet, row, col));
      this.cache.set(key, result);
      return result;
    } catch (error) {
      const fault = error instanceof Fault ? error : new Fault('#VALUE!');
      if (source.fallback && !source.error && fault instanceof Unsupported && source.value !== null) {
        this.cache.set(key, source.value);
        return source.value;
      }
      this.cache.set(key, fault);
      throw fault;
    } finally { this.visiting.delete(key); }
  }
  private evaluate(expr: Expr, sheet: string, row: number, col: number): Value {
    const evaluate = (value: Expr) => this.evaluate(value, sheet, row, col);
    switch (expr.kind) {
      case 'value':
        if (expr.value instanceof Fault) throw expr.value;
        return expr.value;
      case 'ref': {
        const { first, last } = expr;
        const target = first.sheet ? this.source.sheet(first.sheet) : sheet;
        if (!target || (last?.sheet && this.source.sheet(last.sheet) !== target)) throw new Fault('#REF!');
        if (!last) return this.read(target, first.row, first.col);
        const row = Math.min(first.row, last.row), col = Math.min(first.col, last.col);
        return { width: Math.abs(first.col - last.col) + 1, height: Math.abs(first.row - last.row) + 1,
          at: (y, x) => this.read(target, row + y, col + x) };
      }
      case 'unary': {
        const v = number(single(evaluate(expr.value)));
        return expr.op === '%' ? v / 100 : expr.op === '-' ? -v : v;
      }
      case 'binary': {
        const a = single(evaluate(expr.left)), b = single(evaluate(expr.right));
        if (expr.op === '&') return scalarText(a) + scalarText(b);
        if (precedence[expr.op] === 1) return relation(a, expr.op, b);
        const x = number(a), y = number(b);
        switch (expr.op) {
          case '+': return numericResult(x + y);
          case '-': return numericResult(x - y);
          case '*': return numericResult(x * y);
          case '/':
            if (y === 0) throw new Fault('#DIV/0!');
            return numericResult(x / y);
          default: return numericResult(x ** y);
        }
      }
      case 'call': return this.call(expr, evaluate, row, col);
    }
  }

  private call(expr: Extract<Expr, { kind: 'call' }>, evaluate: (node: Expr) => Value, row = 1, col = 1): Value {
    const { name, args } = expr;
    const get = (i: number, fallback: Value = null) => args[i] ? evaluate(args[i]) : fallback;
    const v = (i: number, fallback: Scalar = null) => single(get(i, fallback));
    const n = (i: number, fallback = 0) => number(v(i, fallback));
    const str = (i: number) => scalarText(v(i));
    if (name === 'ROW' || name === 'COLUMN') {
      const target = args[0]?.kind === 'ref' ? args[0].first : undefined;
      return name === 'ROW' ? target?.row ?? row : target?.col ?? col;
    }
    if (name === 'ISERROR' || name === 'ISERR' || name === 'ISNA') {
      try {
        const value = v(0);
        if (name === 'ISNA') return typeof value === 'string' && isErrorString(value) && value.toUpperCase() === '#N/A';
        return isErrorString(value);
      } catch (error) {
        if (!(error instanceof Fault) || error.message === '#CIRC!') throw error;
        if (name === 'ISNA') return error.message === '#N/A';
        return true;
      }
    }
    if (name === 'ISBLANK') return v(0) === null || v(0) === '';
    if (name === 'ISNUMBER') return isNumeric(v(0));
    if (name === 'ISTEXT') return typeof v(0) === 'string' && !isErrorString(v(0));
    if (name === 'ISLOGICAL') return typeof v(0) === 'boolean';
    if (name === 'SEARCH') {
      const needle = scalarText(v(0)).toLocaleLowerCase('es');
      const haystack = scalarText(v(1)).toLocaleLowerCase('es');
      const start = args[2] ? Math.max(0, Math.trunc(n(2)) - 1) : 0;
      const found = haystack.indexOf(needle, start);
      if (found < 0) throw new Fault('#VALUE!');
      return found + 1;
    }
    if (name === 'IF') return truth(v(0)) ? get(1, true) : get(2, false);
    if (name === 'IFERROR') {
      try { return single(get(0)); }
      catch (error) { if (error instanceof Fault && error.message !== '#CIRC!') return get(1); throw error; }
    }
    if (name === 'AND' || name === 'OR') {
      let result = name === 'AND';
      for (const arg of args) for (const value of cells(evaluate(arg))) {
        result = name === 'AND' ? truth(value) && result : truth(value) || result;
      }
      return result;
    }
    const average = (sum: number, count: number) => {
      if (!count) throw new Fault('#DIV/0!');
      return sum / count;
    };
    if (['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'COUNTBLANK'].includes(name)) {
      let sum = 0, count = 0, minimum = Infinity, maximum = -Infinity;
      for (const arg of args) for (const value of cells(evaluate(arg))) {
        if (name === 'COUNTA') count += Number(value !== null);
        else if (name === 'COUNTBLANK') count += Number(value === null || value === '');
        else if (isNumeric(value) || (arg.kind !== 'ref' && typeof value === 'boolean')) {
          const numeric = number(value);
          sum += numeric; count++; minimum = Math.min(minimum, numeric); maximum = Math.max(maximum, numeric);
        }
      }
      switch (name) {
        case 'SUM': return numericResult(sum);
        case 'AVERAGE': return numericResult(average(sum, count));
        case 'MIN': return count ? minimum : 0;
        case 'MAX': return count ? maximum : 0;
        default: return count;
      }
    }
    if (['SUMIF', 'COUNTIF', 'AVERAGEIF'].includes(name)) {
      const input = asMatrix(get(0)), accepts = criterion(v(1));
      const output = asMatrix(get(2, input));
      let sum = 0, count = 0;
      for (let row = 0; row < input.height; row++) for (let col = 0; col < input.width; col++) {
        if (!accepts(input.at(row, col))) continue;
        if (name === 'COUNTIF') count++;
        else if (row < output.height && col < output.width) {
          const value = output.at(row, col);
          if (isNumeric(value)) { sum += number(value); count++; }
        }
      }
      return name === 'COUNTIF' ? count : name === 'AVERAGEIF' ? average(sum, count) : numericResult(sum);
    }
    if (name === 'VLOOKUP' || name === 'MATCH') {
      const needle = v(0), range = asMatrix(get(1)), lookup = name === 'VLOOKUP';
      const index = lookup ? Math.trunc(n(2)) - 1 : 0;
      if (lookup && (index < 0 || index >= range.width)) throw new Fault('#REF!');
      if (!lookup && range.height > 1 && range.width > 1) throw new Fault('#N/A');
      const mode = lookup ? Number(truth(v(3, true))) : n(2, 1);
      const horizontal = !lookup && range.height === 1;
      const length = horizontal ? range.width : range.height;
      const matches = criterion(needle);
      let best = -1;
      for (let i = 0; i < length; i++) {
        const value = range.at(horizontal ? 0 : i, horizontal ? i : 0);
        const cmp = compareValues(value, needle);
        if (!mode && (typeof needle === 'string' && /[*?~]/.test(needle) ? matches(value) : cmp === 0)) { best = i; break; }
        if (mode && (mode < 0 ? cmp >= 0 : cmp <= 0)) best = i;
        else if (mode) break;
      }
      if (best < 0) throw new Fault('#N/A');
      return lookup ? range.at(best, index) : best + 1;
    }
    if (name === 'INDEX') {
      const range = asMatrix(get(0)), first = Math.trunc(n(1)), second = Math.trunc(n(2, 1));
      const row = range.height === 1 && !args[2] ? 0 : first - 1;
      const col = range.height === 1 && !args[2] ? first - 1 : second - 1;
      if (row < 0 || col < 0 || row >= range.height || col >= range.width) throw new Fault('#REF!');
      return range.at(row, col);
    }
    if (['CONCAT', 'CONCATENATE'].includes(name)) {
      let combined = '';
      for (const arg of args) for (const value of cells(evaluate(arg))) {
        combined += scalarText(value);
        if (combined.length > 32767) throw new Fault('#VALUE!');
      }
      return combined;
    }
    switch (name) {
      case 'NOT': return !truth(v(0));
      case 'ROUND': {
        const x = n(0), factor = 10 ** Math.trunc(n(1)), scaled = Math.abs(x) * factor;
        if (!Number.isFinite(scaled) || !factor) return n(1) > 0 ? x : 0;
        return numericResult(Math.sign(x) * Math.round(scaled + Number.EPSILON * scaled) / factor);
      }
      case 'ABS': return Math.abs(n(0));
      case 'INT': return Math.floor(n(0));
      case 'MOD': {
        const divisor = n(1);
        if (!divisor) throw new Fault('#DIV/0!');
        return n(0) - divisor * Math.floor(n(0) / divisor);
      }
      case 'POWER': return numericResult(n(0) ** n(1));
      case 'SQRT': return numericResult(Math.sqrt(n(0)));
      case 'LEN': return str(0).length;
      case 'UPPER': return str(0).toUpperCase();
      case 'LOWER': return str(0).toLowerCase();
      case 'TRIM': return str(0).trim().replace(/ +/g, ' ');
      case 'LEFT':
      case 'RIGHT':
      case 'MID': {
        const text = str(0);
        const start = name === 'MID' ? Math.trunc(n(1)) - 1 : 0;
        const count = Math.trunc(n(name === 'MID' ? 2 : 1, name === 'MID' ? 0 : 1));
        if (start < 0 || count < 0) throw new Fault('#VALUE!');
        return name === 'RIGHT' ? text.slice(Math.max(0, text.length - count)) : text.slice(start, start + count);
      }
      case 'TODAY':
      case 'NOW': {
        const now = new Date();
        return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(),
          name === 'NOW' ? now.getHours() : 0, name === 'NOW' ? now.getMinutes() : 0,
          name === 'NOW' ? now.getSeconds() : 0));
      }
      case 'YEAR':
      case 'MONTH':
      case 'DAY': {
        const date = serialDate(n(0));
        return numericResult(name === 'YEAR' ? date.getUTCFullYear() : name === 'MONTH' ? date.getUTCMonth() + 1 : date.getUTCDate());
      }
      case 'WEEKDAY': {
        const day = Math.floor(n(0)), kind = Math.trunc(n(1, 1)), sunday = (((day - 1) % 7) + 7) % 7; // 0 = domingo
        if (kind === 1) return sunday + 1;
        if (kind === 2) return (sunday + 6) % 7 + 1;
        if (kind === 3) return (sunday + 6) % 7;
        if (kind >= 11 && kind <= 17) return (sunday - (kind - 10) % 7 + 7) % 7 + 1;
        throw new Fault('#NUM!');
      }
      case 'DATE': {
        const year = Math.trunc(n(0));
        return numericResult((Date.UTC(year < 1900 ? year + 1900 : year, Math.trunc(n(1)) - 1, Math.trunc(n(2))) - epoch) / dayMs);
      }
      case 'EDATE':
      case 'EOMONTH': {
        const base = serialDate(Math.floor(n(0))), months = base.getUTCMonth() + Math.trunc(n(1));
        const last = new Date(Date.UTC(base.getUTCFullYear(), months + 1, 0));
        const day = name === 'EOMONTH' ? last.getUTCDate() : Math.min(base.getUTCDate(), last.getUTCDate());
        return numericResult((Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), day) - epoch) / dayMs);
      }
      case 'HOUR': case 'MINUTE': case 'SECOND': {
        const seconds = Math.round((((n(0) % 1) + 1) % 1) * 86400) % 86400;
        return name === 'HOUR' ? Math.floor(seconds / 3600) : name === 'MINUTE' ? Math.floor(seconds / 60) % 60 : seconds % 60;
      }
      case 'ISEVEN': case 'ISODD': return (Math.abs(Math.trunc(n(0))) % 2 === 0) === (name === 'ISEVEN');
      case 'ROWS': return asMatrix(get(0)).height;
      case 'COLUMNS': return asMatrix(get(0)).width;
      case 'IFNA': {
        try { return single(get(0)); }
        catch (error) { if (error instanceof Fault && error.message === '#N/A') return get(1); throw error; }
      }
      case 'XOR': {
        let odd = false;
        for (const arg of args) for (const value of cells(evaluate(arg))) if (value !== null && truth(value)) odd = !odd;
        return odd;
      }
      case 'EXACT': return str(0) === str(1);
      case 'FIND': {
        const found = str(1).indexOf(str(0), Math.max(0, Math.trunc(n(2, 1)) - 1));
        if (found < 0) throw new Fault('#VALUE!');
        return found + 1;
      }
      case 'SIGN': return Math.sign(n(0));
      case 'ROUNDUP': case 'ROUNDDOWN': {
        const x = n(0), factor = 10 ** Math.trunc(n(1)), scaled = Number((Math.abs(x) * factor).toPrecision(15));
        return numericResult(Math.sign(x) * (name === 'ROUNDUP' ? Math.ceil(scaled) : Math.floor(scaled)) / factor);
      }
      case 'COUNTIFS': case 'SUMIFS': case 'AVERAGEIFS': {
        const offset = name === 'COUNTIFS' ? 0 : 1;
        const tests: { range: Matrix; accepts: (cell: Scalar) => boolean }[] = [];
        for (let i = offset; i + 1 < args.length; i += 2) tests.push({ range: asMatrix(get(i)), accepts: criterion(v(i + 1)) });
        const output = offset ? asMatrix(get(0)) : tests[0]?.range;
        if (!output || tests.some(({ range }) => range.width !== output.width || range.height !== output.height)) throw new Fault('#VALUE!');
        let sum = 0, count = 0;
        for (let y = 0; y < output.height; y++) for (let x = 0; x < output.width; x++) {
          if (!tests.every(({ range, accepts }) => accepts(range.at(y, x)))) continue;
          const value = offset ? output.at(y, x) : 1;
          if (isNumeric(value)) { sum += number(value); count++; }
        }
        return name === 'COUNTIFS' ? count : name === 'SUMIFS' ? numericResult(sum) : average(sum, count);
      }
      case 'LARGE': case 'SMALL': case 'MEDIAN': {
        const values: number[] = [];
        for (const arg of name === 'MEDIAN' ? args : args.slice(0, 1)) for (const value of cells(evaluate(arg))) if (isNumeric(value)) values.push(number(value));
        values.sort((a, b) => name === 'LARGE' ? b - a : a - b);
        if (!values.length) throw new Fault('#NUM!');
        if (name === 'MEDIAN') { const half = values.length >> 1; return values.length % 2 ? values[half] : (values[half - 1] + values[half]) / 2; }
        const position = Math.ceil(n(1)) - 1;
        if (position < 0 || position >= values.length) throw new Fault('#NUM!');
        return values[position];
      }
      default: throw new Unsupported('#NAME?');
    }
  }
}

export function excelFormula(formula: string): string {
  return localizedNumbers(formula).replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|[\p{L}_][\p{L}\d_.]*|;/gu, (token, offset: number, source: string) => {
    if (token === ';') return ',';
    if (token.startsWith('"') || token.startsWith("'")) return token;
    const tail = source.slice(offset + token.length);
    if (/^\s*!/.test(tail) || /^\s*\[/.test(tail)) return token;
    if (/^\s*\(/.test(tail)) {
      const name = canonical(token);
      return name !== token.toUpperCase().replace(/^_XLFN\./, '') ? name
        : name === 'CONCAT' && !/^_xlfn\./i.test(token) ? '_xlfn.CONCAT' : token;
    }
    const upper = token.toUpperCase();
    if (upper === 'VERDADERO') return 'TRUE';
    if (upper === 'FALSO') return 'FALSE';
    return token;
  });
}
const referenceToken = /(?:(?:'(?:[^']|'')+'|[\p{L}_][\p{L}\d_.]*)!)?\$?[A-Z]{1,3}\$?[1-9]\d*(?![\p{L}\d_.]|\s*\()/iu;
const references = new RegExp(/"(?:[^"]|"")*"/.source + '|(?<![\\p{L}\\d_.$])(' + referenceToken.source +
  ')(?:(\\s*:\\s*)(' + referenceToken.source + '))?', 'giu');
type ReferenceContext = { sheet?: string; other?: Reference };
export function mapReferences(formula: string, map: (ref: Reference, context: ReferenceContext) => Reference | undefined): string {
  const render = (ref: Reference | undefined, input: Reference, token: string) => {
    if (!ref || ref.row < 1 || ref.row > MAX_ROW || ref.col < 1 || ref.col > MAX_COL) return;
    const prefix = ref.sheet === input.sheet ? token.slice(0, token.lastIndexOf('!') + 1)
      : ref.sheet ? "'" + ref.sheet.replaceAll("'", "''") + "'!" : '';
    return prefix + (ref.absCol ? '$' : '') + letters(ref.col) + (ref.absRow ? '$' : '') + ref.row;
  };
  return formula.replace(references, (token, first?: string, separator?: string, last?: string) => {
    if (!first) return token;
    let a: Reference, b: Reference | undefined;
    try { a = readReference(first); b = last ? readReference(last) : undefined; }
    catch { return token; }
    const left = render(map(a, { sheet: a.sheet, other: b }), a, first);
    if (!left) return '#REF!';
    if (!b || !last) return left;
    const right = render(map(b, { sheet: b.sheet ?? a.sheet, other: a }), b, last);
    return right ? left + separator + right : '#REF!';
  });
}
export function translateFormula(formula: string, rows: number, cols: number): string {
  return mapReferences(formula, ref => ({ ...ref, row: ref.row + (ref.absRow ? 0 : rows), col: ref.col + (ref.absCol ? 0 : cols) }));
}

