import type ExcelJS from 'exceljs';
import type { Cell, CellModel, CellValue, ImagePosition, RowModel, Style, WorkbookModel, Worksheet, WorksheetModel } from 'exceljs';
import { repairWorkbookPackage } from './ooxml-repair.ts';
import ModelWorkbook from 'exceljs/lib/doc/workbook.js';
import enums from 'exceljs/lib/doc/enums.js';
import { address, fromAddress, MAX_COL, MAX_ROW, rectangle } from './contract.ts';
import type { Position, Rect } from './contract.ts';
import { encodeCsv, readCsv, serializeDelimited } from './csv.ts';
import type { CsvFormat } from './csv.ts';
import { compareValues, excelFormula, FormulaEngine, mapReferences, serialDate, translateFormula } from './formula-engine.ts';
import type { Scalar } from './formula-engine.ts';
import { drawingSize, fromNative, toBase64, toNative } from './objects.ts';
import type { ImageExtension, NativeDrawing, ObjectFrame, SheetImage } from './objects.ts';

type ColumnModel = { min: number; max: number; width?: number; hidden?: boolean; style?: Partial<Style> };
type SheetModel = Omit<WorksheetModel, 'media'> & { rows: RowModel[]; cols?: ColumnModel[]; mergeCells?: string[]; media: NativeDrawing[] };
type BookModel = Omit<WorkbookModel, 'worksheets' | 'sheets'> & { worksheets: SheetModel[]; sheets: SheetModel[] };
type History = { undo: () => void; redo: () => void; before: number; after: number };
type CellState = { value: CellValue; style: Partial<Style> };

const fallbackCsv: CsvFormat = { delimiter: ',', bom: true, encoding: 'utf-8', newline: '\r\n' };
const { ValueType } = enums;
const officialErrors = new Set(['#REF!', '#DIV/0!', '#VALUE!', '#N/A', '#NAME?', '#NUM!', '#NULL!']);
const clone = <T>(value: T): T => structuredClone(value);
const normalized = (name: string) => name.toLocaleLowerCase('es');
export const valueKey = (value: Scalar): string => value instanceof Date ? 'fecha:' + value.toISOString() : typeof value + ':' + value;
export const formats = {
  General: 'General', Número: '#,##0.00', 'Moneda (€)': '#,##0.00 "€"', 'Porcentaje (%)': '0.00%', Fecha: 'dd/mm/yyyy',
};

const dateFormat = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC' });
const numberFormat = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 12, useGrouping: false });
export function displayValue(value: Scalar, format = 'General'): string {
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? 'VERDADERO' : 'FALSO';
  if (typeof value === 'string') return value;
  const pattern = format.split(';')[0].replace(/"[^"]*"|\[.*?\]|\\./g, '');
  if (value instanceof Date || /[yd]/i.test(pattern) || /h+:m/i.test(pattern)) {
    const date = value instanceof Date ? value : serialDate(value);
    if (!Number.isFinite(date.getTime())) return '#NUM!';
    if (/h+:m/i.test(pattern)) return date.toLocaleString('es-ES', {
      timeZone: 'UTC', ...( /[yd]/i.test(pattern) ? { year: 'numeric', month: '2-digit', day: '2-digit' } : {}),
      hour: '2-digit', minute: '2-digit', ...( /s/i.test(pattern) ? { second: '2-digit' } : {}),
    });
    return dateFormat.format(date);
  }
  if (format === 'General' || !/[0#?]/.test(pattern)) return numberFormat.format(value);
  if (/E[+-]/i.test(pattern)) return value.toExponential((/\.([0#]+)/.exec(pattern)?.[1] ?? '').length);
  const fraction = /\.([0#?]+)/.exec(pattern)?.[1] ?? '';
  const options = { minimumFractionDigits: Math.min(20, fraction.replace(/[^0]/g, '').length),
    maximumFractionDigits: Math.min(20, fraction.length), useGrouping: pattern.includes(',') };
  if (pattern.includes('%')) return value.toLocaleString('es-ES', { ...options, style: 'percent' });
  if (format.includes('€')) return value.toLocaleString('es-ES', { ...options, style: 'currency', currency: 'EUR' });
  return value.toLocaleString('es-ES', options);
}
function scalar(value: CellValue | undefined): Scalar {
  if (value == null || typeof value !== 'object' || value instanceof Date) return value ?? null;
  if ('richText' in value) return value.richText.map(part => part.text).join('');
  if ('hyperlink' in value) return value.text;
  if ('error' in value) return value.error;
  return 'result' in value ? scalar(value.result) : null;
}
export function inputValue(text: string, delimiter?: string): CellValue {
  if (!text) return null;
  if (text.startsWith('=') && text.length > 1) return { formula: text.slice(1) };
  if (!delimiter && text.startsWith("'")) return text.slice(1);
  const numeric = delimiter !== ',' ? text.replace(',', '.') : text;
  if (/^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(numeric) &&
    Number.isFinite(Number(numeric)) && (numeric.match(/\d/g)?.length ?? 0) <= 15) return Number(numeric);
  if (/^(TRUE|VERDADERO|FALSE|FALSO)$/i.test(text)) return /^(TRUE|VERDADERO)$/i.test(text);
  if (/^\d{4}-\d\d-\d\d$/.test(text)) {
    const date = new Date(text + 'T00:00:00Z');
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text) return date;
  }
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(text)) {
    const [day, month, year] = text.split('/').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) return date;
  }
  return text;
}

function readModel(book: ExcelJS.Workbook): BookModel {
  const model = book.model as unknown as BookModel;
  return clone({ ...model, sheets: [] });
}
function loadModel(model: BookModel, Workbook: typeof ExcelJS.Workbook): ExcelJS.Workbook {
  const copy = clone(model);
  copy.sheets = copy.worksheets;
  for (const sheet of copy.worksheets) sheet.mergeCells = sheet.merges;
  const result = new Workbook();
  result.model = copy as unknown as WorkbookModel;
  return result;
}
const mergeRect = (range: string) => {
  const [first, last] = range.split(':').map(fromAddress);
  return rectangle(first!, last ?? first!);
};
const rangeName = (rect: Rect) => address({ row: rect.top, col: rect.left }) + ':' + address({ row: rect.bottom, col: rect.right });
const nativeDrawings = (sheet: Worksheet) => (sheet as unknown as { _media: { model: NativeDrawing }[] })._media;

function materializeSharedFormulas(book: ExcelJS.Workbook) {
  for (const sheet of book.worksheets) {
    const shared: { cell: Cell; value: CellValue }[] = [];
    sheet.eachRow(row => row.eachCell(cell => {
      if (cell.type !== ValueType.Formula) return;
      const value = cell.value as { sharedFormula?: string; shareType?: string; result?: Cell['result'] };
      if (!value.sharedFormula && value.shareType !== 'shared') return;
      const formula = cell.formula;
      if (formula) shared.push({ cell, value: { formula, result: value.result } });
    }));
    for (const { cell, value } of shared) cell.value = value;
  }
}

export class Spreadsheet {
  private imageData = new WeakMap<object, { dataUrl: string; bytes: Uint8Array }>();
  private undoStack: History[] = [];
  private redoStack: History[] = [];
  private sequence = 0;
  private batchActions?: Pick<History, 'undo' | 'redo'>[];
  revision = 0;
  saved = 0;
  private byName = new Map<string, Worksheet>();
  readonly engine = new FormulaEngine({
    sheet: name => this.byName.get(normalized(name))?.name,
    cell: (sheet, row, col) => {
      const cell = this.byName.get(normalized(sheet))?.findCell(row, col);
      const value = cell?.value;
      return {
        value: scalar(value), formula: cell?.formula,
        error: value && typeof value === 'object' && 'error' in value ? value.error : undefined,
        fallback: !!(value && typeof value === 'object' && 'result' in value && value.result !== undefined),
      };
    },
  });
  constructor(public book: ExcelJS.Workbook, public csv?: CsvFormat) {
    materializeSharedFormulas(book);
    this.refresh();
  }
  static async open(bytes: Uint8Array, extension: string): Promise<Spreadsheet> {
    const delimited = extension === 'csv' || extension === 'tsv';
    const legacyFormat = extension === 'xls' || extension === 'ods';
    const Workbook = delimited || legacyFormat ? ModelWorkbook : (await import('exceljs')).default.Workbook;
    let book = new Workbook();
    let csv: CsvFormat | undefined;
    if (extension === 'csv' || extension === 'tsv') {
      const parsed = readCsv(bytes, extension);
      csv = parsed.format;
      const sheet = book.addWorksheet('Hoja 1');
      for (const row of parsed.rows) sheet.addRow(row.map(value => inputValue(value, csv!.delimiter)));
    } else if (legacyFormat) {
      const legacy = await import('xlsx');
      const source = legacy.read(bytes, { type: 'array', cellDates: true, cellStyles: true, cellNF: true });
      for (const name of source.SheetNames) {
        const input = source.Sheets[name], sheet = book.addWorksheet(name);
        for (const [location, item] of Object.entries(input)) {
          if (location.startsWith('!') || !fromAddress(location)) continue;
          const original = item as import('xlsx').CellObject;
          const cell = sheet.getCell(location);
          const value = original.t === 'e' ? { error: original.w || '#VALUE!' } as CellValue : original.v as CellValue;
          cell.value = original.f ? { formula: original.f, result: value as string | number | boolean | Date } : value;
          if (typeof original.z === 'string') cell.numFmt = original.z;
          const fill = original.s?.fgColor?.rgb;
          if (typeof fill === 'string') cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill.length === 6 ? 'FF' + fill : fill } };
        }
        input['!cols']?.forEach((col, i) => { if (col?.wch) sheet.getColumn(i + 1).width = col.wch; });
        input['!rows']?.forEach((row, i) => { if (row?.hpt) sheet.getRow(i + 1).height = row.hpt; });
        for (const merge of input['!merges'] ?? []) sheet.mergeCellsWithoutStyle(merge.s.r + 1, merge.s.c + 1, merge.e.r + 1, merge.e.c + 1);
      }
    } else {
      try {
        await book.xlsx.load(bytes.slice().buffer as unknown as ExcelJS.Buffer);
      } catch (error) {
        // Paquetes válidos que exceljs no entiende (p. ej. dibujos sin prefijo xdr:): se
        // normalizan y se reintenta una vez; si no había nada que reparar, el error original.
        const repaired = await repairWorkbookPackage(bytes).catch(() => undefined);
        if (!repaired) throw error;
        book = new Workbook();
        await book.xlsx.load(repaired.slice().buffer as unknown as ExcelJS.Buffer);
      }
    }
    if (!book.worksheets.length) book.addWorksheet('Hoja 1');
    return new Spreadsheet(book, csv);
  }

  get dirty() { return this.saved !== this.revision; }
  private refresh() {
    this.byName = new Map(this.book.worksheets.map(sheet => [normalized(sheet.name), sheet]));
    this.engine.invalidate();
  }
  private record(undo: History['undo'], redo: History['redo']) {
    if (this.batchActions) {
      this.batchActions.push({ undo, redo });
      this.refresh();
      return;
    }
    const after = ++this.sequence;
    this.undoStack.push({ undo, redo, before: this.revision, after });
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack.length = 0;
    this.revision = after;
    this.refresh();
  }
  batch(edit: () => void) {
    if (this.batchActions) { edit(); return; }
    const actions: Pick<History, 'undo' | 'redo'>[] = [];
    this.batchActions = actions;
    const undo = () => { for (let i = actions.length - 1; i >= 0; i--) actions[i].undo(); };
    try { edit(); }
    catch (error) { undo(); this.refresh(); throw error; }
    finally { this.batchActions = undefined; }
    if (actions.length) this.record(undo, () => { for (const action of actions) action.redo(); });
  }
  undo() {
    const action = this.undoStack.pop();
    if (!action) return false;
    action.undo(); this.redoStack.push(action); this.revision = action.before; this.refresh(); return true;
  }
  redo() {
    const action = this.redoStack.pop();
    if (!action) return false;
    action.redo(); this.undoStack.push(action); this.revision = action.after; this.refresh(); return true;
  }
  edit(sheet: Worksheet, edit: (change: (row: number, col: number, apply: (cell: Cell) => void, master?: boolean) => void) => void) {
    const changes = new Map<string, { before: CellState; after?: CellState }>();
    const snapshot = (cell: Cell): CellState => ({ value: cell.type === ValueType.Merge ? null : clone(cell.value), style: clone(cell.style) });
    const restore = (which: 'before' | 'after') => {
      const target = this.book.getWorksheet(sheet.id)!;
      for (const [loc, change] of changes) {
        const cell = target.getCell(loc), previous = change[which]!;
        if (cell.type !== ValueType.Merge) cell.value = clone(previous.value);
        cell.style = clone(previous.style);
      }
    };
    try {
      edit((row, col, apply, master = true) => {
        let cell = sheet.getCell(row, col);
        if (master) cell = cell.master;
        if (!changes.has(cell.address)) changes.set(cell.address, { before: snapshot(cell) });
        apply(cell);
      });
      for (const [loc, change] of changes) change.after = snapshot(sheet.getCell(loc));
    } catch (error) { restore('before'); throw error; }
    if (changes.size) this.record(() => restore('before'), () => restore('after'));
  }
  structure(edit: (model: BookModel) => void) {
    const Workbook = this.book.constructor as typeof ExcelJS.Workbook;
    const before = readModel(this.book), after = clone(before);
    edit(after);
    this.book = loadModel(after, Workbook);
    this.record(() => { this.book = loadModel(before, Workbook); }, () => { this.book = loadModel(after, Workbook); });
  }
  size(sheet: Worksheet, axis: 'row' | 'col', index: number, size: number) {
    const get = () => this.book.getWorksheet(sheet.id)!;
    if (axis === 'row') {
      const old = sheet.getRow(index).height;
      const apply = (value: number | undefined) => { get().getRow(index).height = value!; };
      if (old !== size) { apply(size); this.record(() => apply(old), () => apply(size)); }
    } else {
      const old = sheet.getColumn(index).width;
      const apply = (value: number | undefined) => { get().getColumn(index).width = value!; };
      if (old !== size) { apply(size); this.record(() => apply(old), () => apply(size)); }
    }
  }
  images(sheet: Worksheet): SheetImage[] {
    return sheet.getImages().flatMap((drawing, id) => {
      const { range } = drawing as unknown as Extract<NativeDrawing, { type: 'image' }>;
      const image = this.book.getImage(Number(drawing.imageId)) as (ReturnType<ExcelJS.Workbook['getImage']> & { title?: string }) | undefined;
      const extension = image?.extension?.toLowerCase().replace(/^jpg$/, 'jpeg') as ImageExtension;
      if (!image?.buffer || !['png', 'jpeg', 'gif'].includes(extension)) return [];
      let data = this.imageData.get(image.buffer);
      if (!data) {
        const bytes = new Uint8Array(image.buffer as unknown as ArrayLike<number>);
        data = { dataUrl: 'data:image/' + extension + ';base64,' + toBase64(bytes), bytes };
        this.imageData.set(image.buffer, data);
      }
      const anchor = fromNative(range.tl);
      const size = range.ext ?? (range.br ? drawingSize(sheet, anchor, fromNative(range.br)) : { width: 180, height: 110 });
      return [{ id, ...anchor, ...size, ...data, extension, title: image.title }];
    });
  }
  private addDrawing(sheet: Worksheet, drawing: NativeDrawing) {
    if (drawing.type === 'background') sheet.addBackgroundImage(drawing.imageId);
    else {
      const range = { ...drawing.range, hyperlinks: drawing.hyperlinks };
      sheet.addImage(drawing.imageId, range as unknown as ImagePosition);
    }
  }
  private writeDrawings(sheet: Worksheet, drawings: NativeDrawing[]) {
    nativeDrawings(sheet).length = 0;
    for (const drawing of drawings) this.addDrawing(sheet, drawing);
  }
  private changeDrawings(sheet: Worksheet, operation: () => void) {
    const before = nativeDrawings(sheet).map(item => item.model);
    operation();
    const after = nativeDrawings(sheet).map(item => item.model);
    const restore = (drawings: NativeDrawing[]) => {
      this.writeDrawings(this.book.getWorksheet(sheet.id)!, drawings);
    };
    this.record(() => restore(before), () => restore(after));
  }
  insertImage(sheet: Worksheet, png: Uint8Array, frame: ObjectFrame, title?: string) {
    if (png.length < 8 || png[0] !== 0x89 || png[1] !== 0x50 || png[2] !== 0x4e || png[3] !== 0x47) {
      throw new Error('La imagen no es un PNG válido.');
    }
    const id = sheet.getImages().length;
    this.changeDrawings(sheet, () => {
      const image = { extension: 'png' as const, buffer: png.slice() as unknown as ExcelJS.Buffer, title };
      const imageId = this.book.addImage(image);
      this.addDrawing(sheet, { type: 'image', imageId, range: {
        tl: toNative(frame), ext: { width: frame.width, height: frame.height }, editAs: 'oneCell',
      } });
    });
    return id;
  }
  updateImage(sheet: Worksheet, id: number, frame?: ObjectFrame) {
    const drawings = nativeDrawings(sheet).map(item => item.model);
    let image = -1;
    const index = drawings.findIndex(item => item.type === 'image' && ++image === id);
    const original = drawings[index];
    if (original?.type !== 'image') return;
    if (frame) drawings[index] = {
      ...original, range: { tl: toNative(frame), ext: { width: frame.width, height: frame.height }, editAs: 'oneCell' },
    };
    else drawings.splice(index, 1);
    this.changeDrawings(sheet, () => this.writeDrawings(sheet, drawings));
  }
  value(sheet: Worksheet, row: number, col: number): Scalar {
    const cell = sheet.findCell(row, col);
    if (!cell) return null;
    const pos = fromAddress(cell.master.address)!;
    return this.engine.value(sheet.name, pos.row, pos.col);
  }
  display(sheet: Worksheet, row: number, col: number): string {
    return displayValue(this.value(sheet, row, col), sheet.findCell(row, col)?.master.numFmt);
  }
  input(sheet: Worksheet, row: number, col: number): string {
    const cell = sheet.findCell(row, col)?.master;
    if (cell?.formula) return '=' + cell.formula;
    const value = scalar(cell?.value);
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (typeof value === 'boolean') return value ? 'VERDADERO' : 'FALSO';
    return String(value ?? '');
  }
  merges(sheet: Worksheet): Rect[] {
    const ranges = Object.values((sheet as unknown as { _merges: Record<string, { range: string }> })._merges);
    return ranges.map(merge => mergeRect(merge.range));
  }
  header(sheet: Worksheet, col: number): boolean {
    const first = this.value(sheet, 1, col), second = this.value(sheet, 2, col);
    if (typeof first === 'string' && second !== null && typeof second !== 'string') return true;
    const row = sheet.findRow(1);
    let labels = 0, styled = 0, rest = 0;
    row?.eachCell(cell => {
      if (typeof cell.value === 'string') labels++;
      else if (cell.value !== null) rest++;
      if (cell.font?.bold) styled++;
    });
    if (rest || !labels) return false;
    if (styled || labels > 1) return true;
    const id = typeof first === 'string' ? first.trim() : '';
    return /^(nombre|categoría|grupo|producto|cliente|fecha|importe|valor|ciudad|estado|name|category|value|date|id|status)$/i.test(id);
  }

  sort(sheet: Worksheet, col: number, ascending: boolean, hasHeader: boolean) {
    const first = hasHeader ? 2 : 1;
    const values = new Map<number, Scalar>();
    sheet.eachRow((row, n) => { if (n >= first) values.set(n, this.value(sheet, n, col)); });
    const merges = this.merges(sheet);
    if (merges.some(range => range.top !== range.bottom && range.bottom >= first)) {
      throw new Error('Separa las celdas combinadas que abarcan varias filas antes de ordenar.');
    }
    this.structure(book => {
      const model = book.worksheets.find(s => s.id === sheet.id)!;
      const rows = model.rows.filter(row => row.number >= first);
      const destinations = rows.map(row => row.number).sort((a, b) => a - b);
      rows.sort((a, b) => {
        const x = values.get(a.number) ?? null, y = values.get(b.number) ?? null;
        if (x === null || x === '' || y === null || y === '') return Number(x === null || x === '') - Number(y === null || y === '');
        return compareValues(x, y) * (ascending ? 1 : -1);
      });
      const positions = new Map(rows.map((row, i) => [row.number, destinations[i]]));
      for (const row of rows) {
        const dest = positions.get(row.number)!;
        for (const cell of row.cells) {
          if (cell.formula) cell.formula = translateFormula(cell.formula, dest - row.number, 0);
          this.moveCell(cell, { row: dest, col: fromAddress(String(cell.address))!.col });
        }
        row.number = dest;
      }
      model.rows.sort((a, b) => a.number - b.number);
      model.merges = model.merges.map(merge => {
        const rect = mergeRect(merge), destination = positions.get(rect.top);
        return destination === undefined ? merge : rangeName({ ...rect, top: destination, bottom: destination });
      });
    });
  }
  private moveCell(cell: CellModel, next: Position) {
    cell.address = address(next) as unknown as CellModel['address'];
  }
  splice(sheet: Worksheet, axis: 'row' | 'col', index: number, insert: boolean) {
    const move = (n: number) => insert ? n + Number(n >= index) : n === index ? undefined : n - Number(n > index);
    const max = axis === 'row' ? MAX_ROW : MAX_COL;
    if (index > max || (insert && (axis === 'row' ? sheet.rowCount : sheet.columnCount) >= max)) {
      throw new Error('Se alcanzó el límite de la hoja.');
    }
    this.structure(book => {
      for (const source of book.worksheets) for (const row of source.rows) for (const cell of row.cells) {
        if (cell.formula) cell.formula = mapReferences(cell.formula, (ref, context) => {
          if (normalized(context.sheet ?? source.name) !== normalized(sheet.name)) return ref;
          let next = move(ref[axis]);
          const other = context.other?.[axis];
          if (next === undefined && other !== undefined && other !== index) next = other > index ? index : index - 1;
          return next === undefined ? undefined : { ...ref, [axis]: next };
        });
      }
      const model = book.worksheets.find(s => s.id === sheet.id)!;
      model.rows = model.rows.filter(row => axis !== 'row' || move(row.number) !== undefined);
      for (const row of model.rows) {
        if (axis === 'row') row.number = move(row.number)!;
        row.cells = row.cells.filter(cell => {
          const oldCol = fromAddress(String(cell.address))!.col;
          const col = axis === 'col' ? move(oldCol) : oldCol;
          if (col === undefined || col > MAX_COL) return false;
          this.moveCell(cell, { row: row.number, col });
          return true;
        });
      }
      if (axis === 'col') model.cols = model.cols?.flatMap(definition => {
        const result: ColumnModel[] = [];
        for (let i = definition.min; i <= definition.max; i++) {
          const col = move(i);
          if (col !== undefined && col <= MAX_COL) result.push({ ...definition, min: col, max: col });
        }
        return result;
      });
      model.merges = model.merges.flatMap(merge => {
        const rect = mergeRect(merge);
        const first = axis === 'row' ? 'top' : 'left', last = axis === 'row' ? 'bottom' : 'right';
        const start = move(rect[first]) ?? (rect[first] < rect[last] ? index : undefined);
        const end = move(rect[last]) ?? (rect[first] < rect[last] ? index - 1 : undefined);
        if (start === undefined || end === undefined || start > end || end > max) return [];
        const updated = { ...rect, [first]: start, [last]: end };
        return updated.top === updated.bottom && updated.left === updated.right ? [] : [rangeName(updated)];
      });
    });
  }
  merge(sheet: Worksheet, rect: Rect) {
    const name = rangeName(rect);
    const intersecting = this.merges(sheet).filter(other =>
      rect.top <= other.bottom && rect.bottom >= other.top && rect.left <= other.right && rect.right >= other.left);
    if (!intersecting.length && rect.top === rect.bottom && rect.left === rect.right) return;
    if (!intersecting.length && (rect.bottom - rect.top + 1) * (rect.right - rect.left + 1) > 250_000) {
      throw new Error('Selecciona un rango más pequeño para combinar.');
    }
    this.structure(book => {
      const model = book.worksheets.find(s => s.id === sheet.id)!;
      if (intersecting.length) {
        const remove = new Set(intersecting.map(rangeName));
        model.merges = model.merges.filter(range => !remove.has(rangeName(mergeRect(range))));
      } else {
        for (const row of model.rows) {
          if (row.number < rect.top || row.number > rect.bottom) continue;
          row.cells = row.cells.map(cell => {
            const col = fromAddress(String(cell.address))!.col;
            if (col < rect.left || col > rect.right || (row.number === rect.top && col === rect.left)) return cell;
            return { address: cell.address, style: cell.style, type: ValueType.Null } as CellModel;
          });
        }
        model.merges.push(name);
      }
    });
  }
  sheetName(name: string, except?: number) {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 31 || /[\\/*?:[\]]/.test(trimmed) || /^'|'$|^history$/i.test(trimmed)) {
      throw new Error('Introduce un nombre de hoja válido de hasta 31 caracteres.');
    }
    if (this.book.worksheets.some(s => s.id !== except && normalized(s.name) === normalized(trimmed))) {
      throw new Error('Ya hay una hoja con ese nombre.');
    }
    return trimmed;
  }
  newSheetName(base: string) {
    const names = new Set(this.book.worksheets.map(s => normalized(s.name)));
    if (!names.has(normalized(base))) return base;
    let suffix = 2;
    while (names.has(normalized(base.slice(0, 27) + ' ' + suffix))) suffix++;
    return base.slice(0, 27) + ' ' + suffix;
  }
  addSheet(name: string, duplicate?: Worksheet) {
    const id = Math.max(...this.book.worksheets.map(s => s.id), 0) + 1;
    const source = duplicate ?? new ModelWorkbook().addWorksheet(name);
    this.structure(book => {
      const model = clone(source.model as unknown as SheetModel);
      book.worksheets.push({ ...model, id, name, ...(duplicate ? {} : { rows: [], merges: [] }) });
    });
    return id;
  }
  updateSheet(sheet: Worksheet, name?: string) {
    if (name === undefined && this.book.worksheets.length < 2) throw new Error('El libro debe conservar al menos una hoja.');
    this.structure(book => {
      if (name === undefined) book.worksheets = book.worksheets.filter(s => s.id !== sheet.id);
      for (const model of book.worksheets) {
        for (const row of model.rows) for (const cell of row.cells) if (cell.formula) {
          cell.formula = mapReferences(cell.formula, ref => {
            if (!ref.sheet || normalized(ref.sheet) !== normalized(sheet.name)) return ref;
            return name === undefined ? undefined : { ...ref, sheet: name };
          });
        }
        if (model.id === sheet.id && name !== undefined) model.name = name;
      }
    });
  }

  private xlsxModel() {
    const model = readModel(this.book);
    const references = new Map<number, number>();
    for (const sheet of model.worksheets) for (const drawing of sheet.media) {
      const previous = Number(drawing.imageId);
      if (!references.has(previous)) references.set(previous, references.size);
      drawing.imageId = references.get(previous)!;
    }
    model.media = [...references.keys()].map(index => model.media[index]);
    for (const sheet of model.worksheets) for (const row of sheet.rows) for (const cell of row.cells) {
      if (!cell.formula && !cell.sharedFormula) continue;
      const original = this.book.getWorksheet(sheet.id)!;
      const pos = fromAddress(String(cell.address))!;
      const v = this.value(original, pos.row, pos.col);
      if (cell.formula) cell.formula = excelFormula(cell.formula);
      cell.result = officialErrors.has(String(v)) ? { error: v } : v === '#CIRC!' ? { error: '#REF!' } : v ?? undefined;
    }
    return model;
  }
  async toXlsx(): Promise<Uint8Array> {
    const model = this.xlsxModel();
    const { default: ExcelJS } = await import('exceljs');
    const result = loadModel(model, ExcelJS.Workbook);
    result.calcProperties.fullCalcOnLoad = true;
    const bytes = await result.xlsx.writeBuffer();
    return new Uint8Array(bytes as unknown as ArrayBuffer);
  }
  toCsv(sheet: Worksheet, extension: string, preserve: boolean): Uint8Array {
    const format = preserve && this.csv ? this.csv : { ...fallbackCsv, delimiter: extension === 'tsv' ? '\t' as const : ',' as const };
    const self = this;
    function* rows() {
      for (let row = 1; row <= sheet.rowCount; row++) {
        const ref = sheet.findRow(row);
        const fields: string[] = [];
        for (let col = 1; col <= (ref?.cellCount ?? 0); col++) {
          const cell = ref?.findCell(col);
          if (!cell || cell.type === ValueType.Merge) fields.push('');
          else {
            const v = scalar(cell.value);
            fields.push(cell.formula ? '=' + cell.formula : typeof v === 'number' && format.delimiter === ';'
              ? String(v).replace('.', ',') : self.input(sheet, row, col));
          }
        }
        yield fields.length ? fields : [''];
      }
    }
    return encodeCsv(serializeDelimited(rows(), format.delimiter, format.newline), format);
  }
}
