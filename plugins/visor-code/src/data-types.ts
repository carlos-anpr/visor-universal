export type DataType = 'object' | 'array' | 'element' | 'attribute' | 'string' | 'number' | 'boolean' | 'null' | 'meta';
export interface DataNode {
  key: string;
  path: string;
  type: DataType;
  label: string;
  copy(): string;
  count?: number;
  children?: () => DataNode[];
}
export interface DataError { line: number; column: number; text: string }
export type DataResult = { root: DataNode; error?: never } | { error: DataError; root?: never };
export function dataError(error: unknown): DataResult {
  return { error: { line: 1, column: 1, text: error instanceof RangeError ?
    'El documento supera la profundidad que admite el analizador.' : 'No se pudo interpretar el documento.' } };
}
